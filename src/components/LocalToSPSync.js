/* One CE, one Monitoring row. Where a CE has two, the table read one copy and
   a save wrote the other, so a status change looked like it reverted. The app
   copes with them now; this folds them back into one and clears them out. */
function MonDupTidy() {
  const [busy, setBusy] = React.useState(false);
  const [dups, setDups] = React.useState(null);
  const [log, setLog] = React.useState([]);
  const add = m => setLog(p => [...p, m]);
  const look = async () => {
    setBusy(true); setLog([]);
    try {
      const g = await dbFindMonDuplicates();
      setDups(g);
      add(g.length ? 'Found ' + g.length + ' CE(s) with more than one row — ' +
        g.reduce((n, x) => n + x.drop.length, 0) + ' extra row(s) to clear.'
        : '✅ Every CE has one row. Nothing to tidy.');
      g.slice(0, 40).forEach(x => add('  • ' + x.title + ': keeping row ' + x.keep + ', clearing ' + x.drop.join(', ')));
      if (g.length > 40) add('  … and ' + (g.length - 40) + ' more.');
    } catch (e) { add('❌ Could not read the Monitoring list: ' + e.message); }
    setBusy(false);
  };
  const tidy = async () => {
    if (!dups || !dups.length) return;
    const extra = dups.reduce((n, x) => n + x.drop.length, 0);
    if (!await uiConfirm('Tidy ' + dups.length + ' CE(s)?' + String.fromCharCode(10,10) +
      'Everything both copies know is written to the row the table reads, then ' +
      extra + ' older row(s) are deleted. Deleting cannot be undone.')) return;
    setBusy(true); add('Tidying…');
    try {
      const res = await dbTidyMonDuplicates(dups, st => add(st.ok
        ? '  ✓ ' + st.title + ': ' + st.dropped + ' row(s) cleared' + (st.status ? ' · status ' + st.status : '')
        : '  ✗ ' + st.title + ': ' + st.reason));
      add(res.failed ? '⚠ ' + res.merged + ' tidied, ' + res.dropped + ' row(s) cleared, ' + res.failed + ' left alone.'
        : '🎉 ' + res.merged + ' CE(s) tidied, ' + res.dropped + ' row(s) cleared. Press ↻ Refresh to reload the table.');
      if (!res.failed) setDups([]);
    } catch (e) { add('❌ ' + e.message); }
    setBusy(false);
  };
  const connected = !!getSiteURL();
  return React.createElement('div', {style:{marginTop:18,paddingTop:14,borderTop:'1px solid '+BDR}},
    React.createElement('div', {style:{fontWeight:700,fontSize:13,marginBottom:4}}, '🧹 Tidy duplicate Monitoring rows'),
    React.createElement('div', {style:{fontSize:11,color:MT,marginBottom:10,lineHeight:1.6}},
      'A CE should have one row in the Monitoring list. Two is how a status change came to look like it reverted: the table read one copy and the save wrote the other. Look first — nothing is deleted until you have seen the list and confirmed it.'),
    React.createElement('div', {style:{display:'flex',gap:8,flexWrap:'wrap'}},
      React.createElement('button', {style:{...btn('def'), opacity: connected ? 1 : 0.5}, disabled: busy || !connected, onClick: look},
        busy ? 'Working…' : '🔍 Look for duplicates'),
      dups && dups.length > 0 && React.createElement('button', {style:btn('danger'), disabled: busy, onClick: tidy},
        '🧹 Tidy ' + dups.length + ' CE(s)')),
    log.length > 0 && React.createElement('div', {
      style:{marginTop:10,maxHeight:220,overflowY:'auto',background:SURF,border:'1px solid '+BDR,borderRadius:6,padding:'8px 10px'}
    }, log.map((l, i) => React.createElement('div', {key:i, style:{
      fontSize:11, fontFamily:"'JetBrains Mono',monospace", marginBottom:2,
      color: (l.startsWith('❌') || l.startsWith('  ✗')) ? ERR : (l.startsWith('⚠')) ? 'var(--status-warning)'
           : (l.startsWith('✅') || l.startsWith('  ✓') || l.startsWith('🎉')) ? OK : MT
    }}, l))));
}
/* A CE number typed wrongly (11239 for 1239) is held in the shared list of claimed numbers, so every New CE carries on from it even after
   the CE itself is corrected. This looks for claims no saved CE or draft uses that sit far above the real numbers, and lets them go. */
function CeNumberClaims() {
  const [busy, setBusy] = React.useState(false);
  const [res, setRes] = React.useState(null);
  const [msg, setMsg] = React.useState('');
  const run = async apply => {
    setBusy(true); setMsg('');
    try {
      const r = await dbStrayCeReservations(apply);
      setRes(r);
      if (apply) setMsg(r.saved ? '✅ Released ' + r.stray.length + ' stray number(s). The next New CE continues from the real numbers.' : '❌ SharePoint did not save the change.');
      else setMsg(r.stray.length ? 'Found ' + r.stray.length + ' stray number(s): ' + r.stray.join(', ') : '✅ No stray numbers. ' + r.total + ' claim(s) on the list, all close to the real ones.');
    } catch (e) { setMsg('❌ ' + e.message); }
    setBusy(false);
  };
  const connected = !!getSiteURL();
  return React.createElement('div', {style:{marginTop:18,paddingTop:14,borderTop:'1px solid '+BDR}},
    React.createElement('div', {style:{fontWeight:700,fontSize:13,marginBottom:4}}, '🔢 Claimed CE numbers'),
    React.createElement('div', {style:{fontSize:11,color:MT,marginBottom:10,lineHeight:1.6}},
      'Every New CE claims its number so two people never get the same one. A mistyped number (11239 for 1239) stays claimed for 14 days even after the CE is fixed, and New CE carries on from it. Look first; releasing only drops claims that no saved CE or draft uses and that sit more than 3 above the highest real number.'),
    React.createElement('div', {style:{display:'flex',gap:8,flexWrap:'wrap'}},
      React.createElement('button', {style:{...btn('def'), opacity: connected ? 1 : 0.5}, disabled: busy || !connected, onClick: () => run(false)}, busy ? 'Working…' : '🔍 Look for stray numbers'),
      res && res.stray.length > 0 && !res.saved && React.createElement('button', {style:btn('danger'), disabled: busy, onClick: () => run(true)}, 'Release ' + res.stray.length + ' stray number(s)')),
    msg && React.createElement('div', {style:{marginTop:10,fontSize:11,fontFamily:"'JetBrains Mono',monospace",color: msg.startsWith('❌') ? ERR : msg.startsWith('✅') ? OK : MT}}, msg));
}
/* A copy of what SharePoint holds, kept outside SharePoint. Back up before anything risky and on a schedule; practise the restore on a test CE. */
function BackupRestore() {
  const [busy, setBusy] = React.useState(false);
  const [log, setLog] = React.useState([]);
  const [last, setLast] = React.useState(undefined);
  const [file, setFile] = React.useState(null);
  const [cmp, setCmp] = React.useState(null);
  const fileRef = React.useRef(null);
  const add = m => setLog(p => [...p, m]);
  const connected = !!getSiteURL();
  React.useEffect(() => { let on = true; dbBackupNoteGet().then(v => { if (on) setLast(v || null); }); return () => { on = false; }; }, []);
  const days = last && last.at ? Math.floor((Date.now() - new Date(last.at).getTime()) / 864e5) : null;
  const backup = async () => {
    setBusy(true); setLog([]); add('Reading SharePoint…');
    try {
      const b = await dbBackupSharePoint(add, (typeof currentUser !== 'undefined' && currentUser && currentUser.username) || '');
      const text = JSON.stringify(b);
      const blob = new Blob([text], { type: 'application/json' });
      const url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = 'shic-backup-' + b.at.slice(0, 10) + '-' + (b.counts.CEs || 0) + 'CEs.json';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      const chk = dbBackupCheck(JSON.parse(text));
      if (!b.complete || !chk.ok) add('⚠ The file was downloaded but is NOT a good backup: ' + chk.problems.join(' '));
      else {
        add('🎉 Backup saved as ' + a.download + ' (' + Math.round(text.length / 1024).toLocaleString() + ' KB, ' + (b.counts.CEs || 0) + ' CEs, ' + ((b.counts.CE_MP || 0) + (b.counts.CE_Resources || 0)).toLocaleString() + ' lines). Move it somewhere that is not this computer.');
        await dbBackupNoteSave(b, b.by); setLast({ at: b.at, by: b.by });
        try { auditLog('backup_made', (b.counts.CEs || 0) + ' CEs', ''); } catch (_e) { logSwallowed('backup:audit', _e); }
      }
    } catch (e) { add('❌ ' + e.message); }
    setBusy(false);
  };
  const look = async f => {
    setBusy(true); setLog([]); setCmp(null); setFile(null);
    try {
      const b = JSON.parse(await f.text());
      const chk = dbBackupCheck(b);
      add(chk.ok ? '✅ The file is whole: ' + Object.keys(chk.counts).map(k => k + ' ' + chk.counts[k]).join(', ') + '.' : '❌ ' + chk.problems.join(' '));
      if (!chk.ok) { setBusy(false); return; }
      add('Made ' + String(b.at).slice(0, 16).replace('T', ' ') + (b.by ? ' by ' + b.by : '') + (b.build ? ' on build ' + b.build : '') + '.');
      const c = await dbBackupCompare(b, add);
      setFile(b); setCmp(c);
      add(c.missing.length ? '⚠ ' + c.missing.length + ' CE(s) in the file are gone from SharePoint: ' + c.missing.slice(0, 12).map(x => x.ceNum).join(', ') + (c.missing.length > 12 ? ' …' : '') : '✅ Every CE in the file is still on SharePoint.');
      if (c.noLines.length) add('⚠ ' + c.noLines.length + ' CE(s) have lost all their lines: ' + c.noLines.slice(0, 12).map(x => x.ceNum).join(', ') + '. Restore the lines from the file by hand or ask TSG.');
      c.differs.slice(0, 15).forEach(x => add('  • ' + x.ceNum + ': file ₱' + x.fileTotal.toLocaleString() + ' / ' + x.fileLines + ' lines, SharePoint ₱' + x.siteTotal.toLocaleString() + ' / ' + x.siteLines + ' lines' + (x.newer ? ' (saved since the backup)' : '')));
      if (c.differs.length > 15) add('  … and ' + (c.differs.length - 15) + ' more that differ.');
      add(c.same + ' CE(s) match; ' + c.onlyOnSite + ' are newer than the file. Nothing was changed.');
    } catch (e) { add('❌ ' + e.message); }
    setBusy(false);
  };
  const restore = async () => {
    if (!file || !cmp || !cmp.missing.length) return;
    const NL = String.fromCharCode(10);
    if (!await uiConfirm('Put back ' + cmp.missing.length + ' CE(s) that SharePoint no longer has?' + NL + NL + 'Only missing CEs are added. No CE that exists is changed. Each one is saved again, so its Saved date becomes now.')) return;
    setBusy(true); add('Restoring…');
    try {
      const r = await dbRestoreMissingCEs(file, add);
      add(r.failed ? '⚠ ' + r.restored + ' restored, ' + r.failed + ' failed (above).' : '🎉 ' + r.restored + ' CE(s) restored. Press ↻ Refresh in CE Monitoring.');
      if (r.restored) { try { auditLog('restore_backup', r.restored + ' CE(s)', ''); } catch (_e) { logSwallowed('backup:audit', _e); } setCmp(null); setFile(null); }
    } catch (e) { add('❌ ' + e.message); }
    setBusy(false);
  };
  return React.createElement('div', { style: { marginTop: 18, paddingTop: 14, borderTop: '1px solid ' + BDR } },
    React.createElement('div', { style: { fontWeight: 700, fontSize: 13, marginBottom: 4 } }, '💾 Backup and restore'),
    React.createElement('div', { style: { fontSize: 11, color: MT, marginBottom: 6, lineHeight: 1.6 } },
      'Downloads a copy of the CEs, their lines, Monitoring, the Masterlist, scope library, settings, drafts and audit log, read from SharePoint itself. The user accounts are left out because they hold password hashes. Keep the file somewhere that is not this computer. Use Check to see what a file would put back; nothing changes until you press Restore.'),
    React.createElement('div', { style: { fontSize: 11, marginBottom: 10, color: last === undefined ? MT : (last && days !== null && days <= 7) ? OK : ERR } },
      last === undefined ? 'Looking up the last backup…' : last ? 'Last backup: ' + String(last.at).slice(0, 10) + (last.by ? ' by ' + last.by : '') + ' (' + days + ' day' + (days === 1 ? '' : 's') + ' ago)' + (days > 7 ? ' — make a new one' : '') : 'No backup has been made yet. Make one now.'),
    React.createElement('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
      React.createElement('button', { style: { ...btn('def'), opacity: connected ? 1 : 0.5 }, disabled: busy || !connected, onClick: backup }, busy ? 'Working…' : '💾 Download a backup now'),
      React.createElement('button', { style: { ...btn('def'), opacity: connected ? 1 : 0.5 }, disabled: busy || !connected, onClick: () => fileRef.current && fileRef.current.click() }, '🔍 Check a backup file'),
      React.createElement('input', { type: 'file', accept: '.json', style: { display: 'none' }, ref: fileRef, onChange: e => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) look(f); } }),
      cmp && cmp.missing.length > 0 && React.createElement('button', { style: btn('danger'), disabled: busy, onClick: restore }, 'Restore ' + cmp.missing.length + ' missing CE(s)')),
    log.length > 0 && React.createElement('div', { style: { marginTop: 10, maxHeight: 240, overflowY: 'auto', background: SURF, border: '1px solid ' + BDR, borderRadius: 6, padding: '8px 10px' } },
      log.map((l, i) => React.createElement('div', { key: i, style: { fontSize: 11, fontFamily: "'JetBrains Mono',monospace", marginBottom: 2, color: (l.startsWith('❌') || l.startsWith('  ✗')) ? ERR : l.startsWith('⚠') ? 'var(--status-warning)' : (l.startsWith('✅') || l.startsWith('  ✓') || l.startsWith('🎉')) ? OK : MT } }, l))));
}
/* CE_MP and CE_Resources only grow. Old, closed CEs can have their line items moved into a file the admin keeps; the CE stays in
   Monitoring and the Dashboard with its total, and comes back by restoring the file. */
function ArchiveOldCEs() {
  const [busy, setBusy] = React.useState(false);
  const [months, setMonths] = React.useState(24);
  const [found, setFound] = React.useState(null);
  const [log, setLog] = React.useState([]);
  const fileRef = React.useRef(null);
  const add = m => setLog(p => [...p, m]);
  const PER_RUN = 100;
  const look = async () => {
    setBusy(true); setLog([]); setFound(null);
    try {
      const f = await dbFindArchivable(months);
      setFound(f);
      const rows = f.reduce((n, x) => n + x.rows, 0);
      add(f.length ? f.length + ' closed CE(s) not saved for ' + months + '+ months, ' + rows.toLocaleString() + ' line item(s). Each run takes the oldest ' + PER_RUN + '.' : '✅ Nothing to archive: no closed CE older than ' + months + ' months still has line items in SharePoint.');
      f.slice(0, 15).forEach(x => add('  • ' + x.ceNum + ' · ' + x.status + ' · saved ' + String(x.savedAt).slice(0, 10) + ' · ' + x.rows + ' line(s)'));
      if (f.length > 15) add('  … and ' + (f.length - 15) + ' more.');
    } catch (e) { add('❌ ' + e.message); }
    setBusy(false);
  };
  const deliver = async bundle => {
    const text = JSON.stringify(bundle);
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = 'ce-archive-' + bundle.at.slice(0, 10) + '-' + bundle.ces.length + 'CEs.json';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    const NL = String.fromCharCode(10);
    return await uiConfirm('The archive file for ' + bundle.ces.length + ' CE(s) has been downloaded (' + a.download + ', ' + Math.round(text.length / 1024).toLocaleString() + ' KB).' + NL + NL +
      'Check that it is saved somewhere safe. Once you continue, their line items are deleted from SharePoint, and this file is the only copy.' + NL + NL + 'Delete them from SharePoint now?', { ok: 'File is saved, delete now', cancel: 'Stop, keep everything' });
  };
  const archive = async () => {
    if (!found || !found.length) return;
    const take = found.slice(0, PER_RUN);
    setBusy(true); add('Archiving ' + take.length + ' CE(s)…');
    try {
      const r = await dbArchiveCEs(take, deliver, add);
      if (r.stopped) add('Nothing was deleted.');
      else add(r.failed ? '⚠ ' + r.archived + ' archived (' + r.rows.toLocaleString() + ' line items), ' + r.failed + ' failed — those are still complete in SharePoint.' : '🎉 ' + r.archived + ' CE(s) archived, ' + r.rows.toLocaleString() + ' line items moved into the file. Keep the file safe.');
      if (r.archived) { try { auditLog('archive_ces', r.archived + ' CE(s), ' + r.rows + ' line items', ''); } catch (_e) { logSwallowed('archive:audit', _e); } }
      if (r.archived) setFound(null);
    } catch (e) { add('❌ ' + e.message); }
    setBusy(false);
  };
  const restore = async file => {
    if (!file) return;
    setBusy(true); setLog([]);
    try {
      const bundle = JSON.parse(await file.text());
      add('Restoring ' + ((bundle.ces || []).length) + ' CE(s) from ' + file.name + '…');
      const r = await dbRestoreArchive(bundle, add);
      add((r.skipped ? '⚠ ' : '🎉 ') + r.restored + ' CE(s) restored (' + r.rows.toLocaleString() + ' line items)' + (r.skipped ? ', ' + r.skipped + ' left alone' : '') + '. Press ↻ Refresh in CE Monitoring.');
      if (r.restored) { try { auditLog('restore_ces', r.restored + ' CE(s), ' + r.rows + ' line items', ''); } catch (_e) { logSwallowed('archive:audit', _e); } }
    } catch (e) { add('❌ ' + e.message); }
    setBusy(false);
  };
  const connected = !!getSiteURL();
  return React.createElement('div', { style: { marginTop: 18, paddingTop: 14, borderTop: '1px solid ' + BDR } },
    React.createElement('div', { style: { fontWeight: 700, fontSize: 13, marginBottom: 4 } }, '🗃 Archive old CEs'),
    React.createElement('div', { style: { fontSize: 11, color: MT, marginBottom: 10, lineHeight: 1.6 } },
      'The manpower and resource lists only grow. Old CEs that are closed (Approved, Submitted, Awarded, No Quote, Cancelled, Superseded) can have their line items moved into a file you keep. They stay in CE Monitoring and the Dashboard with their total, but cannot be opened or printed until the file is restored. Nothing is deleted until the file is downloaded and you confirm.'),
    React.createElement('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
      React.createElement('span', { style: { fontSize: 11, color: MT } }, 'Not saved for'),
      React.createElement('input', { type: 'number', min: 6, max: 120, value: months, onChange: e => setMonths(Math.max(6, Number(e.target.value) || 24)), style: { ...INP, width: 70 } }),
      React.createElement('span', { style: { fontSize: 11, color: MT } }, 'months'),
      React.createElement('button', { style: { ...btn('def'), opacity: connected ? 1 : 0.5 }, disabled: busy || !connected, onClick: look }, busy ? 'Working…' : '🔍 Look'),
      found && found.length > 0 && React.createElement('button', { style: btn('danger'), disabled: busy, onClick: archive }, '🗃 Archive ' + Math.min(found.length, PER_RUN) + ' CE(s)'),
      React.createElement('button', { style: { ...btn('def'), opacity: connected ? 1 : 0.5 }, disabled: busy || !connected, onClick: () => fileRef.current && fileRef.current.click() }, '⬆ Restore from file…'),
      React.createElement('input', { type: 'file', accept: '.json', style: { display: 'none' }, ref: fileRef, onChange: e => { const f = e.target.files[0]; e.target.value = ''; restore(f); } })),
    log.length > 0 && React.createElement('div', { style: { marginTop: 10, maxHeight: 220, overflowY: 'auto', background: SURF, border: '1px solid ' + BDR, borderRadius: 6, padding: '8px 10px' } },
      log.map((l, i) => React.createElement('div', { key: i, style: { fontSize: 11, fontFamily: "'JetBrains Mono',monospace", marginBottom: 2,
        color: (l.startsWith('❌') || l.startsWith('  ✗')) ? ERR : l.startsWith('⚠') ? 'var(--status-warning)' : (l.startsWith('✅') || l.startsWith('  ✓') || l.startsWith('🎉')) ? OK : MT } }, l))));
}
/* How full each SharePoint list is, against the 5,000-item limit. The same check runs once a day for an admin and warns from 4,000. */
function SpListSizes() {
  const [busy, setBusy] = React.useState(false);
  const [rows, setRows] = React.useState(null);
  const [idx, setIdx] = React.useState(null);
  const checkIdx = async () => {
    setBusy(true);
    try { setIdx(await dbSpIndexStatus()); } catch (e) { setIdx([{ key: 'error', col: '', indexed: undefined, error: e.message }]); }
    setBusy(false);
  };
  const look = async () => {
    setBusy(true);
    try { setRows(await dbSpListSizes()); } catch (e) { setRows([{ key: 'error', name: '', count: null, level: 'unknown', error: e.message }]); }
    setBusy(false);
  };
  const colour = l => l === 'over' ? ERR : l === 'near' ? 'var(--status-warning)' : l === 'ok' ? OK : MT;
  const connected = !!getSiteURL();
  return React.createElement('div', {style:{marginTop:18,paddingTop:14,borderTop:'1px solid '+BDR}},
    React.createElement('div', {style:{fontWeight:700,fontSize:13,marginBottom:4}}, '🗄 SharePoint list sizes'),
    React.createElement('div', {style:{fontSize:11,color:MT,marginBottom:10,lineHeight:1.6}},
      'Past 5,000 items SharePoint refuses a filter on any column that is not indexed. The CE lists grow with every CE saved. You are warned once a day from 4,000.'),
    React.createElement('button', {style:{...btn('def'), opacity: connected ? 1 : 0.5}, disabled: busy || !connected, onClick: look}, busy ? 'Counting…' : '🔍 Check list sizes'),
    React.createElement('button', {style:{...btn('def'), marginLeft:8, opacity: connected ? 1 : 0.5}, disabled: busy || !connected, onClick: checkIdx}, busy ? 'Checking…' : '🔎 Check indexes'),
    idx && React.createElement('div', {style:{marginTop:10,background:SURF,border:'1px solid '+BDR,borderRadius:6,padding:'8px 10px'}},
      idx.map(r => React.createElement('div', {key:r.key+r.col, style:{display:'flex',justifyContent:'space-between',gap:12,fontSize:11,fontFamily:"'JetBrains Mono',monospace",marginBottom:2,color: r.indexed === true ? OK : r.indexed === false ? ERR : MT}},
        React.createElement('span', null, r.key + ' · ' + r.col),
        React.createElement('span', null, r.indexed === true ? 'indexed ✓' : r.indexed === false ? 'NOT indexed — press Repair lists & columns in SP Setup' : r.indexed === null ? 'column not found' : 'unavailable' + (r.error ? ' — ' + String(r.error).slice(0, 60) : ''))))),
    rows && React.createElement('div', {style:{marginTop:10,background:SURF,border:'1px solid '+BDR,borderRadius:6,padding:'8px 10px'}},
      rows.map(r => React.createElement('div', {key:r.key, style:{display:'flex',justifyContent:'space-between',gap:12,fontSize:11,fontFamily:"'JetBrains Mono',monospace",marginBottom:2,color:colour(r.level)}},
        React.createElement('span', null, r.key),
        React.createElement('span', null, r.count == null ? ('unavailable' + (r.error ? ' — ' + String(r.error).slice(0, 60) : '')) : r.count.toLocaleString() + ' / 5,000 (' + Math.round(r.count / 50) + '%)')))));
}
function LocalToSPSync() {
  const [busy, setBusy] = React.useState(false);
  const [log, setLog] = React.useState([]);
  const [done, setDone] = React.useState(false);
  const [counts, setCounts] = React.useState(null);
  const addLog = msg => setLog(p => [...p, msg]);

  const handleSync = async () => {
    if (!getSiteURL()) { setLog(['❌ SharePoint not connected. Set Site URL in the SP setup above first.']); return; }
    if (!await uiConfirm('Push all local data (users, CE history, masterlist) to SharePoint?\n\nExisting SP records will be updated — nothing is deleted.')) return;
    setBusy(true); setDone(false); setLog([]); setCounts(null);

    let totalOk = 0, totalFail = 0;

    /* 1. Users — CREATE ONLY, never update.
       This used to PATCH shicRole/shicStatus for any locally cached account,
       which made it a way around every account rule in the app:
         - the local cache is editable from the browser console, so an admin
           could set their own role to owner (or the owner's to user) and press
           this button to write it to SharePoint, bypassing canManageUser
           entirely and undoing the whole point of the owner role;
         - even with nobody acting in bad faith, a stale cached copy silently
           reverted roles and statuses — someone demoted or disabled in
           SharePoint would be restored by whichever browser still held the old
           record.
       Accounts that already exist in SharePoint are now left exactly as they
       are. That keeps the genuine first-run use (an empty Users list, every
       account a fresh insert) and removes the write that could rewrite an
       existing role. */
    try {
      addLog('Syncing users…');
      const localUsers = (LS.get('users') || []).filter(u => u && u.username);
      let uOk = 0, uFail = 0, uSkip = 0;
      for (const u of localUsers) {
        try {
          const ex = await spGet(spList('Users'), `Title eq '${(u.username||'').replace(/'/g,"''")}'`, 'Id,shicRole');
          if (ex.length) {
            uSkip++;
            addLog(`  — ${u.username}: already in SharePoint, left unchanged`);
            continue;
          }
          /* Ownership is claimed or transferred in the app, never pushed from a
             cache. Clamp anything claiming to be an owner down to admin. */
          const role = String(u.role || 'user').toLowerCase() === 'owner' ? 'admin' : (u.role || 'user');
          if (role !== (u.role || 'user')) addLog(`  ⚠ ${u.username}: pushed as admin — the owner role is set in the app, not here`);
          await spWithRetry(() => spPost(spList('Users'), {
            Title: u.username,
            shicName: u.name || '', shicHash: u.hash || '',
            shicRole: role, shicStatus: u.status || 'pending', shicEmail: u.email || ''
          }));
          uOk++;
        } catch (e2) { uFail++; addLog(`  ✗ ${u.username}: ${e2.message.slice(0,80)}`); }
      }
      addLog(`✅ Users: ${uOk} created${uSkip ? ', ' + uSkip + ' already existed' : ''}${uFail ? ', ' + uFail + ' failed' : ''}`);
      if (uSkip) addLog(`   Existing accounts are never overwritten from here — change roles in the Users tab.`);
      totalOk += uOk; totalFail += uFail;
    } catch (e) { addLog('❌ Users error: ' + e.message); }

    // 2. Masterlist
    try {
      addLog('Syncing masterlist…');
      const ml = LS.get('masterlist');
      if (ml) {
        const r = await dbSaveML(ml);
        /* Same rule as the CEs below: a masterlist that only reached this
           browser has not been synced, whatever the tick says. */
        if (r && r.sp === false) { addLog('✗ Masterlist: SharePoint refused it — ' + String(r.reason || 'unknown').slice(0, 90)); totalFail++; }
        else { addLog('✅ Masterlist synced'); totalOk++; }
      }
      else addLog('— Masterlist: nothing local to sync');
    } catch (e) { addLog('❌ Masterlist error: ' + e.message); totalFail++; }

    // 3. CE History — throttled to avoid SP rate limits
    try {
      addLog('Syncing CE history…');
      const hist = LS.get('history') || [];
      if (!hist.length) { addLog('— CE History: nothing local to sync'); }
      let ceOk = 0, ceFail = 0;
      for (let i = 0; i < hist.length; i++) {
        const e = hist[i];
        const ceNum = e.info?.ceNum || e.ceNum || '(no CE#)';
        /* The CE archive moved to IndexedDB and the migration removes the
           shic:ce_cache:* keys it copied, so reading localStorage alone found
           almost nothing here and reported every CE as a failure. Ask the
           archive first; ce_cache is now only the pre-migration fallback. */
        let full = e;
        if (ceNum !== '(no CE#)') {
          try { full = (await ceGet(ceNum)) || LS.get('ce_cache:' + ceNum) || e; }
          catch (_e) { full = LS.get('ce_cache:' + ceNum) || e; }
        }
        // Skip if history summary only (no detail tabs) — would overwrite SP with empty rows
        const hasDetail = Array.isArray(full.mp) || Array.isArray(full.tools);
        if (!hasDetail) {
          addLog(`  ⚠ ${ceNum}: no line items stored locally — skipped (open and re-save this CE to sync it)`);
          ceFail++;
          continue;
        }
        try {
          const res = await dbSaveHistory({
            ...full,
            savedBy: full.savedBy || 'admin',
            savedAt: full.savedAt || new Date().toISOString()
          /* Never over a newer save: this pushes every CE the browser remembers, and an old one used to replace a colleague's work. */
          }, {baseAt: full.savedAt || e.savedAt});
          if (res && res.conflict) {
            addLog(`  — ${ceNum}: SharePoint has a newer save by ${res.conflict.by}, left as it is`);
            continue;
          }
          /* This is the button that repairs CEs whose rows never reached
             SharePoint, so it above all must not report a browser-only save as
             a sync. dbSaveHistory swallows the SharePoint failure by design and
             returns normally; without this the repair tool would tick every CE
             green while changing nothing. */
          if (res && res.sp === false) {
            ceFail++;
            addLog(`  ✗ ${ceNum}: SharePoint refused it — ${String(res.reason || 'unknown').slice(0,90)}`);
            /* Throttling is not a per-CE failure, it is the site saying stop.
               Grinding through the remaining CEs guarantees every one of them
               fails AND keeps the throttle alive -- 896 CEs of that is how a
               site ends up throttled for the rest of the morning. Wait it out
               in place, once, and carry on where we left off. */
            if (/throttl/i.test(String(res.reason || ''))) {
              const wait = (typeof spThrottleLeft === 'function' ? spThrottleLeft() : 0) || 30;
              addLog(`  ⏸ SharePoint is throttling — pausing ${wait}s, then continuing from ${ceNum}`);
              await new Promise(r => setTimeout(r, (wait + 2) * 1000));
              i--;          /* retry this CE rather than skipping it */
              ceFail--;
              continue;
            }
            if (i < hist.length - 1) await new Promise(r => setTimeout(r, 300));
            continue;
          }
          ceOk++;
          addLog(`  ✓ ${ceNum} (${i+1}/${hist.length})`);
        } catch (err) {
          if (err && err.throttled) {
            const wait = (typeof spThrottleLeft === 'function' ? spThrottleLeft() : 0) || 30;
            addLog(`  ⏸ SharePoint is throttling — pausing ${wait}s, then continuing from ${ceNum}`);
            await new Promise(r => setTimeout(r, (wait + 2) * 1000));
            i--;
            continue;
          }
          ceFail++;
          addLog(`  ✗ ${ceNum}: ${err.message.slice(0,80)}`);
        }
        // Throttle: 300 ms between CEs to avoid SP 429 rate limiting
        if (i < hist.length - 1) await new Promise(r => setTimeout(r, 300));
      }
      addLog(`✅ CE History: ${ceOk} synced, ${ceFail} skipped/failed`);
      totalOk += ceOk; totalFail += ceFail;
    } catch (e) { addLog('❌ CE History error: ' + e.message); }

    setCounts({ok: totalOk, fail: totalFail});
    setDone(true);
    setBusy(false);
    if (totalFail === 0) {
      addLog('🎉 Sync complete! Tell other users to refresh the app.');
    } else {
      addLog(`⚠ Sync done with ${totalFail} issue(s). Items marked ✗ or ⚠ were not pushed — check log above.`);
    }
  };

  const connected = !!getSiteURL();
  return React.createElement('div', null,
    React.createElement('div', {style:{fontWeight:700,fontSize:13,marginBottom:4,color:OK}}, '☁ Push Local Data to SharePoint'),
    React.createElement('div', {style:{fontSize:11,color:MT,marginBottom:10,lineHeight:1.6}},
      'After connecting SharePoint for the first time, use this to upload the CEs, accounts and masterlist stored in THIS browser so other computers can see them. Each person runs it from their own browser for their own data. Accounts that already exist in SharePoint are left untouched — roles and access are changed in the Users tab, never from a local copy.'
    ),
    !connected && React.createElement('div', {style:{fontSize:11,color:ERR,marginBottom:8}},
      '⚠ SharePoint not connected. Complete the SP setup above first.'
    ),
    React.createElement('button', {
      style: {...btn('ok'), opacity: connected ? 1 : 0.5},
      disabled: busy || !connected,
      onClick: handleSync
    }, busy ? 'Syncing… (do not close this tab)' : '↑ Push All Local Data to SharePoint'),
    log.length > 0 && React.createElement('div', {
      style: {marginTop:10, maxHeight:260, overflowY:'auto', background:SURF, border:'1px solid '+BDR, borderRadius:6, padding:'8px 10px'}
    }, log.map((l, i) => React.createElement('div', {
      key: i,
      style: {
        fontSize:11, fontFamily:"'JetBrains Mono',monospace", marginBottom:2,
        color: (l.startsWith('❌')||l.startsWith('  ✗')) ? ERR
             : (l.startsWith('⚠')||l.startsWith('  ⚠')) ? 'var(--status-warning)'
             : (l.startsWith('✅')||l.startsWith('  ✓')||l.startsWith('🎉')) ? OK
             : MT
      }
    }, l))),
    done && counts && React.createElement('div', {
      style:{marginTop:8,fontSize:12,fontWeight:700,color: counts.fail === 0 ? OK : 'var(--status-warning)',
             padding:'8px 12px',background:SURF,borderRadius:6,border:'1px solid '+BDR}
    }, counts.fail === 0
      ? `✅ All ${counts.ok} item(s) pushed successfully. Other users can now refresh and log in.`
      : `⚠ ${counts.ok} pushed, ${counts.fail} had issues. Items marked ✗/⚠ above were NOT synced.`
    ),
    React.createElement(MonDupTidy, null),
    React.createElement(CeNumberClaims, null),
    React.createElement(BackupRestore, null),
    React.createElement(ArchiveOldCEs, null),
    React.createElement(SpListSizes, null)
  );
}
