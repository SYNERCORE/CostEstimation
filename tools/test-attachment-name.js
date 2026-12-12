/* A single quote in an attachment's file name ended the OData string it sits in, so the upload and the delete both failed. */
const fs = require('fs');
const path = require('path');
const sp = fs.readFileSync(path.join(__dirname, '..', 'src', 'sp.js'), 'utf8').replace(/\r\n/g, '\n');
let bad = 0;
const ok = (c, m) => { console.log((c ? '  ok  ' : '  FAIL ') + m); if (!c) bad++; };
const attName = new Function(sp.match(/const _attName=[^\n]*/)[0] + ';return _attName;')();
ok(attName("Client's TOR.pdf") === "Client''s%20TOR.pdf", 'a quote is doubled, then encoded');
ok(attName('Plan #2 & notes.pdf') === 'Plan%20%232%20%26%20notes.pdf', 'other characters are encoded as before');
ok(sp.includes("add(FileName='${_attName(fileName)}')") && sp.includes("getByFileName('${_attName(fileName)}')"), 'both the upload and the delete use it');
process.exit(bad ? 1 : 0);
