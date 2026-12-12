/* Deleting a CE took its lines first and its header second; when the header would not go it carried on to delete this browser's copy too. */
const fs = require('fs');
const path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8').replace(/\r\n/g, '\n');
const db = read('db.js'), mon = read('components/MonitoringPanel.js');
let bad = 0;
const ok = (c, m) => { console.log((c ? '  ok  ' : '  FAIL ') + m); if (!c) bad++; };
const fn = db.slice(db.indexOf('async function dbDeleteHistory('), db.indexOf('async function _ceDeleteById'));
const header = fn.indexOf("spDelete(spList('CEs'),id)"), lines = fn.indexOf("spDelete(spList('CE_MP')");
ok(header > 0 && header < lines, 'the header is deleted before its lines');
ok(!/try\{await spWithRetry\(\(\)=>spDelete\(spList\('CEs'\),id\)\)/.test(fn), 'and a failure there is not swallowed');
ok(fn.indexOf("LS.set('history'") > header, 'this browser\'s copy goes only after the site has let go of it');
ok(mon.includes("was NOT deleted:") && mon.includes('setHistory(snapshot);\n              showToast'), 'a refused delete puts the row back and says so');
const ren = db.slice(db.indexOf('async function dbRenameCE('), db.indexOf('async function dbAcceptRequest'));
ok(ren.indexOf('is already used by another CE') > 0 && ren.indexOf('is already used by another CE') < ren.indexOf("spPatch(spList('CEs')"), 'a renumber is refused at the site if the number is taken');
process.exit(bad ? 1 : 0);
