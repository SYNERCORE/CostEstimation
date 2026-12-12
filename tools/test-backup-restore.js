/* Backup and restore: the file proves itself whole, the comparison changes nothing, and a restore adds only the CEs the site no longer has. */
const fs = require('fs');
const path = require('path');
const db = fs.readFileSync(path.join(__dirname, '..', 'src', 'db.js'), 'utf8').replace(/\r\n/g, '\n');
const ui = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'LocalToSPSync.js'), 'utf8');
let bad = 0;
const ok = (c, m) => { console.log((c ? '  ok  ' : '  FAIL ') + m); if (!c) bad++; };
const a = db.indexOf('const BACKUP_LISTS='), z = db.indexOf('async function dbBackupNoteSave');
const src = db.slice(a, z);
ok(!src.includes("'Users'"), 'the Users list (password hashes) is not in the backup');

(async () => {
  let site;       /* the fake SharePoint: list name -> rows */
  const posts = [];
  const saved = [];
  const spGet = async (l, f, sel) => {
    const rows = site[l] || (() => { throw new Error('no list ' + l); })();
    const m = /^Title eq '(.*)'$/.exec(f || '');
    return m ? rows.filter(r => r.Title === m[1]) : rows.slice();
  };
  const make = new Function('spGet', 'spList', 'USE_SP', 'getSiteURL', 'APP_BUILD', 'logSwallowed', '_assembleCE', 'dbSaveHistory', '_monWrite', 'spWithRetry', 'spPost', '_spInvalidateBigList',
    src + ';return {dbBackupSharePoint,dbBackupCheck,dbBackupCompare,dbRestoreMissingCEs};');
  const lib = make(spGet, n => n, true, () => 'x', 543, () => {},
    (h, mp, rr) => ({ info: { ceNum: h.Title }, id: h.Id, mp: mp.length, res: rr.length }),
    async ce => { saved.push(ce); site.CEs.push({ Id: 900 + saved.length, Title: ce.info.ceNum, shicTotal: 5 }); return { sp: true }; },
    async (send, p) => send(p), f => f(), async (l, d) => { posts.push([l, d]); return { Id: 1 }; }, () => {});

  const fresh = () => ({
    CEs: [{ Id: 1, Title: 'CE-1', shicTotal: 100, shicSavedAt: '2026-01-01' }, { Id: 2, Title: 'CE-2', shicTotal: 200, shicSavedAt: '2026-01-02' }],
    CE_MP: [{ Id: 10, shicCEId: 1, shicRole: 'A' }, { Id: 11, shicCEId: 2, shicRole: 'B' }],
    CE_Resources: [{ Id: 20, shicCEId: 2, shicTab: 'mats' }],
    Monitoring: [{ Id: 30, Title: 'CE-2', shicCEId: 2, shicMonData: '{}' }],
    CE_Documents: [], Masterlist: [{ Id: 40, Title: 'x' }], SowLib: [], Companies: [], Drafts: [], AuditLog: [],
    Users: [{ Id: 50, Title: 'u', shicHash: 'secret' }]
  });
  site = fresh();
  const b = await lib.dbBackupSharePoint();
  ok(b.complete && b.counts.CEs === 2 && b.counts.CE_MP === 2, 'a backup reads every list and counts the rows');
  ok(!JSON.stringify(b).includes('secret'), 'no password hash reaches the file');
  ok(lib.dbBackupCheck(JSON.parse(JSON.stringify(b))).ok, 'a good file checks out');
  const t = JSON.parse(JSON.stringify(b)); t.lists.CEs[0].shicTotal = 999;
  ok(!lib.dbBackupCheck(t).ok, 'a file changed after it was made is refused');
  const c2 = JSON.parse(JSON.stringify(b)); c2.lists.CE_MP.pop(); c2.counts.CE_MP = 2;
  ok(!lib.dbBackupCheck(c2).ok, 'a file with rows cut out is refused');
  ok(!lib.dbBackupCheck({ nothing: 1 }).ok, 'something that is not a backup is refused');
  const o = JSON.parse(JSON.stringify(b)); o.lists.CEs.pop();
  o.counts.CEs = 1; delete o.hashes.CEs;
  ok(!lib.dbBackupCheck(o).ok, 'lines whose CE is not in the file are reported');

  /* nothing lost: everything matches */
  let c = await lib.dbBackupCompare(b);
  ok(c.missing.length === 0 && c.same === 2, 'with nothing lost the comparison finds nothing to restore');

  /* CE-2 vanishes, CE-1 loses its lines, a new CE-3 appears */
  site.CEs = [site.CEs[0], { Id: 3, Title: 'CE-3', shicTotal: 1 }]; site.CE_MP = []; site.CE_Resources = []; site.Monitoring = [];
  c = await lib.dbBackupCompare(b);
  ok(c.missing.length === 1 && c.missing[0].ceNum === 'CE-2', 'a CE gone from the site is reported missing');
  ok(c.noLines.length === 1 && c.noLines[0].ceNum === 'CE-1', 'a CE whose lines are gone is reported');
  ok(c.onlyOnSite === 1, 'a CE newer than the file is counted, not touched');
  ok(posts.length === 0 && saved.length === 0, 'comparing writes nothing');

  const r = await lib.dbRestoreMissingCEs(b);
  ok(r.restored === 1 && r.failed === 0 && saved.length === 1 && saved[0].info.ceNum === 'CE-2', 'only the missing CE is saved again');
  ok(saved[0].mp === 1 && saved[0].res === 1, 'with its own lines, not another CE\'s');
  ok(posts.length === 1, 'its Monitoring row is written');
  ok(posts[0][1].shicCEId === site.CEs.find(x => x.Title === 'CE-2').Id && posts[0][1].Id === undefined, 'the Monitoring row follows the CE\'s new id');
  ok(site.CEs.filter(x => x.Title === 'CE-1').length === 1 && site.CEs.filter(x => x.Title === 'CE-3').length === 1, 'CEs that exist are left alone');
  /* A file the Power Automate flow wrote: ID instead of Id, no counts, no fingerprints, extra columns. */
  const flowFile = { format: 'shic-backup', v: 1, at: '2026-12-12T00:00:00Z', by: 'flow', lists: {
    CEs: [{ ID: 1, Title: 'CE-1', shicTotal: 100, Modified: 'x' }, { ID: 2, Title: 'CE-2', shicTotal: 200 }],
    CE_MP: [{ ID: 10, shicCEId: 1 }, { ID: 11, shicCEId: 2 }], CE_Resources: [{ ID: 20, shicCEId: 2, shicTab: 'mats' }], Monitoring: [{ ID: 30, Title: 'CE-2', shicCEId: 2 }] } };
  const fc = lib.dbBackupCheck(flowFile);
  ok(fc.ok && flowFile.lists.CEs[0].Id === 1, 'a file from the Power Automate flow checks out and its ID becomes Id');
  site = fresh(); site.CEs = [site.CEs[0]]; site.CE_MP = []; site.CE_Resources = []; site.Monitoring = [];
  saved.length = 0; posts.length = 0;
  const fr = await lib.dbRestoreMissingCEs(flowFile);
  ok(fr.restored === 1 && saved[0].info.ceNum === 'CE-2' && saved[0].mp === 1 && saved[0].res === 1, 'a CE missing from the site is restored from the flow\'s file with its own lines');
  ok(/createElement\(BackupRestore, null\)/.test(ui) && /dbBackupSharePoint\(/.test(ui) && /dbRestoreMissingCEs\(/.test(ui), 'the admin panel offers backup, check and restore');
  process.exit(bad ? 1 : 0);
})().catch(e => { console.log('  FAIL ' + e.message); process.exit(1); });
