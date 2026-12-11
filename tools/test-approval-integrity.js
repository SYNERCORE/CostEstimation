/* Every approver looks at the same figure.
   =======================================
   A CE under approval once opened at P17.2M, then P26.8M, from a P7.5M save: two saves overlapped and both sets of line items stayed in
   SharePoint. Three layers now stand between that and an approver:
     1. signing, returning and moving a signatory write only the approval, never the line items;
     2. the figures are frozen into the approval at submit, shown in the viewer, and Sign is withheld when the CE no longer matches;
     3. saves of one CE run one at a time, read back, and surplus lines are found and removed.

   Run: node tools/test-approval-integrity.js */
'use strict';
const fs = require('fs'), path = require('path');
const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const app = require('./lib/appsrc').plus(rd('src/App.js')).replace(/\r\n/g, '\n');
const db = rd('src/db.js'), apvSrc = rd('src/approval.js'), adm = rd('src/components/AdminPanel.js');
let bad = 0;
const ck = (n, c) => { console.log((c ? '  PASS  ' : '  FAIL  ') + n); if (!c) bad++; };
const cut = (s, from, to) => { const a = s.indexOf(from), b = s.indexOf(to, a + 1); if (a < 0 || b < 0) { console.error('anchor missing: ' + from); process.exit(1); } return s.slice(a, b); };

/* ---- 2. the figures ---------------------------------------------------------------------------------------------------------------- */
const N = v => { const x = parseFloat(v); return isFinite(x) ? x : 0; };
const parts = ce => ({ total: ce.t, mob: 0, demob: 0, mpT: ce.t, toolsT: 0, matsT: 0, ppeT: 0, miscT: 0 });
const fsrc = cut(apvSrc, 'function apvFigSig(ce)', 'function apvRoute');
const F = new Function('N', 'computeCEParts', 'computeCEGrand', fsrc + ';return {apvFigSig,apvFigures,apvSameTotal,apvViewFigures};')(N, parts, ce => ce.t);
const ce = (t, a, g) => ({ t, grand: g == null ? t : g, info: { approval: a } });
const sub = { state: 'pending', figSig: F.apvFigSig(ce(7459326.40)), figures: { total: 7459326.40 } };
ck('the figures are the section totals, to the centavo', F.apvFigures(ce(7459326.404)).total === 7459326.40);
ck('a rounding step is the same figure, a line is not', F.apvSameTotal(100.004, 100.0) && !F.apvSameTotal(100, 9713933.62));
const ok = F.apvViewFigures(ce(7459326.40, sub));
ck('a CE that still matches what was submitted is signable', ok.stale === false && ok.drift === false);
const inflated = F.apvViewFigures(ce(17173260.02, sub, 7459326.40));
ck('one that no longer matches is stale, and says what was submitted', inflated.stale === true && inflated.submitted === 7459326.40 && inflated.now === 17173260.02);
ck('a withdrawn or returned CE is not held to a figure', F.apvViewFigures(ce(17173260.02, { ...sub, state: 'returned' }, 7459326.40)).stale === false);
ck('a stored total that disagrees with the lines is flagged, not blocked', (d => d.stale === false && d.drift === true)(F.apvViewFigures(ce(17173260.02, null, 7459326.40))));
ck('a legacy CE with no frozen figures is held by its fingerprint', F.apvViewFigures(ce(9, { state: 'pending', figSig: 'x' })).stale === true);

/* ---- 1. signing writes the approval and nothing else --------------------------------------------------------------------------------- */
const act = cut(app, 'const apvAct = async (ceId, action, opt = {}) => {', 'const [viewApvTurn');
ck('a signature or Return is written with dbPatchCEApproval', act.includes('dbPatchCEApproval(ceId, cur => {'));
ck('it is refused if the CE was withdrawn or resubmitted meanwhile', act.includes("aN.state !== 'pending' || aN.figSig !== a0.figSig) return null;") && act.includes('This CE changed while you were signing it'));
ck('the whole-CE save is only the fallback when there is no SharePoint', act.includes('} else try {') && act.includes('(_res && _res.ok) ? {sp: true} : await spWithRetry(() => dbSaveHistory('));
const adminLine = cut(app, 'const apvAdminLine = async', 'const apvBar = () => {');
ck('moving a signatory writes only the routing', adminLine.includes('dbPatchCEApproval(ceId, cur => {') && adminLine.includes('return {info: {...cur.info, approval: apvN}, approvers: appr};'));
const patchSrc = cut(db, 'async function dbPatchCEApproval(ceId,mutate){', '/* An admin corrects');
ck('the patch writes the three approval columns and no line item', !/spPost|spDelete|CE_MP|CE_Resources/.test(patchSrc) && patchSrc.includes('shicInfo') && patchSrc.includes('shicMisc') && patchSrc.includes('shicApprovers'));
ck('it reads the header fresh and throws when SharePoint refuses', patchSrc.includes("'Id,Title,shicInfo,shicMisc,shicApprovers'") && patchSrc.includes('await spWithRetry(()=>spPatch('));
const mini = (async () => {
  const log = []; let hdr = { shicInfo: '{"approval":{"state":"pending"}}', shicMisc: '{"_rowKeys":{"mats":[]},"_signatures":{"a":"S"}}', shicApprovers: '[{"id":"a"}]', Title: 'CE-1', Id: 5 };
  const run = new Function('USE_SP', 'getSiteURL', 'spGet', 'spList', 'spWithRetry', 'spPatch', '_ceLoadLocal', 'cePut', 'LS', 'logSwallowed', patchSrc + ';return dbPatchCEApproval;')(
    true, () => '', async () => [hdr], x => x, f => f(), async (l, id, body) => { log.push(body); Object.assign(hdr, body); }, async () => null, async () => {}, { get: () => null, set: () => {} }, () => {});
  const r = await run(5, cur => ({ info: { ...cur.info, approval: { state: 'approved' } }, signatures: { ...cur.signatures, b: 'T' } }));
  const misc = JSON.parse(hdr.shicMisc);
  ck('signing keeps the row keys and the other signatures, adds its own', r.ok && misc._rowKeys && misc._rowKeys.mats && misc._signatures.a === 'S' && misc._signatures.b === 'T' && JSON.parse(hdr.shicInfo).approval.state === 'approved');
  ck('only approval columns were sent', log.length === 1 && Object.keys(log[0]).every(k => ['shicInfo', 'shicMisc', 'shicApprovers'].includes(k)));
  ck('declining writes nothing', (await run(5, () => null)).skipped === true && log.length === 1);
  ck('without SharePoint the caller keeps its own path', (await new Function('USE_SP', 'getSiteURL', patchSrc + ';return dbPatchCEApproval;')(false, () => '')(5, () => ({}))) === undefined);
})();

/* ---- 2b. submitting ---------------------------------------------------------------------------------------------------------------- */
ck('the figures are frozen into the approval at submit', app.includes('figSig: apvFigSig(_e0), figures: apvFigures(_e0), contentSig'));
ck('a figure that changed on the way to SharePoint is not blessed, it withdraws the routing', app.includes('if (apv.figures && !apvSameTotal(apv.figures.total, backF.total)) {') && app.includes("state: 'withdrawn', lines: {}, log: [...(apv.log || []), {..._me, action: 'withdrawn', comment: 'Not routed:") && app.includes("showToast('Not routed. '"));
ck('only a rounding step is re-stamped', app.includes('const fixed = {...apv, figSig: apvFigSig(back), figures: backF,'));
ck('the viewer reads the CE back and holds Sign when it is stale', app.includes('setViewFig(apvViewFigures(full));') && app.includes('disabled:!!apvBusy||!!(viewFig&&viewFig.stale)') && app.includes('⚠ Do not sign.'));

/* ---- 3. saving one CE at a time, reading it back, sweeping surplus ------------------------------------------------------------------- */
let wrap = cut(db, 'const _ceSaveChain={};', '/* Delete the surplus lines');
(async () => {
  await mini;
  let live = 0, peak = 0; const order = [];
  const raw = async (e) => { live++; peak = Math.max(peak, live); order.push('start ' + e.info.ceNum + e.n); await new Promise(r => setTimeout(r, 15)); order.push('end ' + e.info.ceNum + e.n); live--; return { sp: true }; };
  /* The save first asks whether the CE arrived complete; here it always did. */
  wrap = 'const LS={get:()=>null,set:()=>{}};' + wrap;
  const save = new Function('_dbSaveHistoryRaw', 'navigator', 'logSwallowed', wrap + ';return dbSaveHistory;')(raw, undefined, () => {});
  await Promise.all([save({ info: { ceNum: 'A' }, n: 1 }), save({ info: { ceNum: 'a' }, n: 2 }), save({ info: { ceNum: 'A ' }, n: 3 })]);
  ck('three overlapping saves of one CE run one after another', peak === 1 && order.join() === 'start A1,end A1,start a2,end a2,start A 3,end A 3');
  live = 0; peak = 0;
  await Promise.all([save({ info: { ceNum: 'A' }, n: 1 }), save({ info: { ceNum: 'B' }, n: 1 })]);
  ck('different CEs do not wait for each other', peak === 2);
  const failing = new Function('_dbSaveHistoryRaw', 'navigator', 'logSwallowed', wrap + ';return dbSaveHistory;')(async e => { if (e.n === 1) throw new Error('boom'); return { sp: true }; }, undefined, () => {});
  const rs = await Promise.allSettled([failing({ info: { ceNum: 'Z' }, n: 1 }), failing({ info: { ceNum: 'Z' }, n: 2 })]);
  ck('a failed save does not jam the ones behind it', rs[0].status === 'rejected' && rs[1].status === 'fulfilled');
  let held = null;
  const lk = new Function('_dbSaveHistoryRaw', 'navigator', 'logSwallowed', wrap + ';return dbSaveHistory;')(async () => ({ sp: true }), { locks: { request: (name, fn) => { held = name; return fn(); } } }, () => {});
  await lk({ info: { ceNum: 'q-1' } });
  ck('across tabs a Web Lock named for the CE holds it', held === 'shic-ce-save:Q-1');

  ck('the save is the raw one, wrapped', db.includes('async function _dbSaveHistoryRaw(e,opts){') && db.includes('async function dbSaveHistory(e,opts){'));
  ck('what the save inserted is remembered and the rows are read back', db.includes('const _newN=[],_made=[];') && db.includes('const _au=await _ceRowAudit(ceId);') && db.includes('if(_au.orphans.length){const _sw=await dbSweepCERows(ceId);'));
  ck('a line that never arrived is said so', db.includes('line(s) did not reach SharePoint. Save it again before routing or signing it.'));

  /* the rule that decides what is surplus */
  const sig = cut(db, 'const _rowSig=(r)=>', 'function _rowKeysOf(e){');
  const orph = cut(db, 'function _ceRowOrphans(rk,mR,rR){', 'async function _ceRowAudit');
  const O = new Function(sig + orph + ';return _ceRowOrphans;')();
  const mat = (Id, d, q, c) => ({ Id, shicTab: 'mats', shicDesc: d, shicQty: q, shicUOM: 'Lot', shicCost: c, shicDays: 0, shicTaskId: '' });
  const key = (d, q, c) => [`id${d}`, ['mats', '', d, '', 'Lot', 0, c, q, 0, 0, ''].join('|')];
  const rk = { mp: [], tools: [], mats: [key('pipe', 2, 100), key('valve', 1, 50)], ppe: [] };
  const clean = O(rk, [], [mat(1, 'pipe', 2, 100), mat(2, 'valve', 1, 50)]);
  ck('a CE whose rows are exactly what its last save wrote has no surplus', clean.orphans.length === 0 && clean.groups.mats.found === 2);
  const dup = O(rk, [], [mat(1, 'pipe', 2, 100), mat(2, 'valve', 1, 50), mat(3, 'pipe', 2, 100), mat(4, 'valve', 1, 50), mat(5, 'pipe', 2, 100)]);
  ck('a second and third copy of the lines are surplus, the first set is kept', dup.orphans.length === 3 && dup.orphans.every(o => o.list === 'CE_Resources') && !dup.orphans.some(o => o.Id === 1 || o.Id === 2));
  const part = O(rk, [], [mat(1, 'pipe', 2, 100), mat(3, 'pipe', 2, 100)]);
  ck('a save with a line missing deletes nothing: it is interrupted, not duplicated', part.orphans.length === 0 && part.groups.mats.missing === 1);
  const none = O(null, [], [mat(1, 'pipe', 2, 100), mat(2, 'pipe', 2, 100)]);
  ck('a CE saved before row keys existed is never touched', none.orphans.length === 0);
  const emptied = O({ mp: [], tools: [], mats: [], ppe: [] }, [{ Id: 9 }], [mat(1, 'pipe', 2, 100)]);
  ck('rows under a group the last save emptied are surplus', emptied.orphans.length === 2);
  const other = O(rk, [], [mat(1, 'pipe', 2, 100), mat(2, 'valve', 1, 50), { Id: 7, shicTab: 'tools', shicDesc: 'x' }]);
  ck('a group is judged on its own rows only', other.groups.mats.extra === 0 && other.orphans.length === 1 && other.groups.tools.keys === 0);
  ck('the sweep can be run on its own, and scanned without writing', db.includes('async function dbSweepCERows(ceId){') && db.includes('async function dbCeRowOrphans(ceId){') && !/spDelete/.test(cut(db, 'async function dbCeRowOrphans(ceId){', 'const _shDump=')));
  ck('Admin can scan for duplicate lines and remove them', adm.includes("'Scan for duplicate lines'") && adm.includes('dbCeRowOrphans(h.id)') && adm.includes('dbSweepCERows(r.id)'));
  /* SharePoint returns 459.8333333333333 as 459.833333333333: that is the same line, not a missing one. */
  const sig2 = cut(db, 'const _rowSig=(r)=>', 'function _rowKeysOf(e){');
  const S = new Function(sig2 + ';return {_rowSig,_sigN,_rowSigN,_ceRowOrphans:' + cut(db, 'function _ceRowOrphans(rk,mR,rR){', 'async function _ceRowAudit').replace(/^function _ceRowOrphans/, 'function') + '};')();
  const tool = (Id, cost) => ({ Id, shicTab: 'tools', shicDesc: 'EMERY CLOTH GRIT 1000 X 600MM | W', shicQty: 1, shicUOM: 'Lot', shicCost: cost, shicDays: 1, shicTaskId: '' });
  const written = S._rowSig({ shicTab: 'tools', shicDesc: 'EMERY CLOTH GRIT 1000 X 600MM | W', shicQty: 1, shicUOM: 'Lot', shicCost: 459.8333333333333, shicDays: 1, shicTaskId: '' });
  const back = S._ceRowOrphans({ mp: [], tools: [['i1', written]], mats: [], ppe: [] }, [], [tool(1, 459.833333333333)]);
  ck('a stored number that came back with fewer digits is the same line', back.groups.tools.found === 1 && !back.groups.tools.missing);
  const differ = S._ceRowOrphans({ mp: [], tools: [['i1', written]], mats: [], ppe: [] }, [], [tool(1, 460.83)]);
  ck('a genuinely different cost is still not matched', differ.groups.tools.missing === 1);
  ck('a description holding a bar does not shift the numbers', S._sigN(written).split('|').includes('459.833333'));
  ck('the duplicate-lines list can be searched by CE number', adm.includes("placeholder: 'Find a CE number, e.g. 1304'"));
  ck('the duplicate-lines scan shows how far it has got', adm.includes("'Checked ' + dupProg.done + ' of ' + dupProg.total") && adm.includes('setDupProg({ done, total: todo.length'));
  process.exit(bad ? 1 : 0);
})();
