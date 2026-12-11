/* A save that stopped partway used to leave a new header over old lines. The header of an existing CE is now written after its lines, and
   Push All Local Data no longer replaces a newer save with an older local copy. */
const fs = require('fs');
const path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const db = read('src/db.js'), sync = read('src/components/LocalToSPSync.js');
let bad = 0;
const ok = (c, m) => { console.log((c ? '  ok  ' : '  FAIL ') + m); if (!c) bad++; };
const raw = db.slice(db.indexOf('async function _dbSaveHistoryRaw'), db.indexOf('async function dbSaveHistory('));
const lines = raw.indexOf('Promise.allSettled(insFns'), header = raw.indexOf("if(_headerLast)await spWithRetry(()=>spPatch(spList('CEs'),ceId,hdr));");
ok(lines > 0 && header > lines, 'the header follows the lines');
ok(header < raw.indexOf('const dels='), 'and old lines go only after the header');
ok(raw.includes('if(!_headerLast)await spWithRetry'), 'a CE with no list of its lines keeps the old order');
const orph = db.slice(db.indexOf('const _rowSig='), db.indexOf('function _rowKeysOf')) + db.slice(db.indexOf('function _ceRowOrphans'), db.indexOf('async function _ceRowAudit'));
const O = new Function(orph + ';return _ceRowOrphans;')();
const row = (Id, d) => ({ Id, shicTab: 'mats', shicDesc: d, shicQty: 1, shicUOM: 'Lot', shicCost: 5, shicDays: 0, shicTaskId: '' });
const rk = { mp: [], tools: [], mats: [['a', ['mats', '', 'pipe', '', 'Lot', 0, 5, 1, 0, 0, ''].join('|')]], ppe: [] };
const a = O(rk, [], [row(1, 'pipe'), row(2, 'half-written')]);
ok(a.orphans.length === 1 && a.orphans[0].Id === 2, 'lines left by a stopped save are told apart from the saved ones');
ok(sync.includes('}, {baseAt: full.savedAt || e.savedAt});') && sync.includes('res.conflict'), 'Push All leaves a newer save alone');
process.exit(bad ? 1 : 0);
