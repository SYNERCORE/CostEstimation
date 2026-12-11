/* A save that stopped partway left SHIC-CE-2026-1303R-05 with old and half-written lines together. A half-loaded CE is no longer written back,
   the page asks before closing during a save, and a failed save takes its own lines out again. */
const fs = require('fs');
const path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8').replace(/\r\n/g, '\n');
const db = read('db.js'), app = read('App.js');
let bad = 0;
const ok = (c, m) => { console.log((c ? '  ok  ' : '  FAIL ') + m); if (!c) bad++; };
const store = {};
const LS = { get: k => store[k], set: (k, v) => { store[k] = v; } };
const from = db.indexOf('const _ceNumKey=');
const { dbCeIncomplete, mark } = new Function('LS', db.slice(from, db.indexOf('/* Saves under way.')) + 'return {dbCeIncomplete,mark:_ceMarkIncomplete};')(LS);
mark('shic-ce-2026-1303r-05', true);
ok(dbCeIncomplete(' SHIC-CE-2026-1303R-05 ').includes('nothing was written'), 'a CE opened with lines missing is refused');
ok(!dbCeIncomplete('SHIC-CE-2026-1303R-04'), 'others are not');
mark('SHIC-CE-2026-1303R-05', false);
ok(!dbCeIncomplete('SHIC-CE-2026-1303R-05'), 'opening it complete lifts the block');
ok(db.includes('_ceMarkIncomplete(_ce.info.ceNum,_partial);'), 'loading records which it was');
ok(db.includes('if(refused)return{sp:false,incomplete:true,reason:refused};'), 'the save itself refuses, whatever called it');
ok(app.includes('if (_res && _res.incomplete)') && app.includes('if (res && res.incomplete)'), 'both callers say so instead of "saved to this browser"');
ok((app.match(/if \(dbCeIncomplete\(info\.ceNum\)\)/g) || []).length === 3, 'save, submit and withdraw stop before changing the screen');
ok(app.includes('return half(full);') && app.includes('return half(d);'), 'nor is it cloned or revised');
ok(db.includes("addEventListener('beforeunload',ev=>{if(_ceSaving>0)"), 'closing during a save asks first');
ok(db.includes('Promise.allSettled(insFns.slice(i,i+5)') && db.includes('_made.slice(i,i+5).map(([list,id])=>spDelete(spList(list),id)'), 'a failed save removes the lines it wrote');
process.exit(bad ? 1 : 0);
