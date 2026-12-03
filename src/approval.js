/* Approval routing for a CE.

   Each signatory line can be linked to a user account (approver.user) and
   given a step (approver.step). Lines on the same step can sign at the same
   time; the next step opens once every line on the current one has signed --
   one after another, all at once, or any mix, the way Box routes a review.
   A line with no user linked takes no part in the routing and can still be
   signed by hand, as before.

   The approval record rides on the CE's info object (info.approval), which is
   saved, loaded, drafted and cached whole, so it needs no columns of its own:

     { state: 'pending' | 'approved' | 'returned',
       submittedAt, submittedBy, figSig,
       lines: { <approver id>: { at, by, byName } },
       log:   [{ at, by, byName, action, comment }] }

   figSig fingerprints the figures that were submitted. If they change, every
   signature is cleared and the CE goes back to the first step: a signature
   always belongs to the figures it approved. */

function apvFigSig(ce) {
  if (!ce) return '';
  const p = computeCEParts(ce);
  const c = v => Math.round(N(v) * 100);
  const info = ce.info || {};
  return [c(p.total), c(p.mob), c(p.demob), c(p.mpT), c(p.toolsT), c(p.matsT), c(p.ppeT), c(p.miscT),
    N(ce.margin), N(info.qty) || 1, JSON.stringify(Array.isArray(info.perJob) ? info.perJob.slice().sort() : [])].join('|');
}

/* The figures an approver is shown, written into the approval at the moment of submitting: the fingerprint above says THAT they changed,
   these say WHAT they were. Whole centavos, so two machines that round differently still agree. */
function apvFigures(ce) {
  if (!ce) return null;
  const p = computeCEParts(ce), c = v => Math.round(N(v) * 100) / 100;
  return { total: c(p.total), mob: c(p.mob), demob: c(p.demob), mpT: c(p.mpT), toolsT: c(p.toolsT), matsT: c(p.matsT), ppeT: c(p.ppeT), miscT: c(p.miscT) };
}
/* Two totals are the same figure when they differ by less than a peso: a rounding step, never a line. */
function apvSameTotal(a, b) { return Math.abs(N(a) - N(b)) < 1; }
/* What the viewer says about a CE it has just opened. `stale` is a CE under approval that no longer adds up to what was submitted -- the
   only case that stops Approve & Sign. `drift` is a saved total that disagrees with the lines; worth saying, not worth blocking. */
function apvViewFigures(ce) {
  if (!ce) return null;
  const now = Math.round(N(computeCEGrand(ce)) * 100) / 100, stored = N(ce.grand);
  const a = (ce.info || {}).approval || {};
  const live = a.state === 'pending' || a.state === 'approved';
  const submitted = live && a.figures ? N(a.figures.total) : null;
  const stale = !!(live && ((a.figSig && apvFigSig(ce) !== a.figSig) || (submitted != null && !apvSameTotal(submitted, now))));
  const drift = !stale && stored > 0 && !apvSameTotal(stored, now);
  return { now, stored, submitted, stale, drift };
}

/* The lines that take part in the routing, in signing order. */
function apvRoute(approvers) {
  return (Array.isArray(approvers) ? approvers : []).map((a, i) => ({
    id: a && a.id, user: String((a && a.user) || ''), role: (a && a.role) || '', title: (a && a.title) || '', name: (a && a.name) || '',
    step: Math.max(1, parseInt(a && a.step, 10) || (i + 1))
  })).filter(l => l.id && l.user);
}

/* Link each signatory to the user account that carries their name.

   The presets (and the built-in defaults) hold a role, a name and a title, never an account, so every new CE started with every line on
   "Sign by hand" and the estimator had to find each person in a small dropdown, CE after CE -- or submit with nobody routed. A line with
   a name and no account is linked when exactly one active account has that name (case, titles such as Mr./Engr. and spacing ignored).
   Left alone: the Prepared By line (the estimator signs that one by hand), a line already linked, a line someone deliberately put
   back on "Sign by hand" (byHand), and a name that matches no account or more than one. */
function apvAutoLink(approvers, users) {
  const norm = t => String(t || '').toLowerCase().replace(/\b(mr|mrs|ms|miss|engr|eng|dr|atty|sir)\b\.?/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
  const us = (Array.isArray(users) ? users : []).filter(u => u && u.username && norm(u.name));
  const linked = [];
  const out = (Array.isArray(approvers) ? approvers : []).map(a => {
    if (!a || a.user || a.byHand || /prepared/i.test(a.role || '') || !norm(a.name)) return a;
    const hit = us.filter(u => norm(u.name) === norm(a.name));
    if (hit.length !== 1) return a;
    linked.push({ name: a.name, user: hit[0].username });
    return { ...a, user: hit[0].username, id: a.id || ('a' + Math.random().toString(36).slice(2, 10)) };
  });
  return { approvers: linked.length ? out : approvers, linked };
}

/* What submitting will do, in words, for the confirmation shown before a CE is routed.

   Nobody is told anything until the CE is routed, and only the signatories linked to a user account are part of the routing: a line left
   on "Sign by hand" is never notified and nothing waits for it. Of those linked, only the open step is notified at once; each later
   step is notified when the step before it has signed. A linked user with no email on their account cannot be sent the Teams message at all.
   kept = signatures that still stand (a CE submitted again after a Return), skipped = lines an admin skipped, users = the user accounts. */
function apvRoutingNotice(approvers, kept, skipped, users) {
  const list = Array.isArray(approvers) ? approvers : [];
  const k = kept || {}, sk = skipped || {}, us = Array.isArray(users) ? users : [];
  const nameOf = l => { const u = us.find(x => x.username === l.user); return (u && u.name) || l.name || l.user; };
  const lines = apvRoute(list).filter(l => !k[l.id] && !sk[l.id]);
  const first = lines.length ? Math.min.apply(null, lines.map(l => l.step)) : null;
  const lab = l => nameOf(l) + (l.title || l.role ? ' (' + (l.title || l.role) + ')' : '');
  const now = lines.filter(l => l.step === first).map(lab);
  /* Steps are numbered by where the card sits, so with the Prepared By card unlinked they read 2, 3, 5. Said in order instead: 2nd, 3rd... */
  const order = Array.from(new Set(lines.map(l => l.step))).sort((a, b) => a - b);
  const later = lines.filter(l => l.step !== first).sort((a, b) => a.step - b.step).map(l => 'Step ' + (order.indexOf(l.step) + 1) + ': ' + lab(l));
  const byHand = list.filter(a => a && !a.user && (a.name || a.title || a.role) && !(/prepared/i.test(a.role || '') && !String(a.name || '').trim())).map(a => (a.name || '(no name)') + (a.title || a.role ? ' (' + (a.title || a.role) + ')' : ''));
  const noEmail = lines.filter(l => { const u = us.find(x => x.username === l.user); return !(u && String(u.email || '').trim()); }).map(nameOf);
  return { routed: lines.length, now, later, byHand, noEmail };
}

/* Where the routing stands: who has signed, which step is open, who it waits on. */
function apvStatus(approvers, apv) {
  const lines = apvRoute(approvers);
  const signed = (apv && apv.lines) || {};
  /* A signatory who is away and holding everyone up can be skipped by an
     admin. The line is not signed -- it never will be -- but it no longer
     waits on anybody, so the routing moves on. */
  const skipped = (apv && apv.skipped) || {};
  const open = lines.filter(l => !signed[l.id] && !skipped[l.id]);
  const step = open.length ? Math.min.apply(null, open.map(l => l.step)) : null;
  const waiting = open.filter(l => l.step === step);
  const signedN = lines.filter(l => signed[l.id]).length;
  return { lines, signedN, skippedN: lines.filter(l => skipped[l.id]).length, total: lines.length,
    step, waiting, done: lines.length > 0 && !open.length };
}

/* The line this user may sign now, or null. */
function apvCanSign(approvers, apv, username) {
  if (!apv || apv.state !== 'pending' || !username) return null;
  return apvStatus(approvers, apv).waiting.find(l => l.user === username) || null;
}

/* The summary kept on the CE Monitoring row, so the list can show where
   each CE stands and whose signature it waits on without opening it. */
function apvMirror(approvers, apv) {
  const s = apvStatus(approvers, apv);
  const st = (apv && apv.state) || 'none';
  /* Who has already signed, by username. The waiting list alone was not
     enough: a mirror left behind by a failed or older write still named a
     signatory who had signed, so the CE stayed in their For my approval. */
  /* Only those with nothing left to sign. One person can hold two lines on a
     CE -- Reviewed and Approved by the same manager -- and having signed the
     first, they were listed as done: the CE left their "Awaiting my
     signature" while it was still waiting on them, with no way to reach it
     from the list. */
  const _signed = (apv && apv.lines) || {};
  const _owes = new Set(s.lines.filter(l => !_signed[l.id] && !((apv && apv.skipped) || {})[l.id]).map(l => l.user));
  const signedBy = Object.values(_signed).map(l => (l && l.by) || '').filter(u => u && !_owes.has(u));
  /* Who the CE belongs to, and -- once it has stopped moving -- what happened
     to it. A returned or a fully approved CE waits on nobody, so `waiting` is
     empty and a notifier reading only that has no one to tell. The estimator
     who submitted it is the one who has to act, or who wants to know.

     The note is the substance of the message. On a return it is the reason:
     "your CE came back" without one is a wasted notification. On an approval
     it is who put the last signature on it, which is what the estimator would
     otherwise have to open the CE to find out.

     Neither belongs in apvMirrorKey -- the key must change when the routing
     moves and at no other time, and an edited comment is not the routing. */
  const _act = (st === 'returned' || st === 'approved')
    ? ((apv && apv.log) || []).filter(l => l && l.action === st).slice(-1)[0] : null;
  return { state: st, waiting: st === 'pending' ? s.waiting.map(l => l.user) : [], signedBy: signedBy,
    by: (apv && apv.submittedBy) || '',
    note: _act ? ((_act.byName || _act.by || '') + (_act.comment ? ': ' + _act.comment : '')) : '',
    signed: s.signedN, total: s.total, at: new Date().toISOString() };
}
/* The mirror, as plain columns a Power Automate flow can read without parsing
   JSON and without a trigger that fires on every ordinary edit.

   apvMirror already holds everything a notification needs -- it is written to
   the Monitoring row whenever the routing moves -- but it lives inside the
   shicMonData JSON blob. A flow reading that would have to parse it on every
   save and then work out, unaided, whether anything had actually changed.

   apvMirrorKey is what changes only when there is something new to say: the
   state, and who it now waits on. A flow compares it with the value it last
   notified about (shicApvNotified, which the flow writes and this app never
   touches) and sends only on a difference. That is what stops an estimator
   fixing a typo from paging four approvers again.

   Sorted, so the same two people in a different order is the same key. */
function apvMirrorKey(m) {
  if (!m) return '';
  const w = (m.waiting || []).slice().sort();
  return String(m.state || 'none') + '|' + (m.signed || 0) + '/' + (m.total || 0) + '|' + w.join(',');
}

/* Whether the CE on this Monitoring row is waiting on this person's signature.
   One answer for My Work, the Monitoring filter and the row badge alike. */
function apvMonWaitsOn(m, username) {
  const a = (m && m.apv) || null;
  if (!a || a.state !== 'pending' || !username) return false;
  if ((a.signedBy || []).includes(username)) return false;
  return (a.waiting || []).includes(username);
}

/* Burn who signed and when into the signature image itself: a faint diagonal
   name across the strokes and a line of text beneath them. A copy of the
   image lifted onto another document still says whose it is and when. */
function apvStamp(dataUrl, who, when, ceNum, title) {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      try {
        const W = 420, H = title ? 198 : 180, c = document.createElement('canvas');
        c.width = W; c.height = H;
        const x = c.getContext('2d');
        x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
        x.drawImage(img, 0, 0, W, 140);
        x.save(); x.translate(W / 2, 72); x.rotate(-0.2);
        x.fillStyle = 'rgba(30,123,52,0.16)'; x.font = 'bold 24px Arial'; x.textAlign = 'center';
        x.fillText('E-SIGNED · ' + who, 0, 8); x.restore();
        x.fillStyle = '#1E7B34'; x.font = 'bold 12px Arial'; x.textAlign = 'left';
        x.fillText('E-signed by ' + who, 6, 156);
        let y = 172;
        if (title) { x.font = 'italic 11px Arial'; x.fillText(title, 6, y); y += 16; }
        x.font = '11px Arial';
        x.fillText(when + (ceNum ? '  ·  ' + ceNum : ''), 6, y);
        resolve(c.toDataURL('image/png'));
      } catch (e) { resolve(dataUrl); }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

function apvWhen(iso) {
  try { return new Date(iso).toLocaleString('en-PH', { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' }); }
  catch (e) { return String(iso || ''); }
}

/* The signatures with every routed line's removed. Hand-signed lines keep
   theirs: they were never part of the routing. */
function apvStripSigs(approvers, sigs) {
  const ids = new Set(apvRoute(approvers).map(l => String(l.id)));
  const out = {};
  Object.keys(sigs || {}).forEach(k => { if (!ids.has(String(k))) out[k] = sigs[k]; });
  return out;
}

/* The signatures a CE may show. While a routing is live, a routed line's
   signature stands only for as long as that line is signed in the current
   approval: a revision, or a fresh submission, starts with none signed, and
   the stamped image left over from the round before used to draw on anyway,
   so a signatory saw their own signature on a CE that was still waiting for
   it. Lines outside the routing, signed by hand, are untouched. */
function apvVisibleSigs(approvers, apv, sigs) {
  const st = (apv && apv.state) || 'none';
  if (st !== 'pending' && st !== 'approved') return {...(sigs || {})};
  const signed = (apv && apv.lines) || {};
  const routed = new Set(apvRoute(approvers).map(l => String(l.id)));
  const out = {};
  Object.keys(sigs || {}).forEach(k => { if (!routed.has(String(k)) || signed[k]) out[k] = sigs[k]; });
  return out;
}

/* Everything a signatory is putting their name to, not only the totals: the
   header, scope, notes and every priced line. Built from normalised fields
   and sorted, so the same CE gives the same answer whether it came from the
   editor or back from SharePoint. */
function apvContentSig(ce) {
  if (!ce) return '';
  const s = v => String(v == null ? '' : v).trim(), n = v => String(Math.round(N(v) * 100) / 100);
  const rows = (a, f) => (Array.isArray(a) ? a : []).filter(r => r && (r.desc || r.role)).map(f).sort().join(';');
  const inf = ce.info || {};
  const txt = [apvFigSig(ce),
    ['client', 'description', 'location', 'attention', 'endUser', 'projType', 'material', 'dept', 'qty', 'days'].map(k => s(inf[k])).join('|'),
    s(ce.scope),
    (Array.isArray(ce.notes) ? ce.notes : []).map(x => s(x && typeof x === 'object' ? x.text : x)).join('|'),
    rows(ce.mp, r => [s(r.role), n(r.rate), s(r.shift), n(r.days), n(r.pax), n(r.otHours)].join(',')),
    rows(ce.tools, r => [s(r.desc), n(r.qty), s(r.uom), n(r.cost), n(r.days)].join(',')),
    rows(ce.mats, r => [s(r.desc), n(r.qty), s(r.uom), n(r.cost)].join(',')),
    rows(ce.ppe, r => [s(r.desc), n(r.qty), s(r.uom), n(r.cost)].join(','))].join('#');
  let h = 5381;
  for (let i = 0; i < txt.length; i++) h = ((h * 33) ^ txt.charCodeAt(i)) >>> 0;
  return h.toString(36) + '.' + txt.length;
}

/* Two approvers signing at the same moment each wrote back the whole CE, so
   the one that landed second carried the trail from before the first. The
   two trails are folded into one, in order, with nothing counted twice. */
function apvMergeLog(a, b) {
  const out = [], seen = new Set();
  [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])].forEach(l => {
    if (!l) return;
    const k = [l.at, l.by, l.action, l.role || '', l.comment || ''].join('|');
    if (seen.has(k)) return;
    seen.add(k); out.push(l);
  });
  return out.sort((x, y) => String(x.at || '').localeCompare(String(y.at || '')));
}

/* What a Return keeps. A CE sent back for a wording change used to lose every
   signature on it, so three people signed again for a change none of them had
   asked about. The signatures stand while the CE they were put to stands: the
   estimator's next save clears them if -- and only if -- the figures or the
   wording actually change, which is the same rule as everywhere else.

   Returning is still a full stop: the approval leaves 'pending', so nobody is
   waiting on anything until it is submitted again. */
function apvKeepOnReturn(approvers, apv, sigs) {
  const lines = {}, route = apvRoute(approvers);
  const signed = (apv && apv.lines) || {};
  route.forEach(l => { if (signed[l.id] && (sigs || {})[l.id]) lines[l.id] = signed[l.id]; });
  return lines;
}
/* Submitting again after a Return. The signatures already collected count
   only while the CE is the one they were put to; anything else starts over. */
function apvResume(ce, prev) {
  const a = prev || {};
  if (a.state !== 'returned' || !Object.keys(a.lines || {}).length) return {};
  if (!a.contentSig || apvContentSig(ce) !== a.contentSig) return {};
  if (!a.figSig || apvFigSig(ce) !== a.figSig) return {};
  return {...(a.lines || {})};
}
/* The printed header of a CE, as lines, for the "check these details" step before routing. The days read exactly as they print, so a
   missing note (do the days include mob/demob? pick-up and delivery?) is visible. o: {ceTypeLabel, rceNo, qtyUom}. */
function apvDetailsText(info, o) {
  const i = info || {}, x = o || {}, v = s => String(s == null ? '' : s).trim() || '\u2014';
  return [
    ['CE No.', v(i.ceNum)], ['RCE No.', v(x.rceNo)], ['CE type', v(x.ceTypeLabel)], ['Project type', v(i.projType)],
    ['Client', v(i.client)], ['Description', v(i.description)], ['Material', v(i.material)], ['Location', v(i.location)],
    ['Attention', v(i.attention)], ['End user', v(i.endUser)], ['Quantity', v((i.qty || 1) + ' ' + (x.qtyUom || ''))],
    ['No. of days', i.days ? daysPrinted(i) : '\u2014']
  ].map(r => r[0] + ': ' + r[1]);
}
