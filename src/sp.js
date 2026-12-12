
/* &#9472;&#9472; SharePoint Config &#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472; */
const SP_CFG_KEY = 'shic_sp_config';
function getSPConfig(){try{const v=localStorage.getItem(SP_CFG_KEY);return v?JSON.parse(v):{};}catch{return{};}}
function saveSPConfig(cfg){try{localStorage.setItem(SP_CFG_KEY,JSON.stringify(cfg));}catch{}}
function getSiteURL(){/* Test mode is local only. Without this line a sandbox opened from the SharePoint-hosted copy would match its own address below and talk to the live site -- the one thing test mode exists to prevent. */if(typeof isTestMode==='function'&&isTestMode())return null;const cfg=getSPConfig();if(cfg.siteUrl)return cfg.siteUrl.replace(/\/$/,'');const m=window.location.href.match(/(https:\/\/[^\/]+\/sites\/[^\/]+)/);return m?m[1]:null;}
function spList(n){const cfg=getSPConfig();const p=(cfg.listPrefix||'SHICCE').replace(/[^a-zA-Z0-9_]/g,'');return p+'_'+n;}
/* A phone or tablet opening the app for the first time has no SharePoint
   settings, and the panel that holds them sits behind an admin sign-in that
   needs SharePoint -- so a new device could not be set up at all. A setup
   link carries the settings in its address: scanned from the QR code on the
   admin's screen, or tapped from a message, the device stores them and
   carries on to the sign-in page. Nothing secret travels: the site address
   and the Azure client id are public identifiers, and the person still has
   to sign in with their own account. */
function spAdoptSetupLink(){
  try{
    const q = new URLSearchParams(window.location.search);
    const raw = q.get('setup');
    if(!raw) return false;
    const j = JSON.parse(decodeURIComponent(escape(atob(raw.replace(/-/g,'+').replace(/_/g,'/')))));
    if(!j || !/^https:\/\/[^\/]+\//.test(String(j.s||''))) return false;
    const cur = getSPConfig();
    saveSPConfig({...cur, siteUrl: String(j.s).replace(/\/$/,''), clientId: String(j.c||cur.clientId||''),
      ...(j.t ? {tenantId: String(j.t)} : {}),
      ...(j.p ? {listPrefix: String(j.p)} : {})});
    /* The address is tidied so a shared screenshot of it is not a second,
       stale copy of the settings, and a reload does not run this again. */
    q.delete('setup');
    try{ window.history.replaceState({}, '', window.location.pathname + (q.toString() ? '?' + q : '') + window.location.hash); }catch(_e){logSwallowed('sp:spAdoptSetupLink',_e);}
    return true;
  }catch(_e){ return false; }
}
/* The link an admin hands to a new device. */
/* Which Microsoft tenant a sign-in goes to. 'common' lets an account choose its
   OWN tenant -- so someone whose work account lives elsewhere (an SY3 address
   given access to this Synercore site as a guest) signs in to THEIR tenant,
   where this app was never registered, and is told "Need admin approval" for a
   consent that was in fact granted. The site address names the tenant: a
   SharePoint Online host is <tenant>.sharepoint.com and the tenant's first
   domain is <tenant>.onmicrosoft.com, so use that unless one was configured. */
function spAuthorityTenant(cfg, siteUrl){
  const c = cfg || {};
  if(c.tenantId) return String(c.tenantId).trim();
  const m = /^https:\/\/([a-z0-9-]+)\.sharepoint\.com(?:\/|$)/i.exec(String(siteUrl || c.siteUrl || ''));
  return m ? m[1].toLowerCase() + '.onmicrosoft.com' : 'common';
}
function spSetupLink(cfg){
  const c = cfg || getSPConfig();
  if(!c.siteUrl) return '';
  const j = JSON.stringify({s: c.siteUrl, c: c.clientId || '', ...(c.tenantId ? {t: c.tenantId} : {}), ...(c.listPrefix && c.listPrefix !== 'SHICCE' ? {p: c.listPrefix} : {})});
  const b64 = btoa(unescape(encodeURIComponent(j))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  return window.location.origin + window.location.pathname + '?setup=' + b64;
}
/* Read before anything asks where the site is. It has to run after the
   settings helpers above are in hand: called from the top of the file it
   fell into the dead zone of SP_CFG_KEY and quietly did nothing. */
spAdoptSetupLink();
const SITE_URL = getSiteURL();
const USE_SP = !!getSiteURL();
let _spMsalApp=null,_spToken=null,_spExpiry=0;
/* True once a silent token refresh has failed while the app is otherwise
   online. The UI reads this to offer a Sign in button; without it the user is
   simply locked out with nothing to click. */
let _spNeedsSignIn=false;
/* A silent refresh that failed will fail again for the same reason: the
   refresh token is expired or revoked, and only signing in fixes it. Nothing
   about the next caller changes that. Without a cooldown every list read on
   the page mounts its own acquireTokenSilent, each one a POST to
   login.microsoftonline.com that comes back 400, and opening a tab filled the
   console with hundreds of them. Retry occasionally in case the session came
   back on its own; otherwise answer from what we already know. */
const SP_SILENT_RETRY_MS=60000;
let _spSilentFailedUntil=0;
/* And callers arrive together, so the first one in does the work and the rest
   wait on it rather than starting their own. */
let _spTokenInflight=null;
function spNeedsSignIn(){return _spNeedsSignIn&&!!getSiteURL();}
/* The one place that performs a user-initiated sign-in. Clears the flag on
   success so the banner disappears without a reload. */
async function spSignIn(){
  _spLastSignInError='';_spRedirecting=false;
  const tok=await getSPToken({interactive:true});
  if(tok){_spNeedsSignIn=false;try{window.dispatchEvent(new Event('shic-auth-ok'));}catch(_e){}}
  /* Said out loud. Every failure on this path used to end in `return null` and a
     console warning, so on a tablet the Sign in button did nothing at all and
     there was nothing to tell anyone why. A redirect is not a failure: the page
     is on its way to Microsoft. */
  else if(!_spRedirecting&&_spLastSignInError)throw new Error(_spLastSignInError);
  return tok;
}
let _spLastSignInError='';
let _spRedirecting=false;
/* Phones, tablets and an installed app open a sign-in popup unreliably -- the
   browser may refuse it, or put it behind the page -- so there the whole page
   goes to Microsoft and comes back, which works everywhere. */
function _spPreferRedirect(){
  try{
    const ua=navigator.userAgent||'';
    if(/Android|iPhone|iPad|iPod|Mobile/i.test(ua))return true;
    if((navigator.maxTouchPoints||0)>1&&/Macintosh/.test(ua))return true;   /* iPadOS says Macintosh */
    return typeof matchMedia==='function'&&matchMedia('(display-mode: standalone)').matches;
  }catch(_e){return false;}
}
/* Leaving the page: keep what is on screen first. The app saves its rolling
   draft here, so the CE is offered back when the page returns. */
async function _spGoRedirect(scope){
  _spRedirecting=true;
  try{if(typeof window._shicBeforeSignInRedirect==='function')await window._shicBeforeSignInRedirect();}catch(_e){logSwallowed('sp:_spGoRedirect',_e);}
  await _spMsalApp.acquireTokenRedirect({scopes:[scope]});
}
async function _loadMSAL(){
  /* Try multiple CDNs */
  if(typeof msal!=='undefined')return true;
  const cdns=[
    './vendor/msal-browser.min.js',
    'https://cdn.jsdelivr.net/npm/@azure/msal-browser@2.38.3/lib/msal-browser.min.js',
    'https://unpkg.com/@azure/msal-browser@2.38.3/lib/msal-browser.min.js',
    'https://alcdn.msauth.net/browser/2.38.3/js/msal-browser.min.js'
  ];
  for(const url of cdns){
    try{
      /* onerror catches a request that failed. It does not catch a request
         that succeeded and returned something that is not JavaScript -- a
         proxy's block page, a captive portal, a sign-in redirect. The browser
         parses that as a script and throws a SyntaxError that belongs to no
         file anyone can name, and onload never comes, so the wait used to sit
         until the whole attempt was abandoned without saying why.
         A <script> tag is kept rather than fetch+eval: it needs no CORS, and
         this is the fallback for when the local copy is missing. */
      await new Promise((res,rej)=>{
        const s=document.createElement('script');
        let done=false;
        const end=(ok,why)=>{if(done)return;done=true;ok?setTimeout(res,100):rej(new Error(why));};
        s.src=url;
        s.onload=()=>end(true);
        s.onerror=()=>end(false,'could not be fetched');
        /* Whatever came back neither ran nor failed: say so and move on. */
        setTimeout(()=>end(false,'no answer in 15s -- blocked, or not JavaScript'),15000);
        document.head.appendChild(s);
      });
      if(typeof msal!=='undefined')return true;
      throw new Error('loaded but defined nothing -- a page was served where the library should be');
    }catch(e){console.warn('MSAL CDN failed:',url,(e&&e.message)||e);}
  }
  return false;
}

/* opts.interactive — allow a popup or a full-page redirect to Microsoft.
   Only ever true for an action the user just clicked (Connect & Test, list
   setup). Background reads must stay silent: dbGetUsers runs on every app
   open, and the redirect branch below navigates the whole page away to
   login.microsoftonline.com. Offline that destination is unreachable, so the
   user got a browser error page instead of the offline app — before they had
   touched anything. A redirect during a save would also discard the CE being
   edited. */
async function getSPToken(opts){
  const interactive=!!(opts&&opts.interactive);
  /* A person clicking Sign in is asking us to try again now. */
  if(interactive)_spSilentFailedUntil=0;
  else if(_spNeedsSignIn&&Date.now()<_spSilentFailedUntil)return null;
  if(_spTokenInflight)return _spTokenInflight;
  _spTokenInflight=_getSPTokenNow(opts).finally(()=>{_spTokenInflight=null;});
  return _spTokenInflight;
}
async function _getSPTokenNow(opts){
  const interactive=!!(opts&&opts.interactive);
  const cfg=getSPConfig();
  if(!cfg.clientId){console.warn('SP: No Client ID configured');if(interactive)_spLastSignInError='No Microsoft Client ID is set up on this device. Ask your admin.';return null;}
  const su=getSiteURL();if(!su)return null;
  const scope=su.split('/').slice(0,3).join('/')+'/.default';
  if(_spToken&&Date.now()<_spExpiry-60000)return _spToken;
  /* Definitively offline: there is nothing to acquire, and attempting it only
     costs the caller an MSAL timeout on every single request. */
  if(typeof navigator!=='undefined'&&navigator.onLine===false){if(interactive)_spLastSignInError='This device is offline. Connect, then sign in.';return null;}
  const loaded=await _loadMSAL();
  if(!loaded){console.error('MSAL failed to load from all CDNs');if(interactive)_spLastSignInError='The Microsoft sign-in library could not be loaded. Check the connection and try again.';return null;}
  try{
    if(!_spMsalApp){
      _spMsalApp=new msal.PublicClientApplication({
        auth:{
          clientId:cfg.clientId,
          authority:'https://login.microsoftonline.com/'+spAuthorityTenant(cfg,su),
          redirectUri:window.location.origin+window.location.pathname.replace(/\/[^\/]*$/,'/')
        },
        cache:{cacheLocation:'sessionStorage',storeAuthStateInCookie:false}
      });
      try{await _spMsalApp.initialize();}catch(e){logSwallowed('sp:_getSPTokenNow',e);}
      /* Handle redirect response (from acquireTokenRedirect) */
      try{const redirectResult=await _spMsalApp.handleRedirectPromise();if(redirectResult){_spToken=redirectResult.accessToken;_spExpiry=redirectResult.expiresOn?redirectResult.expiresOn.getTime():Date.now()+3600000;}}catch(e){logSwallowed('sp:_getSPTokenNow',e);}
    }
    const accts=_spMsalApp.getAllAccounts();
    let res;
    /* A person pressed Sign in. When the session is already known to be dead, or
       there is no account to refresh, a silent attempt cannot succeed -- and it can
       take ten seconds, which spends the tap's permission to open a window (a
       browser allows one only for a few seconds after the tap). The popup was then
       blocked on a tablet, MSAL threw empty_window_error, no branch below knew that
       code, and nothing happened. */
    const skipSilent=interactive&&(_spNeedsSignIn||!accts.length);
    if(!skipSilent){
      try{
        res=await _spMsalApp.acquireTokenSilent({scopes:[scope],account:accts[0]||null});
      }catch(e){
        if(!interactive){
          /* Silent refresh failed and nobody asked to sign in. Report it as "no
             token" so the caller falls back to local data, rather than hijacking
             the page.

             But do NOT stop there: tokens expire routinely, and refusing to
             prompt while offering no other way in left users online, connected,
             and locked out of every list with only a console warning. Raise the
             state so the UI can show a Sign in button. */
          _spNeedsSignIn=true;
          _spSilentFailedUntil=Date.now()+SP_SILENT_RETRY_MS;
          try{window.dispatchEvent(new Event('shic-auth-required'));}catch(_e){}
          return null;
        }
      }
    }
    if(!res){
      /* Interactive. A touch device or an installed app goes straight to the
         full-page sign-in. */
      if(_spPreferRedirect()){await _spGoRedirect(scope);return null;}
      try{
        res=await _spMsalApp.acquireTokenPopup({scopes:[scope]});
      }catch(popErr){
        /* Closed by the person: not a reason to take the page away from them. */
        if(popErr&&popErr.errorCode==='user_cancelled'){_spLastSignInError='Sign-in was cancelled. Press Sign in to try again.';return null;}
        /* Any other reason a popup could not do the job -- blocked
           (empty_window_error), COOP on GitHub Pages (popup_window_error), one
           already open -- falls back to the full-page sign-in. */
        await _spGoRedirect(scope);return null;
      }
    }
    _spToken=res.accessToken;
    _spExpiry=res.expiresOn?res.expiresOn.getTime():Date.now()+3600000;
    _spNeedsSignIn=false;
    _spSilentFailedUntil=0;
    return _spToken;
  }catch(e){
    console.warn('SP token:',e.message||e);
    _spRedirecting=false;
    if(interactive){
      const code=(e&&e.errorCode)||'';
      /* A sign-in left half done on this tab blocks the next one until it is cleared. */
      if(code==='interaction_in_progress'){
        try{Object.keys(sessionStorage).filter(k=>/interaction\.status/.test(k)).forEach(k=>sessionStorage.removeItem(k));}catch(_e){logSwallowed('sp:interaction',_e);}
        _spLastSignInError='An earlier sign-in was left unfinished and has been cleared. Press Sign in again.';
      }else _spLastSignInError=String((e&&(e.errorMessage||e.message))||e||'unknown error').replace(/\s+/g,' ').slice(0,160)+(code?' ('+code+')':'');
    }
    _spMsalApp=null;_spToken=null;
    return null;
  }
}
async function spDigest(){const su=getSiteURL();const tok=await getSPToken();const h={'Accept':'application/json;odata=nometadata','Content-Type':'application/json',...(tok?{'Authorization':'Bearer '+tok}:{})};/* Through the gate as well: this runs before every write, so outside it a
     throttled site still takes two requests for every one we thought we were
     holding back. */
  const r=await spFetch(`${su}/_api/contextinfo`,{method:'POST',credentials:'omit',headers:h},'post','contextinfo');const d=await r.json();return{digest:d.FormDigestValue,token:tok};}
/* A 403 is not a network problem and will never resolve itself, but it used to
   arrive as the bare string "SP get Users:403" and land in the same catch as
   being offline -- so the app quietly fell back to the stale local copy and
   carried on as if nothing had happened.

   Every SharePoint call runs on the SIGNED-IN USER'S OWN token: the app has no
   service identity. So the permission that matters is that person's permission
   on that list, which is why granting someone elevated site access "fixes"
   syncing for them and nobody else. */
function spDenied(e){/* Digit-bounded, not \b: a CE number like SHIC-CE-2026-0403 must not
   read as a permission error. */
  return /(^|[^0-9])(401|403)([^0-9]|$)|access is denied|unauthoriz/i.test(String((e&&e.message)||e||''));}
/* ---- Site-wide throttle gate -------------------------------------------

   SharePoint answers a throttled request with a 302 to its Throttle page,
   which carries no CORS headers -- so the browser blocks it and the call
   surfaces as a bare "Failed to fetch" TypeError, never as a 429. Every retry
   path was therefore blind to throttling on exactly the requests that were
   being throttled, and each caller kept firing, which is what kept the site
   throttled.

   One gate for the whole app. When SharePoint says stop, every caller stops
   until the clock runs out, instead of each one discovering the throttle for
   itself at the site's expense. */
let _spCooldownUntil = 0;
let _spThrottleStreak = 0;
function spThrottleLeft(){ return Math.max(0, Math.ceil((_spCooldownUntil - Date.now()) / 1000)); }
function spNoteThrottled(seconds){
  _spThrottleStreak++;
  /* Each throttle in a row doubles the wait, up to five minutes. SharePoint
     lifts a throttle sooner for a client that backs off than for one that
     keeps knocking. */
  const base = Number(seconds) > 0 ? Number(seconds) : 20;
  const wait = Math.min(base * Math.pow(2, Math.min(_spThrottleStreak - 1, 4)), 300);
  _spCooldownUntil = Math.max(_spCooldownUntil, Date.now() + wait * 1000);
  try{ window._shicThrottleUntil = _spCooldownUntil; }catch(_){logSwallowed('sp:spNoteThrottled',_);}
  return wait;
}
function spNoteOk(){ _spThrottleStreak = 0; }
function _spGateError(){
  const e = new Error('SharePoint is throttling this site. Waiting ' + spThrottleLeft() +
    's before trying again — nothing is lost, the work stays in this browser.');
  e.throttled = true; e.retryAfter = spThrottleLeft(); e.gated = true;
  return e;
}
/* Every SharePoint call goes through here: it refuses while the gate is shut,
   and recognises a blocked-by-CORS failure as the throttle it almost always
   is. A genuine outage looks identical from here, and backing off is the right
   answer to both. */
async function spFetch(url, opts, verb, list){
  if(Date.now() < _spCooldownUntil) throw _spGateError();
  let r;
  try{
    r = await fetch(url, opts);
  }catch(err){
    /* TypeError: Failed to fetch. Offline, or the throttle redirect. */
    if(typeof navigator !== 'undefined' && navigator.onLine === false) throw err;
    const wait = spNoteThrottled(0);
    const e = new Error('SP ' + verb + ' ' + list + ': the request was blocked before it reached SharePoint, ' +
      'which is what a throttled site looks like from a browser. Backing off ' + wait + 's.');
    e.throttled = true; e.retryAfter = wait;
    throw e;
  }
  if(r.status === 429 || r.status === 503){
    const wait = spNoteThrottled(r.headers && r.headers.get('Retry-After'));
    const e = spErr(verb, list, r.status, '', wait);
    throw e;
  }
  spNoteOk();
  return r;
}
function spErr(verb,list,status,body,retryAfter){
  /* Throttling FIRST. SharePoint's 429 body contains the word "throttl", which
     the view-threshold branch below matched -- so every throttled request was
     reported as a 5,000-item index problem, which is a different fault with a
     different remedy, and the advice was to press the very button that was
     being throttled. */
  if(status===429||status===503){
    const e=new Error('SP '+verb+' '+list+': SharePoint is throttling this site ('+status+'). '+
      'Too many requests went out at once. It clears on its own — wait '+
      (retryAfter?('about '+retryAfter+' seconds'):'a minute or two')+' and try again.');
    e.status=status;e.retryAfter=Number(retryAfter)||0;e.throttled=true;
    return e;
  }
  /* A list or column that is already there is not a failure. Provisioning is
     run repeatedly on purpose -- it is how a site catches up with a new
     version -- so "already exists" is the ordinary result for everything that
     was set up last time. */
  if(/already exists/i.test(String(body||''))){
    const e=new Error('SP '+verb+' '+list+': already exists');
    e.status=status;e.alreadyExists=true;
    return e;
  }
  /* The list view threshold. A $filter on a NON-INDEXED column stops working
     once a list passes 5,000 items, and SharePoint reports it as a 500 rather
     than anything that sounds like a limit -- so it reads as an outage. With
     ~900 CEs the line-item lists hold tens of thousands of rows, which is
     exactly when this starts. The remedy is an index, not a retry. */
  /* Matched on SharePoint's words only. -2146232832 looked like the throttle
     code and was matched here once; it is the generic SPException code, and a
     query on a column that does not exist carries it too -- which sent a bad
     query down the wrong road for three builds. */
  if(/list view threshold|exceeds the list view|throttl/i.test(String(body||'')))
    return new Error('SP '+verb+' '+list+': this list has passed the SharePoint 5,000-item view threshold and '+
      'a column it is filtered on is not indexed (for Monitoring: shicCEId and shicCENum), so filtered reads fail. An admin should open SP Setup and press '+
      '"Repair lists & columns", which now adds the index. (SharePoint reported '+status+'.)');
  if(status===403||status===401)
    return new Error('SP '+verb+' '+list+': '+status+' access denied — this SharePoint account is not allowed to '+
      (verb==='get'?'read':'write to')+' the "'+list+'" list. Ask a site owner to give them Contribute on it '+
      '(Site contents → '+list+' → Settings → Permissions). Everyone who uses the app needs this; it is not the Azure app registration.');
  return new Error('SP '+verb+' '+list+':'+status+(body?' '+String(body).slice(0,100):''));
}
const spH = (d, x = {}) => ({
  Accept: 'application/json;odata=nometadata',
  'Content-Type': 'application/json;odata=nometadata',
  ...(d ? {
    'X-RequestDigest': d
  } : {}),
  ...x
});
async function spGet(l,f='',sel=''){
  const su=getSiteURL();if(!su)return[];
  /* Throw, do not return []. An empty array means "SharePoint has no such
     rows", and callers act on that: dbGetUsers returned it instead of falling
     back to the offline account cache (so offline sign-in failed with "Account
     not found"), ensureAdmin read it as "no admin exists" and minted a fresh
     local admin — printing its password — on every load, and the save paths
     that call spGet to check for an existing row read it as "not a duplicate"
     and would POST a second copy. Failing loudly puts every one of those on its
     local fallback instead. */
  const tok=await getSPToken();if(!tok)throw new Error('SP '+l+': not signed in (offline or session expired)');
  const h={'Accept':'application/json;odata=nometadata','Authorization':'Bearer '+tok};
  let results=[];
  const qs=[];if(f)qs.push('$filter='+encodeURIComponent(f));if(sel)qs.push('$select='+sel);qs.push('$top=5000');
  let url=`${su}/_api/web/lists/getbytitle('${l}')/items?${qs.join('&')}`;
  /* Follow odata.nextLink to page through lists larger than 5000 items */
  while(url){
    const r=await spFetch(url,{credentials:'omit',headers:h},'get',l);
    if(!r.ok){
      /* The body is the only place SharePoint says WHY. Without it a threshold
         error, a missing column and a genuine outage all read as a bare 500. */
      let body='';try{body=await r.text();}catch(_){logSwallowed('sp:spGet',_);}
      /* Said once, in full, where it can be read: the toast keeps a hundred
         characters and the browser's own line cuts the URL. */
      if(r.status>=500)console.warn('SP '+r.status+' on '+l+' | filter: '+(f||'(none)')+' | select: '+(sel||'(all)')+' | '+String(body).slice(0,500));
      throw spErr('get',l,r.status,body,r.headers&&r.headers.get('Retry-After'));
    }
    const json=await r.json();
    results=results.concat(json.value||[]);
    url=json['odata.nextLink']||null;
  }
  return results;
}
/* Whether a column carries an index. Read only: the field's own Indexed flag (null when the column does not exist). */
async function spFieldIndexed(l,fieldName){
  const su=getSiteURL();if(!su)return null;
  const tok=await getSPToken();if(!tok)throw new Error('SP '+l+': not signed in (offline or session expired)');
  const q="$filter="+encodeURIComponent("InternalName eq '"+fieldName+"'")+"&$select=InternalName,Indexed";
  const r=await spFetch(`${su}/_api/web/lists/getbytitle('${l}')/fields?${q}`,{credentials:'omit',headers:{'Accept':'application/json;odata=nometadata','Authorization':'Bearer '+tok}},'get',l);
  if(!r.ok){let body='';try{body=await r.text();}catch(_){logSwallowed('sp:spFieldIndexed',_);}throw spErr('get',l,r.status,body,r.headers&&r.headers.get('Retry-After'));}
  const j=await r.json();
  const f=(j.value||[])[0];
  return f?!!f.Indexed:null;
}
/* How many items a list holds, without reading them: the list's own ItemCount. */
async function spItemCount(l){
  const su=getSiteURL();if(!su)return null;
  const tok=await getSPToken();if(!tok)throw new Error('SP '+l+': not signed in (offline or session expired)');
  const r=await spFetch(`${su}/_api/web/lists/getbytitle('${l}')?$select=ItemCount`,{credentials:'omit',headers:{'Accept':'application/json;odata=nometadata','Authorization':'Bearer '+tok}},'get',l);
  if(!r.ok){let body='';try{body=await r.text();}catch(_){logSwallowed('sp:spItemCount',_);}throw spErr('get',l,r.status,body,r.headers&&r.headers.get('Retry-After'));}
  const j=await r.json();
  return typeof j.ItemCount==='number'?j.ItemCount:null;
}
async function spPost(l,data){const su=getSiteURL();if(!su)throw new Error('SP not configured');const{digest,token}=await spDigest();if(!token)throw new Error('SP: No auth token. Please sign in via Connect & Test first.');const h={'Accept':'application/json;odata=nometadata','Content-Type':'application/json;odata=nometadata','X-RequestDigest':digest,'Authorization':'Bearer '+token};const r=await spFetch(`${su}/_api/web/lists/getbytitle('${l}')/items`,{method:'POST',credentials:'omit',headers:h,body:JSON.stringify(data)},'post',l);if(!r.ok){const t=await r.text();throw spErr('post',l,r.status,t,r.headers&&r.headers.get('Retry-After'));}return r.json();}
async function spPatch(l,id,data){const su=getSiteURL();const{digest,token}=await spDigest();const h={'Accept':'application/json;odata=nometadata','Content-Type':'application/json;odata=nometadata','X-RequestDigest':digest,'IF-MATCH':'*','X-HTTP-Method':'MERGE',...(token?{'Authorization':'Bearer '+token}:{})};const r=await spFetch(`${su}/_api/web/lists/getbytitle('${l}')/items(${id})`,{method:'PATCH',credentials:'omit',headers:h,body:JSON.stringify(data)},'patch',l);if(!r.ok){let t='';try{t=await r.text();}catch(_){logSwallowed('sp:spPatch',_);}throw spErr('patch',l,r.status,t,r.headers&&r.headers.get('Retry-After'));}}
async function spDelete(l,id){const su=getSiteURL();const{digest,token}=await spDigest();const h={'Accept':'application/json;odata=nometadata','Content-Type':'application/json;odata=nometadata','X-RequestDigest':digest,'IF-MATCH':'*',...(token?{'Authorization':'Bearer '+token}:{})};const r=await spFetch(`${su}/_api/web/lists/getbytitle('${l}')/items(${id})`,{method:'DELETE',credentials:'omit',headers:h},'delete',l);if(!r.ok){let t='';try{t=await r.text();}catch(_){logSwallowed('sp:spDelete',_);}throw spErr('delete',l,r.status,t,r.headers&&r.headers.get('Retry-After'));}}

/* SharePoint answers with a SERVER-relative url -- /sites/TSG/Lists/... -- and
   this app is served from synercore.github.io, so using one as a link href
   resolved it against github.io and every attachment 404'd. Sticking the site
   url on the front is not the fix either: the path already contains /sites/TSG,
   so that produced .../sites/TSG/sites/TSG/... Only the ORIGIN belongs in
   front, which is what resolving against the site url does. */
function spAbsUrl(u){
  if(!u) return '';
  if(/^https?:\/\//i.test(u)) return u;
  const su=getSiteURL();
  if(!su) return u;
  try{ return new URL(u, su).href; }catch(_e){ return u; }
}
async function spGetAttachments(listName, itemId){
  const su=getSiteURL(); if(!su) return [];
  /* An empty array meant both "no attachments" and "the request failed", and
     the panel shows the first. Someone opening a CE whose token had expired
     was told there were no documents on it. A failure throws now; the caller
     already reports it. */
  const tok=await getSPToken(); if(!tok) throw new Error('not signed in to SharePoint');
  const h={'Accept':'application/json;odata=nometadata','Authorization':'Bearer '+tok};
  const r=await spFetch(`${su}/_api/web/lists/getbytitle('${listName}')/items(${itemId})/AttachmentFiles`,{credentials:'omit',headers:h},'get',listName);
  if(!r.ok) throw new Error('SP attachments '+r.status);
  const json=await r.json();
  return json.value||[];
}
/* A file name goes inside an OData string, where a single quote ends it: "Client's TOR.pdf" made both the upload and the delete fail. A quote is doubled, then the name is URL-encoded. */
const _attName=n=>encodeURIComponent(String(n).replace(/'/g,"''"));
async function spAddAttachment(listName, itemId, fileName, fileBuffer){
  const su=getSiteURL(); if(!su) throw new Error('No SP site');
  const {digest,token}=await spDigest();
  const h={'Accept':'application/json;odata=nometadata','Content-Type':'application/octet-stream','X-RequestDigest':digest,...(token?{'Authorization':'Bearer '+token}:{})};
  const r=await spFetch(`${su}/_api/web/lists/getbytitle('${listName}')/items(${itemId})/AttachmentFiles/add(FileName='${_attName(fileName)}')`,{method:'POST',credentials:'omit',headers:h,body:fileBuffer},'post',listName);
  if(!r.ok) throw new Error('SP attach '+r.status);
  return await r.json();
}
async function spDeleteAttachment(listName, itemId, fileName){
  const su=getSiteURL(); if(!su) throw new Error('No SP site');
  const {digest,token}=await spDigest();
  const h={'Accept':'application/json;odata=nometadata','X-RequestDigest':digest,'X-HTTP-Method':'DELETE','IF-MATCH':'*',...(token?{'Authorization':'Bearer '+token}:{})};
  const r=await spFetch(`${su}/_api/web/lists/getbytitle('${listName}')/items(${itemId})/AttachmentFiles/getByFileName('${_attName(fileName)}')`,{method:'POST',credentials:'omit',headers:h},'post',listName);
  if(!r.ok) throw new Error('SP del attach '+r.status);
}
/* Upload a client document and return its server-relative URL, or null.
   Called by handleDocUpload but never defined, so attaching a document threw a
   ReferenceError for every SharePoint user. Built on the existing spPost /
   spAddAttachment helpers rather than a new file-library code path.
   Never throws: the caller keeps the locally extracted text either way, so a
   failed upload must degrade to local-only instead of losing the document. */
async function spUploadDoc(fileName, fileBuffer){
  try{
    if(!getSiteURL()) return null;
    const list = spList('CE_Documents');
    const ext = (String(fileName).split('.').pop() || '').toLowerCase();
    const item = await spPost(list, {Title:fileName, shicFileName:fileName, shicFileType:ext});
    if(!item || item.Id === undefined) return null;
    const att = await spAddAttachment(list, item.Id, fileName, fileBuffer);
    return (att && att.ServerRelativeUrl) || null;
  }catch(e){
    console.warn('spUploadDoc:', e.message);
    return null;
  }
}
