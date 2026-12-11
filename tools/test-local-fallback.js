/* A CE whose lines did not match on SharePoint was replaced whole by the copy in the browser, approval and all, so every signature was refused
   ("This CE changed while you were signing it") and saving could push old work back. Only lines, from the very same save, may come from there. */
const fs = require('fs');
const path = require('path');
const db = fs.readFileSync(path.join(__dirname, '..', 'src', 'db.js'), 'utf8').replace(/\r\n/g, '\n');
let bad = 0;
const ok = (c, m) => { console.log((c ? '  ok  ' : '  FAIL ') + m); if (!c) bad++; };
const from = db.indexOf('const _rowSig=');
const to = db.indexOf('let _rowOrphans=0');
const { _rowKeysOf, _sameLines } = new Function(db.slice(from, to) + 'return {_rowKeysOf,_sameLines};')();
const ce = () => ({ mp: [{ id: 'a', role: 'Welder', rate: 900, days: 3, pax: 2 }], tools: [{ id: 'b', desc: 'Grinder', qty: 1, cost: 459.8333333333333, days: 4 }], mats: [], ppe: [] });
const rk = _rowKeysOf(ce());
ok(_sameLines(rk, ce()), 'the copy from the same save is accepted');
const older = ce(); older.tools[0].desc = 'Grinder 4in';
ok(!_sameLines(rk, older), 'a copy with a different line is not, whatever it adds up to');
const fewer = ce(); fewer.tools = [];
ok(!_sameLines(rk, fewer), 'nor one with a line short');
ok(!_sameLines(null, ce()), 'nor any copy when the header records no lines');
ok(db.includes('_ce={..._ce,mp:_loc.mp||[],tools:_loc.tools||[],mats:_loc.mats||[],ppe:_loc.ppe||[]};'), 'only the lines are taken from the local copy');
ok(!db.includes('_ce={..._loc,id:h.Id}'), 'the whole local copy never replaces the CE');
ok(/Math\.abs\(computeCEGrand\(_ce\)-_tgt\)<=Math\.max\(1,_tgt\*0\.001\)\)\{[\s\S]{0,200}_missing=0;/.test(db), 'a complete SharePoint copy that adds up is not called incomplete');
process.exit(bad ? 1 : 0);
