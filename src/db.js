/* The four figures a Tier 1 or Tier 3 price is derived from ride on the row,
   copied off the Masterlist when the item was added, so a later Masterlist edit
   cannot reprice a quoted CE. They had no column, so a saved CE came back
   without them -- and toolRowCost, finding nothing to derive from, fell back to
   the daily rate. A Tier 1 row costed 36,500 in the editor and 6,000 after a
   reload. One column holding the four, rather than four columns. */
function _srcDump(r){
  const o={};
  /* `group` rides here too -- which of the three buckets the Electrical
     summary sheet prints the row under. One blob rather than another column
     means no site has to be repaired before the grouping works. */
  ['unitPrice','serviceLife','projectsPerYear','maintPerYear','group'].forEach(k=>{
    if(r[k]!==undefined&&r[k]!==''&&r[k]!==null)o[k]=r[k];
  });
  /* Empty string, not '{}': a row with no figures must read back with no keys,
     or every tool would claim a basis of zero. */
  return Object.keys(o).length?JSON.stringify(o):'';
}
function _srcParse(v){
  if(!v)return {};
  try{const o=JSON.parse(v);return (o&&typeof o==='object')?o:{};}catch(_){return {};}
}
/* Every Monitoring row for one CE, however it came to be written.

   A CE saved while SharePoint was unreachable is kept locally under an id of
   Date.now() (dbSaveHistory, at the end), and its Monitoring row carries that
   TIMESTAMP as shicCEId. When the CE later reaches SharePoint it is given a
   real list id -- a small integer -- and a lookup by that id finds nothing, so
   a SECOND Monitoring row is created. Neither row can see the other, so they
   drift: one left saying the CE was returned while the other has moved on to
   pending. Both then feed the approval-notification flow, which cannot tell
   which one is current.

   The CE number is the thing that is actually the same on both, so it is
   asked for too. Two narrow queries rather than one `or`: SharePoint cannot
   use an index across an `or`, and this list gets one row per CE forever.
   They go together, so it costs a request and not a round trip.

   Rows written before shicCENum existed have it blank, which is why the id
   half stays. Every copy found is written on, so the split rows converge on
   the next save instead of drifting further. */
async function _monRowsFor(numId,ceNum){
  try{return await _monRowsForFiltered(numId,ceNum);}
  catch(err){
    if(!/view threshold/i.test(String((err&&err.message)||'')))throw err;
    /* Both filtered columns are indexed on this site and SharePoint still
       refuses the query -- so stop asking it to filter, walk the list, and
       match here. Slower, but a save that cannot find its row writes a second
       one, which is worse than slow. */
    const n=String(ceNum||'').trim().toUpperCase();
    const all=await spGet(spList('Monitoring'),'','Id,Title,shicCEId,shicMonData');
    return all.filter(r=>r&&r.Title!=='config'&&(Number(r.shicCEId)===Number(numId)||(n&&String(r.Title||'').trim().toUpperCase()===n)));
  }
}
async function _monRowsForFiltered(numId,ceNum){
  /* A CE id that is not a number (a draft key, an id that never arrived) used
     to be sent as `shicCEId eq NaN`, which SharePoint answers with a 500
     "Column 'NaN' does not exist" -- and a save that fails that way reads as
     "saved in this browser only". Look it up by CE number instead, or not at all. */
  if(!isFinite(numId)){console.warn('Monitoring lookup: CE id '+JSON.stringify(numId)+' is not a number (CE '+ceNum+') -- asking by number only');}
  const byId=isFinite(numId)?spGet(spList('Monitoring'),`shicCEId eq ${numId}`,'Id,shicMonData'):Promise.resolve([]);
  const n=String(ceNum||'').trim();
  /* dbSaveMonitoring falls back to String(ceId) when it has no CE number, and
     that is an id, not a number anyone would recognise -- matching on it would
     be matching on nothing. */
  if(!n||n===String(numId))return await byId;
  const byNum=spGet(spList('Monitoring'),`shicCENum eq '${n.replace(/'/g,"''")}'`,'Id,shicMonData')
    /* A site that has not been repaired has no shicCENum, and asking for it is
       a 400. The id half still works, exactly as it did before. */
    .catch(()=>[]);
  const [a,b]=await Promise.all([byId,byNum]);
  const seen={},out=[];
  [...a,...b].forEach(r=>{if(r&&!seen[r.Id]){seen[r.Id]=1;out.push(r);}});
  return out;
}

/* ── The approval mirror, as columns ─────────────────────────────────────
   Notifications are sent by a Power Automate flow off the Monitoring list,
   not by this app: a static page served from SharePoint cannot hold an API
   token, and anything it did hold would be readable by anyone who opened the
   console. So the app's whole part in it is to state, in plain columns, where
   the approval stands. The flow does the rest.

   shicApvKey is the one that matters. It changes only when the routing moves,
   so a flow that remembers the last key it acted on (in shicApvNotified,
   which the flow writes and nothing here ever touches) sends one message per
   real change, rather than one per save. */
function _apvCols(mon,ceNum){
  const out={};
  /* The CE number goes on EVERY row, approval or not: it is what _monRowsFor
     matches an orphaned row on, so a row that lacks it can never be reunited
     with its twin. Stamping it only when there was an approval left exactly
     the rows most likely to split -- the ones written before a CE is
     submitted -- with nothing to find them by. */
  const n=String(ceNum||'').trim();
  if(n)out.shicCENum=n.slice(0,255);
  /* The request mirror: where a logged request stands and who must hear of it. shicReqKey changes with every
     event (new, returned, resubmitted, accepted, declined), which is what lets the flow send one message per
     event; shicReqNotified is the flow's own memory and is never written here. shicReqTo is a list of names. */
  const q=(mon&&mon.req)||null;
  if(q){
    out.shicReqState=String(q.state||'').slice(0,255);
    out.shicReqTo=String(q.to||'').slice(0,255);
    out.shicReqKey=String(q.key||'').slice(0,255);
    out.shicReqNote=String(q.note||'').slice(0,255);
    out.shicReqBy=String(q.by||'').slice(0,255);
    out.shicReqRce=String(q.rce||'').slice(0,255);
  }
  const a=(mon&&mon.apv)||null;
  if(!a)return out;
  out.shicApvState=String(a.state||'none');
  out.shicApvWaiting=((a.waiting||[]).join(', ')).slice(0,255);
  out.shicApvKey=apvMirrorKey(a).slice(0,255);
  /* A returned or a fully approved CE waits on nobody, so shicApvWaiting is
     empty and a flow reading only that has no one to notify. The estimator
     who submitted it is who has to act, or who wants to know; the note is
     what the approver said when sending it back, or who signed it off. */
  out.shicApvOwner=String(a.by||'').slice(0,255);
  out.shicApvNote=String(a.note||'').slice(0,255);
  return out;
}
/* A site that has not had "Repair lists & columns" run does not have these
   columns, and SharePoint rejects the WHOLE write for one it does not know.
   The approval trail is the thing that must not be lost, so on a rejection
   the write goes again carrying only the JSON -- exactly what it carried
   before these columns existed. The flow is a convenience; the record is not. */
let _apvColsMissing=false;
async function _monWrite(send,payload){
  if(_apvColsMissing)return await send(_stripApvCols(payload));
  try{return await send(payload);}
  catch(e){
    const m=e&&e.message||'';
    if(!/400|InvalidClientQuery|does not exist|Column/i.test(m))throw e;
    _apvColsMissing=true;
    console.warn('Monitoring approval columns are missing -- run SP Setup → "Repair lists & columns" to let notifications work. Writing without them.');
    return await send(_stripApvCols(payload));
  }
}
function _stripApvCols(p){
  const o={...p};
  ['shicApvState','shicApvWaiting','shicApvKey','shicApvOwner','shicApvNote','shicCENum','shicReqState','shicReqTo','shicReqKey','shicReqNote','shicReqBy','shicReqRce'].forEach(k=>{delete o[k];});
  return o;
}

/* ── SP Draft persistence ── */
async function dbSaveDraft(d){
  if(USE_SP||getSiteURL()){
    try{
      const existing=await spGet(spList('Drafts'),`Title eq '${(d.draftId||'').replace(/'/g,"''")}' `,'Id');
      const payload={Title:d.draftId,shicSavedBy:d.savedByName||'',shicData:JSON.stringify(d)};
      if(existing.length)await spWithRetry(()=>spPatch(spList('Drafts'),existing[0].Id,payload));
      else await spWithRetry(()=>spPost(spList('Drafts'),payload));
      return true;
    }catch(e){console.warn('dbSaveDraft:',e.message);}
  }
  lsPut('shic_draft_'+d.draftId,d,'this draft');
  return false;
}
async function dbGetDrafts(){
  if(USE_SP||getSiteURL()){
    try{
      /* Intentionally fetches ALL users' drafts — team-visibility feature.
         Each draftId embeds the owner username so there are no Title collisions.
         App.js gates resume/delete to owner + admin only. */
      const r=await spGet(spList('Drafts'),'','Id,Title,shicSavedBy,shicData,Modified');
      const out=r.map(x=>{try{return JSON.parse(x.shicData||'{}');}catch{return null;}}).filter(Boolean)
                 .sort((a,b)=>new Date(b.savedAt)-new Date(a.savedAt));
      /* `ok` distinguishes "SharePoint confirmed this list" from "we have
         nothing to show". Both used to be an empty array, so a failed query was
         indistinguishable from no drafts — and anything pruning local drafts on
         that basis would delete work that was never uploaded. Still an array,
         so existing callers are unaffected. */
      out.ok=true;
      return out;
    }catch(e){console.warn('dbGetDrafts:',e.message);}
  }
  const empty=[];
  empty.ok=false; /* not configured, or the query failed — confirms nothing */
  return empty;
}
async function dbDeleteDraft(draftId){
  if(USE_SP||getSiteURL()){
    try{
      const r=await spGet(spList('Drafts'),`Title eq '${(draftId||'').replace(/'/g,"''")}'`,'Id');
      /* EVERY match, not just the first. A retried POST (the write succeeded but
         the response never arrived) leaves two rows under one Title, and
         deleting one of them left the draft on screen after the CE was saved --
         looking exactly like the save had not worked. */
      for(const x of r)await spDelete(spList('Drafts'),x.Id).catch(_e=>logSwallowed('db:dbDeleteDraft',_e));
    }catch(e){console.warn('dbDeleteDraft:',e.message);}
  }
  try{localStorage.removeItem('shic_draft_'+draftId);}catch{}
}

/* ── SP Monitoring persistence — one item per CE ── */
/* Cache of ceId → SP item Id to avoid repeated GET lookups */
const _monSpIdCache = {};

/* Merge two status trails into one. Both sides appended to a copy that was
   read at startup, so concatenating would double every shared entry; an entry
   is the same entry when it records the same status at the same moment. */
function _monMergeLog(theirs,mine){
  const out=[],seen={};
  for(const h of [...(Array.isArray(theirs)?theirs:[]),...(Array.isArray(mine)?mine:[])]){
    if(!h||typeof h!=='object')continue;
    const k=String(h.status!=null?h.status:(h.text||''))+'|'+String(h.at||'')+'|'+String(h.by||'');
    if(seen[k])continue;
    seen[k]=1;out.push(h);
  }
  return out.sort((a,b)=>String(a.at||'').localeCompare(String(b.at||''))).slice(-60);
}
/* Save one CE's monitoring fields.

   `changed` names the fields this edit actually touched. Monitoring is one SP
   item per CE, so two people on two different CEs never collide -- but the
   write used to carry this browser's WHOLE field object for the CE, built from
   a copy read at startup. Two people on the SAME CE did collide: setting a
   status at 10am wrote back the deadline as it stood at 8am, quietly undoing
   whoever had changed it since. With `changed`, only those fields are taken
   from this browser and the rest of the row is left as the site has it.

   Without `changed` -- the import and migration paths -- the whole object is
   written, which is what those callers mean. */
async function dbSaveMonEntry(ceId, ceNum, monFields, changed){
  if(!(USE_SP||getSiteURL()))return false;
  try{
    const numId=Number(ceId);
    let spId=_monSpIdCache[ceId];
    let theirs=null,alsoWrite=[];
    /* Always read the row before writing it -- and take the same copy the
       table reads, the newest, when the CE has more than one. */
    if(!spId||(changed&&changed!=='ensure'&&changed.length)){
      try{
        const r=await _monRowsFor(numId,ceNum);
        if(r.length){
          const sorted=r.slice().sort((a,b)=>b.Id-a.Id);
          spId=sorted[0].Id;_monSpIdCache[ceId]=spId;
          alsoWrite=sorted.slice(1).map(x=>x.Id);
          try{theirs=sorted[0].shicMonData?JSON.parse(sorted[0].shicMonData):null;}catch(_e){logSwallowed('db:dbSaveMonEntry',_e);}
        }
      }catch(_e){if(!spId)throw _e;}
    }
    /* 'ensure' means the caller only needs the row to EXIST -- the attachment
       upload needs an item id to attach to. If the site already has one, its
       data is left exactly as it is rather than being replaced by whatever
       this browser happens to hold. */
    if(changed==='ensure'&&spId)return {ok:true,fields:theirs||monFields};
    let toWrite=monFields;
    if(changed&&changed!=='ensure'&&changed.length&&theirs&&typeof theirs==='object'){
      toWrite={...theirs};
      for(const k of changed)toWrite[k]=monFields[k];
      if(changed.indexOf('statusLog')>=0)toWrite.statusLog=_monMergeLog(theirs.statusLog,monFields.statusLog);
      /* Remarks from two people at once both stay in the trail, and the
         column shows whichever was written last. */
      if(changed.indexOf('remarksLog')>=0){
        toWrite.remarksLog=_monMergeLog(theirs.remarksLog,monFields.remarksLog);
        const last=toWrite.remarksLog[toWrite.remarksLog.length-1];
        if(last)toWrite.remarks=last.text||'';
      }
    }
    /* The approval summary, promoted out of the JSON onto plain columns so a
       Power Automate flow can read it -- and, through shicApvKey, tell a
       routing change from an estimator fixing a typo. The JSON stays the
       source of truth; these are a mirror of it and nothing reads them back. */
    const payload={shicMonData:JSON.stringify(toWrite),..._apvCols(toWrite,ceNum)};
    if(spId){
      try{
        await _monWrite(p=>spWithRetry(()=>spPatch(spList('Monitoring'),spId,p)),payload);
        /* The older copies of the same CE are written too, so whichever one
           a colleague's table happens to read says the same thing. */
        for(const other of alsoWrite){
          try{await _monWrite(p=>spPatch(spList('Monitoring'),other,p),payload);}catch(_e){console.warn('duplicate monitoring row '+other+' not updated:',_e.message);}
        }
      }catch(patchErr){
        /* 404 = item was deleted in SP; clear cache and create fresh */
        if(patchErr.message&&patchErr.message.includes('404')){
          delete _monSpIdCache[ceId];
          const created=await _monWrite(p=>spWithRetry(()=>spPost(spList('Monitoring'),p)),{Title:ceNum||String(ceId),shicCEId:numId,...payload});
          if(created&&created.Id)_monSpIdCache[ceId]=created.Id;
        }else throw patchErr;
      }
    }else{
      const created=await _monWrite(p=>spWithRetry(()=>spPost(spList('Monitoring'),p)),{Title:ceNum||String(ceId),shicCEId:numId,...payload});
      if(created&&created.Id)_monSpIdCache[ceId]=created.Id;
    }
    /* What was actually written, so the caller can show the row the site now
       holds rather than the one it hoped for. */
    return {ok:true,fields:toWrite};
  }catch(e){console.warn('dbSaveMonEntry:',e.message);return {ok:false,reason:e.message};}
}

/* Write just the info column of a saved CE. The approval's fingerprint is
   corrected right after a submit, and rewriting every line item to store one
   string risks the rows for nothing. */
async function dbPatchCEInfo(ceId,info){
  if(!(USE_SP||getSiteURL()))return false;
  try{
    const r=await spGet(spList('CEs'),`Id eq ${Number(ceId)}`,'Id');
    if(!r.length)return false;
    await spWithRetry(()=>spPatch(spList('CEs'),r[0].Id,{shicInfo:JSON.stringify(info||{})}));
    try{const loc=await _ceLoadLocal(ceId);if(loc)await cePut({...loc,info:info,ceNum:(info&&info.ceNum)||loc.ceNum});}catch(_e){logSwallowed('db:dbPatchCEInfo',_e);}
    return true;
  }catch(e){console.warn('dbPatchCEInfo:',e.message);return false;}
}

/* Signing, returning and moving a signatory change the approval trail, the signatures and the routing. They used to write the WHOLE CE back,
   which deletes and re-inserts every line item: two people acting in the same minute, or one delete failing, left both copies of the lines
   behind and the CE opened at a multiple of its real total. This writes only the three columns that hold the approval, from a fresh read.

   mutate({info, signatures, approvers}) returns {info, signatures?, approvers?} to write, or null to write nothing. Returns undefined when
   there is no SharePoint to write to (the caller keeps its own local path), {ok:true, ...} once written, {skipped:true, ...} when mutate
   declined. Throws when SharePoint refuses, so the caller can say so instead of showing a signature that was never stored. */
async function dbPatchCEApproval(ceId,mutate){
  if(!(USE_SP||getSiteURL())||typeof ceId!=='number')return undefined;
  const r=await spGet(spList('CEs'),`Id eq ${Number(ceId)}`,'Id,Title,shicInfo,shicMisc,shicApprovers');
  if(!r.length)throw new Error('the CE is not on SharePoint');
  const row=r[0];let info={},misc={},appr=[];
  try{info=row.shicInfo?JSON.parse(row.shicInfo)||{}:{};}catch(_){throw new Error('the saved header of '+row.Title+' could not be read');}
  try{misc=row.shicMisc?JSON.parse(row.shicMisc)||{}:{};}catch(_){throw new Error('the saved details of '+row.Title+' could not be read');}
  try{appr=row.shicApprovers?JSON.parse(row.shicApprovers)||[]:[];}catch(_){appr=[];}
  const cur={info,signatures:misc._signatures||{},approvers:appr};
  const nxt=mutate(cur);
  if(!nxt)return{skipped:true,...cur};
  const patch={shicInfo:JSON.stringify(nxt.info||info)};
  if(nxt.signatures){misc._signatures=nxt.signatures;patch.shicMisc=JSON.stringify(misc);}
  if(nxt.approvers)patch.shicApprovers=JSON.stringify(nxt.approvers);
  await spWithRetry(()=>spPatch(spList('CEs'),row.Id,patch));
  const out={ok:true,info:nxt.info||info,signatures:nxt.signatures||cur.signatures,approvers:nxt.approvers||cur.approvers};
  /* The copies kept on this device follow, or the next Load would open the CE as it was before the signature. */
  try{const loc=await _ceLoadLocal(ceId);if(loc)await cePut({...loc,info:{...(loc.info||{}),approval:out.info.approval},signatures:out.signatures,approvers:out.approvers,ceNum:(loc.info&&loc.info.ceNum)||loc.ceNum});}catch(_e){logSwallowed('db:dbPatchCEApproval',_e);}
  try{const num=String(row.Title||'');const c=LS.get('ce_cache:'+num);if(c)LS.set('ce_cache:'+num,{...c,info:{...(c.info||{}),approval:out.info.approval},signatures:out.signatures,approvers:out.approvers});}catch(_e){logSwallowed('db:dbPatchCEApproval',_e);}
  return out;
}

/* An admin corrects a saved CE's number. The CE row is renamed in place -- same id, so its lines, Monitoring row, approvals and attachments
   (all keyed by id) stay with it. The number is rewritten everywhere it is stored: the CE title, the number inside the saved header (read
   fresh from SharePoint, because the list in memory carries only part of it), the Monitoring row's title and shicCENum, and the offline copy.
   Returns {ok} or {ok:false, reason}. */
async function dbRenameCE(ceId,oldNum,newNum,by){
  if(!(USE_SP||getSiteURL()))return{ok:false,reason:'SharePoint is not connected'};
  try{
    const numId=Number(ceId);
    const r=await spGet(spList('CEs'),`Id eq ${numId}`,'Id,Title,shicInfo');
    if(!r.length)return{ok:false,reason:'the CE is not on the site'};
    if(String(r[0].Title||'').trim().toUpperCase()!==String(oldNum||'').trim().toUpperCase())return{ok:false,reason:'it is now '+r[0].Title+', not '+oldNum+' - reload the list'};
    /* Checked again here, at the site: the screen's own check can be a minute old, and two CEs under one number cannot be told apart. */
    const _clash=await spGet(spList('CEs'),`Title eq '${String(newNum).replace(/'/g,"''")}'`,'Id');
    if(_clash.some(x=>Number(x.Id)!==numId))return{ok:false,reason:String(newNum)+' is already used by another CE'};
    let info={};try{info=r[0].shicInfo?JSON.parse(r[0].shicInfo)||{}:{};}catch(_e){info={};}
    const was=Array.isArray(info.previousCeNums)?info.previousCeNums:[];
    info={...info,ceNum:newNum,previousCeNums:[...was,{num:String(oldNum),by:by||'',at:new Date().toISOString()}]};
    if(info.acceptedCeNum&&String(info.acceptedCeNum).toUpperCase()===String(oldNum).toUpperCase())info.acceptedCeNum=newNum;
    await spWithRetry(()=>spPatch(spList('CEs'),r[0].Id,{Title:newNum,shicInfo:JSON.stringify(info)}));
    /* The CE is renamed whether or not the Monitoring row follows: it is found by CE id, so a title or number that lags changes nothing
       but what the list's own view shows. shicCENum is missing on a site that has not been repaired, so retry without it. */
    try{
      const rows=await _monRowsFor(numId,oldNum);
      for(const m of rows){
        try{await spWithRetry(()=>spPatch(spList('Monitoring'),m.Id,{Title:newNum,shicCENum:newNum}));}
        catch(_e){await spWithRetry(()=>spPatch(spList('Monitoring'),m.Id,{Title:newNum}));}
      }
    }catch(e){logSwallowed('db:dbRenameCE',e);}
    try{const loc=await _ceLoadLocal(numId);if(loc)await cePut({...loc,info:{...(loc.info||{}),ceNum:newNum},ceNum:newNum});}catch(e){logSwallowed('db:dbRenameCE',e);}
    return{ok:true};
  }catch(e){console.warn('dbRenameCE:',e.message);return{ok:false,reason:e.message};}
}

/* The Cost Estimation team accepts a request: it stops being known by its RCE
   No. and gets a CE number. The CE row is renamed in place -- same id, so its
   Monitoring row, attachments and history stay with it -- and its Monitoring
   row is retitled to match. Returns {ok} or {ok:false, reason}. */
async function dbAcceptRequest(ceId,oldNum,newNum,info){
  if(!(USE_SP||getSiteURL()))return{ok:false,reason:'SharePoint is not connected'};
  try{
    const numId=Number(ceId);
    const r=await spGet(spList('CEs'),`Id eq ${numId}`,'Id');
    if(!r.length)return{ok:false,reason:'the request is not on the site'};
    await spWithRetry(()=>spPatch(spList('CEs'),r[0].Id,{Title:newNum,shicInfo:JSON.stringify(info||{})}));
    /* The CE is renamed whether or not the Monitoring title follows: the row is
       found by CE id, so a title that lags changes nothing but what is shown in
       the list's own view. */
    try{
      const rows=await _monRowsFor(numId,oldNum);
      for(const m of rows)await spWithRetry(()=>spPatch(spList('Monitoring'),m.Id,{Title:newNum}));
    }catch(e){logSwallowed('db:dbAcceptRequest',e);}
    try{const loc=await _ceLoadLocal(numId);if(loc)await cePut({...loc,info:info,ceNum:newNum});}catch(e){logSwallowed('db:dbAcceptRequest',e);}
    return{ok:true};
  }catch(e){console.warn('dbAcceptRequest:',e.message);return{ok:false,reason:e.message};}
}

/* Batch-save all entries (import / migration). histItems needed for ceNum lookup. */
/* onProgress(done, total) after each batch, so a caller can show it moving. Returns {saved, failed} -- a failed entry used to vanish into
   logSwallowed, so a run where SharePoint refused every row looked like a clean save. */
async function dbSaveMonAll(monData, histItems, onProgress){
  if(!(USE_SP||getSiteURL()))return {saved:0,failed:0};
  const ceNumMap={};
  for(const h of(histItems||[])){ceNumMap[h.id]=h.info?.ceNum||h.ceNum||String(h.id);}
  const entries=Object.entries(monData);
  const BATCH=3;
  let saved=0,failed=0;
  for(let i=0;i<entries.length;i+=BATCH){
    const chunk=entries.slice(i,i+BATCH);
    await Promise.all(chunk.map(([ceId,fields])=>dbSaveMonEntry(ceId,ceNumMap[ceId]||String(ceId),fields).then(()=>{saved++;}).catch(_e=>{failed++;logSwallowed('db:dbSaveMonAll',_e);})));
    if(onProgress)try{onProgress(Math.min(i+BATCH,entries.length),entries.length);}catch(_e){logSwallowed('db:dbSaveMonAll',_e);}
    if(i+BATCH<entries.length)await new Promise(r=>setTimeout(r,500));
  }
  return {saved,failed};
}


/* ── duplicate Monitoring rows ──
   A CE is supposed to have one row. Two is how a status change looked like it
   reverted: the table read the newest copy and every save wrote the oldest.
   Both sides take the newest now, so duplicates are harmless -- but they
   double the list, slow every save, and the older copy may still hold changes
   nobody ever saw. These two find them and fold them back into one. */
/* How full each SharePoint list is. Past 5,000 items SharePoint refuses a filter on any column that is not indexed, and the CE lists grow
   with every CE saved; the app reads around it (see the threshold fallbacks), but slowly, and nothing told anyone it was coming. The
   warning starts at 4,000, which leaves time to archive or index before it bites. */
const SP_LIST_LIMIT=5000,SP_LIST_WARN=4000;
const SP_SIZE_LISTS=['CEs','CE_MP','CE_Resources','CE_Documents','Monitoring','Masterlist','SowLib','Companies','Drafts','AuditLog','ML_Imports','Users'];
function spSizeLevel(n){return typeof n!=='number'?'unknown':n>=SP_LIST_LIMIT?'over':n>=SP_LIST_WARN?'near':'ok';}
async function dbSpListSizes(){
  if(!(USE_SP||getSiteURL()))return [];
  const out=[];
  for(const k of SP_SIZE_LISTS){
    const name=spList(k);
    try{const n=await spItemCount(name);out.push({key:k,name,count:n,level:spSizeLevel(n)});}
    catch(e){out.push({key:k,name,count:null,level:'unknown',error:e.message});}
  }
  return out;
}
/* The columns the app filters on, per list: the ones SP Setup > Repair lists & columns indexes. Read only. */
const SP_INDEX_CHECKS=[['CEs','Title'],['CE_MP','shicCEId'],['CE_Resources','shicCEId'],['CE_Documents','shicCEId'],['Monitoring','shicCEId'],['Monitoring','shicCENum'],['Drafts','Title'],['ML_Imports','Title']];
async function dbSpIndexStatus(){
  if(!(USE_SP||getSiteURL()))return [];
  const out=[];
  for(const [k,col] of SP_INDEX_CHECKS){
    try{out.push({key:k,col,indexed:await spFieldIndexed(spList(k),col)});}
    catch(e){out.push({key:k,col,indexed:undefined,error:e.message});}
  }
  return out;
}
/* Once a day, for an admin: say so if a list is close to the limit or past it. */
async function dbWarnSpListSizes(){
  const today=new Date().toISOString().slice(0,10);
  if(LS.get('sp_size_checked')===today)return null;
  const sizes=await dbSpListSizes();
  if(!sizes.length)return null;
  if(sizes.some(s=>s.level!=='unknown'))LS.set('sp_size_checked',today);
  const hot=sizes.filter(s=>s.level==='near'||s.level==='over');
  if(hot.length)setTimeout(()=>(window._shicToast||console.warn)('SharePoint list size: '+hot.map(s=>s.key+' '+s.count.toLocaleString()).join(', ')+' of the 5,000-item limit. Past it, filters on columns that are not indexed stop working. Admin panel > SharePoint list sizes shows them all.',true),600);
  return hot;
}
async function dbFindMonDuplicates(){
  if(!(USE_SP||getSiteURL()))return [];
  const r=(await spGet(spList('Monitoring'),'','Id,Title,shicCEId,shicMonData')).filter(x=>x.Title!=='config');
  const by={};
  r.forEach(it=>{const cid=String(it.shicCEId);if(!cid||cid==='null'||cid==='0')return;(by[cid]=by[cid]||[]).push(it);});
  return Object.keys(by).filter(cid=>by[cid].length>1).map(cid=>{
    const rows=by[cid].slice().sort((a,b)=>b.Id-a.Id);
    const parse=x=>{try{return x.shicMonData?JSON.parse(x.shicMonData):{};}catch(_e){return {};}};
    return {ceId:cid,title:rows[0].Title||cid,keep:rows[0].Id,drop:rows.slice(1).map(x=>x.Id),
      rows:rows.map(x=>({Id:x.Id,data:parse(x)}))};
  });
}
/* Everything the two copies know, in one row. The copy the table has been
   showing wins where they disagree, EXCEPT on the status: a change written to
   the other copy and never seen is the one being rescued here, so the later
   of the two stamps is the one that stands. Both trails are kept. */
function _monMergeRow(keep,other){
  const k=keep||{},o=other||{};
  const out={...o,...k};
  const kAt=Date.parse(k.statusChangedAt||'')||0,oAt=Date.parse(o.statusChangedAt||'')||0;
  if(o.status&&oAt>kAt){out.status=o.status;out.statusChangedAt=o.statusChangedAt;out.statusChangedBy=o.statusChangedBy||'';}
  const sl=_monMergeLog(o.statusLog,k.statusLog);if(sl.length)out.statusLog=sl;
  const rl=_monMergeLog(o.remarksLog,k.remarksLog);
  if(rl.length){out.remarksLog=rl;const last=rl[rl.length-1];if(last&&last.text)out.remarks=last.text;}
  return out;
}
/* Fold each group into its newest row, then delete the copies. onStep is told
   what happened to every CE, so the panel can show the work as it goes. */
async function dbTidyMonDuplicates(groups,onStep){
  let merged=0,dropped=0,failed=0;
  for(const g of groups||[]){
    try{
      let data=(g.rows[0]||{}).data||{};
      for(const r of g.rows.slice(1))data=_monMergeRow(data,r.data||{});
      await spWithRetry(()=>spPatch(spList('Monitoring'),g.keep,{shicMonData:JSON.stringify(data)}));
      merged++;
      for(const id of g.drop){
        await spWithRetry(()=>spDelete(spList('Monitoring'),id));
        dropped++;delete _monSpIdCache[g.ceId];
        await new Promise(r=>setTimeout(r,120));
      }
      if(onStep)onStep({ceId:g.ceId,title:g.title,ok:true,kept:g.keep,dropped:g.drop.length,status:data.status||''});
    }catch(e){failed++;if(onStep)onStep({ceId:g.ceId,title:g.title,ok:false,reason:e.message});}
  }
  return {merged,dropped,failed};
}
async function dbGetMon(){
  if(!(USE_SP||getSiteURL()))return null;
  try{
    /* Fetch all per-CE items */
    /* No $filter: Title is not indexed and 'ne' cannot use an index anyway, so
       on a list past 5,000 rows this read was refused outright and the whole
       Monitoring table failed to load. An unfiltered paged read is always
       allowed; the legacy config row is dropped here instead. */
    const r=(await spGet(spList('Monitoring'),'','Id,Title,shicCEId,shicMonData,Modified')).filter(x=>x.Title!=='config');
    if(r.length){
      const data={};let latest=null;const seen={};let dups=0;
      for(const item of r){
        const cid=String(item.shicCEId);
        if(cid&&cid!=='null'&&cid!=='0'&&item.shicMonData){
          /* A CE with two rows in the list is how a status change came to
             "revert": the read showed one row and the write went to the
             other. Both sides now take the same one -- the newest -- and a
             save writes every copy, so the two cannot drift apart. */
          if(seen[cid]!=null){dups++;if(item.Id<seen[cid])continue;}
          seen[cid]=item.Id;
          try{data[cid]=JSON.parse(item.shicMonData);_monSpIdCache[cid]=item.Id;}catch(_e){logSwallowed('db:dbGetMon',_e);}
        }
        if(!latest||item.Modified>latest)latest=item.Modified;
      }
      if(dups)console.warn('dbGetMon: '+dups+' duplicate monitoring row(s); the newest of each is used');
      if(Object.keys(data).length)return{data,modifiedAt:latest};
      /* Items exist but none carried readable shicMonData. This is NOT an empty
         list — it usually means the shicMonData column is missing or unpopulated
         (Note-column creation failed with a 400 until 3fc4b1b), or the results
         were permission-trimmed. Callers must keep their local copy. */
      return{data:{},modifiedAt:latest,parseFailed:true,itemCount:r.length};
    }
    /* No per-CE items at all — check legacy blob */
    const legacy=await spGet(spList('Monitoring'),"Title eq 'config'",'Id,shicMonData,Modified');
    if(legacy.length&&legacy[0].shicMonData){
      try{return{data:JSON.parse(legacy[0].shicMonData),modifiedAt:legacy[0].Modified,legacy:true};}catch(_e){logSwallowed('db:dbGetMon',_e);}
    }
    /* The list really is empty: the request succeeded and returned no items. */
    return{data:{},modifiedAt:null,empty:true,definitive:true};
  }catch(e){console.warn('dbGetMon:',e.message);}
  return null; /* null = fetch failed, keep local cache */
}

/* ── Sync status helpers ── */
let _syncStatus={sp:'unknown',lastSyncAt:null,dirty:false,stale:false,masterlist:'unknown',monitoring:'unknown',drafts:'unknown',sowlib:'unknown'};
function getSyncStatus(){return _syncStatus;}
function setSyncStatus(patch){_syncStatus={..._syncStatus,...patch};window.dispatchEvent(new Event('shic:sync:updated'));}

/* &#9472;&#9472; Offline queue &#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472; */
let _isOnline=navigator.onLine,_spQueue=[],_qRunning=false;
async function _flushQ(){if(_qRunning||!_isOnline||!_spQueue.length)return;_qRunning=true;while(_spQueue.length&&_isOnline){const{fn,res,rej}=_spQueue.shift();try{res(await fn());}catch(e){rej(e);}}_qRunning=false;}
window.addEventListener('online',()=>{_isOnline=true;_flushQ();window.dispatchEvent(new Event('shic-online'));});
window.addEventListener('offline',()=>{_isOnline=false;window.dispatchEvent(new Event('shic-offline'));});

/* &#9472;&#9472; Auto-lock &#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472; */
let _lockTimer=null;
function resetLockTimer(fn){clearTimeout(_lockTimer);if(fn)_lockTimer=setTimeout(fn,30*60*1000);}
['click','keydown','touchstart'].forEach(ev=>window.addEventListener(ev,()=>resetLockTimer(window._shicLock),{passive:true}));

/* &#9472;&#9472; Storage obfuscation &#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472; */
/* Legacy decoder only — reads old XOR+btoa encoded values for migration */
const _lsK=()=>{try{const k=localStorage.getItem('shic:_sk');return k||'shic2026';}catch{return'shic2026';}};
const _d=(s)=>{try{const k=_lsK(),b=atob(s);return Array.from(b,(c,i)=>String.fromCharCode(c.charCodeAt(0)^k.charCodeAt(i%k.length))).join('');}catch{return s;}};

/* Write to this device and SAY SO when it fails.
   Several saves were `try { localStorage.setItem(..) } catch {}`: when the browser's storage was full or blocked, the draft or the
   Scope Library edit was simply not kept on the device and nothing said so -- the person carried on believing it was. This tries the
   write, frees cached CEs once if the cause is space, and otherwise tells the person (once per kind of data per session), because the
   device copy is what they would be relying on if SharePoint is out of reach. Returns true when the value was kept. `what` is a
   phrase for the message: 'this draft', 'the Scope Library'. */
const _isQuotaErr = e => !!e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014);
const _lsPutTold = {};
function lsPut(fullKey, value, what) {
  let err = null;
  try { localStorage.setItem(fullKey, JSON.stringify(value)); return true; } catch (e) { err = e; }
  if (_isQuotaErr(err)) {
    try { if (LS.pruneCeCache(20)) { localStorage.setItem(fullKey, JSON.stringify(value)); return true; } } catch (e2) { err = e2; }
  }
  logSwallowed('db:lsPut:' + fullKey, err);
  const w = what || 'this change';
  if (!_lsPutTold[w]) {
    _lsPutTold[w] = true;
    setTimeout(() => (window._shicToast || console.warn)('Could not keep ' + w + ' on this device (' + (_isQuotaErr(err) ? 'its storage is full' : 'the browser blocked it') +
      '). Do not rely on this device for it: save to SharePoint or export a backup.', true), 100);
  }
  return false;
}

/* &#9472;&#9472; localStorage helper &#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472; */
const LS = {
  get: k => {
    try {
      const v = localStorage.getItem('shic:' + k);
      if (!v) return null;
      // Plain JSON first (new format), then legacy XOR+btoa fallback
      try { return JSON.parse(v); } catch { try { return JSON.parse(_d(v)); } catch { return null; } }
    } catch { return null; }
  },
  set: (k, v) => {
    try {
      localStorage.setItem('shic:' + k, JSON.stringify(v));
      /* Quota guard. This used to re-read and measure EVERY key on every single
         write until the warning fired — megabytes of string reads per save and
         per 3-minute autosave. Now it samples at most once a minute. */
      if (!window._lsWarnShown && Date.now() - (window._lsLastScan || 0) > 60000) {
        window._lsLastScan = Date.now();
        try {
          const u = LS.usage();
          if (u.total > LS.WARN_AT) {
            /* This used to say the storage was almost full and leave it at
               that. Nothing cleared anything until a write actually failed,
               so the same warning came back every session with the same
               number behind it and nothing anyone could do about it.
               The cached CEs are the one thing here that can go: they are a
               copy of what SharePoint holds and are fetched again when a CE
               is opened. Clear them first, then say what happened -- and if
               the space is being held by something that cannot be thrown
               away, say what that is instead of asking for a guess. */
            const freed = LS.pruneCeCache(40);
            const after = freed ? LS.usage() : u;
            if (freed && after.total <= LS.WARN_AT) {
              setTimeout(() => (window._shicToast||console.warn)('Storage was almost full, so ' + freed + ' cached CE(s) were cleared (' +
                LS.kb(u.total - after.total) + ' freed). They are fetched from SharePoint again when opened.'), 500);
            } else {
              window._lsWarnShown = true;
              setTimeout(() => (window._shicToast||console.warn)('Storage almost full (' + LS.kb(after.total) + ' of about ' + LS.kb(LS.LIMIT) + ', ' + Math.round(after.total / LS.LIMIT * 100) + '%). ' +
                (freed ? freed + ' cached CE(s) cleared and it is still full. ' : '') +
                'Most of it is ' + after.top.name + ' (' + LS.kb(after.top.bytes) + (after.top.note ? ': ' + after.top.note : '') + '). Sync to SharePoint or export a backup.', true), 500);
            }
          }
        } catch(_e){logSwallowed('db:resetLockTimer',_e);}
      }
    } catch (e) {
      if (_isQuotaErr(e)) {
        /* Free the most expendable thing we hold — per-CE caches — and retry
           once, so a full disk degrades instead of losing the write outright. */
        const freed = LS.pruneCeCache(20);
        if (freed) {
          try { localStorage.setItem('shic:' + k, JSON.stringify(v)); return; } catch (_e2) {}
        }
        if (!window._lsFullShown) { window._lsFullShown = true; setTimeout(() => (window._shicToast||console.error)('Storage full! Export a backup or connect SharePoint to free space.', true), 100); }
      } else {
        logSwallowed('db:LS.set:' + k, e);
        if (!window._lsBlockedShown) { window._lsBlockedShown = true; setTimeout(() => (window._shicToast||console.error)('This browser is blocking saves on this device. Work is not being kept locally: save to SharePoint or export a backup.', true), 100); }
      }
    }
  },
  /* usage() counts two bytes a character, the way the browser does, but a browser's limit is about five million CHARACTERS: ten million of
     these units. Warning at four million said "full" at a fifth of the way there, on a browser that was working normally. It now speaks at
     80% of the real limit. */
  LIMIT: 10 * 1024 * 1024,
  WARN_AT: 8 * 1024 * 1024,
  kb: n => Math.round(n / 1024).toLocaleString('en-US') + ' KB',
  /* What is being held, and by what. A number on its own -- "4102 KB" -- tells
     nobody which of the things the app keeps is the one filling the browser. */
  usage: () => {
    const groups = {}; let total = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i); if (!k) continue;
        const n = ((localStorage.getItem(k) || '').length + k.length) * 2;
        total += n;
        const name = k.indexOf('shic:ce_cache:') === 0 ? 'cached CEs'
          /* Drafts are kept as shic_draft_<id> (underscore, no colon: see saveDraft), which the old test for 'shic:draft' never matched, so
             every draft -- about 40 KB each -- was counted as 'other settings' and the warning could not say what was filling the browser. */
          : (k.indexOf('shic_draft_') === 0 || k.indexOf('shic:draft') === 0) ? 'unsaved drafts'
          : k === 'sy3:sowlib' ? 'the scope library'
          : k === 'shic:monitoring' ? 'monitoring data'
          : k === 'shic:wallpaper' ? 'the wallpaper'
          : k.indexOf('shic:my_sig') === 0 ? 'signatures'
          : k.indexOf('shic:refdata:') === 0 ? 'reference data'
          : k === 'shic:history' || k === 'shic:local_history' || k === 'shic:od_history' ? 'the CE list'
          : k === 'shic:masterlist' ? 'the masterlist'
          : k === 'shic:ml_trash' ? 'the masterlist trash'
          : k === 'shic:auditlog' ? 'the audit log'
          : 'other settings';
        groups[name] = (groups[name] || 0) + n;
      }
    } catch(_e){logSwallowed('db:resetLockTimer',_e);}
    const top = Object.keys(groups).sort((a, b) => groups[b] - groups[a])[0] || 'other settings';
    /* For the two that are lists, say how many rows: "1,360 KB" does not say whether that is a few thousand ordinary items or a few
       hundred carrying something large, which is the first thing to know. Only the top group is counted, and only when it is asked for. */
    let note = '';
    try {
      const key = top === 'the masterlist' ? 'shic:masterlist' : top === 'the masterlist trash' ? 'shic:ml_trash' : '';
      if (key) {
        const v = JSON.parse(localStorage.getItem(key) || 'null');
        if (Array.isArray(v)) note = v.length.toLocaleString('en-US') + ' deleted items';
        else if (v && typeof v === 'object') {
          const secs = Object.keys(v).filter(x => Array.isArray(v[x]));
          note = secs.reduce((n, x) => n + v[x].length, 0).toLocaleString('en-US') + ' items (' + secs.map(x => x + ' ' + v[x].length).join(', ') + ')';
        }
      }
    } catch(_e){logSwallowed('db:usageNote',_e);}
    return { total, groups, top: { name: top, bytes: groups[top] || 0, note } };
  },
  /* ce_cache: holds one full CE per saved estimate. Only a cache -- every entry
     is refetched from SharePoint on demand -- so it is bounded two ways:

       keep      how many, newest first (by savedAt)
       maxBytes  how much. COUNT alone was not a bound: a CE carrying its
                 signature images is 150-330 KB, so sixty of them is 3.5 MB and
                 the warning came back every session however many were cleared.

     A record marked local exists only in this browser and is never evicted,
     whatever the budget says. Returns how many were removed. */
  pruneCeCache: (keep = 60, maxBytes = 1.2 * 1024 * 1024) => {
    try {
      const entries = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || key.indexOf('shic:ce_cache:') !== 0) continue;
        const raw = localStorage.getItem(key) || '';
        let when = 0, local = false;
        try { const v = JSON.parse(raw) || {}; when = new Date(v.savedAt || 0).getTime() || 0; local = v._syncState === 'local'; } catch(_e){logSwallowed('db:resetLockTimer',_e);}
        entries.push({ key, when, local, bytes: (raw.length + key.length) * 2 });
      }
      entries.sort((a, b) => b.when - a.when);
      let kept = 0, used = 0;
      const doomed = [];
      for (const e of entries) {
        if (e.local) continue;
        if (kept < keep && used + e.bytes <= maxBytes) { kept++; used += e.bytes; }
        else doomed.push(e);
      }
      doomed.forEach(e => { try { localStorage.removeItem(e.key); } catch (_e) {} });
      return doomed.length;
    } catch (_e) { return 0; }
  }
};

/* One-time migration: rewrite legacy XOR+btoa keys as plain JSON to reclaim ~33% space */
(function migrateLSEncoding() {
  try {
    if (localStorage.getItem('shic:_migv2')) return;
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith('shic:')) keys.push(k); }
    for (const fullKey of keys) {
      const raw = localStorage.getItem(fullKey);
      if (!raw) continue;
      try { JSON.parse(raw); } catch {
        try { const dec = _d(raw); JSON.parse(dec); localStorage.setItem(fullKey, dec); } catch {}
      }
    }
    localStorage.setItem('shic:_migv2', '1');
  } catch(_e){logSwallowed('db:migrateLSEncoding',_e);}
})();
/* True when the last dbGetUsers could not read SharePoint and fell back to the
   handful of accounts cached on this machine. The login screen needs to tell
   those apart: an unread user list looks identical to "no such account", and
   reporting "Account not found" to someone whose account plainly exists sends
   them hunting for the wrong problem. */
let _userListStale=false;
/* Separate from stale-because-offline. A refusal never fixes itself: the person
   keeps working against a local copy that drifts further from SharePoint every
   day, and nothing on screen says why. This is what "accounts do not sync until
   you make them an admin" looks like from the inside. */
let _userListDenied=false;
function userListIsStale(){return _userListStale;}
function userListDenied(){return _userListDenied;}
async function dbGetUsers(){if(USE_SP||getSiteURL()){try{const r=await spGet(spList('Users'),'','Id,Title,shicName,shicHash,shicRole,shicStatus,shicEmail,Created');_userListStale=false;_userListDenied=false;return r.filter(u=>u&&u.Title).map(u=>({id:u.Id,username:u.Title,name:u.shicName||'',hash:u.shicHash||'',role:u.shicRole||'user',status:u.shicStatus||'pending',email:u.shicEmail||'',createdAt:u.Created}));}catch(e){console.warn('dbGetUsers:',e.message);_userListStale=true;_userListDenied=spDenied(e);if(_userListDenied){try{window.dispatchEvent(new CustomEvent('shic-sp-denied',{detail:{list:spList('Users'),op:'read'}}));}catch(_e){}}}}else{_userListStale=false;_userListDenied=false;}return(LS.get('users')||[]).filter(u=>u&&u.username);}

/* Which lists this signed-in account can actually read and write.
   Every call the app makes runs on the user's own delegated token -- there is
   no service identity -- so "it works for me" tells you nothing about whether
   it works for them. This answers that per list, per person. The write probe
   creates one row and deletes it again; on a list where the account can create
   but not delete, the row is left behind and named in the result rather than
   hidden. */
const SP_PROBE_LISTS=[['Users','the sign-in list — everyone needs this'],
  ['CEs','saving a CE'],['CE_MP','manpower rows'],['CE_Resources','tools / consumables / PPE rows'],
  ['Monitoring','the CE Monitoring tab'],['Drafts','shared drafts'],['AuditLog','the audit trail'],
  ['Masterlist','rates'],['SowLib','the Scope Library'],['Companies','issuing companies'],
  ['ML_Imports','document analysis']];
async function spCheckAccess(onProgress){
  const out=[];
  for(let i=0;i<SP_PROBE_LISTS.length;i++){
    const [key,why]=SP_PROBE_LISTS[i];
    const name=spList(key);
    const row={list:name,why,read:'?',write:'?',note:'',leftover:0};
    onProgress&&onProgress({name,i,total:SP_PROBE_LISTS.length});
    try{await spGet(name,'','Id');row.read='yes';}
    catch(e){row.read=spDenied(e)?'DENIED':'error';row.note=String(e.message||e).slice(0,120);}
    if(row.read==='yes'){
      let created=null;
      try{created=await spPost(name,{Title:'__shic_access_probe__'});row.write='yes';}
      catch(e){row.write=spDenied(e)?'DENIED':'error';if(!row.note)row.note=String(e.message||e).slice(0,120);}
      if(created&&created.Id!==undefined){
        try{await spDelete(name,created.Id);}
        catch(_e){row.leftover=created.Id;row.note='probe row '+created.Id+' could not be deleted — this account can add but not remove rows';}
      }
    }
    out.push(row);
  }
  return out;
}
/* On a SharePoint install this must NOT fall back to a local write. The Users
   list is where admins approve people; a locally written account is invisible
   there and never syncs, so registering offline showed the "request submitted"
   screen for a request nobody would ever receive. Fail loudly instead — the
   caller reports it and the person can try again on the network. Accounts are
   also the one thing an offline queue cannot help with: approval has to happen
   centrally. */
async function dbCreateUser(u){if(USE_SP||getSiteURL()){const r=await spPost(spList('Users'),{Title:u.username,shicName:u.name,shicHash:u.hash,shicRole:u.role,shicStatus:u.status,shicEmail:u.email||''});return{...u,id:r.Id};}const all=LS.get('users')||[];const nu={...u,id:Date.now()};LS.set('users',[...all,nu]);return nu;}
/* Mirrors the change into the local cache so a password change does not leave a
   stale hash that would let the old password keep working offline. Only touches
   a user already cached here -- it never adds one.

   On a SharePoint install the remote write happens FIRST and its failure is
   propagated. It used to write locally first and swallow the failure, which
   diverged the two stores in the worst possible direction: a password change
   reported "changed successfully" while SharePoint kept the old hash, so the
   NEW password worked offline and the OLD one still worked online. Approving a
   user had the same shape -- the admin saw success and the account stayed
   pending for everyone else. */
/* The owner role moves by dbTransferOwnership / dbClaimOwnership alone, which
   validate first and then set `_ownership`. Any other code path that writes
   `role:'owner'`, or strips it off the current owner, is a bug -- that is
   exactly how LocalToSPSync came to PATCH shicRole from an editable local
   cache and hand the owner role back to whoever held it in that browser.

   This is a guard against wrong code, NOT a security boundary: the console can
   pass `_ownership` as easily as the real callers can. The boundary is
   SharePoint's Users list permissions, as the ownership block below says. */
async function dbUpdateUser(id,data,opts){
  if(data&&data.role!==undefined&&!(opts&&opts._ownership)){
    if(isOwnerRole(data.role))
      throw new Error('dbUpdateUser: the owner role is granted by transfer only. Use dbTransferOwnership or dbClaimOwnership.');
    const known=(()=>{try{return LS.get('users')||[];}catch(_){return [];}})();
    const target=known.find(u=>u&&u.id===id);
    if(target&&isOwnerRole(target.role))
      throw new Error('dbUpdateUser: the owner cannot be demoted directly. Transfer ownership instead.');
  }
  const mirror=()=>{try{const cur=LS.get('users')||[];if(cur.some(u=>u.id===id))LS.set('users',cur.map(u=>u.id===id?{...u,...data}:u));}catch(_){logSwallowed('db:dbUpdateUser',_);}};
  if(USE_SP||getSiteURL()){
    /* Every editable field must be mapped. shicEmail was missing, so editing a
       user's email patched nothing and silently reported success — the change
       appeared locally, vanished on the next SharePoint read, and never
       reached anyone else. */
    const sp={};if(data.status!==undefined)sp.shicStatus=data.status;if(data.role!==undefined)sp.shicRole=data.role;if(data.hash!==undefined)sp.shicHash=data.hash;if(data.name!==undefined)sp.shicName=data.name;if(data.email!==undefined)sp.shicEmail=data.email;
    /* A patch that maps to nothing is a silent no-op; say so rather than
       reporting a success that changed nothing. */
    if(!Object.keys(sp).length)throw new Error('dbUpdateUser: no updatable field in '+JSON.stringify(Object.keys(data)));
    await spPatch(spList('Users'),id,sp);
    mirror();
    return;
  }
  mirror();
  LS.set('users',(LS.get('users')||[]).map(u=>u.id===id?{...u,...data}:u));
}
/* Was called by the Admin panel's Delete button but never defined anywhere, so
   deleting a user threw a ReferenceError and the user stayed. */
async function dbDeleteUser(id){
  if(USE_SP||getSiteURL()){
    try{ await spWithRetry(()=>spDelete(spList('Users'),id)); }
    catch(e){ console.warn('dbDeleteUser:',e.message); throw e; }
  }
  LS.set('users',(LS.get('users')||[]).filter(u=>u.id!==id));
}
/* Look up a single CE by number. Save used to pull the entire history (800+
   rows) just to check whether one Title already existed, which made every save
   wait on a full list fetch. This asks SharePoint for the one row instead. */
/* EVERY CE number in use, whoever saved it.
   =========================================
   dbGetHistory filters a non-admin to `shicSavedBy eq '<user>'`, which is
   right for the CE list -- an estimator's work is their own -- and wrong for
   picking the next number. Allocating from a list that cannot see other
   people's CEs hands the same number to two estimators on the same prefix,
   and neither finds out until one of them has finished the estimate and the
   save is refused.

   Titles only, and no user filter. A CE number is an identifier, not content:
   dbFindCEByNum already reads other users' Titles to catch exactly this
   collision, so nothing new is exposed here. */
async function dbGetCeNumbers(){
  if(USE_SP||getSiteURL()){
    try{
      const r=await spGet(spList('CEs'),'','Title');
      return (r||[]).map(x=>String(x.Title||'')).filter(Boolean);
    }catch(e){ console.warn('dbGetCeNumbers:',e.message); }
  }
  /* Offline, the local cache is all there is. It holds only what this browser
     has seen, so the number may still collide -- the check on save is what
     catches that, and it is the reason that check exists. */
  try{ return (LS.get('history')||[]).map(h=>String((h.info&&h.info.ceNum)||h.ceNum||'')).filter(Boolean); }
  catch(_e){ return []; }
}
/* Another company's CE already holding this sequence number (SHIC vs SY3).
   The same prefix is not a clash here -- that is the CE itself or its
   revision, which dbFindCEByNum and Revise already handle. */
async function dbFindCESeqClash(ceNum,known){
  const me=ceSeqOf(ceNum);if(!me)return null;
  const other=t=>{const s=ceSeqOf(t);return !!s&&s.seq===me.seq&&s.prefix!==me.prefix;};
  if(USE_SP||getSiteURL()){
    try{
      const tail='-CE-'+me.seq;
      const r=await spGet(spList('CEs'),"substringof('"+tail+"',Title)",'Id,Title,shicSavedBy,shicSavedAt');
      const hit=(r||[]).find(x=>other(x.Title));
      if(hit)return{id:hit.Id,ceNum:hit.Title,savedBy:hit.shicSavedBy||'',savedAt:hit.shicSavedAt||''};
    }catch(e){console.warn('dbFindCESeqClash:',e.message);}
  }
  const loc=[...(known||[]),...(LS.get('history')||[]).map(h=>(h.info&&h.info.ceNum)||h.ceNum)].find(other);
  return loc?{ceNum:loc,savedBy:'',savedAt:''}:null;
}
async function dbFindCEByNum(ceNum){
  const t=String(ceNum||'').trim();
  if(!t)return null;
  if(USE_SP||getSiteURL()){
    try{
      const r=await spGet(spList('CEs'),`Title eq '${t.replace(/'/g,"''")}'`,'Id,Title,shicSavedBy,shicSavedAt');
      if(r&&r.length)return{id:r[0].Id,ceNum:r[0].Title,savedBy:r[0].shicSavedBy||'',savedAt:r[0].shicSavedAt||''};
      return null;
    }catch(e){ console.warn('dbFindCEByNum:',e.message); /* fall through to local */ }
  }
  const all=LS.get('history')||[];
  const hit=all.find(h=>(((h.info&&h.info.ceNum)||h.ceNum||'')+'').trim().toUpperCase()===t.toUpperCase());
  if(hit)return{id:hit.id,ceNum:t,savedBy:hit.savedBy||'',savedAt:hit.savedAt||'',_imported:hit._imported};
  /* Also consult the offline archive: history holds summaries after a sync and
     may have been pruned, so a CE saved offline could otherwise look unused and
     let a second CE claim the same number. */
  try{
    const rec=await ceGet(t);
    if(rec)return{id:rec.id,ceNum:t,savedBy:rec.savedBy||'',savedAt:rec.savedAt||'',_imported:rec._imported};
  }catch(_){logSwallowed('db:dbFindCEByNum',_);}
  return null;
}
/* keep(id): a CE someone else saved that is still this user's to see -- a request assigned to them or received by them. Without it a non-admin only ever got their own saves, so an assigned request never reached the estimator. */
const _histCols='Id,Title,shicType,shicClient,shicDesc,shicTotal,shicSavedBy,shicSavedAt,shicInfo';
const _histRow=h=>{let pi={};try{pi=h.shicInfo?JSON.parse(h.shicInfo)||{}:{};}catch(_){pi={};}return{id:h.Id,ceNum:h.Title,ceType:h.shicType,client:h.shicClient||'',grand:h.shicTotal||0,savedBy:h.shicSavedBy||'',savedAt:h.shicSavedAt||h.Created,info:{...(pi.request?pi:{}),ceNum:h.Title,client:h.shicClient||pi.client||'',description:h.shicDesc||pi.description||''}};};
/* Just these CEs, by Id: the few a person is waiting to sign, fetched when the full list could not be read. */
async function dbGetHistoryByIds(ids){const n=(ids||[]).map(Number).filter(Number.isFinite);if(!n.length||!(USE_SP||getSiteURL()))return [];const r=await _spGetTolerant(spList('CEs'),n.map(i=>`Id eq ${i}`).join(' or '),_histCols);return r.map(_histRow);}
async function dbGetHistory(username,isAdmin,keep){if(USE_SP||getSiteURL()){try{const f=(isAdmin||keep)?"":`shicSavedBy eq '${String(username||'').replace(/'/g,"''")}'`;/* shicInfo rides along: it says whether a row is a logged request, whether it has been accepted and how its review stands, which the list needs to offer Review. Only a request keeps it: the rest of the list stays as small as it was, since this list is cached on the device. Tolerant, because the column is optional on older sites. */const r=await _spGetTolerant(spList('CEs'),f,'Id,Title,shicType,shicClient,shicDesc,shicTotal,shicSavedBy,shicSavedAt,shicInfo');window.shicHistErr='';return r.map(_histRow).filter(h=>isAdmin||h.savedBy===username||(keep&&keep(h.id)));}catch(e){console.warn('dbGetHistory:',e.message);window.shicHistErr=e.message||'SharePoint did not answer';}}const all=LS.get('history')||[];return isAdmin?all:all.filter(h=>h.savedBy===username||(keep&&keep(h.id)));}
/* A consolidated crew row carries `shares` -- what each scope task originally
   asked for -- so the SOW Breakdown can split the merged cost back across the
   tasks the crew actually serves. Every other row field has its own column, but
   shares is a variable-length list, so it rides as JSON in one Note column.

   It cannot live in the CE header blob instead: dbLoadCE regenerates row ids as
   'sp'+Id, so anything keyed by row id would not match after a reload. It has to
   travel WITH the row.

   Without this the field was written to state by "Consolidate crew" / "Combine"
   and then dropped on save. The grand total was unaffected, so nothing looked
   wrong -- but on reload the surviving taskId took 100% of the merged cost and
   every other task the crew served showed no manpower at all. */
/* Line items are inserted five at a time in parallel, so SharePoint can
   number them out of order and a reloaded CE came back with rows swapped --
   and with ids ('sp'+Id) that no callout could point at. The header keeps each
   row's id and a signature of what was written, in order; the loader matches
   rows back to it. Identical rows are interchangeable, so a signature match is
   exact. A CE saved before this has no list and keeps SharePoint order. */
const _rowSig=(r)=>[r.shicTab||'',r.shicRole||'',r.shicDesc||'',r.shicShift||'',r.shicUOM||'',Number(r.shicRate)||0,Number(r.shicCost)||0,Number(r.shicQty)||0,Number(r.shicPax)||0,Number(r.shicDays)||0,r.shicTaskId||''].join('|');
/* The same signature with its numbers rounded to six decimals. SharePoint hands a stored number back with fewer digits than JavaScript wrote
   (459.8333333333333 comes back 459.833333333333), so an exact comparison called a line that was present "missing", on every tool with a
   computed unit cost. A signature is tab|role|desc|shift|uom|rate|cost|qty|pax|days|task; desc may hold a bar, so the numbers are found
   from the end. */
const _sigN=s=>{const f=String(s).split('|');if(f.length<11)return String(s);const t=f.length-8;[t+2,t+3,t+4,t+5,t+6].forEach(i=>{f[i]=String(Math.round((Number(f[i])||0)*1e6)/1e6);});return f.join('|');};
const _rowSigN=r=>r._sg||(r._sg=_sigN(_rowSig(r)));
function _rowKeysOf(e){
  const mp=(e.mp||[]).filter(r=>r.role).map(r=>[r.id,_rowSig({shicRole:r.role,shicRate:r.rate||0,shicShift:r.shift||'regular_day',shicDays:r.days||1,shicPax:r.pax||1,shicTaskId:r.taskId||''})]);
  const res=(tab,list,days)=>(list||[]).filter(r=>r.desc).map(r=>[r.id,_rowSig({shicTab:tab,shicDesc:r.desc,shicQty:r.qty||1,shicUOM:r.uom||'Lot',shicCost:r.cost||0,shicDays:days?(r.days||1):0,shicTaskId:r.taskId||''})]);
  return {mp,tools:res('tools',e.tools,true),mats:res('mats',e.mats),ppe:res('ppe',e.ppe)};
}
/* True when a copy holds exactly the lines the header says the last save wrote. A matching total is not enough: an older copy can add up the same. */
function _sameLines(rk,e){
  if(!rk||!e)return false;
  const mine=_rowKeysOf(e),list=a=>(a||[]).map(x=>_sigN(x[1])).sort().join('\n');
  return ['mp','tools','mats','ppe'].every(k=>list(rk[k])===list(mine[k]));
}
let _rowOrphans=0,_rowDrop=false,_rowMissing=0;
function _rowOrder(rows,keys){
  if(!Array.isArray(keys)||!keys.length)return rows.map(r=>({r,id:null}));
  const pool=rows.slice(),out=[];
  keys.forEach(([id,sig])=>{const k=_sigN(sig);const i=pool.findIndex(r=>_rowSigN(r)===k);if(i>=0)out.push({r:pool.splice(i,1)[0],id});});
  /* Every row the last save wrote was found, so anything left over is an
     orphan: a row an earlier save failed to delete. Counting it multiplied the
     CE -- one SY3 CE saved at P745,593 opened at P2,075,492. The next save
     removes them for good. If some keyed row is missing, the save itself was
     interrupted and nothing is dropped. */
  if(out.length<keys.length)_rowMissing+=keys.length-out.length;
  if(out.length===keys.length&&pool.length){_rowOrphans+=pool.length;if(_rowDrop)return out;}
  return out.concat(pool.map(r=>({r,id:null})));
}
/* The line items of a CE that the last save did not write: copies left by an overlapping save, or old rows a failed delete kept. The header
   lists, per group, every row the last save wrote (a signature each). Only when every one of them is found is anything called surplus -- a
   group with a row missing is an interrupted save, and nothing in it is touched. rk is _rowKeys, mR the CE_MP rows, rR the CE_Resources rows.
   Returns {orphans:[{list,Id}], groups:{mp:{keys,found,extra}, ...}}. */
function _ceRowOrphans(rk,mR,rR){
  const groups={},orphans=[];
  [['CE_MP','mp',mR||[]],['CE_Resources','tools',(rR||[]).filter(r=>r.shicTab==='tools')],['CE_Resources','mats',(rR||[]).filter(r=>r.shicTab==='mats')],['CE_Resources','ppe',(rR||[]).filter(r=>r.shicTab==='ppe')]].forEach(([list,k,rows])=>{
    const keys=rk&&rk[k];
    if(!Array.isArray(keys)){groups[k]={keys:null,found:0,extra:0,rows:rows.length};return;}
    const pool=rows.slice(),lost=[];let found=0;
    keys.forEach(([id,sig])=>{const k=_sigN(sig);const i=pool.findIndex(r=>_rowSigN(r)===k);if(i>=0){pool.splice(i,1);found++;}else lost.push(sig);});
    /* A recorded line with no match, next to the stored lines nothing matched: put side by side they show what differs. */
    if(found<keys.length){groups[k]={keys:keys.length,found,extra:0,rows:rows.length,missing:keys.length-found,lost:lost.slice(0,6),spare:pool.slice(0,8).map(_rowSig)};return;}
    pool.forEach(r=>orphans.push({list,Id:r.Id}));
    groups[k]={keys:keys.length,found,extra:pool.length,rows:rows.length};
  });
  return{orphans,groups};
}
async function _ceRowAudit(ceId){
  const [hR,mR,rR]=await Promise.all([spGet(spList('CEs'),`Id eq ${Number(ceId)}`,'Id,Title,shicMisc'),_spGetByCE(spList('CE_MP'),ceId,'Id,shicRole,shicRate,shicShift,shicDays,shicQty,shicPax,shicTaskId'),_spGetByCE(spList('CE_Resources'),ceId,'Id,shicTab,shicDesc,shicQty,shicUOM,shicCost,shicDays,shicTaskId')]);
  if(!hR.length)return null;
  let rk=null;try{rk=(hR[0].shicMisc?JSON.parse(hR[0].shicMisc):{})._rowKeys||null;}catch(_){rk=null;}
  const a=_ceRowOrphans(rk,mR,rR);
  const miss=Object.keys(a.groups).reduce((s,k)=>s+(a.groups[k].missing||0),0);
  return{ceNum:hR[0].Title,orphans:a.orphans,groups:a.groups,missing:miss};
}
/* How many surplus lines a saved CE carries, without touching it. */
async function dbCeRowOrphans(ceId){
  if(!(USE_SP||getSiteURL())||typeof ceId!=='number')return null;
  try{_spInvalidateBigList();return await _ceRowAudit(ceId);}catch(e){console.warn('dbCeRowOrphans:',e.message);return null;}
}
const _shDump=v=>Array.isArray(v)&&v.length?JSON.stringify(v):'';
const _shParse=s=>{try{const v=s?JSON.parse(s):null;return Array.isArray(v)?v:[];}catch(_){return [];}};
/* SharePoint answers a $select naming a column the site has not got with a 500,
   not a 400 -- and that 500 took the whole CE down with it. dbLoadCE fell
   through to the local archive, which holds nothing for a CE saved on another
   machine, so the estimate opened blank at a grand total of P0.00 with only a
   console warning to say why. Saving from there would have written that blank
   back over the real CE, deleting every line item.

   Every column added after the first release is optional for READING: a CE
   written before it existed has nothing in it anyway. So drop them and ask
   again. The CE opens, minus whatever those columns carried, and the user is
   told once what to run to get them back. */
const _SP_OPTIONAL_COLS = ['shicShares','shicTaskId','shicPax','shicOTHours','shicPerDiem','shicInfo','shicTier','shicHours','shicKW','shicRunHrs','shicSrc'];
let _spSchemaGapWarned = false;
async function _spGetTolerant(list, filter, sel){
  try{ return await spGet(list, filter, sel); }
  catch(err){
    const kept = String(sel).split(',').filter(c => _SP_OPTIONAL_COLS.indexOf(c) < 0).join(',');
    /* Nothing optional in this query, so the failure is real -- do not mask it. */
    if(kept === sel) throw err;
    const rows = await spGet(list, filter, kept);
    console.warn('SP get ' + list + ': retried without ' + _SP_OPTIONAL_COLS.filter(c => sel.indexOf(c) >= 0).join(', ') + ' — the site is missing those columns.');
    if(!_spSchemaGapWarned){
      _spSchemaGapWarned = true;
      setTimeout(()=>(window._shicToast||console.warn)('This SharePoint site is missing columns this version uses, so parts of older CEs cannot be read. An admin should open SP Setup and press "Repair lists & columns".', true), 300);
    }
    return rows;
  }
}
/* Reading a per-CE list that has outgrown its index.

   Above 5,000 items SharePoint refuses a $filter on a non-indexed column, but
   an UNFILTERED paged read is always allowed -- that is how a large list is
   meant to be walked. So walk it once, group the rows by shicCEId and keep
   that for the session: the first CE opened pays a handful of requests, every
   one after it is free.

   This is a fallback, not the fix. The fix is the index, which SP Setup >
   "Repair lists & columns" now creates. This exists so a site that has not
   been repaired -- or a tenant that will not index a list already past the
   threshold -- can still open its CEs instead of showing 500s. */
const _spBigListCache = {};
/* Any write to these lists makes the grouped snapshot wrong. Dropping it is
   cheap -- it is rebuilt on the next read that needs it -- and keeping a stale
   one is not: a save would miss the rows it had just inserted and leave the
   old ones behind as duplicates. */
function _spInvalidateBigList(){ for(const k of Object.keys(_spBigListCache)) delete _spBigListCache[k]; }
async function _spGetByCE(list, ceId, sel){
  /* Once a list is known to be past the threshold, do not keep trying the
     filter that cannot work -- that is a failing round-trip per CE opened. The
     snapshot is dropped on every write, so this never serves stale rows. */
  if(_spBigListCache[list]) return _spRowsFromIndex(list, ceId, sel);
  try{ return await _spGetTolerant(list, `shicCEId eq ${ceId}`, sel); }
  catch(err){
    if(!/view threshold/i.test(err.message||'')) throw err;
    if(!_spBigListCache[list]){
      setTimeout(()=>(window._shicToast||console.warn)('Reading ' + list + ' by row number — it is past the SharePoint 5,000-item limit and a filter on shicCEId is being refused. Slower, but CEs still open. An admin can check the index in SP Setup.'), 0);
      /* Walk ONLY Id and shicCEId. The first version of this fallback pulled
         every column of every row -- tens of thousands of rows of line items --
         and that read was itself refused with a 500, so the fallback failed
         exactly where it was needed. Two small columns are cheap to page. */
      const all = await spGet(list, '', 'Id,shicCEId');
      const byCE = new Map();
      for(const r of all){
        const k = String(r.shicCEId);
        if(!byCE.has(k)) byCE.set(k, []);
        byCE.get(k).push(r);
      }
      console.info('Indexed ' + all.length + ' rows of ' + list + ' across ' + byCE.size + ' CEs (threshold fallback).');
      _spBigListCache[list] = byCE;
    }
    return _spRowsFromIndex(list, ceId, sel);
  }
}
/* The row ids for one CE are known from the walk; fetch their columns by Id.
   Id is always indexed, so this filter is allowed at any list size. */
async function _spRowsFromIndex(list, ceId, sel){
  const rows = _spBigListCache[list].get(String(ceId)) || [];
  if(!rows.length) return [];
  const cols = String(sel).split(',').map(c=>c.trim()).filter(Boolean);
  if(cols.every(c=>c==='Id'||c==='shicCEId')) return rows;
  const out = [];
  for(let n=0;n<rows.length;n+=40){
    const f = rows.slice(n, n+40).map(r=>'Id eq '+r.Id).join(' or ');
    out.push(...await _spGetTolerant(list, f, cols.indexOf('shicCEId')<0 ? sel+',shicCEId' : sel));
  }
  return out;
}
/* One CE, assembled from its header row and its line-item rows.
   Shared by dbLoadCE and the offline prefetch: a second copy of this would
   drift, and the two would then disagree about what a CE contains. */
/* Every CE, into the offline archive.

   The list in Monitoring is cached, but the CEs behind it are not: only ones
   saved from this browser were ever stored, so the CE you had not opened yet
   was exactly the one unavailable offline.

   Fetched one at a time this would be two requests per CE -- around 1,800 on a
   site this size. Instead read the three lists once each, paged, and group the
   rows by CE id: a handful of requests for the whole archive. Every read is
   unfiltered, so it also works above the view threshold.

   Incremental: a CE already stored with the same savedAt is left alone, so a
   second run costs the three reads and no writes. */
async function dbCacheAllCEs(progressCb){
  if(!(USE_SP||getSiteURL()))throw new Error('This needs a SharePoint connection.');
  const step=(msg,p)=>{try{progressCb&&progressCb({msg:msg,progress:p});}catch(_){}};
  step('Reading CE headers...',0.05);
  const heads=await _spGetTolerant(spList('CEs'),null,'Id,Title,shicType,shicClient,shicDesc,shicTotal,shicSavedBy,shicSavedAt,shicScope,shicNotes,shicApprovers,shicMob,shicDemob,shicMisc,shicSOW,shicInfo');
  step('Reading manpower rows...',0.3);
  const mpRows=await _spGetTolerant(spList('CE_MP'),null,'Id,shicCEId,shicRole,shicRate,shicShift,shicDays,shicQty,shicPax,shicOTHours,shicPerDiem,shicTaskId,shicShares');
  step('Reading resource rows...',0.55);
  const resRows=await _spGetTolerant(spList('CE_Resources'),null,'Id,shicCEId,shicTab,shicDesc,shicQty,shicUOM,shicCost,shicDays,shicTaskId,shicShares,shicTier,shicHours,shicKW,shicRunHrs,shicSrc');
  const byCE=(rows)=>{const m=new Map();for(const r of rows){const k=String(r.shicCEId);if(!m.has(k))m.set(k,[]);m.get(k).push(r);}return m;};
  const mpBy=byCE(mpRows),resBy=byCE(resRows);
  step('Checking what is already stored...',0.75);
  const have=new Map();
  try{for(const r of await ceAll()) have.set(String(r.ceNum||'').toUpperCase(),r.savedAt||'');}catch(_){logSwallowed('db:dbCacheAllCEs',_);}
  const _isArch=h=>{try{return !!JSON.parse(h.shicInfo||'{}').archived;}catch(_e){logSwallowed('db:archived',_e);return false;}};
  const out=[];let skipped=0;
  for(const h of heads){
    if(_isArch(h)){skipped++;continue;}
    const num=String(h.Title||'').toUpperCase();
    if(num&&have.has(num)&&have.get(num)===(h.shicSavedAt||'')){skipped++;continue;}
    const ce=_assembleCE(h,mpBy.get(String(h.Id))||[],resBy.get(String(h.Id))||[]);
    out.push({...ce,ceNum:ce.info.ceNum,savedAt:ce.savedAt||'',savedBy:ce.savedBy||'',_syncState:'synced'});
  }
  step('Storing '+out.length+' CE(s) offline...',0.9);
  let stored=0;
  /* In batches: one transaction holding 900 full CEs is a long write, and a
     failure part-way through would lose the lot. */
  for(let i=0;i<out.length;i+=100){
    stored+=await ceBulkPut(out.slice(i,i+100));
    step('Storing '+stored+'/'+out.length+'...',0.9+0.1*(stored/Math.max(1,out.length)));
  }
  return{total:heads.length,stored:stored,skipped:skipped,
         rows:mpRows.length+resRows.length};
}
function _assembleCE(h,mR,rR){let _rk={};try{_rk=(h.shicMisc?JSON.parse(h.shicMisc):{})._rowKeys||{};}catch(_){logSwallowed('db:_assembleCE',_);}const _ord=(rows,k)=>_rowOrder(rows,_rk[k]).map(({r,id})=>{r._rid=id;return r;});mR=_ord(mR,'mp');rR=[..._ord(rR.filter(r=>r.shicTab==='tools'),'tools'),..._ord(rR.filter(r=>r.shicTab==='mats'),'mats'),..._ord(rR.filter(r=>r.shicTab==='ppe'),'ppe'),...rR.filter(r=>!['tools','mats','ppe'].includes(r.shicTab))];return {id:h.Id,ceType:h.shicType||'onsite',grand:h.shicTotal||0,savedBy:h.shicSavedBy||'',savedAt:h.shicSavedAt||'',info:(()=>{let base={};try{if(h.shicInfo)base=JSON.parse(h.shicInfo)||{};}catch(_){logSwallowed('db:_assembleCE',_);}/* The dedicated columns win for the three fields that also exist as columns: Title is what duplicate detection and every filter match on, so the JSON must never be able to disagree with it. A CE saved before shicInfo existed has no JSON and falls back to exactly what it had. */return{...base,ceNum:h.Title,client:h.shicClient||base.client||'',description:h.shicDesc||base.description||''};})(),scope:h.shicScope||'',mp:mR.map(r=>({id:r._rid||'sp'+r.Id,role:r.shicRole||'',rate:r.shicRate||0,shift:r.shicShift||'regular_day',days:r.shicDays||1,/* pax, not qty: the editor and every cost formula read `pax`, so a row loaded as `qty` costed 0. shicQty is the fallback for rows written before shicPax existed. */pax:r.shicPax||r.shicQty||1,otHours:r.shicOTHours||0,perDiem:r.shicPerDiem||0,taskId:r.shicTaskId||'',shares:_shParse(r.shicShares)})),tools:rR.filter(r=>r.shicTab==='tools').map(r=>({id:r._rid||'sp'+r.Id,desc:r.shicDesc||'',qty:r.shicQty||1,uom:r.shicUOM||'Lot',cost:r.shicCost||0,days:r.shicDays||1,taskId:r.shicTaskId||'',shares:_shParse(r.shicShares),/* No tier stored means the row predates tiers, which is Tier 2 -- the pricing it was quoted at. */tier:r.shicTier||2,hours:r.shicHours||0,kw:r.shicKW||0,runHrs:r.shicRunHrs||0,..._srcParse(r.shicSrc)})),mats:rR.filter(r=>r.shicTab==='mats').map(r=>({id:r._rid||'sp'+r.Id,desc:r.shicDesc||'',qty:r.shicQty||1,uom:r.shicUOM||'Lot',cost:r.shicCost||0,taskId:r.shicTaskId||'',shares:_shParse(r.shicShares)})),ppe:rR.filter(r=>r.shicTab==='ppe').map(r=>({id:r._rid||'sp'+r.Id,desc:r.shicDesc||'',qty:r.shicQty||1,uom:r.shicUOM||'Lot',cost:r.shicCost||0,taskId:r.shicTaskId||'',shares:_shParse(r.shicShares)})),misc:(()=>{const m=h.shicMisc?JSON.parse(h.shicMisc):{};/* _verifyNotes joins _addlCosts and _margin as a reserved key. Left in, it would come back as a miscellaneous cost group named '_verifyNotes'. */const{_addlCosts,_margin,_verifyNotes,_rates,_docRef,_rowKeys,_signatures,...rest}=m;/* the calculators' state is its own key, not a miscellaneous cost group */delete rest._calc;return rest;})(),verifyNotes:(()=>{const m=h.shicMisc?JSON.parse(h.shicMisc):{};return m._verifyNotes||{};})(),rates:(()=>{const m=h.shicMisc?JSON.parse(h.shicMisc):{};return m._rates||{};})(),docRef:(()=>{const m=h.shicMisc?JSON.parse(h.shicMisc):{};return m._docRef||null;})(),calc:(()=>{const m=h.shicMisc?JSON.parse(h.shicMisc):{};return m._calc||null;})(),signatures:(()=>{const m=h.shicMisc?JSON.parse(h.shicMisc):{};return m._signatures||{};})(),addlCosts:(()=>{const m=h.shicMisc?JSON.parse(h.shicMisc):{};return m._addlCosts||[];})(),margin:(()=>{const m=h.shicMisc?JSON.parse(h.shicMisc):{};return m._margin||0;})(),sowItems:(()=>{try{return h.shicSOW?JSON.parse(h.shicSOW):[];}catch(_){return [];}})(),notes:h.shicNotes?JSON.parse(h.shicNotes):[],approvers:h.shicApprovers?JSON.parse(h.shicApprovers):[],mobVehicles:h.shicMob?JSON.parse(h.shicMob):[],demobVehicles:h.shicDemob?JSON.parse(h.shicDemob):[]};}
async function dbLoadCE(id){
  /* Offline (or SharePoint unreachable) this returned null and the CE simply
     would not open. The IndexedDB archive holds the full record -- line items
     and all -- so serve it instead. SharePoint stays authoritative when online. */
  if(!(USE_SP||getSiteURL()))return await _ceLoadLocal(id);
  try{const[hR,mR,rR]=await Promise.all([_spGetTolerant(spList('CEs'),`Id eq ${id}`,'Id,Title,shicType,shicClient,shicDesc,shicTotal,shicSavedBy,shicSavedAt,shicScope,shicNotes,shicApprovers,shicMob,shicDemob,shicMisc,shicSOW,shicInfo'),_spGetByCE(spList('CE_MP'),id,'Id,shicRole,shicRate,shicShift,shicDays,shicQty,shicPax,shicOTHours,shicPerDiem,shicTaskId,shicShares'),_spGetByCE(spList('CE_Resources'),id,'Id,shicTab,shicDesc,shicQty,shicUOM,shicCost,shicDays,shicTaskId,shicShares,shicTier,shicHours,shicKW,shicRunHrs,shicSrc')]);if(!hR.length)return null;const h=hR[0];const _arch=_archInfoOf(h).archived||null;if(_arch&&!mR.length&&!rR.length){_rowOrphans=0;_rowDrop=false;_rowMissing=0;const _ac=_assembleCE(h,[],[]);_rowMissing=0;_ac._partial=true;_ac._archived=_arch;_ac._missingRows=(_arch.mp||0)+(_arch.res||0);return _ac;}/* Rows outside the last save's row keys are either leftovers an earlier save
   failed to delete, or real rows the keys do not describe. Only the saved
   total can tell which: build the CE both ways and keep the one that matches
   it. If neither does, nothing is dropped and the figures are reported. */
_rowOrphans=0;_rowDrop=false;_rowMissing=0;let _ce=_assembleCE(h,mR,rR);const _extra=_rowOrphans;let _missing=_rowMissing;if(_arch&&_ce.info)delete _ce.info.archived;
/* An interrupted save: the header (and its total) reached SharePoint but some
   of its lines did not. The saving browser kept the whole CE locally, so if
   this is that browser, open that copy instead of the partial one. */
let _partial=false;
if(_missing&&typeof computeCEGrand==='function'){
  const _tgt=Number(h.shicTotal)||0,_num=String(_ce.info.ceNum||'').trim().toUpperCase();
  let _rk=null;try{_rk=(h.shicMisc?JSON.parse(h.shicMisc):{})._rowKeys||null;}catch(_){logSwallowed('db:dbLoadCE',_);}
  /* What did not match, for whoever has to find out why. */
  console.warn('dbLoadCE '+_num+': unmatched lines '+JSON.stringify(_ceRowOrphans(_rk,mR,rR).groups));
  const _cnt={mp:mR.length};['tools','mats','ppe'].forEach(k=>{_cnt[k]=rR.filter(r=>r.shicTab===k).length;});
  if(_rk&&Object.keys(_cnt).every(k=>_cnt[k]>=(_rk[k]||[]).length)&&Math.abs(computeCEGrand(_ce)-_tgt)<=Math.max(1,_tgt*0.001)){
    /* Every line is there and they add up to the saved total: they only read back differently. Nothing is missing. */
    _missing=0;
  }else{
    let _loc=null;try{_loc=(await ceAll()).filter(r=>r&&String((r.info&&r.info.ceNum)||r.ceNum||'').trim().toUpperCase()===_num)
      .find(r=>_sameLines(_rk,r));}catch(_){logSwallowed('db:dbLoadCE',_);}
    /* Only the lines come from this browser. The header reached SharePoint first, so its approval, signatures and details are the current ones;
       taking them from an old copy made every signature be refused. */
    if(_loc){_ce={..._ce,mp:_loc.mp||[],tools:_loc.tools||[],mats:_loc.mats||[],ppe:_loc.ppe||[]};const _routed=_ce.info.approval&&_ce.info.approval.state;
      setTimeout(()=>(window._shicToast||console.warn)(_ce.info.ceNum+': some lines of its last save are not on SharePoint, so they were taken from the copy this browser saved.'+(_routed?' Tell TSG before changing it.':' Save it to upload them.'),true),800);}
    else{_partial=true;_ce._partial=true;_ce._missingRows=_missing;setTimeout(()=>(window._shicToast||console.warn)(_ce.info.ceNum+': its last save was interrupted — '+_missing+' line(s) never reached SharePoint, so it adds up to less than its saved total. Do not save it from here. The complete copy is in the browser of '+(h.shicSavedBy||'whoever saved it')+': they should open the app and run Push All Local Data (Users tab).',true),800);}
  }
  }
if(_extra&&typeof computeCEGrand==='function'){
  _rowDrop=true;const _slim=_assembleCE(h,mR,rR);_rowDrop=false;
  const _tgt=Number(h.shicTotal)||0,_gAll=computeCEGrand(_ce),_gSlim=computeCEGrand(_slim);
  const _near=(x)=>Math.abs(x-_tgt)<=Math.max(1,_tgt*0.001);
  const _pf=v=>'P'+Math.round(v).toLocaleString();
  if(_near(_gSlim)&&!_near(_gAll)){_ce=_slim;setTimeout(()=>(window._shicToast||console.warn)(_ce.info.ceNum+': ignored '+_extra+' leftover line(s) from an earlier save (with them it came to '+_pf(_gAll)+'). Save the CE once to clean them up.',true),800);}
  else if(!_near(_gAll))setTimeout(()=>(window._shicToast||console.warn)(_ce.info.ceNum+' does not add up to its saved total '+_pf(_tgt)+': all '+(mR.length+rR.length)+' lines give '+_pf(_gAll)+', the '+(mR.length+rR.length-_extra)+' from the last save give '+_pf(_gSlim)+'. Nothing was dropped — check it before saving, and send this message to TSG.',true),800);
  }

_ceMarkIncomplete(_ce.info.ceNum,_partial);

/* Keep what was just fetched. Without this, opening a colleague's CE online
   left nothing behind, and the same CE would not open offline an hour later. */
/* Not a partial one: it would overwrite the complete local copy of the
   browser that saved it, the only place the missing lines still exist. */
if(!_partial&&!_missing)try{await cePut({..._ce,ceNum:_ce.info.ceNum,savedAt:_ce.savedAt||new Date().toISOString(),savedBy:_ce.savedBy||'',_syncState:'synced'});}catch(_){logSwallowed('db:dbLoadCE',_);}
return _ce;}catch(e){console.warn('dbLoadCE:',e.message);return await _ceLoadLocal(id);}}
/* Full CE from the offline archive, by SharePoint item Id. */
async function _ceLoadLocal(id){
  try{
    const all=await ceAll();
    const hit=all.find(r=>r.id===id);
    if(hit)return hit;
  }catch(e){console.warn('_ceLoadLocal:',e.message);}
  return null;
}
let _spFailReason='';
/* Which CEs have a header but no line items behind it.

   dbSaveHistory POSTs the header before the rows, so anything failing in
   between leaves a CE with a stored total and nothing under it: it reads
   normally in Monitoring and opens empty. A whole import can land this way
   without saying so.

   Checked one CE at a time this would be two requests each -- around 1,800 for
   a site this size. Instead read the two line-item lists once, unfiltered, and
   keep only which CE ids appear. That is a handful of requests for the whole
   site, and it works above the view threshold, which a filtered check would
   not. */
async function dbFindHeaderOnlyCEs(progressCb){
  if(!(USE_SP||getSiteURL()))throw new Error('This needs a SharePoint connection.');
  const seen=new Set();
  const lists=[spList('CE_MP'),spList('CE_Resources')];
  for(let i=0;i<lists.length;i++){
    progressCb&&progressCb({msg:'Reading '+lists[i]+'...',progress:i/(lists.length+1)});
    const rows=await spGet(lists[i],null,'Id,shicCEId');
    for(const r of rows)seen.add(String(r.shicCEId));
  }
  progressCb&&progressCb({msg:'Reading CE headers...',progress:lists.length/(lists.length+1)});
  const _isArch=h=>{try{return !!JSON.parse(h.shicInfo||'{}').archived;}catch(_e){logSwallowed('db:archived',_e);return false;}};
  const heads=(await spGet(spList('CEs'),null,'Id,Title,shicTotal,shicSavedBy,shicSavedAt,shicInfo')).filter(h=>!_isArch(h));
  /* A CE with a total of zero is not evidence of anything -- a tracking stub
     imported from the monitoring spreadsheet has no rows by design. */
  return heads
    .filter(h=>Number(h.shicTotal||0)>0&&!seen.has(String(h.Id)))
    .map(h=>({id:h.Id,ceNum:h.Title||('#'+h.Id),total:Number(h.shicTotal||0),savedBy:h.shicSavedBy||'',savedAt:h.shicSavedAt||''}))
    .sort((a,b)=>b.total-a.total);
}
/* Revisions that are copies of one another rather than revisions of one
   another.
   ====================================================================
   Revise reached SharePoint and back before the button changed, so people
   pressed it again. A click that read the history AFTER the previous save had
   landed saw the revision just written, worked out the NEXT one, and saved
   that: one Revise, a chain of R1 R2 R3 holding the same figures.

   (Clicks that overlapped are not this shape. dbSaveHistory looks a CE number
   up before it writes and PATCHES an existing one, so two saves racing on the
   same number collapse into one row by themselves. Only the spaced-out clicks
   left anything behind. Build 296 stopped both.)

   This only ever READS. What it returns is a list of suspicions for a person
   to look at -- a revision is somebody's work, and no heuristic is worth
   deleting that unasked. A run has to be all of: the same family, consecutive
   revisions, the same saved-by, the same client, the same description, the
   same total to the centavo, the same number of manpower and resource lines,
   and saved inside the same few minutes. A real revision that changed nothing
   at all, by the same person, within minutes, would look like this too --
   which is why the answer is a list and not a delete. */
const _DUP_REV_WINDOW_MS = 5 * 60 * 1000;
async function dbFindDuplicateRevisions(progressCb){
  if(!(USE_SP||getSiteURL()))throw new Error('This needs a SharePoint connection.');
  progressCb&&progressCb({msg:'Reading CE headers...',progress:.15});
  const heads=await spGet(spList('CEs'),null,'Id,Title,shicTotal,shicSavedBy,shicSavedAt,shicClient,shicDesc');
  /* How many lines each CE has. Two revisions holding the same total but a
     different number of rows are not copies of each other. */
  progressCb&&progressCb({msg:'Counting line items...',progress:.45});
  const count=async list=>{
    const rows=await spGet(spList(list),null,'Id,shicCEId');
    const m={};rows.forEach(r=>{const k=String(r.shicCEId);m[k]=(m[k]||0)+1;});return m;
  };
  const mpN=await count('CE_MP');
  progressCb&&progressCb({msg:'Counting line items...',progress:.65});
  const resN=await count('CE_Resources');

  const fams=new Map();
  heads.forEach(h=>{
    const f=ceFamily(h.Title||'');
    if(!f.key)return;
    if(!fams.has(f.key))fams.set(f.key,[]);
    fams.get(f.key).push({
      id:h.Id, ceNum:h.Title||('#'+h.Id), rev:f.rev,
      total:Math.round(Number(h.shicTotal||0)*100)/100,
      savedBy:h.shicSavedBy||'', savedAt:h.shicSavedAt||'',
      client:h.shicClient||'', desc:h.shicDesc||'',
      lines:(mpN[String(h.Id)]||0)+'/'+(resN[String(h.Id)]||0)
    });
  });

  const twin=(a,b)=>{
    const t=Math.abs(new Date(b.savedAt).getTime()-new Date(a.savedAt).getTime());
    return b.rev===a.rev+1 && isFinite(t) && t<=_DUP_REV_WINDOW_MS &&
      b.total===a.total && b.savedBy===a.savedBy &&
      b.client===a.client && b.desc===a.desc && b.lines===a.lines;
  };
  const groups=[];
  fams.forEach(rows=>{
    if(rows.length<2)return;
    rows.sort((a,b)=>a.rev-b.rev||a.id-b.id);
    let run=[rows[0]];
    const flush=()=>{if(run.length>1)groups.push(run.slice());};
    for(let i=1;i<rows.length;i++){
      if(twin(run[run.length-1],rows[i]))run.push(rows[i]);
      else{flush();run=[rows[i]];}
    }
    flush();
  });
  if(!groups.length)return[];

  /* A revision that has been submitted, is being signed, or has been approved
     is not a stray copy any more -- somebody has acted on it, and the approval
     trail names it. Those are marked and never offered for deletion. */
  progressCb&&progressCb({msg:'Checking which ones are in an approval...',progress:.85});
  const ids=[];groups.forEach(g=>g.forEach(r=>ids.push(r.id)));
  const info={};
  for(let i=0;i<ids.length;i+=40){
    const q=ids.slice(i,i+40).map(id=>'Id eq '+id).join(' or ');
    try{
      const rows=await spGet(spList('CEs'),q,'Id,shicInfo');
      rows.forEach(r=>{
        let st='none';
        try{st=((JSON.parse(r.shicInfo||'{}')||{}).approval||{}).state||'none';}catch(_){logSwallowed('db:dbFindDuplicateRevisions',_);}
        info[String(r.Id)]=st;
      });
    }catch(_){logSwallowed('db:dbFindDuplicateRevisions',_);}
  }
  groups.forEach(g=>g.forEach(r=>{
    r.apvState=info[String(r.id)]||'none';
    r.locked=r.apvState!=='none'&&r.apvState!=='withdrawn';
  }));
  /* The lowest revision of a run is the one the estimator meant to make; the
     rest are the echoes. Suggested, not applied. */
  return groups.map(g=>({keep:g[0],extras:g.slice(1)}))
    .filter(x=>x.extras.length>0);
}
/* opts.baseAt  when the copy being saved was last read from the site. If someone else has saved the CE since, nothing is written and
                {conflict:{by,at}} comes back. The Save handler already asks about changes it can see when the button is pressed; this closes
                the gap after that, while its question is on screen or the rows are being written, which can be minutes.
   opts.me      the saving user, whose own later saves (another tab, an approval) are not conflicts. */
async function _dbSaveHistoryRaw(e,opts){_spFailReason='';if(e&&e.info&&e.info.archived&&!((e.mp||[]).length||(e.tools||[]).length||(e.mats||[]).length||(e.ppe||[]).length))return{sp:false,reason:'The line items of '+(e.info.ceNum||'this CE')+' are archived. Restore the archive file first (Admin sync panel, Archive old CEs).'};if(USE_SP||getSiteURL()){/* The edits are kept on this device BEFORE SharePoint is touched. A save takes a while; a page closed or a connection lost in the middle used to take the edits with it. Marked 'local' it is uploaded when the connection allows (dbPushLocalCEs, which will not replace a newer save) and replaced by the 'synced' copy below once SharePoint has it. Its date is the one the edit started from, so that check stays meaningful. */try{if(e.info&&e.info.ceNum)await cePut({...e,ceNum:e.info.ceNum,savedAt:(opts&&opts.baseAt)||e.savedAt||'',savedBy:e.savedBy||'',_syncState:'local'});}catch(_){logSwallowed('db:dbSaveHistory',_);}try{const existing=await spGet(spList('CEs'),`Title eq '${(e.info.ceNum||'').replace(/'/g,"''")}'`,'Id,shicSavedAt,shicSavedBy,shicMisc');if(existing.length&&opts&&opts.baseAt){const _cf=ceChangedSince({at:opts.baseAt},{savedAt:existing[0].shicSavedAt,savedBy:existing[0].shicSavedBy},opts.me);if(_cf)return{sp:false,conflict:_cf,reason:(_cf.by+' saved '+e.info.ceNum+' after you opened it')};}const hdr={Title:e.info.ceNum,shicType:e.ceType,shicClient:e.info.client||'',shicDesc:e.info.description||'',shicTotal:Math.round((e.grand||0)*100)/100,shicSavedBy:e.savedBy||'',shicSavedAt:new Date().toISOString(),shicScope:e.scope||'',shicNotes:JSON.stringify(e.notes||[]),shicApprovers:JSON.stringify(e.approvers||[]),shicMob:JSON.stringify(e.mobVehicles||[]),shicDemob:JSON.stringify(e.demobVehicles||[]),shicMisc:JSON.stringify({...(e.misc||{}), _addlCosts:(e.addlCosts||[]), _margin:(e.margin||0), _verifyNotes:(e.verifyNotes||{}), _rates:(e.rates||{}), _docRef:(e.docRef||null), _rowKeys:_rowKeysOf(e), _signatures:(e.signatures||{}),_calc:(e.calc||null)}),shicSOW:JSON.stringify(e.sowItems||[]),/* The whole info object. Only client and description had columns, so date, location, discipline, department, status, material, QUANTITY, DAYS, attention, end user and the issuing company never reached SharePoint at all -- they lived in the saving browser's cache and nowhere else. Anyone else opening the CE got BLANK_INFO defaults: today's date, qty 1, status DRAFT, discipline Electrical. Saving from there wrote those defaults back as if they were real. One JSON column carries the lot, and new fields ride along without another migration. */shicInfo:JSON.stringify(e.info||{})};/* An existing CE keeps its old header until its new lines are all written: a save that stops partway (a closed tab, a lost connection) then
   leaves the CE exactly as it was, and the loader sets the extra lines aside. One saved before headers listed their lines has nothing to set
   them aside by, so it keeps the old order. */
const _headerLast=!!existing.length&&String(existing[0].shicMisc||'').includes('"_rowKeys"');let ceId;if(existing.length){ceId=existing[0].Id;if(!_headerLast)await spWithRetry(()=>spPatch(spList('CEs'),ceId,hdr));}else{const r=await spWithRetry(()=>spPost(spList('CEs'),hdr));ceId=r.Id;/* Race-condition guard: if two users POSTed simultaneously, keep the lowest Id and delete the duplicate */const dupes=await spGet(spList('CEs'),`Title eq '${(e.info.ceNum||'').replace(/'/g,"''")}'`,'Id,shicSavedBy');if(dupes.length>1){dupes.sort((a,b)=>a.Id-b.Id);const winner=dupes[0];if(winner.Id!==ceId){/* We lost the race — our row is the duplicate. Delete it, preserve our data locally, and surface a clear error to the user so they can save under a different CE number. The winner row is left completely untouched. */await spDelete(spList('CEs'),ceId).catch(_e=>logSwallowed('db:dbSaveHistory',_e));const _savedAt=new Date().toISOString();try{const h=LS.get('history')||[];LS.set('history',[{...e,id:Date.now(),savedAt:_savedAt,_raceConflict:true},...h.filter(x=>(x.info?.ceNum||x.ceNum)!==e.info.ceNum)]);LS.set('ce_cache:'+e.info.ceNum,{...e,id:Date.now(),savedAt:_savedAt});}catch(_){logSwallowed('db:dbSaveHistory',_);}/* 'local': we LOST the race and deleted our own SharePoint row, so this browser holds the only copy of the user's work. Nothing may ever delete a 'local' record. */try{await cePut({...e,ceNum:e.info.ceNum,savedAt:_savedAt,savedBy:e.savedBy||'',_syncState:'local',_raceConflict:true});}catch(_){logSwallowed('db:dbSaveHistory',_);}throw new Error(`CE number "${e.info.ceNum}" was saved by "${winner.shicSavedBy||'another user'}" at the same time. Your data has been kept in this browser — load the local draft and save again with a different CE number.`);}else{for(const dup of dupes.slice(1))await spDelete(spList('CEs'),dup.Id).catch(_e=>logSwallowed('db:dbSaveHistory',_e));}}}/* Fresh, not the big-list snapshot: rows another browser added since it was
   taken would be missed here, never deleted, and counted on every load. */_spInvalidateBigList();const[om,or]=await Promise.all([_spGetByCE(spList('CE_MP'),ceId,'Id'),_spGetByCE(spList('CE_Resources'),ceId,'Id')]);/* Insert new rows FIRST — if any insert fails the old rows are still intact */const mpPayloads=(e.mp||[]).filter(r=>r.role).map(r=>({shicCEId:ceId,shicRole:r.role,shicRate:r.rate||0,shicShift:r.shift||'regular_day',shicDays:r.days||1,shicPax:r.pax||1,shicOTHours:r.otHours||0,shicPerDiem:r.perDiem||0,shicTaskId:r.taskId||'',shicShares:_shDump(r.shares)}));const resPayloads=[...(e.tools||[]).filter(r=>r.desc).map(r=>({shicCEId:ceId,shicTab:'tools',shicDesc:r.desc,shicQty:r.qty||1,shicUOM:r.uom||'Lot',shicCost:r.cost||0,shicDays:r.days||1,shicTaskId:r.taskId||'',shicShares:_shDump(r.shares),/* Tier 2 is the default and what every existing row already is, so it is written as 0 rather than 2: an unrepaired site rejects the column, and a row that never names a tier must still cost what it always did. */shicTier:r.tier||0,shicHours:r.hours||0,shicKW:r.kw||0,shicRunHrs:r.runHrs||0,shicSrc:_srcDump(r)})),...(e.mats||[]).filter(r=>r.desc).map(r=>({shicCEId:ceId,shicTab:'mats',shicDesc:r.desc,shicQty:r.qty||1,shicUOM:r.uom||'Lot',shicCost:r.cost||0,shicTaskId:r.taskId||'',shicShares:_shDump(r.shares)})),...(e.ppe||[]).filter(r=>r.desc).map(r=>({shicCEId:ceId,shicTab:'ppe',shicDesc:r.desc,shicQty:r.qty||1,shicUOM:r.uom||'Lot',shicCost:r.cost||0,shicTaskId:r.taskId||'',shicShares:_shDump(r.shares)}))];const _newN=[],_made=[];const insFns=[...mpPayloads.map(p=>()=>spWithRetry(()=>spPost(spList('CE_MP'),p)).then(r=>{_newN.push(r&&r.Id);if(r&&r.Id)_made.push(['CE_MP',r.Id]);})),...resPayloads.map(p=>()=>spWithRetry(()=>spPost(spList('CE_Resources'),p)).then(r=>{_newN.push(r&&r.Id);if(r&&r.Id)_made.push(['CE_Resources',r.Id]);}))];let spErr=null;for(let i=0;i<insFns.length;i+=5){/* Settled, not all: the rest of the batch is still writing when one fails, and its rows have to be known to be removed. */const bad=(await Promise.allSettled(insFns.slice(i,i+5).map(fn=>fn()))).find(x=>x.status==='rejected');if(bad){spErr=bad.reason;console.error('dbSaveHistory batch insert failed:',spErr.message);break;}}if(spErr){/* Take back what this save did write, or each failed try piles more half copies on the CE. The old lines are left as they were. */let left=0;for(let i=0;i<_made.length;i+=5)await Promise.all(_made.slice(i,i+5).map(([list,id])=>spDelete(spList(list),id).catch(()=>{left++;})));if(left)console.warn('dbSaveHistory: '+left+' half-written line(s) of '+e.info.ceNum+' could not be removed');_spInvalidateBigList();throw spErr;}if(_headerLast)await spWithRetry(()=>spPatch(spList('CEs'),ceId,hdr));/* Only delete OLD rows after new ones safely written */const dels=[...om.map(x=>()=>spDelete(spList('CE_MP'),x.Id)),...or.map(x=>()=>spDelete(spList('CE_Resources'),x.Id))];let _delFail=0;for(let i=0;i<dels.length;i+=5)await Promise.all(dels.slice(i,i+5).map(fn=>fn().catch(()=>{_delFail++;})));if(_delFail)setTimeout(()=>(window._shicToast||console.warn)(_delFail+' old line(s) of '+e.info.ceNum+' could not be removed from SharePoint. They are ignored when the CE opens; save it again to clear them.',true),1200);_spInvalidateBigList();/* Read it back. Rows the last save did not write -- a copy an overlapping save left, an old row whose delete failed -- are removed here, so nobody opens the CE counting a line twice; a line that never arrived is said so. */try{const _au=await _ceRowAudit(ceId);if(_au){if(_au.orphans.length){const _sw=await dbSweepCERows(ceId);if(_sw.removed)console.warn('dbSaveHistory: removed '+_sw.removed+' surplus line(s) of '+e.info.ceNum);}if(_au.missing||_newN.length<insFns.length)setTimeout(()=>(window._shicToast||console.warn)(e.info.ceNum+': '+(_au.missing||(insFns.length-_newN.length))+' line(s) did not reach SharePoint. Save it again before routing or signing it.',true),1200);}}catch(_au2){logSwallowed('db:dbSaveHistory',_au2);}try{LS.set('ce_cache:'+e.info.ceNum,{...e,id:ceId,savedAt:hdr.shicSavedAt});}catch(_){logSwallowed('db:dbSaveHistory',_);}/* Write through to IndexedDB alongside the localStorage cache. 'synced' -- SharePoint accepted it, so the migration may safely treat the two copies as agreeing. */try{await cePut({...e,ceNum:e.info.ceNum,id:ceId,savedAt:hdr.shicSavedAt,savedBy:e.savedBy||'',_syncState:'synced'});}catch(_){logSwallowed('db:dbSaveHistory',_);}return{sp:true,id:ceId};}catch(e2){const msg=e2.message||String(e2);_spFailReason=msg;console.warn('dbSaveHistory SP error:',msg);/* A 400 InvalidClientQueryException on an insert almost always means the
   site is missing a column this version writes -- exactly what happened when
   shicPax/shicOTHours/shicPerDiem shipped without being added to the
   provisioning list. The raw SharePoint JSON tells the user nothing they can
   act on, and the fix is one button, so name it. */
const schemaGap=/InvalidClientQueryException|does not exist on this list|Column .* does not exist/i.test(msg);
setTimeout(()=>(window._shicToast||console.warn)(schemaGap
  ?'SharePoint is missing columns this version needs, so the CE was stored in this browser only. An admin should open SP Setup and press "Repair lists & columns", then save again.'
  :'SharePoint save failed ('+msg.slice(0,80)+') — CE stored locally.',true),100);}}const h=LS.get('history')||[];const _eid=Date.now();const _savedAt=new Date().toISOString();LS.set('history',[{...e,id:_eid,savedAt:_savedAt},...h.filter(x=>(x.info?.ceNum||x.ceNum)!==e.info.ceNum)]);try{LS.set('ce_cache:'+e.info.ceNum,{...e,id:_eid,savedAt:_savedAt});}catch(_){logSwallowed('db:dbSaveHistory',_);}/* 'local': saved offline or after a SharePoint failure. Not yet uploaded. */try{await cePut({...e,ceNum:e.info.ceNum,id:_eid,savedAt:_savedAt,savedBy:e.savedBy||'',_syncState:'local'});}catch(_){logSwallowed('db:dbSaveHistory',_);}
  /* Callers could not tell a SharePoint save from a browser-only one: the
     SharePoint failure is swallowed on purpose, so work is never lost offline,
     and then this returned exactly as if it had succeeded. A bulk import of a
     hundred CEs could write a hundred headers with no line items behind them
     and report complete success -- which is what happened.

     The header is POSTed before the line items, so a failure in between leaves
     SharePoint holding a CE with a total and nothing under it. */
  return{sp:false,reason:_spFailReason};}
/* One save of a given CE at a time. A save reads the lines already there, inserts the new ones and deletes the ones it read: a second save
   starting in the middle (a second tab, an autosave, a retry) did not see the first one's lines, so both sets stayed. Within this browser the
   saves queue, across its tabs a Web Lock holds them, and _ceRowAudit above cleans up after anything that still overlaps. */
const _ceSaveChain={};
/* CEs this browser has opened with lines missing. Saving, withdrawing or submitting one writes the part that arrived back as though it were the
   whole CE. Kept across reloads: the autosave brings the partial editor back. Opening the CE complete takes it off the list. */
const _ceNumKey=n=>String(n||'').trim().toUpperCase();
function dbCeIncomplete(num){
  const n=_ceNumKey(num);
  if(!n||!(LS.get('ce_incomplete')||[]).includes(n))return '';
  return n+' did not arrive complete from SharePoint, so nothing was written. Open it again; if it still says its save was interrupted, it has to be saved from the browser that has the whole copy.';
}
function _ceMarkIncomplete(num,partial){
  const n=_ceNumKey(num),all=LS.get('ce_incomplete')||[];
  if(n&&all.includes(n)!==!!partial)LS.set('ce_incomplete',partial?[...all,n]:all.filter(x=>x!==n));
}
/* Saves under way. Closing the page in the middle of one leaves the CE half written, so the browser asks first. */
let _ceSaving=0;
if(typeof window!=='undefined'&&window.addEventListener)window.addEventListener('beforeunload',ev=>{if(_ceSaving>0){ev.preventDefault();ev.returnValue='';}});
async function dbSaveHistory(e,opts){
  const key=_ceNumKey(e&&e.info&&e.info.ceNum);
  const refused=dbCeIncomplete(key);
  if(refused)return{sp:false,incomplete:true,reason:refused};
  const save=async()=>{_ceSaving++;try{return await _dbSaveHistoryRaw(e,opts);}finally{_ceSaving--;}};
  if(!key)return save();
  const run=()=>(typeof navigator!=='undefined'&&navigator.locks&&navigator.locks.request)?navigator.locks.request('shic-ce-save:'+key,save):save();
  const p=(_ceSaveChain[key]||Promise.resolve()).catch(_q=>logSwallowed('db:dbSaveHistory',_q)).then(run);
  _ceSaveChain[key]=p;
  p.catch(_q=>logSwallowed('db:dbSaveHistory',_q)).then(()=>{if(_ceSaveChain[key]===p)delete _ceSaveChain[key];});
  return p;
}
/* Delete the surplus lines of one CE. Safe by construction: see _ceRowOrphans. Returns how many were removed. */
async function dbSweepCERows(ceId){
  const a=await dbCeRowOrphans(ceId);
  if(!a||!a.orphans.length)return{removed:0,failed:0,missing:a?a.missing:0};
  let removed=0,failed=0;
  for(let i=0;i<a.orphans.length;i+=5)await Promise.all(a.orphans.slice(i,i+5).map(o=>spDelete(spList(o.list),o.Id).then(()=>{removed++;}).catch(()=>{failed++;})));
  _spInvalidateBigList();
  return{removed,failed,missing:a.missing};
}
/* Patch ONLY the stored grand total of a saved CE. Used by the Admin recompute so
   it never rewrites the CE's rows -- a full dbSaveHistory would delete and
   re-insert every CE_MP / CE_Resources row, which is far riskier than the fix. */
async function dbUpdateCETotal(ceNum, id, total){
  const t = Math.round((total||0)*100)/100;
  if((USE_SP||getSiteURL()) && typeof id === 'number'){
    try{ await spWithRetry(()=>spPatch(spList('CEs'), id, {shicTotal:t})); }
    catch(e){ console.warn('dbUpdateCETotal SP:', e.message); throw e; }
  }
  /* Keep the local mirrors in step so Monitoring/Dashboard agree immediately. */
  try{
    const h = LS.get('history')||[];
    LS.set('history', h.map(x => ((x.info&&x.info.ceNum)||x.ceNum)===ceNum ? {...x, grand:t} : x));
    const c = LS.get('ce_cache:'+ceNum);
    if(c) LS.set('ce_cache:'+ceNum, {...c, grand:t});
  }catch(_){logSwallowed('db:dbUpdateCETotal',_);}
  /* Same for the IndexedDB archive, or a recompute would leave the offline copy
     showing the old total. Preserve _syncState -- do not silently re-mark. */
  try{
    const rec = await ceGet(ceNum);
    if(rec) await cePut({...rec, grand:t});
  }catch(_){logSwallowed('db:dbUpdateCETotal',_);}
}
async function dbDeleteHistory(id,actorRole){
  /* Deleting a saved CE is an admin/owner action. The button is hidden from
     everyone else, but the check belongs here too -- the UI is not a
     permission boundary, and this call reaches SharePoint. */
  if(!hasAdminPowers(actorRole)) throw new Error('Only an admin or the owner can delete a CE.');
  /* The header goes FIRST, and a failure stops here. Lines first left a CE with its total and nothing under it when the header would not go, and then fell through to delete this browser's copy as well: the CE vanished from the screen, stayed on the site without its lines, and the only complete copy was gone. Lines left behind after the header is gone belong to no CE and are harmless. */
  if(USE_SP||getSiteURL()){await spWithRetry(()=>spDelete(spList('CEs'),id));try{const[m,r]=await Promise.all([_spGetByCE(spList('CE_MP'),id,'Id'),_spGetByCE(spList('CE_Resources'),id,'Id')]);const d=[...m.map(x=>()=>spDelete(spList('CE_MP'),x.Id)),...r.map(x=>()=>spDelete(spList('CE_Resources'),x.Id))];for(let i=0;i<d.length;i+=5)await Promise.all(d.slice(i,i+5).map(fn=>fn().catch(_e=>logSwallowed('db:dbDeleteHistory',_e))));}catch(e){console.warn('dbDeleteHistory: its lines were left behind:',e.message);}_spInvalidateBigList();}LS.set('history',(LS.get('history')||[]).filter(h=>h.id!==id));await _ceDeleteById(id);}
/* Delete by SharePoint item Id. The archive is keyed by CE number, so find the
   record through the by_id index first; falling back to a scan keeps a record
   that predates the index from being orphaned. */
async function _ceDeleteById(id){
  try{
    const all=await ceAll();
    const hit=all.find(r=>r.id===id);
    if(hit)await ceDelete(hit.ceNum);
  }catch(_){logSwallowed('db:_ceDeleteById',_);}
}
async function dbGetML(){if(USE_SP||getSiteURL()){try{const p=await _mlReadSP();if(p.data)return p.data;}catch(e){console.warn('dbGetML:',e.message);}}return LS.get('masterlist');}
/* Merges anything still waiting to upload into the SharePoint view. Showing the
   remote list alone would hide entries made during an outage — precisely the
   ones an admin needs to know exist. Pending entries are flagged so nobody
   mistakes a local-only record for one everybody can see. */
async function dbGetAuditLog(limit=200){
  const localPending=(LS.get('auditlog')||[]).filter(e=>e&&e._synced===false);
  if(getSiteURL()){
    try{
      const r=await spGet(spList('AuditLog'),'','Id,shicAction,shicDetail,shicUser,shicTs');
      const remote=r.sort((a,b)=>b.Id-a.Id).map(x=>({ts:x.shicTs||x.Created,action:x.shicAction||x.Title||'',detail:x.shicDetail||'',user:x.shicUser||''}));
      return localPending.concat(remote)
        .sort((a,b)=>String(b.ts||'').localeCompare(String(a.ts||'')))
        .slice(0,limit);
    }catch(e){console.warn('dbGetAuditLog:',e.message);}
  }
  return(LS.get('auditlog')||[]).slice(0,limit);
}

/* &#9472;&#9472; ML Import persistence (shared across all users via SP) &#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472; */
async function spSaveMLImport(project){
  /* Save one extracted project to SHICCE_ML_Imports list */
  if(!(USE_SP||getSiteURL()))return;
  try{
    const existing=await spGet(spList('ML_Imports'),`Title eq '${(project.source||'').replace(/'/g,"''")}' ` ,'Id');
    const data={
      Title:(project.source||'unknown').slice(0,255),
      shicData:JSON.stringify(project)
    };
    if(existing.length)await spPatch(spList('ML_Imports'),existing[0].Id,data);
    else await spPost(spList('ML_Imports'),data);
  }catch(e){console.warn('spSaveMLImport:',e.message);}
}
async function spSaveMLImports(projects){
  /* Batch-save all projects in groups of 5 */
  if(!(USE_SP||getSiteURL())||!projects.length)return;
  for(let i=0;i<projects.length;i+=5){
    await Promise.all(projects.slice(i,i+5).map(p=>spSaveMLImport(p).catch(_e=>logSwallowed('db:spSaveMLImports',_e))));
  }
}
async function spLoadMLImports(){
  /* Load all ML imports from SP on app startup */
  if(!(USE_SP||getSiteURL()))return[];
  try{
    const rows=await spGet(spList('ML_Imports'),'','Id,Title,shicData,Created');
    return rows.filter(r=>r.shicData).map(r=>{
      try{return JSON.parse(r.shicData);}catch{return null;}
    }).filter(Boolean);
  }catch(e){console.warn('spLoadMLImports:',e.message);return[];}
}

async function dbSaveCompanies(list){
  if(USE_SP||getSiteURL()){
    try{
      const r=await spGet(spList('Companies'),"Title eq 'config'",'Id');
      if(r.length)await spPatch(spList('Companies'),r[0].Id,{shicData:JSON.stringify(list)});
      else await spPost(spList('Companies'),{Title:'config',shicData:JSON.stringify(list)});
      return true;
    }catch(e){console.warn('dbSaveCompanies:',e.message);}
  }
  try{localStorage.setItem('shic:companies',JSON.stringify(list));}catch{}
  return false;
}
async function dbGetCompanies(){
  if(USE_SP||getSiteURL()){
    try{
      const r=await spGet(spList('Companies'),"Title eq 'config'",'Id,shicData');
      if(r.length&&r[0].shicData)return JSON.parse(r[0].shicData);
    }catch(e){console.warn('dbGetCompanies:',e.message);}
  }
  try{const s=localStorage.getItem('shic:companies');return s?JSON.parse(s):null;}catch{return null;}
}
/* Default notes and signatories, per CE type and discipline.

   Stored as another row in the Companies list rather than a list of its own:
   that list already exists on every site, so this needs no provisioning and
   no "Repair lists & columns" run before it works. The Title column is the
   key -- 'config' is the company roster, 'ce_defaults' is this. */
const CE_DEFAULTS_KEY = 'ce_defaults';
async function dbSaveCeDefaults(list){
  /* Mirror locally first, so the presets survive a SharePoint failure the way
     everything else does. */
  try{localStorage.setItem('shic:ce_defaults',JSON.stringify(list));}catch{}
  if(USE_SP||getSiteURL()){
    try{
      const r=await spGet(spList('Companies'),"Title eq '"+CE_DEFAULTS_KEY+"'",'Id');
      if(r.length)await spPatch(spList('Companies'),r[0].Id,{shicData:JSON.stringify(list)});
      else await spPost(spList('Companies'),{Title:CE_DEFAULTS_KEY,shicData:JSON.stringify(list)});
      return true;
    }catch(e){console.warn('dbSaveCeDefaults:',e.message);}
  }
  return false;
}
async function dbGetCeDefaults(){
  if(USE_SP||getSiteURL()){
    try{
      const r=await spGet(spList('Companies'),"Title eq '"+CE_DEFAULTS_KEY+"'",'Id,shicData');
      if(r.length&&r[0].shicData){
        const v=JSON.parse(r[0].shicData);
        if(Array.isArray(v)){try{localStorage.setItem('shic:ce_defaults',JSON.stringify(v));}catch{}return v;}
      }
    }catch(e){console.warn('dbGetCeDefaults:',e.message);}
  }
  try{const s=localStorage.getItem('shic:ce_defaults');return s?JSON.parse(s):[];}catch{return [];}
}
/* The company's standard shift and OT multipliers. Another row in the
   Companies list, like ce_defaults, so it needs no new list. */
const SHIFT_RATES_KEY = 'shift_rates';
/* Company-wide feature switches, shared through the Companies list like the
   shift rates. */
const FEATURES_KEY = 'features';
async function dbSaveFeatures(obj){
  try{localStorage.setItem('shic:features',JSON.stringify(obj));}catch{}
  if(USE_SP||getSiteURL()){
    try{
      const r=await spGet(spList('Companies'),"Title eq '"+FEATURES_KEY+"'",'Id');
      if(r.length)await spPatch(spList('Companies'),r[0].Id,{shicData:JSON.stringify(obj)});
      else await spPost(spList('Companies'),{Title:FEATURES_KEY,shicData:JSON.stringify(obj)});
      return true;
    }catch(e){console.warn('dbSaveFeatures:',e.message);}
  }
  return false;
}
async function dbGetFeatures(){
  if(USE_SP||getSiteURL()){
    try{
      const r=await spGet(spList('Companies'),"Title eq '"+FEATURES_KEY+"'",'Id,shicData');
      if(r.length&&r[0].shicData){const v=JSON.parse(r[0].shicData);
        if(v&&typeof v==='object'){try{localStorage.setItem('shic:features',JSON.stringify(v));}catch{}return v;}}
    }catch(e){console.warn('dbGetFeatures:',e.message);}
  }
  try{return JSON.parse(localStorage.getItem('shic:features')||'{}');}catch{return {};}
}
/* Any other company-wide setting, filed in the Companies list under its own name.
   The quantity calculators keep their standards and the team's history this way, so
   they need no list of their own. Mirrored in this browser, like the shift rates. */
async function dbSaveCompanyKey(key,obj){
  try{localStorage.setItem('shic:co_'+key,JSON.stringify(obj));}catch{}
  if(USE_SP||getSiteURL()){
    try{
      const r=await spGet(spList('Companies'),"Title eq '"+key+"'",'Id');
      if(r.length)await spPatch(spList('Companies'),r[0].Id,{shicData:JSON.stringify(obj)});
      else await spPost(spList('Companies'),{Title:key,shicData:JSON.stringify(obj)});
      return true;
    }catch(e){console.warn('dbSaveCompanyKey '+key+':',e.message);}
  }
  return false;
}
async function dbGetCompanyKey(key){
  if(USE_SP||getSiteURL()){
    try{
      const r=await spGet(spList('Companies'),"Title eq '"+key+"'",'Id,shicData');
      if(r.length&&r[0].shicData){const v=JSON.parse(r[0].shicData);if(v&&typeof v==='object'){try{localStorage.setItem('shic:co_'+key,JSON.stringify(v));}catch{}return v;}}
    }catch(e){console.warn('dbGetCompanyKey '+key+':',e.message);}
  }
  try{const s=localStorage.getItem('shic:co_'+key);return s?JSON.parse(s):null;}catch{return null;}
}
/* A new CE's number is CLAIMED the moment it is handed out.
   The next free number used to be worked out on each person's screen from what was
   already saved, so two estimators who each pressed New CE before either had saved
   were offered the same one, and both found out only at Save. Now the number is
   written to a shared list of reservations and the list is read back to make sure
   the claim stood: if someone else claimed the same number first (the earlier
   time wins, the user name breaks a tie) this one steps to the next. A number
   reserved and never used is simply skipped, and the claim lapses after
   CE_RESERVE_DAYS. Drafts count too, so a number sitting in someone's saved draft
   is never offered again. Returns the number to use. */
const CE_RESERVE_KEY='ce_reserved',CE_RESERVE_DAYS=14,CE_RESERVE_RECHECK_MS=2500;
async function dbReserveCeNumber(prefix,history,known,user,onMoved){
  const me=String(user||'').toUpperCase(),now=Date.now();
  const read=async()=>{const v=await dbGetCompanyKey(CE_RESERVE_KEY);
    return(v&&Array.isArray(v.rows)?v.rows:[]).filter(r=>r&&r.n&&now-new Date(r.at).getTime()<CE_RESERVE_DAYS*864e5);};
  let taken=[...(known||[])];
  try{taken=taken.concat(await dbGetCeNumbers()||[]);}catch(_e){logSwallowed('db:dbReserveCeNumber',_e);}
  try{(await dbGetDrafts()||[]).forEach(x=>{const n=x&&x.info&&x.info.ceNum;if(n)taken.push(n);});}catch(_e){logSwallowed('db:dbReserveCeNumber',_e);}
  const sameSeq=(a,b)=>{const x=ceSeqOf(a),y=ceSeqOf(b);return !!x&&!!y&&x.seq===y.seq;};
  for(let i=0;i<8;i++){
    const rows=await read();
    const n=nextCeNum(history,prefix,taken.concat(rows.map(r=>r.n)));
    const mine={n,by:me,at:new Date().toISOString()};
    const live=new Set(taken.map(t=>String(t).toUpperCase()));
    const keep=rows.filter(r=>!live.has(String(r.n).toUpperCase()));
    const saved=await dbSaveCompanyKey(CE_RESERVE_KEY,{rows:[...keep,mine]});
    if(!saved)return n;
    const settled=()=>{if(onMoved)setTimeout(()=>_ceReserveRecheck(prefix,history,known,me,mine,onMoved),CE_RESERVE_RECHECK_MS);return n;};
    /* Read back. Two people writing at once can overwrite each other's row, so a
       missing row is written again before the claims are compared. */
    let after=await read();
    if(!after.some(r=>r.n===n&&r.by===me&&r.at===mine.at)){
      await dbSaveCompanyKey(CE_RESERVE_KEY,{rows:[...after,mine]});
      after=await read();
    }
    const rival=after.find(r=>r.by!==me&&sameSeq(r.n,n)&&(r.at<mine.at||(r.at===mine.at&&r.by<me)));
    if(!rival)return settled();
    await dbSaveCompanyKey(CE_RESERVE_KEY,{rows:after.filter(r=>!(r.n===n&&r.by===me&&r.at===mine.at))});
    taken.push(rival.n);
  }
  return nextCeNum(history,prefix,taken);
}
/* A second look a moment later. Two claims written at the same instant can overwrite
   each other, and the one whose row was lost would otherwise never know. If this
   claim has lost its row it is put back and the claims are compared again; losing
   the comparison moves it to a fresh number, reported through onMoved. */
async function _ceReserveRecheck(prefix,history,known,me,mine,onMoved){
  try{
    const now=Date.now();
    const read=async()=>{const v=await dbGetCompanyKey(CE_RESERVE_KEY);
      return(v&&Array.isArray(v.rows)?v.rows:[]).filter(r=>r&&r.n&&now-new Date(r.at).getTime()<CE_RESERVE_DAYS*864e5);};
    let rows=await read();
    if(!rows.some(r=>r.n===mine.n&&r.by===me&&r.at===mine.at)){await dbSaveCompanyKey(CE_RESERVE_KEY,{rows:[...rows,mine]});rows=await read();}
    const a=ceSeqOf(mine.n);
    const rival=rows.find(r=>{const b=ceSeqOf(r.n);return r.by!==me&&a&&b&&a.seq===b.seq&&(r.at<mine.at||(r.at===mine.at&&r.by<me));});
    if(!rival)return;
    await dbSaveCompanyKey(CE_RESERVE_KEY,{rows:rows.filter(r=>!(r.n===mine.n&&r.by===me&&r.at===mine.at))});
    const n2=await dbReserveCeNumber(prefix,history,[...(known||[]),rival.n],me,onMoved);
    if(n2&&n2!==mine.n)onMoved(n2);
  }catch(_e){logSwallowed('db:_ceReserveRecheck',_e);}
}
/* A mistyped CE number (11239 for 1239) is claimed in the shared reservation list the moment it is handed out, and stays there for
   CE_RESERVE_DAYS even after the CE is corrected, so every New CE carries on from it. A reservation is stray when no saved CE or draft
   uses it and it sits well above the highest number that is really in use (more than `margin` ahead -- a colleague's fresh CE is
   never that far ahead). `apply` false only looks. */
async function dbStrayCeReservations(apply,margin){
  const gap=margin==null?3:margin;
  const v=await dbGetCompanyKey(CE_RESERVE_KEY);
  const rows=v&&Array.isArray(v.rows)?v.rows:[];
  let real=[];
  try{real=real.concat(await dbGetCeNumbers()||[]);}catch(_e){logSwallowed('db:dbStrayCeReservations',_e);}
  try{(await dbGetDrafts()||[]).forEach(x=>{const n=x&&x.info&&x.info.ceNum;if(n)real.push(n);});}catch(_e){logSwallowed('db:dbStrayCeReservations',_e);}
  const live=new Set(real.map(r=>String(r).toUpperCase()));
  const top={};
  real.forEach(n=>{const s=ceSeqOf(n);if(!s)return;const y=s.seq.slice(0,4),k=parseInt(s.seq.slice(5),10)||0;if(k>(top[y]||0))top[y]=k;});
  const isStray=r=>{const s=ceSeqOf(r.n);if(!s||live.has(String(r.n).toUpperCase()))return false;const y=s.seq.slice(0,4);return (parseInt(s.seq.slice(5),10)||0)>(top[y]||0)+gap;};
  const stray=rows.filter(isStray);
  let saved=false;
  if(apply&&stray.length)saved=await dbSaveCompanyKey(CE_RESERVE_KEY,{rows:rows.filter(r=>!isStray(r))});
  return {total:rows.length,stray:stray.map(r=>r.n),top,saved};
}
/* ── Archiving old CEs ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
   CE_MP and CE_Resources hold every line of every CE ever saved, ~40 rows a CE, and only ever grow. An old, closed CE is read perhaps
   once a year, but its rows are counted in the list size every day. Archiving moves a CE's line items out of SharePoint into a file the
   admin keeps; the header stays (so Monitoring, the Dashboard and totals are untouched), marked info.archived. Nothing is deleted until
   the file has been handed to the admin and they have said so, and a CE comes back, exactly as it was, by restoring that file.
   An archived CE does not open (it would show an empty estimate): dbLoadCE flags it _partial and _archived, which the open, sign and
   save paths already refuse. */
const _ARCH_MP_COLS='Id,shicRole,shicRate,shicShift,shicDays,shicQty,shicPax,shicOTHours,shicPerDiem,shicTaskId,shicShares';
const _ARCH_RES_COLS='Id,shicTab,shicDesc,shicQty,shicUOM,shicCost,shicDays,shicTaskId,shicShares,'+['shicTier','shicHours','shicKW','shicRunHrs','shicSrc'].join(',');
function _archInfoOf(h){try{return JSON.parse(h.shicInfo||'{}')||{};}catch(_e){return {};}}
async function dbFindArchivable(months,progressCb){
  if(!(USE_SP||getSiteURL()))throw new Error('This needs a SharePoint connection.');
  const cut=Date.now()-(Number(months)||24)*30.44*864e5;
  const step=(m,p)=>{try{progressCb&&progressCb({msg:m,progress:p});}catch(_e){logSwallowed('db:archive.progress',_e);}};
  step('Reading CE headers...',0.1);
  const heads=await spGet(spList('CEs'),null,'Id,Title,shicTotal,shicSavedAt,shicInfo');
  step('Reading the Monitoring list...',0.3);
  const mon=(await dbGetMon())||{};
  const closed=new Set(statusGroupMembers('closed',statusNames()));
  step('Counting line items...',0.5);
  const cnt={};
  for(const list of ['CE_MP','CE_Resources']){
    const rows=await spGet(spList(list),null,'Id,shicCEId');
    for(const r of rows){const k=String(r.shicCEId);cnt[k]=(cnt[k]||0)+1;}
  }
  const out=[];
  for(const h of heads){
    const info=_archInfoOf(h);
    if(info.archived)continue;
    const n=cnt[String(h.Id)]||0;
    if(!n)continue;
    const m=mon[h.Id]||mon[String(h.Id)]||{};
    if(!closed.has(m.status))continue;
    const saved=new Date(h.shicSavedAt||0).getTime();
    const recv=/^\d{4}-\d{2}-\d{2}$/.test(String(m.dateRecv||''))?new Date(m.dateRecv+'T00:00:00').getTime():0;
    if(!(saved&&saved<cut)||(recv&&recv>=cut))continue;
    out.push({id:h.Id,ceNum:h.Title||('#'+h.Id),status:m.status,savedAt:h.shicSavedAt||'',total:Number(h.shicTotal||0),rows:n});
  }
  return out.sort((a,b)=>String(a.savedAt).localeCompare(String(b.savedAt)));
}
/* items: from dbFindArchivable. deliver(bundle) must put the file in the admin's hands; deleting starts only if it returns true. */
async function dbArchiveCEs(items,deliver,onStep){
  const say=m=>{try{onStep&&onStep(m);}catch(_e){logSwallowed('db:archive.progress',_e);}};
  const bundle={format:'shic-ce-archive',v:1,at:new Date().toISOString(),ces:[]};
  _spInvalidateBigList();
  for(const it of items){
    const [mp,res]=await Promise.all([_spGetByCE(spList('CE_MP'),it.id,_ARCH_MP_COLS),_spGetByCE(spList('CE_Resources'),it.id,_ARCH_RES_COLS)]);
    if(!mp.length&&!res.length){say('  skipped '+it.ceNum+': no line items found');continue;}
    bundle.ces.push({id:it.id,ceNum:it.ceNum,mp,res});
    say('  read '+it.ceNum+': '+(mp.length+res.length)+' line(s)');
  }
  if(!bundle.ces.length)return {archived:0,rows:0,failed:0};
  const ok=await deliver(bundle);
  if(!ok){say('Stopped before anything was deleted.');return {archived:0,rows:0,failed:0,stopped:true};}
  let archived=0,rows=0,failed=0;
  for(const c of bundle.ces){
    try{
      const h=(await spGet(spList('CEs'),`Id eq ${c.id}`,'Id,shicInfo,shicSavedAt'))[0];
      if(!h)throw new Error('header not found');
      /* The list was made some time ago and the file was read after it. A CE saved in between has lines the file does not hold. */
      const _it=items.find(x=>x.id===c.id);
      if(_it&&_it.savedAt&&h.shicSavedAt&&String(h.shicSavedAt)!==String(_it.savedAt)){say('  - '+c.ceNum+': saved again since the list was made, so nothing was deleted. Look again.');continue;}
      const info=_archInfoOf(h);
      info.archived={at:bundle.at,mp:c.mp.length,res:c.res.length};
      /* Flag first, rows second: an interruption leaves the flag with rows still there, which dbLoadCE ignores. */
      await spWithRetry(()=>spPatch(spList('CEs'),c.id,{shicInfo:JSON.stringify(info)}));
      const dels=[...c.mp.map(x=>()=>spDelete(spList('CE_MP'),x.Id)),...c.res.map(x=>()=>spDelete(spList('CE_Resources'),x.Id))];
      for(let i=0;i<dels.length;i+=5)await Promise.all(dels.slice(i,i+5).map(fn=>spWithRetry(fn)));
      archived++;rows+=c.mp.length+c.res.length;
      say('  ✓ '+c.ceNum+' archived');
    }catch(e){failed++;say('  ✗ '+c.ceNum+': '+(e.message||e)+' — its line items are still in the archive file');}
  }
  _spInvalidateBigList();
  return {archived,rows,failed};
}
async function dbRestoreArchive(bundle,onStep){
  const say=m=>{try{onStep&&onStep(m);}catch(_e){logSwallowed('db:archive.progress',_e);}};
  if(!bundle||bundle.format!=='shic-ce-archive'||!Array.isArray(bundle.ces))throw new Error('This is not a CE archive file.');
  const keep=r=>{const o={};Object.keys(r).forEach(k=>{if(/^shic/.test(k)&&k!=='shicCEId'&&r[k]!==null&&r[k]!==undefined)o[k]=r[k];});return o;};
  let restored=0,skipped=0,rows=0;
  for(const c of bundle.ces){
    try{
      let h=(await spGet(spList('CEs'),`Id eq ${c.id}`,'Id,Title,shicInfo'))[0];
      if(!h||String(h.Title||'')!==String(c.ceNum||'')){const byNum=await spGet(spList('CEs'),`Title eq '${String(c.ceNum||'').replace(/'/g,"''")}'`,'Id,Title,shicInfo');h=byNum[0];}
      if(!h){skipped++;say('  - '+c.ceNum+': no CE with this number any more, not restored');continue;}
      _spInvalidateBigList();
      const have=(await _spGetByCE(spList('CE_MP'),h.Id,'Id')).length+(await _spGetByCE(spList('CE_Resources'),h.Id,'Id')).length;
      if(have){skipped++;say('  - '+c.ceNum+': already has '+have+' line(s) in SharePoint, left alone');continue;}
      const posts=[...c.mp.map(r=>()=>spWithRetry(()=>spPost(spList('CE_MP'),{...keep(r),shicCEId:h.Id}))),...c.res.map(r=>()=>spWithRetry(()=>spPost(spList('CE_Resources'),{...keep(r),shicCEId:h.Id})))];
      for(let i=0;i<posts.length;i+=5)await Promise.all(posts.slice(i,i+5).map(fn=>fn()));
      const info=_archInfoOf(h);delete info.archived;
      await spWithRetry(()=>spPatch(spList('CEs'),h.Id,{shicInfo:JSON.stringify(info)}));
      restored++;rows+=posts.length;say('  ✓ '+c.ceNum+' restored ('+posts.length+' line(s))');
    }catch(e){skipped++;say('  ✗ '+c.ceNum+': '+(e.message||e));}
  }
  _spInvalidateBigList();
  return {restored,skipped,rows};
}
/* BACKUP AND RESTORE of what SharePoint holds.
   dbBackupSharePoint reads the lists straight from the site (not this browser's copy) into one file; dbBackupCheck proves the file is whole;
   dbBackupCompare says, read-only, what the site no longer has or holds differently; dbRestoreMissingCEs puts back ONLY the CEs the site no
   longer has, through the ordinary save, so the line order, totals and approvals come back as saved. It never overwrites a CE that exists.
   The Users list is left out on purpose: it holds password hashes, and an unprotected file must not. */
const BACKUP_LISTS=['CEs','CE_MP','CE_Resources','Monitoring','CE_Documents','Masterlist','SowLib','Companies','Drafts','AuditLog'];
const BACKUP_MUST=['CEs','CE_MP','CE_Resources','Monitoring'];
function _bkHash(s){let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)>>>0;}return h.toString(16);}
function _bkSlim(r){const o={};Object.keys(r||{}).forEach(k=>{if(k==='Id'||k==='Title'||/^shic/.test(k))o[k]=r[k];});return o;}
async function dbBackupSharePoint(onStep,by){
  const say=m=>{try{onStep&&onStep(m);}catch(_e){logSwallowed('db:backup.progress',_e);}};
  if(!(USE_SP||getSiteURL()))throw new Error('SharePoint is not connected, so there is nothing to back up.');
  const b={format:'shic-backup',v:1,at:new Date().toISOString(),by:by||'',build:(typeof APP_BUILD==='undefined'?'':String(APP_BUILD)),lists:{},counts:{},hashes:{},failed:[]};
  for(const name of BACKUP_LISTS){
    try{
      const rows=(await spGet(spList(name))).map(_bkSlim);
      b.lists[name]=rows;b.counts[name]=rows.length;b.hashes[name]=_bkHash(JSON.stringify(rows));
      say('  read '+name+': '+rows.length+' row(s)');
    }catch(e){
      b.failed.push({list:name,reason:String((e&&e.message)||e).slice(0,160)});
      say('  ✗ '+name+': '+((e&&e.message)||e));
    }
  }
  b.complete=!b.failed.some(f=>BACKUP_MUST.includes(f.list));
  return b;
}
/* A file written by the Power Automate flow names a row's id ID, as that connector does; the app and its own files say Id. */
function dbBackupNormalize(b){
  if(b&&b.lists&&typeof b.lists==='object')Object.keys(b.lists).forEach(n=>{
    if(Array.isArray(b.lists[n]))b.lists[n].forEach(r=>{if(r&&r.Id===undefined&&r.ID!==undefined)r.Id=r.ID;});
  });
  return b;
}
/* Pure: is this file whole and unaltered? Returns {ok,problems,counts}. */
function dbBackupCheck(b){
  dbBackupNormalize(b);
  const problems=[];
  if(!b||b.format!=='shic-backup'||!b.lists)return{ok:false,problems:['This is not a SHIC backup file.'],counts:{}};
  const counts={};
  BACKUP_LISTS.forEach(n=>{
    const rows=b.lists[n];
    if(!Array.isArray(rows)){if(BACKUP_MUST.includes(n))problems.push(n+' is missing from the file.');return;}
    counts[n]=rows.length;
    if(b.counts&&b.counts[n]!==rows.length)problems.push(n+' holds '+rows.length+' row(s) but the file says '+b.counts[n]+'.');
    if(b.hashes&&b.hashes[n]&&b.hashes[n]!==_bkHash(JSON.stringify(rows)))problems.push(n+' was changed after the backup was made.');
  });
  if(b.complete===false)problems.push('The backup was made with '+((b.failed||[]).map(f=>f.list).join(', '))+' unreadable, so it is incomplete.');
  const heads=b.lists.CEs||[],ids=new Set(heads.map(h=>h.Id));
  const orphan=(b.lists.CE_MP||[]).concat(b.lists.CE_Resources||[]).filter(r=>!ids.has(r.shicCEId)).length;
  if(orphan)problems.push(orphan+' line(s) belong to a CE that is not in the file.');
  return{ok:!problems.length,problems,counts};
}
/* Read-only. missing: in the file, not on the site (by CE number). differs: on both, with another total or saved date. noLines: on the site with no lines where the file has some. */
async function dbBackupCompare(b,onStep){
  const say=m=>{try{onStep&&onStep(m);}catch(_e){logSwallowed('db:backup.progress',_e);}};
  const chk=dbBackupCheck(b);
  if(!chk.ok)throw new Error(chk.problems[0]);
  say('Reading what the site holds now...');
  const live=await spGet(spList('CEs'),'','Id,Title,shicTotal,shicSavedAt');
  const have={};live.forEach(h=>{have[String(h.Title||'').toUpperCase()]=h;});
  const lineCt={};
  for(const l of ['CE_MP','CE_Resources']){(await spGet(spList(l),'','Id,shicCEId')).forEach(r=>{const k=String(r.shicCEId);lineCt[k]=(lineCt[k]||0)+1;});}
  const inFile={};(b.lists.CE_MP||[]).concat(b.lists.CE_Resources||[]).forEach(r=>{const k=String(r.shicCEId);inFile[k]=(inFile[k]||0)+1;});
  const out={missing:[],differs:[],noLines:[],same:0,onlyOnSite:0};
  const seen=new Set();
  for(const h of b.lists.CEs){
    const k=String(h.Title||'').toUpperCase();seen.add(k);
    const cur=have[k];
    if(!cur){out.missing.push({ceNum:h.Title,total:Number(h.shicTotal||0),lines:inFile[String(h.Id)]||0});continue;}
    const n=inFile[String(h.Id)]||0,now=lineCt[String(cur.Id)]||0;
    if(n&&!now){out.noLines.push({ceNum:h.Title,lines:n});continue;}
    if(Math.abs(Number(cur.shicTotal||0)-Number(h.shicTotal||0))>0.005||n!==now)out.differs.push({ceNum:h.Title,fileTotal:Number(h.shicTotal||0),siteTotal:Number(cur.shicTotal||0),fileLines:n,siteLines:now,newer:String(cur.shicSavedAt||'')>String(h.shicSavedAt||'')});
    else out.same++;
  }
  out.onlyOnSite=live.filter(h=>!seen.has(String(h.Title||'').toUpperCase())).length;
  return out;
}
/* Puts back the CEs the site does not have. Nothing that exists is changed. */
async function dbRestoreMissingCEs(b,onStep){
  const say=m=>{try{onStep&&onStep(m);}catch(_e){logSwallowed('db:backup.progress',_e);}};
  const cmp=await dbBackupCompare(b,onStep);
  const want=new Set(cmp.missing.map(x=>String(x.ceNum).toUpperCase()));
  let restored=0,failed=0;
  for(const h of b.lists.CEs){
    if(!want.has(String(h.Title||'').toUpperCase()))continue;
    try{
      const mp=(b.lists.CE_MP||[]).filter(r=>r.shicCEId===h.Id),rr=(b.lists.CE_Resources||[]).filter(r=>r.shicCEId===h.Id);
      const ce=_assembleCE(h,mp.map(r=>({...r})),rr.map(r=>({...r})));
      const res=await dbSaveHistory(ce,{});
      if(!res||!res.sp)throw new Error((res&&res.reason)||'the site did not accept the save');
      const back=await spGet(spList('CEs'),`Title eq '${String(h.Title).replace(/'/g,"''")}'`,'Id');
      const newId=back[0]&&back[0].Id;
      if(!newId)throw new Error('the restored CE could not be found afterwards');
      for(const m of (b.lists.Monitoring||[]).filter(x=>x.shicCEId===h.Id)){
        const {Id,shicCEId,...rest}=m;
        await _monWrite(p=>spWithRetry(()=>spPost(spList('Monitoring'),p)),{...rest,shicCEId:newId});
      }
      restored++;say('  ✓ '+h.Title+' restored ('+(mp.length+rr.length)+' line(s))');
    }catch(e){failed++;say('  ✗ '+h.Title+': '+((e&&e.message)||e));}
  }
  _spInvalidateBigList();
  return{restored,failed};
}
/* When the last backup was made, shared by every admin. */
async function dbBackupNoteSave(b,by){return dbSaveCompanyKey('last_backup',{at:b.at,by:by||b.by||'',counts:b.counts,complete:b.complete!==false});}
async function dbBackupNoteGet(){try{return await dbGetCompanyKey('last_backup');}catch(_e){return null;}}
/* Whole days since the last backup, from the shared note; null when none was ever made. */
function backupAgeDays(note,now){
  const t=note&&note.at?new Date(note.at).getTime():NaN;
  return isFinite(t)?Math.max(0,Math.floor(((now||Date.now())-t)/864e5)):null;
}
/* An admin is reminded once a day, in this browser, when the last backup is over BACKUP_NAG_DAYS old or there never was one. */
const BACKUP_NAG_DAYS=7;
async function dbWarnBackupDue(){
  const today=new Date().toISOString().slice(0,10);
  if(LS.get('backup_nag_checked')===today)return null;
  const note=await dbBackupNoteGet(),age=backupAgeDays(note);
  LS.set('backup_nag_checked',today);
  if(age!==null&&age<=BACKUP_NAG_DAYS)return null;
  const msg=age===null?'No backup of SharePoint has been made yet. Users tab, Backup and restore, Download a backup now.'
    :'The last backup of SharePoint was '+age+' days ago. Users tab, Backup and restore, Download a backup now.';
  setTimeout(()=>(window._shicToast||console.warn)(msg,true),1500);
  return msg;
}

async function dbSaveShiftRates(obj){
  try{localStorage.setItem('shic:shift_rates',JSON.stringify(obj));}catch{}
  if(USE_SP||getSiteURL()){
    try{
      const r=await spGet(spList('Companies'),"Title eq '"+SHIFT_RATES_KEY+"'",'Id');
      if(r.length)await spPatch(spList('Companies'),r[0].Id,{shicData:JSON.stringify(obj)});
      else await spPost(spList('Companies'),{Title:SHIFT_RATES_KEY,shicData:JSON.stringify(obj)});
      return true;
    }catch(e){console.warn('dbSaveShiftRates:',e.message);}
  }
  return false;
}
async function dbGetShiftRates(){
  if(USE_SP||getSiteURL()){
    try{
      const r=await spGet(spList('Companies'),"Title eq '"+SHIFT_RATES_KEY+"'",'Id,shicData');
      if(r.length&&r[0].shicData){
        const v=JSON.parse(r[0].shicData);
        if(v&&typeof v==='object'){try{localStorage.setItem('shic:shift_rates',JSON.stringify(v));}catch{}return v;}
      }
    }catch(e){console.warn('dbGetShiftRates:',e.message);}
  }
  try{const s=localStorage.getItem('shic:shift_rates');return s?JSON.parse(s):null;}catch{return null;}
}
/* The five masterlist sections, and how an item is recognised across two
   browsers. An id is the real identity; a name is the fallback for rows that
   came in from a workbook before ids were handed out, so the same role does
   not come back as a second copy of itself. */
const ML_SECS=['manpower','tools','materials','ppe','vehicles'];
function _mlKey(it){
  if(!it||typeof it!=='object')return null;
  if(it.id!=null&&it.id!=='')return 'id:'+String(it.id);
  const nm=String(it.role||it.desc||'').trim().toUpperCase();
  return nm?'nm:'+String(it.cat||'').trim().toUpperCase()+'|'+nm:null;
}
/* Save the masterlist.

   opts.deleted      {section: [ids]} the caller removed on purpose.
   opts.replaceTabs  sections the caller is rewriting whole -- Clear List and
                     Reset Defaults, which really do mean "this and nothing
                     else in this tab".

   Returns {sp, adopted, merged, reason}. The masterlist is ONE JSON blob in
   ONE row, read at startup, and every save wrote the whole blob back. The
   conflict guard noticed that the site was newer and then overwrote it
   anyway, with a console.warn nobody sees -- so a rate a colleague changed
   this morning was gone the moment anybody else saved. Items the site has
   that the caller does not are merged back in and handed to the caller in
   `adopted`, section by section. */
/* Masterlist Trash. Deleted items wait here for 30 days before they are gone
   for good, so a stray click on the red x can be undone. Kept as one JSON row
   ('trash') in the Masterlist list beside 'config', and mirrored locally.

   op.add     entries to put in: {key, tab, item, at, by}
   op.remove  keys to take out (restored, or deleted forever)
   Anything older than 30 days is dropped on every read and write. */
const ML_TRASH_DAYS = 30;
/* The Trash is also held in this browser, whose storage is about 5 MB for everything, so age alone is not a bound: deleting a long list
   (or Clear List) puts every row in it for 30 days. It is capped by count and by size as well, keeping the NEWEST entries and letting the
   oldest go first. A single delete of more rows than the cap keeps the cap's worth of that batch. */
const ML_TRASH_MAX = 1000;
const ML_TRASH_MAX_BYTES = 500 * 1024;
function _mlTrashCap(list){
  const l = Array.isArray(list) ? list : [];
  const sizes = l.map(e => JSON.stringify(e).length);
  if (l.length <= ML_TRASH_MAX && sizes.reduce((a, b) => a + b, 0) <= ML_TRASH_MAX_BYTES) return l;
  const order = l.map((e, i) => i).sort((a, b) => (new Date(l[b].at).getTime() || 0) - (new Date(l[a].at).getTime() || 0));
  const keep = new Set();
  let bytes = 0;
  for (const i of order) {
    if (keep.size >= ML_TRASH_MAX || bytes + sizes[i] > ML_TRASH_MAX_BYTES) break;
    keep.add(i); bytes += sizes[i];
  }
  return l.filter((e, i) => keep.has(i));
}
function _mlTrashFresh(list){
  const cut = Date.now() - ML_TRASH_DAYS * 864e5;
  return _mlTrashCap((Array.isArray(list) ? list : []).filter(e => e && e.key && new Date(e.at).getTime() > cut));
}
/* On every start: the copy kept in this browser is cleaned up now, not the next time someone happens to open or change the Trash --
   an expired entry used to sit in storage until then. */
(function pruneMlTrashOnLoad(){
  try {
    const l = LS.get('ml_trash');
    if (!Array.isArray(l)) return;
    const f = _mlTrashFresh(l);
    if (f.length !== l.length) LS.set('ml_trash', f);
  } catch (e) { logSwallowed('db:pruneMlTrashOnLoad', e); }
})();
/* A user's saved signature, used to pre-fill Approve & Sign. One row per
   user ('sig:<username>') in the Masterlist list, beside 'config' and 'trash'.
   Mirrored locally so it is there offline. */
async function dbGetMySig(username){
  const k='sig:'+String(username||'').toLowerCase();
  if(USE_SP||getSiteURL()){
    try{const r=await spGet(spList('Masterlist'),"Title eq '"+k.replace(/'/g,"''")+"'",'Id,shicData');
      const v=r.length&&r[0].shicData?(JSON.parse(r[0].shicData).img||''):'';
      LS.set('my_sig:'+k,v);return v;}catch(e){console.warn('dbGetMySig:',e.message);}
  }
  return LS.get('my_sig:'+k)||'';
}
async function dbSaveMySig(username,img){
  const k='sig:'+String(username||'').toLowerCase();
  LS.set('my_sig:'+k,img||'');
  if(USE_SP||getSiteURL()){
    try{const r=await spGet(spList('Masterlist'),"Title eq '"+k.replace(/'/g,"''")+"'",'Id');
      const body={shicData:JSON.stringify({img:img||'',at:new Date().toISOString()})};
      if(r.length)await spWithRetry(()=>spPatch(spList('Masterlist'),r[0].Id,body));
      else await spWithRetry(()=>spPost(spList('Masterlist'),{Title:k,...body}));
      return true;}catch(e){console.warn('dbSaveMySig:',e.message);return false;}
  }
  return false;
}
async function dbGetMLTrash(){
  if(USE_SP||getSiteURL()){
    try{const r=await spGet(spList('Masterlist'),"Title eq 'trash'",'Id,shicData');
      const v=r.length&&r[0].shicData?JSON.parse(r[0].shicData):[];
      const f=_mlTrashFresh(v);LS.set('ml_trash',f);return f;}catch(e){console.warn('dbGetMLTrash:',e.message);}
  }
  return _mlTrashFresh(LS.get('ml_trash'));
}
async function dbMLTrashOp(op){
  const o=op||{};const rm=new Set((o.remove||[]).map(String));
  const apply=list=>{const have=new Set();const out=[];
    for(const e of [...(o.add||[]),..._mlTrashFresh(list)]){if(!e||rm.has(String(e.key))||have.has(e.key))continue;have.add(e.key);out.push(e);}
    return _mlTrashCap(out);};
  let local=apply(LS.get('ml_trash'));LS.set('ml_trash',local);
  if(USE_SP||getSiteURL()){
    try{const r=await spGet(spList('Masterlist'),"Title eq 'trash'",'Id,shicData');
      let theirs=[];try{theirs=r.length&&r[0].shicData?JSON.parse(r[0].shicData):[];}catch(_e){logSwallowed('db:dbMLTrashOp',_e);}
      const out=apply(theirs);
      if(r.length)await spWithRetry(()=>spPatch(spList('Masterlist'),r[0].Id,{shicData:JSON.stringify(out)}));
      else await spWithRetry(()=>spPost(spList('Masterlist'),{Title:'trash',shicData:JSON.stringify(out)}));
      LS.set('ml_trash',out);return{sp:true,list:out};
    }catch(e){console.warn('dbMLTrashOp:',e.message);return{sp:false,list:local,reason:e.message};}
  }
  return{sp:false,list:local};
}
/* How the Masterlist sits on SharePoint.

   It was ONE JSON blob in ONE row ('config'): every save rewrote all of it, and the row's size was a ceiling on the whole list. It is now
   split into parts of ML_CHUNK items, one row each ('ml:<section>:<n>'), plus an index row ('ml:index') that says how many parts each
   section has. A save writes only the parts that changed. The old 'config' row is left exactly as it was: it is the fallback for a
   site that has not been saved by this version yet, and it stays as a snapshot of the last list in the old form (a browser still running
   an older build keeps reading and writing it, and will not see changes made from here). */
const ML_CHUNK=400;
async function _mlReadSP(){
  const L=spList('Masterlist');
  const ix=await spGet(L,"Title eq 'ml:index'",'Id,Modified,shicData');
  if(ix.length&&ix[0].shicData){
    let idx=null;try{idx=JSON.parse(ix[0].shicData);}catch(_e){logSwallowed('db:_mlReadSP',_e);}
    if(idx&&idx.v===2&&idx.counts){
      const rows=await spGet(L,"startswith(Title,'ml:')",'Id,Title,shicData');
      const byTitle={};rows.forEach(r=>{if(r.Title!=='ml:index')byTitle[r.Title]=r;});
      const data={...(idx.extra||{})};
      for(const sec of ML_SECS){
        const n=idx.counts[sec]||0;let list=[];
        for(let i=0;i<n;i++){
          const r=byTitle['ml:'+sec+':'+i];
          if(!r||!r.shicData)throw new Error('the masterlist is incomplete on SharePoint ('+sec+' part '+(i+1)+' of '+n+' is missing)');
          list=list.concat(JSON.parse(r.shicData));
        }
        data[sec]=list;
      }
      return{data,rows:byTitle,index:ix[0],modified:ix[0].Modified};
    }
  }
  const r=await spGet(L,"Title eq 'config'",'Id,Modified,shicData');
  let data=null;
  if(r.length&&r[0].shicData){try{data=JSON.parse(r[0].shicData);}catch(_e){logSwallowed('db:_mlReadSP',_e);}}
  return{data,rows:{},index:null,modified:r.length?r[0].Modified:null};
}
async function _mlWriteSP(merged,prior){
  const L=spList('Masterlist');const rows=prior.rows||{};const counts={},extra={};
  for(const k of Object.keys(merged))if(ML_SECS.indexOf(k)<0)extra[k]=merged[k];
  for(const sec of ML_SECS){
    const list=Array.isArray(merged[sec])?merged[sec]:[];
    const n=Math.ceil(list.length/ML_CHUNK);counts[sec]=n;
    for(let i=0;i<n;i++){
      const body=JSON.stringify(list.slice(i*ML_CHUNK,(i+1)*ML_CHUNK));const t='ml:'+sec+':'+i;const ex=rows[t];
      if(ex){if(ex.shicData!==body)await spWithRetry(()=>spPatch(L,ex.Id,{shicData:body}));}
      else await spWithRetry(()=>spPost(L,{Title:t,shicData:body}));
    }
  }
  /* The index goes last: a reader that finds it finds every part it lists. */
  const ixBody=JSON.stringify({v:2,counts,extra,at:new Date().toISOString()});
  if(prior.index)await spWithRetry(()=>spPatch(L,prior.index.Id,{shicData:ixBody}));
  else await spWithRetry(()=>spPost(L,{Title:'ml:index',shicData:ixBody}));
  /* Parts past the new end (a list that shrank, or was cleared) are removed once the index no longer names them. */
  for(const t of Object.keys(rows)){
    const m=/^ml:([a-z]+):(\d+)$/.exec(t);
    if(m&&!(counts[m[1]]>Number(m[2]))){try{await spDelete(L,rows[t].Id);}catch(e){console.warn('dbSaveML: could not remove old part '+t+':',e.message);}}
  }
}
async function dbSaveML(data,opts){
/* Mirror locally FIRST, on both branches. The SharePoint branch used to
   `return` before ever reaching the LS.set below, so saving the masterlist
   while online left the offline cache stale forever. */
LS.set('masterlist',data);LS.set('masterlist_savedAt',new Date().toISOString());
const o=opts||{};const _del=o.deleted||{};const _repl=new Set(o.replaceTabs||[]);
if(USE_SP||getSiteURL()){try{const prior=await _mlReadSP();
  let merged=data,adopted={},adoptedN=0;
  {
    const theirs=prior.data;
    if(theirs&&typeof theirs==='object'){
      merged={...data};
      for(const sec of ML_SECS){
        if(_repl.has(sec))continue;
        const mine=Array.isArray(data[sec])?data[sec]:[];
        const other=Array.isArray(theirs[sec])?theirs[sec]:[];
        if(!other.length)continue;
        const gone=new Set((_del[sec]||[]).map(String));
        const have=new Set(mine.map(_mlKey).filter(Boolean));
        const keep=other.filter(it=>{
          const k=_mlKey(it);
          if(!k)return false;
          if(have.has(k))return false;
          return !(it.id!=null&&gone.has(String(it.id)));
        });
        if(keep.length){adopted[sec]=keep;adoptedN+=keep.length;merged[sec]=[...keep,...mine];}
      }
    }
  }
  if(adoptedN){LS.set('masterlist',merged);}
  if(prior.modified){/* Conflict guard: if SP was updated more recently than our local copy, warn before overwriting */const spModified=new Date(prior.modified||0).getTime();const localSavedAt=new Date(LS.get('masterlist_savedAt')||0).getTime();if(spModified>localSavedAt+5000)console.warn('dbSaveML: SP masterlist was modified by another user at',prior.modified,'— merged',adoptedN,'item(s) back in');}
  await _mlWriteSP(merged,prior);return{sp:true,adopted,merged};}catch(e){
/* Reported, not swallowed. This caught the SharePoint failure and returned as
   if it had worked, so saveML marked the masterlist "synced" and the sidebar
   showed a tick while every rate change sat in one browser. The same silence
   put 48 CEs into SharePoint as headers with no line items. */
console.warn('dbSaveML:',e.message);return{sp:false,reason:e.message};}}
return{sp:false,reason:'SharePoint is not configured'};}
/* Save the scope library.

   opts.deleted  ids the caller deleted on purpose, this session. Only these
                 are removed from SharePoint.
   opts.replace  true for Import-replace and Reset Defaults, the two callers
                 that really do mean "this list, and nothing else".

   Returns {sp, adopted, reason}. `adopted` is every service SharePoint had
   that the caller's list did not and did not delete -- another user's work,
   which the caller must fold into its own copy and say so.

   It used to make SharePoint MATCH the list it was handed, unconditionally.
   That is right for a replace and wrong for everything else: the library is
   loaded once at startup, so a browser that had been open since before a
   colleague added three services deleted those three services the next time
   its owner edited anything at all, silently. Deliberate deletion is now
   named by the caller rather than inferred from absence. */
async function dbSaveSowLib(lib,opts){
  const o=opts||{};
  const deleted=new Set((o.deleted||[]).map(String));
  const replace=o.replace===true;
  if(USE_SP||getSiteURL()){
    try{
      /* Fetch current SP state first */
      const existing=await spGet(spList('SowLib'),'','Id,shicData');
      /* Build SP map: svc.id (string) → {spRowId, svc} */
      const spMap={};
      existing.forEach(r=>{
        try{const d=JSON.parse(r.shicData||'{}');if(d&&d.id!=null)spMap[String(d.id)]={spId:r.Id,svc:d,raw:r.shicData};}catch(_e){logSwallowed('db:dbSaveSowLib',_e);}
      });
      /* Build local map: svc.id (string) → svc */
      const localMap={};
      lib.forEach(s=>localMap[String(s.id)]=s);
      /* What the site has that this caller does not, minus what it deleted. */
      const adopted=[];
      if(!replace){
        for(const k of Object.keys(spMap))
          if(localMap[k]===undefined&&!deleted.has(k))adopted.push(spMap[k].svc);
      }
      for(const s of lib){
        const spId=(spMap[String(s.id)]||{}).spId;
        const data={Title:(s.cat||'')+(s.cat&&s.title?' | ':'')+s.title,shicData:JSON.stringify(s)};
        /* One row per service. A service the site already holds exactly as it is here is left alone: every save used to rewrite all of
           them, so editing one service meant hundreds of writes, each a chance to be throttled or to land on a colleague's change. */
        if(spId!=null&&spMap[String(s.id)].raw===data.shicData)continue;
        if(spId!=null)await spPatch(spList('SowLib'),spId,data);
        else await spPost(spList('SowLib'),data);
      }
      /* Never on an empty list. A failed read or a half-loaded editor handing
         over [] must not be able to empty the site's library, and no legitimate
         caller ever saves an empty one -- Reset Defaults writes the seeded set,
         not nothing. */
      if(lib.length){
        for(const r of existing){
          let id=null;
          try{const d=JSON.parse(r.shicData||'{}');id=d&&d.id!=null?String(d.id):null;}catch(_e){logSwallowed('db:dbSaveSowLib',_e);}
          /* A row with no readable id names no service, so nothing can ask for
             it back; it goes only when the caller is rewriting the whole list. */
          const gone=id===null?replace:(replace?localMap[id]===undefined:deleted.has(id));
          if(gone)await spDelete(spList('SowLib'),r.Id).catch(_e=>logSwallowed('db:dbSaveSowLib',_e));
        }
      }
      return {sp:true,adopted};
    }catch(e){console.warn('dbSaveSowLib:',e.message);
      /* Reported, not swallowed. A save that failed used to return false into
         a .catch(_e=>logSwallowed('db:dbSaveSowLib',_e)) while the sidebar kept its tick, so a library edited
         all afternoon could exist in one browser and nowhere else. */
      lsPut('sy3:sowlib',lib,'the Scope Library');
      return {sp:false,adopted:[],reason:e.message};}
  }
  /* Raw key, no shic: prefix — App.js reads localStorage['sy3:sowlib'] directly.
     LS.set would write 'shic:sy3:sowlib', which nothing ever read. */
  lsPut('sy3:sowlib',lib,'the Scope Library');
  return {sp:false,adopted:[],reason:'SharePoint is not configured'};
}
async function dbGetSowLib(){
  if(USE_SP||getSiteURL()){
    try{
      const rows=await spGet(spList('SowLib'),'','Id,Title,shicData');
      if(rows.length){
        const parsed=rows.filter(r=>r.shicData).map(r=>{try{return JSON.parse(r.shicData);}catch{return null;}}).filter(Boolean);
        /* One service per id, and one per title within a category. A site that
           was merged before this fix holds both the old library and the new
           one, and the reader is where that stops being visible: the last row
           wins, which is the most recently written. */
        const byId={},byName={};
        for(const svc of parsed){
          if(svc&&svc.id!=null)byId[String(svc.id)]=svc;
          else byName['\u0000'+Math.random()]=svc;
        }
        const uniq=[];
        for(const svc of Object.values(byId)){
          const key=String(svc.cat||'').toUpperCase().trim()+'|'+String(svc.title||'').toUpperCase().trim();
          byName[key]=svc;
        }
        for(const svc of Object.values(byName))uniq.push(svc);
        if(uniq.length)return uniq.sort((a,b)=>String(a.id||'').localeCompare(String(b.id||''),undefined,{numeric:true}));
      }
    }catch(e){console.warn('dbGetSowLib:',e.message);}
  }
  try{const s=localStorage.getItem('sy3:sowlib');return s?JSON.parse(s):null;}catch{return null;}
}
async function ensureAdmin() {
  try {
    /* Migrate data from old sy3: prefix to shic: prefix */
    try {
      const oldUsers = localStorage.getItem('sy3:users');
      if (oldUsers && !localStorage.getItem('shic:users')) {
        localStorage.setItem('shic:users', oldUsers);
        localStorage.removeItem('sy3:users');
      }
      const oldHistory = localStorage.getItem('sy3:history');
      if (oldHistory && !localStorage.getItem('shic:history')) {
        localStorage.setItem('shic:history', oldHistory);
        localStorage.removeItem('sy3:history');
      }
      const oldML = localStorage.getItem('sy3:masterlist');
      if (oldML && !localStorage.getItem('shic:masterlist')) {
        localStorage.setItem('shic:masterlist', oldML);
        localStorage.removeItem('sy3:masterlist');
      }
    } catch (me) {
      console.warn('migration:', me);
    }
    /* Never mint a local admin on a SharePoint-backed install. The admin lives
       in the Users list; if we cannot read it we know nothing about who exists,
       and inventing one is a privilege-escalation route — any user could open
       the app offline and read the generated password straight off the toast.
       Only a genuinely unconfigured install has a first run to seed. */
    if (USE_SP || getSiteURL()) return;
    const u = await dbGetUsers();
    /* An owner counts — they hold every admin power, so a fresh admin must not
       be minted alongside one. */
    const admin = u.find(x => x && hasAdminPowers(x.role));
    if (!admin) {
      /* Generate a random first-run password — never hardcoded in source */
      const tmpPw = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(36)).join('').slice(0,10) + 'A1!';
      const h = await hashPassword(tmpPw);
      await dbCreateUser({username:'admin',name:'Administrator',hash:h,role:'admin',status:'approved',email:'',createdAt:new Date().toISOString()});
      console.info('%cSHIC first-run admin password: '+tmpPw+' — Change this immediately in Admin Panel.','color:#F59E0B;font-weight:bold');setTimeout(()=>(window._shicToast||console.warn)('First-run admin created. Temporary password: '+tmpPw+' — Change this in Admin Panel immediately.',true),2000);
    }
  } catch (e) {
    console.warn('seed admin:', e);
  }
}
/* ── Roles and ownership ─────────────────────────────────────────────────────
   Three roles: owner > admin > user. Exactly one owner.

   The point of `owner` is that delegated admins can run the day to day without
   being able to remove or demote the person who delegated to them. The owner
   picks their own successor; nobody else can.

   HONEST LIMIT: this is enforced in the app, not by SharePoint. The real
   boundary is the Users list permissions — anyone who can write shicRole there
   (via the list UI, Graph, or the browser console) can still change roles. This
   stops a delegated admin from doing it by accident or on impulse through the
   app, and every attempt is audit-logged. It is not a defence against someone
   with direct list access. Restrict write access to the Users list in
   SharePoint if that matters.                                                */
const ROLE_OWNER='owner', ROLE_ADMIN='admin', ROLE_USER='user', ROLE_REQUESTOR='requestor';
const _role=u=>String((u&&u.role)||u||'').toLowerCase();
const isOwnerRole=r=>_role(r)===ROLE_OWNER;
/* The owner keeps every admin power; `admin` alone is the delegated tier. */
const hasAdminPowers=r=>{const x=_role(r);return x===ROLE_OWNER||x===ROLE_ADMIN;};
/* A requestor raises the request -- the CE number, the customer, what the job
   is, when it is wanted and who is to cost it -- and hands it over there. They
   see everything that comes back, and change none of it: the one thing they
   may save is their own request, and only while it is still a request. */
const isRequestorRole=r=>_role(r)===ROLE_REQUESTOR;
const canCostCE=r=>!isRequestorRole(r);
const ROLE_NAMES={owner:'Owner',admin:'Admin',user:'Estimator',requestor:'Requestor'};
const roleName=r=>ROLE_NAMES[_role(r)]||_role(r)||'user';
/* Every role an admin may hand out. The owner is reached by transfer alone, so
   it is not among them: this cannot mint a second owner. */
const ASSIGNABLE_ROLES=[ROLE_USER,ROLE_REQUESTOR,ROLE_ADMIN];
/* The role one press of the role button produces. The button used to work
   this out for itself while its LABEL was written separately -- so when
   Requestor was added to the cycle the label was left saying '->Admin', and
   an admin looking at the Users tab could see no way to make a Requestor at
   all, though the button made one. One answer, used by both. */
const nextRole=r=>{const at=ASSIGNABLE_ROLES.indexOf(_role(r));return ASSIGNABLE_ROLES[(at<0?0:at+1)%ASSIGNABLE_ROLES.length];};
const findOwner=users=>(users||[]).find(u=>u&&isOwnerRole(u.role))||null;
const sameUser=(a,b)=>{const x=String((a&&a.username)||a||'').toLowerCase(),y=String((b&&b.username)||b||'').toLowerCase();return !!x&&x===y;};

/* One place that answers "may this person change that account?".
   `change` is the field being touched: 'role' | 'status' | 'delete' | 'password'
   | 'email' | 'name'. Returns {ok, reason} so callers can explain a refusal
   rather than just hiding a button. */
function canManageUser(actor, target, change){
  if(!hasAdminPowers(actor&&actor.role)) return {ok:false, reason:'Only an admin can change accounts.'};
  const actorIsOwner=isOwnerRole(actor&&actor.role);
  const targetIsOwner=isOwnerRole(target&&target.role);
  const self=sameUser(actor,target);

  /* Nobody deletes the owner — not even the owner. Removing the last owner
     would leave the app with no one able to appoint another. Transfer first. */
  if(change==='delete'&&targetIsOwner)
    return {ok:false, reason:'The owner account cannot be deleted. Transfer ownership first, then delete it.'};

  /* The owner's account is off limits to everyone else. This is the whole
     point of the role: a delegated admin cannot lock the owner out, demote
     them, reset their password, or quietly change their email. */
  if(targetIsOwner&&!self)
    return {ok:false, reason:'Only the owner can change the owner account.'};

  /* The owner role moves by transfer alone, so a stray "make admin" click can
     neither create a second owner nor leave the app without one. */
  if(change==='role'){
    if(targetIsOwner&&self)
      return {ok:false, reason:'Use Transfer ownership to hand the owner role to someone else.'};
    if(!actorIsOwner&&targetIsOwner)
      return {ok:false, reason:'Only the owner can change the owner role.'};
  }

  /* An admin disabling or rejecting themselves is how people lock themselves
     out; the existing UI already hides it, this makes it a rule. */
  if(self&&(change==='status'||change==='delete'))
    return {ok:false, reason:'You cannot change your own access.'};

  return {ok:true, reason:''};
}

/* Hand the owner role to someone else. Two writes, and the order is deliberate:
   promote the successor FIRST. If the second write fails there are briefly two
   owners, which is recoverable by either of them. Demoting first and then
   failing would leave NO owner and no way to appoint one. */
async function dbTransferOwnership(currentOwner, successor){
  if(!isOwnerRole(currentOwner&&currentOwner.role)) throw new Error('Only the owner can transfer ownership.');
  if(!successor||successor.id===undefined) throw new Error('Pick the account that should become owner.');
  if(sameUser(currentOwner,successor)) throw new Error('That is already the owner.');
  if(String(successor.status||'')!=='approved') throw new Error('Ownership can only go to an approved account.');
  await dbUpdateUser(successor.id,{role:ROLE_OWNER},{_ownership:true});
  try{
    await dbUpdateUser(currentOwner.id,{role:ROLE_ADMIN},{_ownership:true});
  }catch(e){
    throw new Error('Ownership was granted to '+successor.username+', but your own account could not be stepped down ('+e.message+'). There are two owners right now — either of you can fix it from the Users tab.');
  }
  return {from:currentOwner.username, to:successor.username};
}

/* One-time bootstrap for an install that predates the owner role. Only offered
   while NO owner exists, and only to an admin. Deliberately a deliberate act
   rather than an automatic assignment: picking "oldest admin" would quietly
   hand the app to whichever account happened to be created first. */
async function dbClaimOwnership(actor, users){
  if(!hasAdminPowers(actor&&actor.role)) throw new Error('Only an admin can claim ownership.');
  const existing=findOwner(users);
  if(existing) throw new Error('This app already has an owner ('+existing.username+'). Only they can transfer it.');
  await dbUpdateUser(actor.id,{role:ROLE_OWNER},{_ownership:true});
  return actor.username;
}

/* ── Bulk upload mode ────────────────────────────────────────────────────────
   Admin-only, temporary bypass of the duplicate CE-number guard so historical
   CEs can be loaded in.

   Stored in localStorage, so it survives closing the tab. It used to live in
   sessionStorage, which capped it at the life of one tab — that made any window
   longer than a sitting meaningless, and a multi-day import is a real need. The
   constraints that remain are therefore the only ones left, and each matters
   more than it did:

     - a hard expiry, clamped to BULK_MAX_MINUTES, so it cannot be left on
       indefinitely by forgetting about it
     - bound to the admin who enabled it: a shared browser is now a real
       exposure, because tab lifetime no longer incidentally scopes this. Anyone
       else signing in on the same machine gets normal duplicate protection
     - anything malformed fails closed
     - the caller still re-checks isAdmin on every save; this only records the
       window, so a demoted account loses the bypass immediately

   NOTE: with the guard bypassed, saving a CE number that already exists UPDATES
   that CE (dbSaveHistory patches the row it finds by Title) rather than adding
   a second one — and that row may belong to someone else. Every replacement
   writes a bulk_overwrite audit entry. */
const BULK_MAX_MINUTES = 7 * 24 * 60;   /* one week */
const bulkMode = {
  get() {
    try {
      const v = JSON.parse(localStorage.getItem('shic:bulk') || 'null');
      /* `until` must be a real number. A non-numeric value makes the comparison
         below NaN, which is never true, so a corrupted entry would leave the
         protection off indefinitely. Anything unexpected fails closed. */
      if (!v || typeof v.until !== 'number' || !isFinite(v.until)) { localStorage.removeItem('shic:bulk'); return null; }
      if (Date.now() > v.until) { localStorage.removeItem('shic:bulk'); return null; }
      /* Longer than the ceiling means the clock moved or the entry was edited;
         either way, do not honour it. */
      if (v.until - Date.now() > BULK_MAX_MINUTES * 60000) { localStorage.removeItem('shic:bulk'); return null; }
      return v;
    } catch (_e) { return null; }
  },
  /* Pass the signed-in username. Without a match the bypass does not apply —
     this is what stops a second person on the same browser inheriting it. */
  on(username) {
    const v = bulkMode.get();
    if (!v) return false;
    if (username === undefined) return true;
    return !!v.by && String(v.by).toLowerCase() === String(username || '').toLowerCase();
  },
  minutesLeft() { const v = bulkMode.get(); return v ? Math.max(0, Math.ceil((v.until - Date.now()) / 60000)) : 0; },
  /* "6d 4h" / "3h 20m" / "12 min" — minutes alone stopped being readable once
     the window could run into days. */
  timeLeftText() {
    const m = bulkMode.minutesLeft();
    if (!m) return 'expired';
    const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
    if (d) return d + 'd ' + h + 'h';
    if (h) return h + 'h ' + mm + 'm';
    return mm + ' min';
  },
  /* How long the window has been open. A week-long window is a real need, but
     it is also long enough to forget about, and "6d 4h left" reads like
     something with plenty of time rather than something running unattended
     since Monday. `since` is optional -- a window opened before this shipped
     simply reports nothing rather than a wrong age. */
  openedAt() { const v = bulkMode.get(); const t = v && Number(v.since); return isFinite(t) && t > 0 ? t : 0; },
  /* Clamped at 0: a `since` in the future (a clock change, or an edited entry)
     would otherwise report "-1 days", which looks like a bug sitting next to a
     destructive setting. No age is better than a wrong one. */
  openHours() { const t = bulkMode.openedAt(); return t ? Math.max(0, Math.floor((Date.now() - t) / 3600000)) : 0; },
  isStale() { return bulkMode.openHours() >= 24; },
  openForText() {
    const h = bulkMode.openHours();
    if (!h) return '';
    const d = Math.floor(h / 24);
    return d ? d + ' day' + (d === 1 ? '' : 's') : h + ' hour' + (h === 1 ? '' : 's');
  },
  enable(minutes, by) {
    const mins = Math.min(BULK_MAX_MINUTES, Math.max(1, Number(minutes) || 60));
    try { localStorage.setItem('shic:bulk', JSON.stringify({ until: Date.now() + mins * 60000, by: by || '', since: Date.now() })); } catch (_e) {}
    try { window.dispatchEvent(new Event('shic:bulk:changed')); } catch (_e) {}
    return mins;
  },
  disable() {
    try { localStorage.removeItem('shic:bulk'); } catch (_e) {}
    try { window.dispatchEvent(new Event('shic:bulk:changed')); } catch (_e) {}
  }
};
const session = {
  get: () => {
    try {
      const v = sessionStorage.getItem('shics');
      return v ? JSON.parse(v) : null;
    } catch {
      return null;
    }
  },
  set: u => {
    try {
      sessionStorage.setItem('shics', JSON.stringify(u));
    } catch(_e){logSwallowed('db:dbClaimOwnership',_e);}
  },
  clear: () => {
    try {
      sessionStorage.removeItem('shics');
    } catch(_e){logSwallowed('db:dbClaimOwnership',_e);}
  }
};
/* ── One-time move of the CE archive into IndexedDB ──────────────────────────
   localStorage held a full CE per estimate under ce_cache:<num> plus fat
   records in `history`, which with 800+ CEs is what pushed it to ~4.7 MB of a
   ~5 MB budget and started failing writes.

   Safety rules, in order of importance:
     1. A record with _syncState 'local' is NEVER deleted by anything here. It
        exists only in this browser.
     2. Nothing is removed from localStorage until the IndexedDB write has
        actually committed.
     3. Reconciliation is ONE bulk fetch, not 823 lookups: per-record calls
        would be slow and a single throttled request could mis-mark a synced CE
        as local-only.
     4. If reconciliation cannot run (offline, or the fetch failed) we stop
        without deleting anything and without setting the flag, so the next
        open simply retries.
     5. The flag is written LAST, so an interrupted run re-runs cleanly. */
async function dbMigrateToIDB(username, isAdmin){
  try{
    if(!(await idbReady()))return{skipped:'no-indexeddb'};
    if(await metaGet('migv3'))return{skipped:'done'};

    let before=0;
    try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);before+=((localStorage.getItem(k)||'').length+k.length)*2;}}catch(_){}

    /* 1. Gather ce_cache:* — full CEs, provenance not yet known. */
    const cacheKeys=[],staged={};
    try{
      for(let i=0;i<localStorage.length;i++){
        const k=localStorage.key(i);
        if(k&&k.indexOf('shic:ce_cache:')===0)cacheKeys.push(k);
      }
    }catch(_){logSwallowed('db:dbMigrateToIDB',_);}
    for(const k of cacheKeys){
      try{
        const v=JSON.parse(localStorage.getItem(k));
        const num=ceKey((v&&((v.info&&v.info.ceNum)||v.ceNum))||k.slice('shic:ce_cache:'.length));
        if(num&&v)staged[num]={...v,ceNum:num,_syncState:'unknown'};
      }catch(_){logSwallowed('db:dbMigrateToIDB',_);}
    }

    /* 2. Fat history records. A CE is "full" only if it carries line items; a
       post-sync summary must never overwrite a record that already has them. */
    const hist=LS.get('history')||[];
    const isFull=r=>['mp','tools','mats','ppe','sowItems','notes'].some(f=>Array.isArray(r&&r[f]));
    for(const r of hist){
      const num=ceKey((r.info&&r.info.ceNum)||r.ceNum);
      if(!num)continue;
      if(isFull(r)&&!(staged[num]&&isFull(staged[num])))staged[num]={...r,ceNum:num,_syncState:'unknown'};
    }

    const nums=Object.keys(staged);
    if(!nums.length){await metaPut('migv3',{at:new Date().toISOString(),moved:0,freedBytes:0,localOnly:0});return{moved:0};}

    /* 3. Reconcile against SharePoint with a SINGLE listing. */
    const spConfigured=!!(USE_SP||getSiteURL());
    let spTitles=null;
    if(spConfigured){
      try{
        const rows=await dbGetHistory(username,isAdmin);
        if(Array.isArray(rows))spTitles=new Set(rows.map(r=>ceKey(r.ceNum||(r.info&&r.info.ceNum))).filter(Boolean));
      }catch(e){console.warn('dbMigrateToIDB: reconciliation failed:',e.message);}
      if(!spTitles){
        /* Configured but unreachable: we cannot tell a synced CE from a
           local-only one, and guessing wrong would delete the only copy.
           Change nothing, set no flag, retry on the next open. */
        console.info('dbMigrateToIDB: cannot reconcile (offline or fetch failed) — deferring.');
        return{deferred:true};
      }
    }else{
      /* No SharePoint at all — a purely local install. There is nothing to
         reconcile against and nothing is "synced", so every record is
         legitimately local-only. Still move them into IndexedDB (that is what
         makes the archive available offline); rule 1 then keeps every
         localStorage copy, so this frees no space but loses nothing either.
         Without this branch the migration deferred forever and a local-only
         install never got an archive at all. */
      spTitles=new Set();
    }
    let localOnly=0;
    for(const n of nums){
      const synced=spTitles.has(n);
      if(!synced)localOnly++;
      staged[n]._syncState=synced?'synced':'local';
    }

    /* 4. Commit to IndexedDB in batches, then verify before deleting anything. */
    const list=nums.map(n=>staged[n]);
    for(let i=0;i<list.length;i+=50)await ceBulkPut(list.slice(i,i+50));
    const stored=await ceCount();
    if(stored<list.length){
      console.warn('dbMigrateToIDB: only',stored,'of',list.length,'stored — not deleting anything.');
      return{deferred:true,stored};
    }

    /* 5. Only now reclaim the space. Rule 1: a 'local' record keeps its
       localStorage copy as well, belt and braces, until it has been uploaded. */
    let removed=0;
    for(const k of cacheKeys){
      const num=ceKey(k.slice('shic:ce_cache:'.length));
      if(staged[num]&&staged[num]._syncState==='local')continue;
      try{localStorage.removeItem(k);removed++;}catch(_){}
    }
    /* history becomes summaries; local-only records keep their line items. */
    try{
      LS.set('history',hist.map(r=>{
        const num=ceKey((r.info&&r.info.ceNum)||r.ceNum);
        if(staged[num]&&staged[num]._syncState==='local')return r;
        return{id:r.id,ceNum:r.ceNum,ceType:r.ceType,client:r.client||(r.info&&r.info.client)||'',grand:r.grand||0,savedBy:r.savedBy||'',savedAt:r.savedAt||'',info:r.info||{ceNum:r.ceNum}};
      }));
    }catch(_){logSwallowed('db:dbMigrateToIDB',_);}

    let after=0;
    try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);after+=((localStorage.getItem(k)||'').length+k.length)*2;}}catch(_){}
    const freedBytes=Math.max(0,before-after);
    /* Rule 5: flag last. Keep a manifest of what was removed — a list of CE
       numbers is negligible in size and is the only support path if a record
       is ever reported missing. */
    await metaPut('migv3',{at:new Date().toISOString(),moved:list.length,removed,freedBytes,localOnly,manifest:nums});
    console.info('dbMigrateToIDB: moved '+list.length+' CE(s), freed '+Math.round(freedBytes/1024)+' KB, '+localOnly+' local-only kept.');
    return{moved:list.length,removed,freedBytes,localOnly};
  }catch(e){console.warn('dbMigrateToIDB:',e.message);return{error:e.message};}
}

/* ── Upload CEs that exist only in this browser ──────────────────────────────
   Audit finding: there was NO sync-on-reconnect at all. _spQueue was never
   pushed to by anything, so the 'online' handler's _flushQ() always found it
   empty and the OnlinePill's "N pending" was permanently 0 — which actively
   implied a queue was working. A CE saved offline sat at _syncState:'local'
   until somebody happened to find "Push Local Data" in the admin panel.

   dbSaveHistory is the upload path: it looks up the CE number and PATCHes an
   existing row rather than inserting, so re-sending is an upsert and cannot
   duplicate. It also re-marks the record 'synced' on success and leaves it
   'local' on failure, so this function does not have to track state itself. */
let _pushRunning=false;
async function dbPushLocalCEs(opts){
  const o=opts||{};
  if(!(USE_SP||getSiteURL()))return{skipped:'not-configured'};
  if(_pushRunning)return{skipped:'already-running'};
  const heedOnline=o.requireOnline!==false;
  if(heedOnline&&navigator.onLine===false)return{skipped:'offline'};
  _pushRunning=true;
  try{
    const all=await ceAll();
    const pending=all.filter(r=>r&&r._syncState==='local');
    if(!pending.length)return{pushed:0,failed:0};
    let pushed=0,failed=0;const errors=[];
    for(const rec of pending){
      /* Stop the moment the connection drops again rather than burning the
         whole list against a dead network -- unless the caller explicitly
         overrode the check (the manual admin button), since navigator.onLine
         reports false on some corporate networks that can still reach an
         intranet SharePoint perfectly well. */
      if(heedOnline&&navigator.onLine===false)break;
      try{
        /* Never over a newer save: baseAt is the date this copy was made from. */
        const _pr=await dbSaveHistory({...rec,info:rec.info||{ceNum:rec.ceNum}},{baseAt:rec.savedAt});
        if(_pr&&_pr.conflict){failed++;errors.push(rec.ceNum+': '+_pr.conflict.by+' saved it since, so it was left as it is');continue;}
        /* dbSaveHistory only reaches its 'synced' write when SharePoint
           accepted it, so re-read rather than assuming success. */
        const after=await ceGet(rec.ceNum);
        if(after&&after._syncState==='synced'){
          pushed++;
          /* Now that SharePoint holds it, the localStorage copy the migration
             deliberately kept is no longer the only one. Reclaim it. */
          try{localStorage.removeItem('shic:ce_cache:'+ceKey(rec.ceNum));}catch(_){}
        }else{failed++;errors.push(rec.ceNum+': SharePoint did not confirm the save');}
      }catch(e){failed++;errors.push(rec.ceNum+': '+(e.message||String(e)));}
      /* Throttle so a large backlog cannot trip SharePoint rate limiting. */
      await new Promise(r=>setTimeout(r,300));
    }
    return{pushed,failed,errors,remaining:pending.length-pushed};
  }catch(e){console.warn('dbPushLocalCEs:',e.message);return{error:e.message};}
  finally{_pushRunning=false;}
}

/* How many CEs are waiting to be uploaded. Drives the connection pill, which
   used to read the always-empty _spQueue. */
async function dbPendingCount(){
  try{const by=await ceCountBy();return by.local||0;}catch(_){return 0;}
}
