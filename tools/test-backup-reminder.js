/* An admin is reminded once a day when the last backup is over a week old or there never was one. */
const fs = require('fs');
const path = require('path');
const db = fs.readFileSync(path.join(__dirname, '..', 'src', 'db.js'), 'utf8').replace(/\r\n/g, '\n');
const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'App.js'), 'utf8');
const ui = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'LocalToSPSync.js'), 'utf8');
let bad = 0;
const ok = (c, m) => { console.log((c ? '  ok  ' : '  FAIL ') + m); if (!c) bad++; };
const src = db.slice(db.indexOf('function backupAgeDays('), db.indexOf('async function dbSaveShiftRates'));
(async () => {
  const run = async (note, store) => {
    const toasts = [];
    const f = new Function('LS', 'dbBackupNoteGet', 'window', 'setTimeout', src + ';return {backupAgeDays,dbWarnBackupDue,BACKUP_NAG_DAYS};');
    const lib = f({ get: k => store[k], set: (k, v) => { store[k] = v; } }, async () => note, { _shicToast: (m, e) => toasts.push([m, e]) }, fn => fn());
    return { lib, toasts, res: await lib.dbWarnBackupDue() };
  };
  const ago = d => ({ at: new Date(Date.now() - d * 864e5).toISOString() });
  let r = await run(null, {});
  ok(/No backup .* has been made yet/.test(r.res) && r.toasts.length === 1 && r.toasts[0][1] === true, 'never backed up: an error-style reminder');
  r = await run(ago(3), {});
  ok(r.res === null && r.toasts.length === 0, 'a backup 3 days old: no reminder');
  r = await run(ago(7), {});
  ok(r.res === null, 'exactly 7 days is still fine');
  r = await run(ago(9), {});
  ok(/9 days ago/.test(r.res) && r.toasts.length === 1, '9 days old: the reminder says how long');
  const store = {};
  await run(null, store);
  r = await run(null, store);
  ok(r.res === null && r.toasts.length === 0, 'asked again the same day: silent');
  ok(r.lib.backupAgeDays(null) === null && r.lib.backupAgeDays({ at: 'junk' }) === null, 'no note, or a bad date, reads as never');
  ok(/dbWarnBackupDue\(\)/.test(app) && /if \(isAdmin && \(USE_SP \|\| getSiteURL\(\)\)\) dbWarnBackupDue/.test(app), 'only an admin on a connected site is reminded');
  ok(/backupAgeDays\(last\)/.test(ui) && /BACKUP_NAG_DAYS/.test(ui), 'the card and the reminder use the same limit');
  process.exit(bad ? 1 : 0);
})().catch(e => { console.log('  FAIL ' + e.message); process.exit(1); });
