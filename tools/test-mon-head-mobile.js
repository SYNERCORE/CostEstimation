/* CE Monitoring's header (search, filters, buttons) stays pinned on a desktop but must scroll away on a phone, where it wrapped to most of the screen and hid the list. */
const fs = require('fs');
const path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let bad = 0;
const ok = (c, m) => { console.log((c ? '  ok  ' : '  FAIL ') + m); if (!c) bad++; };
ok(/className: 'mon-head',[\s\S]{0,300}position: 'sticky'/.test(read('src/components/MonitoringPanel.js')), 'the pinned header card carries the mon-head class');
ok(read('index.html').includes('@media(max-width:900px),(max-height:600px){.mon-head{position:static!important}}'), 'small or short screens unpin it');
process.exit(bad ? 1 : 0);
