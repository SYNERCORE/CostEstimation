/* Edits are written to this device before a save touches SharePoint, so a page closed mid-save keeps them; and the upload of such a copy
   never replaces a newer save. */
const fs = require('fs');
const path = require('path');
const db = fs.readFileSync(path.join(__dirname, '..', 'src', 'db.js'), 'utf8').replace(/\r\n/g, '\n');
let bad = 0;
const ok = (c, m) => { console.log((c ? '  ok  ' : '  FAIL ') + m); if (!c) bad++; };
const raw = db.slice(db.indexOf('async function _dbSaveHistoryRaw'), db.indexOf('async function dbSaveHistory('));
const pre = raw.indexOf("_syncState:'local'});}catch(_){logSwallowed('db:dbSaveHistory',_);}try{const existing=");
ok(pre > 0, 'the copy is written first');
ok(pre < raw.indexOf('spGet(spList'), 'before SharePoint is read or written');
ok(raw.includes("savedAt:(opts&&opts.baseAt)||e.savedAt||''"), 'dated by what the edit started from, not by now');
ok(raw.indexOf("_syncState:'synced'") > pre, 'and replaced by the synced copy once SharePoint has it');
const push = db.slice(db.indexOf('async function dbPushLocalCEs'), db.indexOf('async function dbPendingCount'));
ok(push.includes('{baseAt:rec.savedAt}') && push.includes('_pr.conflict'), 'uploading it leaves a newer save alone');
process.exit(bad ? 1 : 0);
