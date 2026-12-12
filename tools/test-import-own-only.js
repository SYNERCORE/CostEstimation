/* The Monitoring xlsx import changed the status, remarks and estimator of any CE named in the file, whoever it belonged to. */
const fs = require('fs');
const path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8').replace(/\r\n/g, '\n');
const imp = read('components/AppImports.js'), app = read('App.js');
let bad = 0;
const ok = (c, m) => { console.log((c ? '  ok  ' : '  FAIL ') + m); if (!c) bad++; };
const fn = imp.slice(imp.indexOf('function makeImportMonitoringXLSX'), imp.indexOf('async function readDoc'));
const skip = fn.indexOf("!mayChange(existingMap[ceNum].id, null, existingMap[ceNum])) { notMine.push(ceNum); continue; }");
ok(skip > 0, 'an existing CE that is not yours is skipped');
ok(skip < fn.indexOf('monByCeNum[ceNum] = {'), 'before anything is recorded for it');
ok(fn.includes('are not yours to change'), 'and the preview and the result say so');
ok(app.includes('showToast, mayChange }));'), 'the import is handed the same rule as everywhere else');
const files = imp.slice(imp.indexOf('function makeImportShicCeFiles'), imp.indexOf('function makeImportMonitoringXLSX'));
ok(files.includes("!mayChange(history[dupIdx].id, null, history[dupIdx])") && app.includes('setCeImportProgress, showToast, mayChange }));'), 'a CE file cannot replace a CE that belongs to someone else');
process.exit(bad ? 1 : 0);
