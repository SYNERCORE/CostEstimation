/* The CE viewer has a Remarks button, so an approver reads the trail without leaving the CE.
   Run: node tools/test-viewer-remarks.js */
'use strict';
const fs = require('fs'), path = require('path');
const app = require('./lib/appsrc').plus(fs.readFileSync(path.join(__dirname, '..', 'src/App.js'), 'utf8')).replace(/\r\n/g, '\n');
let bad = 0;
const ck = (n, c) => { console.log((c ? '  PASS  ' : '  FAIL  ') + n); if (!c) bad++; };
const v = app.slice(app.indexOf('/* ── CE Monitoring -> View ── */'));
ck('the viewer offers Remarks for a saved CE', v.includes("setRemarksPanel({ id: viewCE.id, ceNum: viewCE.ceNum || '' })") && v.includes("typeof viewCE.id === 'number'"));
ck('the trail opens above the viewer', app.includes("zIndex:3100,display:'flex',alignItems:'center',justifyContent:'center'},onClick:()=>setRemarksPanel(null)"));
ck('a CE that is not theirs is read-only in the trail', app.includes('const canAdd = mayChange(remarksPanel.id);') && app.includes('if (!t || !canAdd) return;') && app.includes('canAdd && /*#__PURE__*/React.createElement("textarea"'));
process.exit(bad ? 1 : 0);
