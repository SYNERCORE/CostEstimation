/* The My Work tab: everything waiting on the signed-in user, in one place.

   Moved out of App.js unchanged. Invoked as MyWorkTab({...}) from the render of App, never as an element: it holds no state or hooks,
   and everything it reads comes in through ctx. */
function MyWorkTab(ctx) {
  const estName = ctx.estName || (x => x);
  const {
    currentUser,
    getStatusColor,
    handleLoad,
    isRequestor,
    mayChange,
    meNames,
    monOf,
    monRows,
    mwOpen,
    mwQ,
    mwReqQ,
    myTodo,
    openRequest,
    openReview,
    reqDeadline,
    resumeDraft,
    setMwOpen,
    setMwQ,
    setMwReqQ,
    setRceReview,
    setTab,
    setViewCE,
    sharedDrafts,
    showToast,
    updateMon
  } = ctx;

  const me = currentUser.username, names = meNames();
  const heads = groupCERevisions(monRows, h => (h.info && h.info.ceNum) || h.ceNum || '').map(g => g.head);
  const rows = heads.map(e => ({e, m: monOf(e)}));
  const isMine = x => ceeMatches(names, x.m.ceeName || x.m.preparedBy || x.e.savedBy || '') || x.e.savedBy === me;
  const mine = rows.filter(x => !x.e._draft && isMine(x));
  const apv = x => x.m.apv || {};
  const toSign = myTodo.sign, returned = myTodo.returned;
  const inApproval = mine.filter(x => apv(x).state === 'pending');
  /* A logged request nobody has accepted cannot be loaded (it has no CE number yet); the team reviews it here. */
  const _unaccepted = x => { const i = ((x.e && x.e.data) || x.e || {}).info || x.e.info || {}; return !isRequestor && i.request && !i.acceptedCeNum && String(i.ceNum || '') === String(i.requestNum || '') && typeof x.e.id === 'number' && mayChange(x.e.id, null, x.e); };
  /* Every logged request still waiting for the team, whoever it is assigned to: Review is how it gets accepted. */
  const awaitingReq = rows.filter(x => !x.e._draft && typeof x.e.id === 'number' && _unaccepted(x));
  /* Overdue requests: waiting on the Cost Estimation team and past their submission deadline. The team sees every one; a requestor sees their own. */
  const _todayMw = new Date(); _todayMw.setHours(0, 0, 0, 0);
  const _reqLate = x => { const i = x.e.info || {}, r = i.rce || {};
    if (!i.request || i.acceptedCeNum || i.reviewStatus === 'returned' || i.reviewStatus === 'declined' || x.e._draft || typeof x.e.id !== 'number') return false;
    const dl = x.m.deadline || r.deadline || reqDeadline('', r.inquiryDate, x.m.dateRecv || i.date), d = dl ? new Date(dl + 'T00:00:00') : null;
    return !!d && !isNaN(d) && d < _todayMw; };
  const overdueReq = (isRequestor ? rows.filter(x => x.m.receivedBy && names.includes(String(x.m.receivedBy).trim().toUpperCase()) || x.e.savedBy === me) : awaitingReq).filter(_reqLate);
  const forReview = rows.filter(x => !x.e._draft && x.m.status === 'For Approval' && !isMine(x) && !(apv(x).state === 'pending') && mayChange(x.e.id, null, x.e));
  /* A request the Cost Estimation team returned is waiting on its requestor: it belongs in Returned to me. */
  const _retReq = x => { const i = x.e.info || {}; return isRequestor && !x.e._draft && i.request && !i.acceptedCeNum && i.reviewStatus === 'returned' && ((x.m.receivedBy && names.includes(String(x.m.receivedBy).trim().toUpperCase())) || x.e.savedBy === me); };
  const retReq = rows.filter(_retReq);
  const returnedAll = [...returned, ...retReq];
  const open = mine.filter(x => ceIsOpen(x.m.status) && apv(x).state !== 'pending' && !_retReq(x))
    .map(x => ({...x, dl: ceDeadline(x.m.deadline, x.m.dateSubmitted, x.m.status)}))
    .sort((a, b) => (a.dl.days == null) - (b.dl.days == null) || (a.dl.days || 0) - (b.dl.days || 0));
  /* Requests this user raised, wherever they have got to. `mine` stops matching
     once the estimator's first costed save flips savedBy, so a request that has
     moved on would vanish from here; receivedBy is stamped at request time and
     never changes, the same field mineToSee uses to keep it visible. */
  const sent = rows.filter(x => !x.e._draft && x.m.receivedBy && names.includes(String(x.m.receivedBy).trim().toUpperCase()));
  const drafts = (sharedDrafts || []).filter(d => d.savedBy === me);
  const now = new Date(), inMonth = v => { const d = v ? new Date(v) : null; return d && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear(); };
  const subMonth = mine.filter(x => inMonth(x.m.dateSubmitted ? x.m.dateSubmitted + 'T00:00:00' : null) || (x.m.status === 'Submitted' && inMonth(x.m.statusChangedAt)));
  const timed = mine.map(x => ceDeadline(x.m.deadline, x.m.dateSubmitted, x.m.status)).filter(d => d.done && d.days != null);
  const onTime = timed.length ? Math.round(100 * timed.filter(d => !d.late).length / timed.length) : null;
  const yr = mine.filter(x => new Date(x.e.savedAt || 0).getFullYear() === now.getFullYear());
  const won = yr.filter(x => x.m.status === 'Awarded').length, lost = yr.filter(x => ['No Quote', 'Cancelled'].includes(x.m.status)).length;
  const overdue = open.filter(x => x.dl.late).length, dueSoon = open.filter(x => !x.dl.late && x.dl.days != null && x.dl.days <= 3).length;
  /* The filter box: every word typed must be found in some column of the row, in any order. It narrows the lists below; the cards above stay totals. */
  const _mq = String(mwQ || '').toLowerCase().split(/\s+/).filter(Boolean);
  const _mqHit = hay => _mq.every(w => String(hay).toLowerCase().indexOf(w) >= 0);
  const _rowHay = x => { const i = x.e.info || {}; return [i.ceNum || x.e.ceNum, i.requestNum, x.m.rceNo, i.client || x.m.customer, x.m.jobTitle || i.description, i.projType || x.m.designation, x.m.ceeName, x.m.preparedBy, x.m.receivedBy, x.m.status || 'Draft'].join(' '); };
  const mwF = list => !_mq.length ? list : list.filter(x => _mqHit(_rowHay(x)));
  const fToSign = mwF(toSign), fReturned = mwF(returnedAll), fOpen = mwF(open), fInApproval = mwF(inApproval), fSent = mwF(sent), fAwaiting = mwF(awaitingReq), fForReview = mwF(forReview);
  /* A requestor's own table of requests has its own box: every word typed must be found in the row, in any order. */
  const _rqw = String(mwReqQ || '').toLowerCase().split(/\s+/).filter(Boolean);
  const sentShown = !_rqw.length ? sent : sent.filter(x => { const hay = _rowHay(x) + ' ' + ((x.e.info && x.e.info.reviewStatus) || '') + ' ' + ((x.e.info && x.e.info.reviewNote) || ''); return _rqw.every(w => hay.toLowerCase().indexOf(w) >= 0); });
  const fDraftsAll = !_mq.length ? drafts : drafts.filter(d => _mqHit([d.info && d.info.ceNum, d.info && d.info.client, d.info && d.info.description, d.savedBy].join(' ')));
  /* A CE that is saved AND has an autosaved draft of the same number is one item: the open-CE row carries the draft's "unsaved changes" and
     Resume, and the draft is not listed a second time under My drafts. (Only drafts of CEs actually shown above are folded in.) */
  const _dkey = n => String(n || '').trim().toUpperCase();
  const draftOfOpen = {};
  fOpen.slice(0, 15).forEach(x => {
    const k = _dkey((x.e.info && x.e.info.ceNum) || x.e.ceNum);
    const hit = k && drafts.filter(d => _dkey(d.info && d.info.ceNum) === k).sort((a, b) => String(b.savedAt || '').localeCompare(String(a.savedAt || '')))[0];
    if (hit) draftOfOpen[x.e.id] = hit;
  });
  const _folded = new Set(Object.values(draftOfOpen));
  const fDrafts = fDraftsAll.filter(d => !_folded.has(d));
  const peso = v => '₱' + Math.round(N(v)).toLocaleString();
  const kpi = (label, val, sub, col) => /*#__PURE__*/React.createElement("div", {style:{background:CARD,border:'1px solid '+BDR,borderRadius:10,padding:'12px 14px',minWidth:0}},
    /*#__PURE__*/React.createElement("div", {style:{fontSize:10,color:MT,textTransform:'uppercase',letterSpacing:'.06em'}}, label),
    /*#__PURE__*/React.createElement("div", {style:{fontSize:24,fontWeight:800,color:col||'inherit',...MONO}}, val),
    sub && /*#__PURE__*/React.createElement("div", {style:{fontSize:10,color:MT}}, sub));
  /* A request nobody has accepted has no CE number: it shows as its RCE No. */
  const ceLabel = e => { const i = e.info || {}; return i.request && !i.acceptedCeNum ? 'RCE ' + (i.requestNum || i.ceNum || e.ceNum) : i.ceNum || e.ceNum || '(no number)'; };
  const line = (x, extra, actions) => /*#__PURE__*/React.createElement("div", {key: x.e.id, style:{display:'flex',alignItems:'center',gap:8,padding:'6px 2px',borderBottom:'1px solid '+alpha(BDR,'44'),fontSize:12}},
    /*#__PURE__*/React.createElement("b", {style:{...MONO,fontSize:11,whiteSpace:'nowrap'}}, ceLabel(x.e)),
    /*#__PURE__*/React.createElement("span", {style:{flex:1,minWidth:0,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',color:MT},
      title: [(x.e.info && x.e.info.client) || x.m.customer || '', x.m.jobTitle || (x.e.info && x.e.info.description) || ''].filter(Boolean).join(' · ')},
      [(x.e.info && x.e.info.client) || x.m.customer || '', x.m.jobTitle || (x.e.info && x.e.info.description) || ''].filter(Boolean).join(' · '),
      /* Which discipline it is and who it is with, so the list can be read without opening each one. */
      (() => { const d = (x.e.info && x.e.info.projType) || x.m.designation || '', who = estName(String(x.m.ceeName || '').replace(/^Unassigned$/, '') || x.m.preparedBy || x.e.savedByName || x.e.savedBy || '');
        /* The RCE No. (a request already shows it as its label), who received it and when. */
        const i = x.e.info || {}, rce = (i.request && !i.acceptedCeNum) ? '' : String(x.m.rceNo || i.requestNum || i.rceNo || '').trim();
        const rcv = x.m.dateRecv ? new Date(x.m.dateRecv + 'T00:00:00').toLocaleDateString('en-PH', {month:'short', day:'numeric', year:'numeric'}) : '';
        const bits = [d, who && ('Estimator: ' + who), rce && ('RCE ' + rce), x.m.receivedBy && ('from ' + x.m.receivedBy), rcv && ('recv ' + rcv)].filter(Boolean);
        return bits.length ? /*#__PURE__*/React.createElement("div", {style:{fontSize:10,opacity:.8}}, bits.join(' · ')) : null; })()),
    extra, actions);
  /* Time left on a CE or request, in words. */
  const dueWords = dl => !dl || dl.days == null ? (dl && dl.done ? 'closed' : '') : dl.done ? (dl.late ? 'submitted late' : 'submitted on time') : dl.days < 0 ? Math.abs(dl.days) + ' days overdue' : dl.days === 0 ? 'due today' : 'due in ' + dl.days + ' day' + (dl.days === 1 ? '' : 's');
  const viewBtn = x => typeof x.e.id === 'number' && /*#__PURE__*/React.createElement("button", {style:btn('def',true),onClick:()=>setViewCE({id:x.e.id,ceNum:ceLabel(x.e)})}, "👁 View");
  /* Whoever raised a request that is still waiting can add to it in place, whatever their role: saved as it is, nothing routed. */
  const addBtn = x => { const i = x.e.info || {}, mine = meNames();
    return (!isRequestor && i.request && !i.acceptedCeNum && i.reviewStatus !== 'declined' && typeof x.e.id === 'number' && x.m.receivedBy && mine.includes(String(x.m.receivedBy).trim().toUpperCase()))
      ? /*#__PURE__*/React.createElement("button", {style:{...btn('info',true),marginRight:6},title:'Add or correct details on your request. It is only saved: nothing is sent or routed to anyone.',onClick:()=>openReview(x.e, 'add')}, "Add details") : null; };
  const loadBtn0 = x => (isRequestor && (x.e.info || {}).request && !(x.e.info || {}).acceptedCeNum && typeof x.e.id === 'number')
    ? /*#__PURE__*/React.createElement("button", {style:btn('info',true),title:'Add what the Cost Estimation team asked for, then send it back',onClick:()=>openReview(x.e, 'update')}, "Update")
    : _unaccepted(x)
    ? /*#__PURE__*/React.createElement("button", {style:btn('ok',true),title:'Review the checklist and decide: proceed, secure the missing data first, or decline',onClick:()=>openReview(x.e, 'review')}, "Review")
    : /*#__PURE__*/React.createElement("button", {style:btn('acc',true),onClick:()=>handleLoad(x.e.data || x.e)}, "Load");
  const loadBtn = x => { const a = addBtn(x); return a ? /*#__PURE__*/React.createElement(React.Fragment, null, a, loadBtn0(x)) : loadBtn0(x); };
  const section = (title, list, render, empty) => /*#__PURE__*/React.createElement("div", {style:{background:CARD,border:'1px solid '+BDR,borderRadius:10,padding:'12px 14px'}},
    /*#__PURE__*/React.createElement("div", {style:{fontWeight:700,fontSize:13,marginBottom:6}}, title, /*#__PURE__*/React.createElement("span", {style:{marginLeft:6,fontSize:11,color:MT}}, '(' + list.length + ')')),
    list.length ? list.slice(0, 15).map(render) : /*#__PURE__*/React.createElement("div", {style:{fontSize:11,color:MT,padding:'6px 0'}}, empty),
    list.length > 15 && /*#__PURE__*/React.createElement("div", {style:{fontSize:11,color:MT,marginTop:4}}, '+' + (list.length - 15) + ' more in CE Monitoring'));
  /* Three labelled, collapsible groups instead of eight boxes, all on one page so nothing is hidden behind a tab. Each header carries a
     count, in red when something there needs the user. A group with something in it starts open and an empty one starts folded; a
     click on a header changes that, and the page remembers the choice for the visit. A list with nothing in it is left out. */
  /* The same columns as the Requests I sent table, so every list on this page reads alike: what it is, for whom, who has it, when it is due, where it stands. */
  /* The approvers, which are not the estimators in the Estimator column: how many have signed, then who still has to. */
  const apvStatus = x => /*#__PURE__*/React.createElement("span", {style:{display:'flex',flexDirection:'column',gap:2,fontSize:11,color:MT}, title:'Approvers who have not signed yet'},
    /*#__PURE__*/React.createElement("span", {style:{whiteSpace:'nowrap'}}, (apv(x).signed || 0) + '/' + (apv(x).total || 0) + ' approvals signed'),
    (apv(x).waiting || []).length > 0 && /*#__PURE__*/React.createElement("span", {style:{fontSize:10}}, 'waiting on ' + estName((apv(x).waiting || []).join(', '))));
  const pill = (st, col) => /*#__PURE__*/React.createElement("span", {style:{display:'inline-block',padding:'2px 10px',borderRadius:12,fontSize:11,fontWeight:700,whiteSpace:'nowrap',color:col,border:'1px solid '+col,background:alpha(col,'18')}}, st);
  const TCELL = {padding:'7px 8px',borderBottom:'1px solid '+alpha(BDR,'44'),verticalAlign:'middle'};
  const trow = (x, extra, actions) => {
    const i = x.e.info || {}, d = ceDeadline(x.m.deadline, x.m.dateSubmitted, x.m.status);
    const who = estName(String(x.m.ceeName || '').replace(/^Unassigned$/, '') || x.m.preparedBy || x.e.savedByName || x.e.savedBy || '');
    return /*#__PURE__*/React.createElement("tr", {key: x.e.id},
      /*#__PURE__*/React.createElement("td", {style:{...TCELL,...MONO,fontWeight:700,whiteSpace:'nowrap'}}, ceLabel(x.e)),
      /*#__PURE__*/React.createElement("td", {style:TCELL}, i.client || x.m.customer || '—'),
      /*#__PURE__*/React.createElement("td", {style:TCELL}, x.m.jobTitle || i.description || '—'),
      /*#__PURE__*/React.createElement("td", {style:TCELL}, i.projType || x.m.designation || '—'),
      /*#__PURE__*/React.createElement("td", {style:TCELL}, who || '—'),
      /*#__PURE__*/React.createElement("td", {style:{...TCELL,whiteSpace:'nowrap',fontSize:11,color:d.late && !d.done ? ERR : MT}}, dueWords(d) || '—'),
      /*#__PURE__*/React.createElement("td", {style:TCELL}, extra),
      /*#__PURE__*/React.createElement("td", {style:{...TCELL,textAlign:'right',whiteSpace:'nowrap'}}, actions));
  };
  const tsection = (title, list, render, empty) => /*#__PURE__*/React.createElement("div", {style:{background:CARD,border:'1px solid '+BDR,borderRadius:10,padding:'12px 14px',overflowX:'auto',gridColumn:'1 / -1'}},
    /*#__PURE__*/React.createElement("div", {style:{fontWeight:700,fontSize:13,marginBottom:6}}, title, /*#__PURE__*/React.createElement("span", {style:{marginLeft:6,fontSize:11,color:MT}}, '(' + list.length + ')')),
    list.length ? /*#__PURE__*/React.createElement("table", {style:{width:'100%',borderCollapse:'collapse',fontSize:12}},
      /*#__PURE__*/React.createElement("thead", null, /*#__PURE__*/React.createElement("tr", null, ['CE / RCE NO.', 'CUSTOMER', 'JOB', 'DISCIPLINE', 'ESTIMATOR', 'DUE', 'STATUS', ''].map((h, k) => /*#__PURE__*/React.createElement("th", {key: k, style:{textAlign:'left',padding:'6px 8px',fontSize:10,color:MT,letterSpacing:'.06em',borderBottom:'1px solid '+BDR}}, h)))),
      /*#__PURE__*/React.createElement("tbody", null, list.slice(0, 15).map(render)))
    : /*#__PURE__*/React.createElement("div", {style:{fontSize:11,color:MT,padding:'6px 0'}}, empty),
    list.length > 15 && /*#__PURE__*/React.createElement("div", {style:{fontSize:11,color:MT,marginTop:4}}, '+' + (list.length - 15) + ' more in CE Monitoring'));
  const mwPanel = items => {
    const n = [fToSign.length, fReturned.length, fOpen.length, fDrafts.length, fInApproval.length, 0, isRequestor ? 0 : fAwaiting.length, isRequestor ? 0 : fForReview.length];
    const groups = [
      {id: 'act', label: '\u26A1 Needs my action', idx: [0, 1, 6], urgent: true},
      {id: 'mine', label: '\uD83D\uDCC2 My CEs and drafts', idx: [2, 4, 3]},
      {id: 'req', label: '\uD83D\uDCE4 Requests for review', idx: [7], info: true}
    ].map(g => ({...g, count: g.idx.reduce((t, i) => t + n[i], 0)})).filter(g => g.id !== 'req' || !isRequestor);
    return /*#__PURE__*/React.createElement("div", {style:{display:'flex',flexDirection:'column',gap:8}},
      groups.map(g => {
        const isOpen = mwOpen[g.id] != null ? mwOpen[g.id] : g.count > 0;
        return /*#__PURE__*/React.createElement("div", {key:g.id, style:{background:CARD,border:'1px solid '+BDR,borderRadius:10,overflow:'hidden'}},
          /*#__PURE__*/React.createElement("button", {'aria-expanded': isOpen, onClick:() => setMwOpen(p => ({...p, [g.id]: !isOpen})),
            title: g.id === 'act' ? toSign.length + ' awaiting my signature \u00B7 ' + returnedAll.length + ' returned to me' + (isRequestor ? '' : ' \u00B7 ' + awaitingReq.length + ' requests awaiting review') : undefined,
            style:{width:'100%',display:'flex',alignItems:'center',gap:8,padding:'10px 14px',background:'transparent',border:'none',cursor:'pointer',color:TX,fontSize:13,fontWeight:700,textAlign:'left'}},
            /*#__PURE__*/React.createElement("span", {style:{color:MT,fontSize:11,width:12}}, isOpen ? '\u25BE' : '\u25B8'),
            g.label,
            /*#__PURE__*/React.createElement("span", {style:{minWidth:18,textAlign:'center',borderRadius:9,padding:'0 6px',fontSize:11,fontWeight:800,background:g.count && !g.info ? (g.urgent ? ERR : ACC) : alpha(BDR,'66'),color:g.count && !g.info ? '#fff' : MT}}, g.count)),
          isOpen && /*#__PURE__*/React.createElement("div", {style:{padding:'0 12px 12px',display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(380px,1fr))',gap:12}},
            g.count ? g.idx.filter(i => n[i] > 0).map(i => /*#__PURE__*/React.createElement(React.Fragment, {key:i}, items[i])) : /*#__PURE__*/React.createElement("div", {style:{fontSize:12,color:MT,padding:'2px 4px'}}, _mq.length ? 'Nothing here matches "' + mwQ + '".' : g.id === 'act' ? 'Nothing needs you right now.' : g.id === 'mine' ? 'No open CEs, drafts or approvals of yours.' : 'No requests or reviews waiting.')));
      }));
  };
  /* Where a request stands for the person who sent it: still with the team, waiting on the requestor (sent back, or the team needs information),
     or finished. A declined request is finished. */
  const sentGroup = x => {
    const i = x.e.info || {}, rs = i.request && !i.acceptedCeNum ? i.reviewStatus : '';
    if (rs === 'declined') return 'closed';
    if (rs === 'returned' || x.m.status === 'Waiting for Information') return 'action';
    /* A submitted estimate is waiting for the requestor to say they have it. Acknowledging it stamps the row and closes it. */
    if (x.m.status === 'Submitted' && !x.m.ackAt) return 'action';
    return ceIsOpen(x.m.status) ? 'open' : 'closed';
  };
  const ackReceipt = x => { updateMon(x.e.id, {ackAt: new Date().toISOString(), ackBy: currentUser.name || currentUser.username}); showToast('Receipt of ' + ceLabel(x.e) + ' acknowledged.'); };
  const reqRow = x => {
          const _rs = x.e.info && x.e.info.request && !x.e.info.acceptedCeNum ? x.e.info.reviewStatus : '';
          const st = _rs === 'returned' ? 'Returned to you' : _rs === 'resubmitted' ? 'Sent back to Cost Estimation' : (x.m.status || 'Pending'), col = _rs === 'returned' ? ACC : getStatusColor(st), still = !!(x.e.info && x.e.info.request);
          const td = {padding:'7px 8px',borderBottom:'1px solid '+alpha(BDR,'44'),verticalAlign:'middle'};
          return /*#__PURE__*/React.createElement("tr", {key: x.e.id},
            /*#__PURE__*/React.createElement("td", {style:{...td,...MONO,fontWeight:700,whiteSpace:'nowrap'}}, ceLabel(x.e)),
            /*#__PURE__*/React.createElement("td", {style:td}, (x.e.info && x.e.info.client) || x.m.customer || '—'),
            /*#__PURE__*/React.createElement("td", {style:td}, x.m.jobTitle || (x.e.info && x.e.info.description) || '—'),
            /*#__PURE__*/React.createElement("td", {style:td}, (x.e.info && x.e.info.projType) || x.m.designation || '—'),
            /*#__PURE__*/React.createElement("td", {style:td}, estName(x.m.ceeName) || '—'),
            /*#__PURE__*/React.createElement("td", {style:{...td,whiteSpace:'nowrap',fontSize:11,color:(() => { const d = ceDeadline(x.m.deadline, x.m.dateSubmitted, x.m.status); return d.late && !d.done ? ERR : MT; })()}}, dueWords(ceDeadline(x.m.deadline, x.m.dateSubmitted, x.m.status)) || '—'),
            /*#__PURE__*/React.createElement("td", {style:td}, /*#__PURE__*/React.createElement("span", {style:{display:'inline-block',padding:'2px 10px',borderRadius:12,fontSize:11,fontWeight:700,color:col,border:'1px solid '+col,background:alpha(col,'18')}}, st),
              still && x.e.info.reviewStatus && /*#__PURE__*/React.createElement("div", {style:{fontSize:10,marginTop:3,color:x.e.info.reviewStatus === 'declined' ? ERR : MT}},
                String(x.e.info.reviewStatus).toUpperCase() + (x.e.info.reviewNote ? ': ' + x.e.info.reviewNote : '')),
              x.m.ackAt && /*#__PURE__*/React.createElement("div", {style:{fontSize:10,marginTop:3,color:MT},title:'Receipt acknowledged by ' + (x.m.ackBy || '') },'Receipt acknowledged ' + new Date(x.m.ackAt).toLocaleDateString('en-PH',{month:'short',day:'numeric'}))),
            /*#__PURE__*/React.createElement("td", {style:{...td,textAlign:'right',whiteSpace:'nowrap'}}, x.m.status === 'Submitted' && !x.m.ackAt && typeof x.e.id === 'number' && /*#__PURE__*/React.createElement("button", {style:{...btn('ok',true),marginRight:6},title:'Confirm that you have received the submitted estimate',onClick:()=>ackReceipt(x)}, "✓ Acknowledge receipt"), !isRequestor && addBtn(x), !isRequestor && viewBtn(x), isRequestor && still && !x.e.info.acceptedCeNum && x.e.info.reviewStatus !== 'declined' && typeof x.e.id === 'number' && /*#__PURE__*/React.createElement("button", {style:{...btn('info',true),marginRight:6},onClick:()=>setRceReview({e:x.e,mode:'update'})}, 'Update'), still ? /*#__PURE__*/React.createElement("span", {style:{display:'inline-block',padding:'3px 12px',borderRadius:6,fontSize:11,fontWeight:800,color:'#fff',background:'#16a34a',letterSpacing:'.06em'}}, 'REQUEST') : (isRequestor ? viewBtn(x) : null)));
        };
  const reqTable = rows => /*#__PURE__*/React.createElement("table", {style:{width:'100%',borderCollapse:'collapse',fontSize:12}},
        /*#__PURE__*/React.createElement("thead", null, /*#__PURE__*/React.createElement("tr", null, ['RCE / CE NO.', 'CUSTOMER', 'JOB', 'DISCIPLINE', 'ASSIGNED TO', 'DUE', 'STATUS', ''].map((h, i) => /*#__PURE__*/React.createElement("th", {key: i, style:{textAlign:'left',padding:'6px 8px',fontSize:10,color:MT,letterSpacing:'.06em',borderBottom:'1px solid '+BDR}}, h)))),
        /*#__PURE__*/React.createElement("tbody", null, rows.map(reqRow)));
  const REQ_GROUPS = [
    {id: 'open', label: 'Open requests', hint: 'With Cost Estimation'},
    {id: 'action', label: 'Needs your action', hint: 'Sent back to you, the team needs information from you, or a submitted estimate is waiting for you to acknowledge receipt', todo: true},
    {id: 'closed', label: 'Closed / completed', hint: 'Receipt acknowledged, approved, awarded, declined or cancelled'}];
  const reqCount = id => sent.filter(x => sentGroup(x) === id).length;
  const reqGroups = () => /*#__PURE__*/React.createElement("div", {style:{display:'flex',flexDirection:'column',gap:8}},
    REQ_GROUPS.map(g => {
      const all = reqCount(g.id), rows = sentShown.filter(x => sentGroup(x) === g.id);
      return /*#__PURE__*/React.createElement("details", {key: g.id, open: g.id !== 'closed' && all > 0 || (_rqw.length > 0 && rows.length > 0), style:{border:'1px solid '+alpha(BDR,'88'),borderRadius:8,overflow:'hidden'}},
        /*#__PURE__*/React.createElement("summary", {style:{cursor:'pointer',padding:'8px 10px',display:'flex',alignItems:'center',gap:8,fontWeight:700,fontSize:12,listStyle:'none'}, title: g.hint},
          g.label,
          /*#__PURE__*/React.createElement("span", {style:{minWidth:18,textAlign:'center',borderRadius:9,padding:'0 6px',fontSize:11,fontWeight:800,background:g.todo && all ? ACC : alpha(BDR,'66'),color:g.todo && all ? '#fff' : MT}}, _rqw.length ? rows.length + ' of ' + all : all),
          /*#__PURE__*/React.createElement("span", {style:{fontWeight:400,fontSize:10,color:MT}}, g.hint)),
        rows.length ? /*#__PURE__*/React.createElement("div", {style:{padding:'0 10px 8px',overflowX:'auto'}}, reqTable(rows)) : /*#__PURE__*/React.createElement("div", {style:{fontSize:11,color:MT,padding:'2px 12px 10px'}}, all ? 'Nothing here matches the filter.' : 'None.'));
    }));
  return /*#__PURE__*/React.createElement("div", {style:{display:'flex',flexDirection:'column',gap:12}},
    /*#__PURE__*/React.createElement("div", {style:{display:'flex',alignItems:'baseline',gap:10,flexWrap:'wrap'}},
      /*#__PURE__*/React.createElement("div", {style:{fontSize:18,fontWeight:800}}, 'Good ' + (now.getHours() < 12 ? 'morning' : now.getHours() < 18 ? 'afternoon' : 'evening') + ', ' + String(currentUser.name || me).split(' ')[0]),
      /*#__PURE__*/React.createElement("span", {style:{fontSize:12,color:MT}}, toSign.length + returnedAll.length + overdue ? 'Here is what needs you today.' : 'Nothing urgent — you are all caught up.'),
      /*#__PURE__*/React.createElement("button", isRequestor
        ? {style:{...btn('acc',true),marginLeft:'auto'},onClick:openRequest,title:"Log a request for estimation: CE number, customer, deadline, who it is assigned to, and its documents"}
        : {style:{...btn('acc',true),marginLeft:'auto'},onClick:()=>setTab('info')},
        isRequestor ? "➕ New Request" : "➕ Go to the CE editor")),
    /*#__PURE__*/React.createElement("div", {style:{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(150px,1fr))',gap:10}},
      kpi('Open CEs assigned', open.length, overdue + ' overdue · ' + dueSoon + ' due ≤3 days', overdue ? ERR : null),
      kpi('Overdue requests', overdueReq.length, isRequestor ? 'yours, past deadline' : 'awaiting review, past deadline', overdueReq.length ? ERR : null),
      kpi('Submitted this month', subMonth.length, peso(subMonth.reduce((t, x) => t + N(x.e.grand), 0))),
      kpi('On-time rate', onTime == null ? '—' : onTime + '%', timed.length + ' CEs with a deadline', onTime != null && onTime < 80 ? ERR : '#16a34a'),
      kpi('Won ' + now.getFullYear(), won, lost + ' lost · ' + yr.length + ' CEs this year', '#16a34a')),
    /*#__PURE__*/React.createElement("div", {style:{display:'flex',gap:8,alignItems:'center'}},
      /*#__PURE__*/React.createElement("input", {type:'search',value:mwQ,placeholder:'Filter my work: CE no., client, job, estimator, status\u2026','aria-label':'Filter my work',onChange:e=>setMwQ(e.target.value),style:{...INP,flex:1,maxWidth:420,fontSize:12,padding:'5px 10px'}}),
      mwQ && /*#__PURE__*/React.createElement("button", {style:btn('def',true),onClick:()=>setMwQ('')}, 'Clear')),
    mwPanel([
      tsection('✍ For my approval', fToSign, x => trow(x, apvStatus(x), viewBtn(x)), 'No CE is waiting on your signature.'),
      tsection('↩ Returned to me', fReturned, x => trow(x, (x.e.info || {}).reviewNote && (x.e.info || {}).request ? /*#__PURE__*/React.createElement("span", {title: x.e.info.reviewNote, style:{fontSize:10,color:ACC,maxWidth:220,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}, 'Returned: ' + x.e.info.reviewNote) : null, loadBtn(x)), 'Nothing returned.'),
      tsection('📂 My open CEs', fOpen, x => trow(x, pill(x.m.status || 'Draft', getStatusColor(x.m.status || 'Draft')), [draftOfOpen[x.e.id] && /*#__PURE__*/React.createElement(React.Fragment, {key:'ud'}, /*#__PURE__*/React.createElement("span", {style:{fontSize:10,fontWeight:700,whiteSpace:'nowrap',color:'#F59E0B'},title:'Autosaved ' + new Date(draftOfOpen[x.e.id].savedAt).toLocaleString('en-PH',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}) + ' -- newer than the saved CE until you Save'}, '✎ unsaved changes'), /*#__PURE__*/React.createElement("button", {style:btn('info',true),title:'Open the autosaved version',onClick:()=>resumeDraft(draftOfOpen[x.e.id])}, "Resume")), viewBtn(x), loadBtn(x)]), 'No open CEs assigned to you.'),
      section('📝 My drafts', fDrafts, d => /*#__PURE__*/React.createElement("div", {key: d.draftId, style:{display:'flex',alignItems:'center',gap:8,padding:'6px 2px',borderBottom:'1px solid '+alpha(BDR,'44'),fontSize:12}},
        /*#__PURE__*/React.createElement("b", {style:{...MONO,fontSize:11}}, (d.info && d.info.ceNum) || 'Untitled'),
        /*#__PURE__*/React.createElement("span", {style:{flex:1,color:MT,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}, ((d.info && d.info.client) || '') + ' · saved ' + new Date(d.savedAt).toLocaleString('en-PH',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})),
        /*#__PURE__*/React.createElement("button", {style:btn('acc',true),onClick:()=>resumeDraft(d)}, "Resume")), 'No saved drafts.'),
      tsection('⏳ My CEs in approval', fInApproval, x => trow(x, /*#__PURE__*/React.createElement("span", {style:{fontSize:10,color:MT,whiteSpace:'nowrap'}}, apv(x).signed + '/' + apv(x).total + ' signed · waiting on ' + (apv(x).waiting || []).join(', ')), viewBtn(x)), 'None of your CEs are in approval.'),
      /* Index 5 stays empty: the list positions are what n[] and the groups' idx refer to. Requests I sent is its own table below. */
      null,
      !isRequestor && fAwaiting.length > 0 && tsection('📥 Requests awaiting review', fAwaiting, x => trow(x, /*#__PURE__*/React.createElement("span", {style:{fontSize:10,whiteSpace:'nowrap',color:MT}}, (x.m.ceeName || 'Unassigned') + (((x.e.info || {}).reviewStatus) ? ' · ' + (x.e.info || {}).reviewStatus : '')), [viewBtn(x), /*#__PURE__*/React.createElement("button", {key:'rv',style:btn('ok',true),title:'Review the checklist and decide: proceed, secure the missing data first, or decline',onClick:()=>openReview(x.e, 'review')}, "Review")]), ''),
      !isRequestor && fForReview.length > 0 && tsection('🔎 For review (status For Approval)', fForReview, x => trow(x, pill('For Approval', getStatusColor('For Approval')), viewBtn(x)), '')]),
    (isRequestor || sent.length > 0) && /*#__PURE__*/React.createElement("div", {style:{background:CARD,border:'1px solid '+BDR,borderRadius:10,padding:'12px 14px',overflowX:'auto'}},
      /*#__PURE__*/React.createElement("div", {style:{fontWeight:700,fontSize:13,marginBottom:8}}, (isRequestor ? '📤 My requests' : '📤 Requests I sent'), /*#__PURE__*/React.createElement("span", {style:{marginLeft:6,fontSize:11,color:MT}}, _rqw.length ? '(' + sentShown.length + ' of ' + sent.length + ')' : '(' + sent.length + ')')),
      sent.length > 0 && /*#__PURE__*/React.createElement("div", {style:{display:'flex',gap:8,alignItems:'center',marginBottom:8}},
        /*#__PURE__*/React.createElement("input", {type:'search',value:mwReqQ,placeholder:'Filter my requests: RCE no., customer, job, estimator, status\u2026','aria-label':'Filter my requests',onChange:e=>setMwReqQ(e.target.value),style:{...INP,flex:1,maxWidth:420,fontSize:12,padding:'5px 10px'}}),
        mwReqQ && /*#__PURE__*/React.createElement("button", {style:btn('def',true),onClick:()=>setMwReqQ('')}, 'Clear')),
      sent.length ? reqGroups() : /*#__PURE__*/React.createElement("div", {style:{fontSize:11,color:MT,padding:'6px 0'}}, 'You have not sent a request yet. Use + New Request in CE Monitoring.'),
      sent.length > 0 && sentShown.length === 0 && /*#__PURE__*/React.createElement("div", {style:{fontSize:12,color:MT,textAlign:'center',padding:'12px 0'}}, 'No request matches "' + mwReqQ + '".')));
}
