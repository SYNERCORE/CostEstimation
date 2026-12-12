/* Archiving read a CE's lines, asked for confirmation, then deleted them: a save in between left lines the file did not hold. */
const fs = require('fs');
const path = require('path');
const db = fs.readFileSync(path.join(__dirname, '..', 'src', 'db.js'), 'utf8').replace(/\r\n/g, '\n');
let bad = 0;
const ok = (c, m) => { console.log((c ? '  ok  ' : '  FAIL ') + m); if (!c) bad++; };
const fn = db.slice(db.indexOf('async function dbArchiveCEs('), db.indexOf('async function dbRestoreArchive'));
const chk = fn.indexOf('saved again since the list was made'), flag = fn.indexOf("spPatch(spList('CEs'),c.id");
ok(chk > 0 && chk < flag, 'the CE is checked again just before it is flagged and its lines deleted');
ok(fn.includes("'Id,shicInfo,shicSavedAt'"), 'against its saved date at the site');
process.exit(bad ? 1 : 0);
