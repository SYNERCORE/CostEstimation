/* An estimator reads every CE, and changes only the ones that were theirs.
   =====================================================================
   Estimators used to be sent only their own and assigned CEs, so a new account saw an empty CE Monitoring. They now read
   everything. The old list was also what stopped them changing anybody else's, so that has to be held by a rule of its own.

   Run: node tools/test-estimators-see-all.js */
'use strict';
const fs = require('fs'), path = require('path');
const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const app = require('./lib/appsrc').plus(rd('src/App.js')).replace(/\r\n/g, '\n');
let bad = 0;
const ck = (n, c) => { console.log((c ? '  PASS  ' : '  FAIL  ') + n); if (!c) bad++; };
const cut = (from, to) => { const a = app.indexOf(from), b = app.indexOf(to, a); if (a < 0 || b < 0) { console.error('anchor missing: ' + from); process.exit(1); } return app.slice(a, b); };

ck('every role reads every CE', app.includes('const canSeeAll = true;') && app.includes('dbGetHistory(currentUser.username, canSeeAll, canSeeAll ? null : mineToSee)'));

const src = cut('const mineToSee = (id, mon) => {', 'const notYours = ');
const mk = (hist, mon, role) => new Function('currentUser', 'history', '_monRef', 'isAdmin', 'isRequestor', 'reqOwns', 'ceeMatches', 'apvMonWaitsOn', src + 'return mayChange;')(
  { name: 'Ana Cruz', username: 'ana' }, hist, { current: mon }, role === 'admin', role === 'requestor', () => 'asked reqOwns',
  (names, v) => names.indexOf(String(v || '').toUpperCase()) >= 0, (m, u) => ((m.apv || {}).waiting || []).includes(u));
const HIST = [{ id: 1, savedBy: 'ana' }, { id: 2, savedBy: 'ben' }, { id: 3, savedBy: 'ben' }, { id: 4, savedBy: 'ben' }, { id: 5, savedBy: 'ben' }, { id: 6, savedBy: 'ben' }, { id: 7, savedBy: '' }];
const MON = { 2: { ceeName: 'Ben Uy' }, 3: { ceeName: 'Ana Cruz' }, 4: { receivedBy: 'Ana Cruz' }, 5: { apv: { waiting: ['ana'] } }, 6: { apv: { submittedBy: 'ana' } }, 8: { ceeName: 'Ben Uy' } };
const may = mk(HIST, MON, 'user');
ck('one they saved is theirs to change', may(1) === true);
ck("someone else's is not", may(2) === false);
ck('one assigned to them is', may(3) === true);
ck('one they received is', may(4) === true);
ck('one waiting for their signature is', may(5) === true);
ck('one they routed is', may(6) === true);
ck('an old CE naming nobody is not', may(7) === false);
ck("a Monitoring row for a CE not loaded yet, assigned to another, is not", may(8) === false);
ck('a CE just saved here, with nothing on file yet, is', may(99) === true);
ck('the record a caller has in hand answers for a CE the list lacks', may(50, null, { id: 50, savedBy: 'ben' }) === false && may(51, null, { id: 51, savedBy: 'ana' }) === true);
ck('the rows being written are the ones judged, not an older copy', may(2, { 2: { ceeName: 'Ana Cruz' } }) === true);
ck('an admin may change any', mk(HIST, MON, 'admin')(2) === true);
ck('a requestor is still judged by the requests they raised', mk(HIST, MON, 'requestor')(2) === 'asked reqOwns');

const has = s => app.includes(s);
ck('every Monitoring write goes through the rule', has('if (!(_o && _o.signatory) && !mayChange(ceId, prev))'));
ck('a signature still reaches the Monitoring row', has('}, undefined, {signatory: true});') && has("updateMon(x.e.id, 'apv', {...old, ...real}, {signatory: true});"));
ck('Save cannot build over a request that is not theirs', has('if (dup && !dup._imported && !isRequestor && !mayChange(dup.id, null, dup) && _fromRequest) {'));
ck('Revise is refused from CE Monitoring and from the editor', app.split('if (src && !mayChange(src.id, null, src)) { showToast(notYours(').length - 1 === 2);
ck('Submit and Withdraw cannot rewrite it', has('if (!mayChange(dup.id, null, dup)) { showToast(notYours(num, dup), true); return false; }'));
ck('nor can a request be reviewed or accepted', has("if (mode === 'review' && !mayChange(e.id, null, e))") && has('if (!mayChange(e.id, null, e)) { showToast(notYours('));
ck('nor files added to it', has('if (!isRequestor && !mayChange(ceId)) {'));
ck('Status, Remarks, Assign and Edit are disabled on it', app.split('disabled: !!e._draft || !mayChange(e.id, null, e),').length - 1 === 4);
ck('Review is offered only to someone who may', has("typeof e.id === 'number' && mayChange(e.id, null, e) && /*#__PURE__*/"));
ck('My Work and the badge still list only this account\'s work', has('&& mayChange(x.e.id, monData, x.e)) : [];') &&
  rd('src/components/MyWorkTab.js').includes("typeof x.e.id === 'number' && mayChange(x.e.id, null, x.e); };") &&
  rd('src/components/MyWorkTab.js').includes("!(apv(x).state === 'pending') && mayChange(x.e.id, null, x.e));"));
ck('both screens are handed the rule', has('MyWorkTab({ mayChange,') && has('MonitoringPanel({ renameCeNum, mayChange,'));
process.exit(bad ? 1 : 0);
