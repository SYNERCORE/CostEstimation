/* Clone and Revise change the WHOLE saved CE, never the list's row.
   A row of the CE list has no line items; handleLoad fetched the saved CE for it and dropped the new number, the cleared approval and the
   cleared signatures, so a clone opened as the original -- already routed, with Withdraw hidden from anyone who had not submitted it.
   Run: node tools/test-clone-whole-ce.js */
'use strict';
const fs = require('fs'), path = require('path');
const app = require('./lib/appsrc').plus(fs.readFileSync(path.join(__dirname, '..', 'src/App.js'), 'utf8')).replace(/\r\n/g, '\n');
let bad = 0;
const ck = (n, c) => { console.log((c ? '  PASS  ' : '  FAIL  ') + n); if (!c) bad++; };
const a = app.indexOf('const wholeCE = async d => {'), b = app.indexOf('/* ── Approval routing (approval.js) ── */', a);
if (a < 0 || b < 0) { console.error('anchor missing'); process.exit(1); }
const src = app.slice(a, b);
const SAVED = { id: 7, tools: [{ desc: 'x' }], savedAt: '2026-12-01T00:00:00Z', approvers: [], signatures: { a: 'SIG' },
  info: { ceNum: 'SHIC-CE-2026-1304', client: 'SIEMENS', approval: { state: 'pending', submittedBy: 'ben' } } };
const row = { id: 7, info: { ceNum: 'SHIC-CE-2026-1304' } };
(async () => {
  const run = async (full) => {
    const got = { loaded: null, toast: '' };
    const f = new Function('USE_SP', 'getSiteURL', 'dbLoadCE', 'LS', 'logSwallowed', 'showToast', 'handleLoad', 'nextCeNum', 'history', 'ceNums', 'apvStripSigs', 'claimCeNum',
      'mayChange', 'notYours', 'ceFamily', 'askRevisionReason', '_revReason', 'dbCeIncomplete', src + 'return {handleClone, handleRevise};')(
      true, () => '', async () => full, { get: () => null }, () => {}, m => { got.toast = m; }, e => { got.loaded = e; }, () => 'SHIC-CE-2026-1400', [], [], () => ({}), () => {},
      () => true, () => '', n => ({ base: n.replace(/-R\d+$/, ''), key: n.replace(/-R\d+$/, ''), rev: 0 }), async () => 'price change', { current: null }, () => '');
    return { f, got };
  };
  let { f, got } = await run(SAVED);
  await f.handleClone(row);
  const c = got.loaded;
  ck('a clone of a list row carries the saved lines', !!c && c.tools.length === 1 && c.info.client === 'SIEMENS');
  ck('it takes the new number, not the original', c.info.ceNum === 'SHIC-CE-2026-1400');
  ck('it is not routed and carries no signature', c.info.approval === undefined && !c.signatures.a);
  ck('it is a new quote with no saved date to be overtaken by a cached copy', c._newQuote === true && c.savedAt === '');
  ck('the original is left as it was', SAVED.info.approval.state === 'pending' && SAVED.info.ceNum === 'SHIC-CE-2026-1304');
  ({ f, got } = await run(SAVED));
  await f.handleRevise(row);
  ck('a revision of a list row is a new R number, not routed', got.loaded && got.loaded.info.ceNum === 'SHIC-CE-2026-1304-R1' && got.loaded.info.approval === undefined && got.loaded.tools.length === 1);
  ({ f, got } = await run(null));
  await f.handleClone(row);
  ck('a CE that cannot be read is not cloned, and says so', got.loaded === null && /nothing was copied/.test(got.toast));
  ck('a save that restarts the routing freezes the new figures', app.includes("const _na = {..._apv, state: 'pending', figSig: apvFigSig(_entry), figures: apvFigures(_entry),"));
  process.exit(bad ? 1 : 0);
})();
