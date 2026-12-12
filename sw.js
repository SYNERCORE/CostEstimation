const CACHE='shic-ce-v542';
/* The libraries now ship in ./vendor and are precached as part of APP, so the
   app no longer needs the public internet at all after its first load. Only
   MSAL is still fetched remotely, and only as a fallback behind the local copy
   -- it is used solely to reach SharePoint, which implies being online. */
/* Nothing: the one remote library was Microsoft's CDN copy of MSAL, which now answers 404. The copy in ./vendor is cached with the app. */
const CDN=[];
const SHELL=['./','./index.html','./manifest.json','./icon.svg'];
/* Vendored libraries that are NOT <script> tags in index.html (xlsx, pdf.js and mammoth are loaded on first use by src/lazylib.js), so the precache
   generator cannot see them: pdf.js loads its worker at runtime, and msal is
   injected on demand. Both must be cached or the feature dies offline. */
const EXTRA=['./vendor/pdf.worker.min.js','./vendor/msal-browser.min.js','./vendor/xlsx.full.min.js','./vendor/pdf.min.js','./vendor/mammoth.browser.min.js'];
/* Every application script index.html loads, with the same ?v= query it uses.
   These were NOT precached before, so offline the shell loaded but none of the
   app did. Kept in step with index.html by tools/check-sw-precache.js.
   APP_START */
const APP=[
  './vendor/react.production.min.js?v=542',
  './vendor/react-dom.production.min.js?v=542',
  './src/lazylib.js?v=542',
  './src/constants.js?v=542',
  './src/helpers.js?v=542',
  './src/dialogs.js?v=542',
  './src/approval.js?v=542',
  './src/xlsx-styled.js?v=542',
  './src/ai.js?v=542',
  './src/ai_models.js?v=542',
  './src/config.js?v=542',
  './src/update.js?v=542',
  './src/qr.js?v=542',
  './src/sp.js?v=542',
  './src/idb.js?v=542',
  './src/db.js?v=542',
  './src/auth.js?v=542',
  './src/components/LoginPage.js?v=542',
  './src/components/RegisterPage.js?v=542',
  './src/components/CompanyDBPanel.js?v=542',
  './src/components/CeDefaultsPanel.js?v=542',
  './src/components/ShiftRatesPanel.js?v=542',
  './src/components/FbSetupPanel.js?v=542',
  './src/components/LocalToSPSync.js?v=542',
  './src/components/ChangePasswordModal.js?v=542',
  './src/components/UpdatePublisher.js?v=542',
  './src/components/AdminPanel.js?v=542',
  './src/components/RceChecklistCard.js?v=542',
  './src/components/RceReviewModal.js?v=542',
  './src/components/ProjectInfoGate.js?v=542',
  './src/components/DashboardTab.js?v=542',
  './src/components/MonitoringPanel.js?v=542',
  './src/components/MyWorkTab.js?v=542',
  './src/components/ScopeLibraryTab.js?v=542',
  './src/components/MasterlistTab.js?v=542',
  './src/components/ManpowerTab.js?v=542',
  './src/components/SowBreakdownTab.js?v=542',
  './src/components/SummaryTab.js?v=542',
  './src/components/MiscTab.js?v=542',
  './src/components/SowTab.js?v=542',
  './src/components/InfoTab.js?v=542',
  './src/components/AppChrome.js?v=542',
  './src/components/AppImports.js?v=542',
  './src/components/PickerDialog.js?v=542',
  './src/components/CeOutput.js?v=542',
  './src/components/ResTab.js?v=542',
  './src/components/Calculators.js?v=542',
  './src/App.js?v=542',
  './src/widgets.js?v=542',
  './src/tests.js?v=542',
  './src/ml_utils.js?v=542',
  './src/a11y.js?v=542'
];
/* APP_END */
self.addEventListener('install',e=>{
  e.waitUntil(
    caches.open(CACHE).then(c=>
      /* App files decide whether the thing boots offline, so cache them first
         and let the CDN/shell attempts fail quietly. */
      /* One request per file, NOT c.addAll(APP). addAll is atomic: a single
         404 or flaky response rejects the whole batch and leaves NOTHING
         cached, so one bad entry silently cost the app its entire offline
         capability. Cache what we can and report what we could not. */
      /* status===200, not r.ok: 206 Partial Content is "ok" and is half a
         file. A partial script stored here is served whole builds later and
         fails to parse -- an unexplained SyntaxError on load, pointing at
         nothing. Only a complete response is worth keeping. */
      Promise.all(APP.concat(EXTRA).map(u=>fetch(u,{cache:'reload'}).then(r=>r.status===200?c.put(u,r):Promise.reject(r.status)).catch(err=>{console.warn('SW: precache failed for',u,err);})))
        /* Fetch the shell with cache:'reload'. c.addAll() goes through the
           browser's own http cache, so a stale index.html could be copied into
           the SW cache — and index.html is what pins the ?v= every script is
           loaded with. That produced a mixed-version app offline: a new App.js
           calling a helper that the old cached helpers.js did not define. */
        .then(()=>Promise.all(SHELL.map(u=>fetch(u,{cache:'reload'}).then(r=>r.ok&&c.put(u,r)).catch(()=>{}))))
        .then(()=>Promise.all(CDN.map(u=>caches.open(CACHE).then(cc=>cc.add(u)).catch(()=>{}))))
    ).then(()=>self.skipWaiting())
  );
});
self.addEventListener('activate',e=>{
  e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const url=e.request.url;
  /* Never touch SharePoint or auth traffic */
  if(url.includes('/_api/')||url.includes('/_layouts/')||url.includes('login.microsoftonline.com'))return;

  /* Cache-first for CDN scripts */
  if(CDN.some(u=>url.startsWith(u))){
    e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request).then(res=>{
      const clone=res.clone();caches.open(CACHE).then(c=>c.put(e.request,clone));return res;
    })));
    return;
  }

  /* Cache-first for versioned app scripts. The ?v= query changes on every
     release, so a cached entry is always the build it belongs to and can be
     served without revalidation; a miss falls through to the network and is
     stored for next time. */
  if(url.indexOf(self.registration.scope)===0&&/\/(src|vendor)\/.+\.js(\?|$)/.test(url)){
    e.respondWith(caches.match(e.request).then(r=>(r&&r.status===200)?r:fetch(e.request).then(res=>{
      if(res&&res.status===200){const clone=res.clone();caches.open(CACHE).then(c=>c.put(e.request,clone));}
      return res;
    }).catch(()=>caches.match(e.request))));
    return;
  }

  /* Network-first for the shell so a new index.html (and its new ?v=) is picked
     up as soon as the user is online, falling back to cache when offline. */
  const isShell=(
    url===self.location.origin+'/'||
    url.endsWith('/index.html')||
    url.endsWith('/manifest.json')||
    url.endsWith('/icon.svg')||
    url===self.registration.scope
  );
  /* Any page load with a query -- ?print=<id>&as=view|ce|detailed from CE
     Monitoring, ?draft= -- is the same app. Offline it had no cached match,
     so View, 🖨 CE and ⬇ xlsx failed without a connection. Serve the cached
     shell for it; online it goes to the network as before. Not stored under
     its own URL: one cached shell, not one per CE printed. */
  if(!isShell&&e.request.mode==='navigate'&&url.indexOf(self.registration.scope)===0){
    e.respondWith(fetch(e.request).catch(()=>caches.match(e.request,{ignoreSearch:true}).then(r=>r||caches.match('./index.html'))));
    return;
  }
  if(isShell){
    /* cache:'reload' bypasses the browser's OWN http cache. Plain fetch() here
       is still allowed to return a stale index.html from the disk cache, and
       since index.html is what carries the new ?v= query, that pinned users to
       an old build indefinitely — network-first bought nothing. */
    e.respondWith(fetch(e.request,{cache:'reload'}).catch(()=>fetch(e.request)).then(res=>{
      if(res.ok){const clone=res.clone();caches.open(CACHE).then(c=>c.put(e.request,clone));}
      return res;
    }).catch(()=>caches.match(e.request).then(r=>r||caches.match('./index.html'))));
  }
});
/* The service worker's own failures reached nobody: it runs in its own scope,
   so a rejection here is not the page's error and is not reported anywhere the
   page can see. Say which URL it was. */
self.addEventListener('error',e=>{console.warn('SW error:',(e&&e.message)||e);});
self.addEventListener('unhandledrejection',e=>{console.warn('SW unhandled:',(e&&e.reason&&e.reason.message)||(e&&e.reason));});
