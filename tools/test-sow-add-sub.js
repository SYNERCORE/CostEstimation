/* A sub-item could not be added between two sub-items on Scope of Work: only main rows had "+a". */
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'SowTab.js'), 'utf8');
let bad = 0;
const ok = (c, m) => { console.log((c ? '  ok  ' : '  FAIL ') + m); if (!c) bad++; };
let items = [{ id: 'm', type: 'main', text: 'main' }, { id: 'a', type: 'sub', text: 'first' }, { id: 'b', type: 'sub', text: 'second' }];
const React = { createElement: (t, p, ...k) => ({ t, p: p || {}, k }) };
const obj = () => ({});
let n = 0;
const SowTab = new Function('React', 'CS', 'alpha', 'INFO', 'MT', 'BDR', 'btn', 'MONO', 'TX', 'INP', 'SURF', 'BG', 'ERR', 'uid', src + ';return SowTab;')(
  React, {}, () => '', '', '', '', obj, {}, '', {}, '', '', '', () => 'new' + (++n));
const tree = SowTab({ clearAllSow() {}, deleteSowTask() {}, setSowItems: f => { items = f(items); }, sowItems: items });
const found = [];
(function walk(e) {
  if (Array.isArray(e)) return e.forEach(walk);
  if (!e || typeof e !== 'object') return;
  if (e.p.title === 'Insert a sub-item below this one') found.push(e);
  walk(e.k);
})(tree);
ok(found.length === 3, 'every row, main or sub, offers "+a"');
found[1].p.onClick();
ok(items.map(i => i.id).join() === 'm,a,new1,b' && items[2].type === 'sub', 'on a sub-item it inserts a sub-item right below it');
process.exit(bad ? 1 : 0);
