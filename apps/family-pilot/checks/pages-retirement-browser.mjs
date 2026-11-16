// One isolated localhost returning-profile case. No production service or room.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';

const retirement=await readFile(new URL('../pages-retirement-sw.js',import.meta.url),'utf8');
const profile=await mkdtemp(join(tmpdir(),'same-end-retirement-profile-'));
const legacy=`self.addEventListener('install',e=>e.waitUntil((async()=>{const c=await caches.open('existing-private-assets');await c.put('/old-home',new Response('<!doctype html><title>Old Same End</title><h1>OLD CACHED HOMEPAGE</h1>',{headers:{'content-type':'text/html'}}));await c.put('/saved-object',new Response('preserved-media-sentinel'));await self.skipWaiting()})()));self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));self.addEventListener('fetch',e=>{const p=new URL(e.request.url).pathname;if(e.request.mode==='navigate'&&p==='/')e.respondWith(caches.open('existing-private-assets').then(c=>c.match('/old-home')));else if(p==='/legacy-media/index.m3u8')e.respondWith(Promise.resolve(new Response('#EXTM3U\\n#EXTINF:1,\\n/legacy-media/segment.ts',{headers:{'content-type':'application/vnd.apple.mpegurl','x-fixture-worker':'legacy'}})));else if(p==='/legacy-media/segment.ts')e.respondWith(Promise.resolve(new Response('worker-only-media-segment',{headers:{'content-type':'video/mp2t','x-fixture-worker':'legacy'}})))});`;
const roomHTML=`<!doctype html><title>Active synthetic room</title><h1>ACTIVE ROOM</h1><input id="draft"><script>
window.roomBootId=crypto.randomUUID();window.roomTick=0;window.mediaGood=0;window.mediaFailure='';window.controllerChanges=0;window.originalWorker=navigator.serviceWorker.controller;
navigator.serviceWorker.addEventListener('controllerchange',()=>controllerChanges++);
const draft=document.getElementById('draft');draft.value=localStorage.getItem('retained-draft')||'';draft.oninput=()=>localStorage.setItem('retained-draft',draft.value);
window.mediaPosition=Number(localStorage.getItem('retained-position')||12.5);let busy=false;
setInterval(async()=>{roomTick++;if(busy)return;busy=true;try{const m=await fetch('/legacy-media/index.m3u8');if(!m.ok||m.headers.get('x-fixture-worker')!=='legacy'||!(await m.text()).includes('#EXTM3U'))throw Error('manifest lost');const s=await fetch('/legacy-media/segment.ts');if(!s.ok||s.headers.get('x-fixture-worker')!=='legacy'||await s.text()!=='worker-only-media-segment')throw Error('segment lost');mediaGood++;mediaPosition+=0.25;localStorage.setItem('retained-position',String(mediaPosition))}catch(e){mediaFailure=e.message}finally{busy=false}},40);
</script>`;
let patched=false,context;
const requests=[];
const server=createServer((req,res)=>{
 requests.push(req.url);
 if(req.url==='/sw.js'){res.writeHead(200,{'content-type':'text/javascript','cache-control':'no-store','service-worker-allowed':'/'});res.end(patched?retirement:legacy);return}
 if(req.url==='/room-active'){res.writeHead(200,{'content-type':'text/html','cache-control':'no-store'});res.end(roomHTML);return}
 if(req.url==='/'){res.writeHead(200,{'content-type':'text/html','cache-control':'no-store'});res.end('<!doctype html><title>Mark 2</title><h1>MARK 2 DIRECTORY</h1>');return}
 res.writeHead(404);res.end();
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const launch=()=>chromium.launchPersistentContext(profile,{headless:true,executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',serviceWorkers:'allow'});
const idbRead=()=>new Promise((resolve,reject)=>{const r=indexedDB.open('retained-room-state',1);r.onsuccess=()=>{const db=r.result,q=db.transaction('state').objectStore('state').get('saved');q.onsuccess=()=>{resolve(q.result);db.close()};q.onerror=()=>reject(q.error)};r.onerror=()=>reject(r.error)});
const evidence={scope:'Synthetic localhost saved Chrome profile and worker-only HLS-like fetches; no real media decode, Same End room or external device',checks:{}};
try{
 context=await launch();let home=context.pages()[0]||await context.newPage();await home.goto(origin);
 await home.evaluate(async()=>{await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready;if(!navigator.serviceWorker.controller)await new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true}));localStorage.setItem('retained-draft','private saved draft');await new Promise((resolve,reject)=>{const r=indexedDB.open('retained-room-state',1);r.onupgradeneeded=()=>r.result.createObjectStore('state');r.onsuccess=()=>{const db=r.result,t=db.transaction('state','readwrite');t.objectStore('state').put('saved-room-sentinel','saved');t.oncomplete=()=>{db.close();resolve()};t.onerror=()=>reject(t.error)};r.onerror=()=>reject(r.error)})});
 await context.close();context=undefined;
 // Reopen the same disposable profile: this is a returning user's installed worker.
 context=await launch();home=context.pages()[0]||await context.newPage();const stale=await home.goto(origin);
 assert.equal(stale.fromServiceWorker(),true);assert.match(await home.textContent('body'),/OLD CACHED HOMEPAGE/);evidence.checks.reproducedStaleReturningHomepage=true;
 const room=await context.newPage();await room.goto(origin+'/room-active');await room.fill('#draft','unsent active-room draft');
 await room.waitForFunction(()=>mediaGood>=2&&mediaFailure==='');
 assert.equal((await context.request.get(origin+'/legacy-media/index.m3u8')).status(),404,'the HTTP server cannot provide the worker-only media route');
 const before=await room.evaluate(()=>({boot:roomBootId,tick:roomTick,position:mediaPosition,mediaGood}));let roomNavigations=0,homeNavigations=0;
 room.on('framenavigated',frame=>{if(frame===room.mainFrame())roomNavigations++});home.on('framenavigated',frame=>{if(frame===home.mainFrame())homeNavigations++});
 const neutral=await context.newPage(),cdp=await context.newCDPSession(neutral);let retiredResolve;const retired=new Promise(resolve=>retiredResolve=resolve);
 cdp.on('ServiceWorker.workerRegistrationUpdated',({registrations})=>{if(registrations.some(r=>r.scopeURL===origin+'/'&&r.isDeleted))retiredResolve()});await cdp.send('ServiceWorker.enable');
 patched=true;
 await home.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration('/');if(!r)throw Error('Missing legacy registration');await r.update()});
 await home.waitForFunction(async()=>{const r=await navigator.serviceWorker.getRegistration('/');return r?.waiting?.state==='installed'},{},{timeout:10000});
 await home.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration('/');for(const type of ['SKIP_WAITING','skipWaiting','ACTIVATE_NOW'])r.waiting.postMessage({type})});
 await room.waitForFunction(good=>mediaGood>=good+3,before.mediaGood,{timeout:5000});
 assert.equal(roomNavigations,0);assert.equal(homeNavigations,0);assert.equal(await room.evaluate(()=>roomBootId),before.boot);assert.equal(await room.inputValue('#draft'),'unsent active-room draft');
 const running=await room.evaluate(()=>({sameController:navigator.serviceWorker.controller===originalWorker,controllerChanges,position:mediaPosition,failure:mediaFailure}));assert.equal(running.sameController,true);assert.equal(running.controllerChanges,0);assert(running.position>before.position);assert.equal(running.failure,'');
 assert.equal(await home.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration('/'))?.waiting),true);evidence.checks.updateWaitsAndForcedActivationMessagesIgnored=true;evidence.checks.workerOnlyMediaDraftPositionAndDocumentPreserved=true;
 const stillOld=await home.reload();assert.equal(stillOld.fromServiceWorker(),true);assert.match(await home.textContent('body'),/OLD CACHED HOMEPAGE/,'a reload cannot retire the worker while the old room is active');
 assert.equal(roomNavigations,0);assert.equal(await room.evaluate(()=>controllerChanges),0);assert.equal(await room.inputValue('#draft'),'unsent active-room draft');evidence.checks.activeRoomDefersHomepageMigration=true;
 const savedPosition=await room.evaluate(()=>mediaPosition);await home.close();await room.close();
 let activationTimer;try{await Promise.race([retired,new Promise((_,reject)=>activationTimer=setTimeout(()=>reject(Error('Retirement did not activate after all old pages closed')),10000))])}finally{clearTimeout(activationTimer)}
 const reopened=await neutral.goto(origin);assert.equal(reopened.fromServiceWorker(),false);assert.match(await neutral.textContent('body'),/MARK 2 DIRECTORY/);evidence.checks.closeAllOldPagesThenOrdinaryReopenUsesNetworkMark2=true;
 assert.equal(await neutral.evaluate(()=>localStorage.getItem('retained-draft')),'unsent active-room draft');assert(Number(await neutral.evaluate(()=>localStorage.getItem('retained-position')))>=savedPosition);
 assert.equal(await neutral.evaluate(idbRead),'saved-room-sentinel');
 const cached=await neutral.evaluate(async()=>{const c=await caches.open('existing-private-assets');return {names:await caches.keys(),value:await (await c.match('/saved-object')).text(),oldHome:!!(await c.match('/old-home'))}});
 assert(cached.names.includes('existing-private-assets'));assert.equal(cached.value,'preserved-media-sentinel');assert.equal(cached.oldHome,true);evidence.checks.localStorageIndexedDBAndCachesPreserved=true;
 assert.equal(await neutral.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration('/'))),false);evidence.checks.obsoleteRegistrationRemoved=true;
 await context.setOffline(true);await assert.rejects(neutral.reload(),/ERR_INTERNET_DISCONNECTED|ERR_FAILED/);evidence.checks.retiredSiteHasNoOfflineNavigationFallback=true;
 evidence.passed=true;evidence.requests=requests;
 if(process.env.RETIREMENT_EVIDENCE)await writeFile(process.env.RETIREMENT_EVIDENCE,JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify(evidence,null,2));
}finally{
 if(context)await context.close();await new Promise(resolve=>server.close(resolve));await rm(profile,{recursive:true,force:true});
}
