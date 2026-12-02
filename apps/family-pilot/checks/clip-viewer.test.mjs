import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({stdin:{contents:"export {createClipViewer} from './src/clip-viewer';export {createStreamDirector} from './src/stream-director';export {createDirectorScroll} from './src/director-scroll';export {createStreamScrollIntent} from './src/stream-scroll-intent'",resolveDir:process.cwd(),sourcefile:'viewer-test.ts',loader:'ts'},bundle:true,format:'esm',write:false});
const {createClipViewer,createStreamDirector,createDirectorScroll,createStreamScrollIntent}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const tick=()=>new Promise(r=>setImmediate(r));
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
function setup(n=2,policy,hooks={}){
 const oldURL=globalThis.URL, created=[], revoked=[], calls=[], statuses=[], transfers=[];let peers=1, clock=1000, monotonic, busy=false, local=false;
 globalThis.URL={createObjectURL(){const x='blob:'+created.length;created.push(x);return x},revokeObjectURL(x){revoked.push(x)}};
 class Video extends EventTarget {classList={add(){},remove(){}};ended=false;src='';play(){return Promise.resolve()}pause(){}load(){}getAttribute(k){return k==='src'?(this.src||null):null}removeAttribute(){this.src=''}}
 const video=new Video(), cards=Array.from({length:n},(_,i)=>({clipId:'c'+i,totalBytes:1024,expiresAtMs:1000000,manifest:{lengthBytes:100}}));let download=async id=>{calls.push(id);return [Uint8Array.of(1)]};
 const viewer=createClipViewer({...hooks,cards:()=>cards,has:id=>hooks.has?.(id)??local,available:id=>hooks.available?.(id)??peers,download:(id,s,onProgress,localOnly)=>download(id,s,onProgress,localOnly),...(policy?{delivery:()=>policy}:{}),current:()=>true,busy:()=>busy,video,status:s=>statuses.push(s),transfer:t=>transfers.push(t),changed:hooks.changed??(()=>{}),now:()=>clock,monotonic:()=>monotonic??clock});
 return {viewer,video,cards,calls,statuses,transfers,created,revoked,get clock(){return clock},set download(v){download=v},set peers(v){peers=v},set busy(v){busy=v},set local(v){local=v},set clock(v){clock=v},set monotonic(v){monotonic=v},close(){viewer.stop();globalThis.URL=oldURL}};
}
test('starts newest only and never plays until full download resolves',async()=>{const h=setup();try{const d=deferred();h.download=(id)=>{h.calls.push(id);return d.promise};h.viewer.start('highlights');await tick();assert.deepEqual(h.calls,['c1']);assert.equal(h.created.length,0);d.resolve([Uint8Array.of(1)]);await tick();assert.equal(h.created.length,1);h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();assert.deepEqual(h.calls,['c1']);assert.deepEqual(h.revoked,['blob:0'])}finally{h.close()}});
test('late download cannot play after stop and manual overrides serialize',async()=>{const h=setup(3);try{const d=deferred();h.download=(id)=>{h.calls.push(id);return id==='c2'?d.promise:Promise.resolve([Uint8Array.of(1)])};h.viewer.start('highlights');await tick();h.viewer.request('c0','play');h.viewer.request('c1','play');await tick();assert.deepEqual(h.calls,['c2']);d.resolve([Uint8Array.of(1)]);await tick();await tick();assert.deepEqual(h.calls,['c2','c1']);assert.equal(h.created.length,1);h.viewer.stop();assert.equal(h.revoked.length,1)}finally{h.close()}});
test('blocked playback retains URL and resume calls play synchronously',async()=>{const h=setup(1);try{let attempts=0;h.video.play=()=>{attempts++;return attempts===1?Promise.reject(Error('blocked')):Promise.resolve()};h.viewer.start('highlights');await tick();await tick();assert.equal(h.viewer.canResume,true);assert.equal(h.revoked.length,0);h.viewer.resume();assert.equal(attempts,2);await tick();assert.equal(h.viewer.canResume,false)}finally{h.close()}});
test('pause and stale play rejection cannot replace a manual selection',async()=>{const h=setup();try{const d=deferred();let plays=0;h.video.play=()=>++plays===1?d.promise:Promise.resolve();h.viewer.start('highlights');await tick();h.video.paused=true;h.video.dispatchEvent(new Event('pause'));assert.equal(h.viewer.canResume,true);h.viewer.request('c0','play');await tick();d.reject(Error('late'));await tick();assert.equal(h.created.length,2);assert.equal(h.revoked.length,1);assert(!h.statuses.at(-1).includes('permission'))}finally{h.close()}});
test('failures do not retry until availability changes, and oversized clips are not fetched',async()=>{const h=setup(1);try{h.download=async id=>{h.calls.push(id);throw Error('fail')};h.viewer.start('highlights');await tick();h.viewer.observe();await tick();assert.equal(h.calls.length,1);h.peers=2;h.viewer.observe();await tick();assert.equal(h.calls.length,2);h.viewer.stop();h.cards[0].totalBytes=4*1024*1024;h.viewer.start('highlights');await tick();assert.equal(h.calls.length,2);assert(h.statuses.at(-1).includes('3 MiB'))}finally{h.close()}});
test('recovery invalidates held download and requeues interrupted clip',async()=>{const h=setup(1);try{const d=deferred();h.download=id=>{h.calls.push(id);return h.calls.length===1?d.promise:Promise.resolve([Uint8Array.of(1)])};h.viewer.start('highlights');await tick();h.viewer.suspend();h.viewer.reattach();d.resolve([Uint8Array.of(1)]);await tick();await tick();assert.equal(h.calls.length,2);assert.equal(h.created.length,1)}finally{h.close()}});
test('rolling allowance charges failed attempts and manual requests bypass it',async()=>{const h=setup(3);try{h.cards.forEach(c=>c.totalBytes=3*1024*1024);h.download=async id=>{h.calls.push(id);throw Error('failed')};h.viewer.start('highlights');await tick();h.cards.push({clipId:'c3',totalBytes:3*1024*1024,expiresAtMs:1000000});h.viewer.observe();await tick();h.cards.push({clipId:'c4',totalBytes:1,expiresAtMs:1000000});h.viewer.observe();await tick();assert.deepEqual(h.calls,['c2','c3']);assert(h.statuses.at(-1).includes('allowance'));h.viewer.request('c4','get');await tick();assert.deepEqual(h.calls,['c2','c3','c4'])}finally{h.close()}});
test('changed card and expired result are discarded before URL creation',async()=>{const h=setup(1);try{const d=deferred();h.download=()=>d.promise;h.viewer.start('highlights');await tick();h.cards[0]={...h.cards[0],totalBytes:999};d.resolve([Uint8Array.of(1)]);await tick();assert.equal(h.created.length,0)}finally{h.close()}});
test('45 second deadline aborts slow auto retrieval and rejects a late result',async()=>{const h=setup(1),native=globalThis.setTimeout;try{let timeout,signal;globalThis.setTimeout=(fn,ms,...args)=>{if(ms===45000){timeout=fn;return 123}return native(fn,ms,...args)};const d=deferred();h.download=(_id,s)=>{signal=s;return d.promise};h.viewer.start('highlights');await tick();assert(timeout);timeout();assert(signal.aborted);assert(h.statuses.at(-1).includes('stopped making verified progress'));d.resolve([Uint8Array.of(1)]);await tick();assert.equal(h.created.length,0)}finally{globalThis.setTimeout=native;h.close()}});
test('expiry revokes the active URL even after the card becomes stale',async()=>{const h=setup(1),native=globalThis.setTimeout;try{let expire;globalThis.setTimeout=(fn,ms,...args)=>{if(ms===999000){expire=fn;return 124}return native(fn,ms,...args)};h.viewer.start('highlights');await tick();assert.equal(h.created.length,1);assert(expire);h.clock=1000000;expire();assert.deepEqual(h.revoked,['blob:0']);assert(h.statuses.at(-1).includes('expired'))}finally{globalThis.setTimeout=native;h.close()}});
test('waits for another clip operation without charging or recording a failure',async()=>{const h=setup(1);try{h.busy=true;h.viewer.start('highlights');await tick();assert.equal(h.calls.length,0);h.busy=false;h.viewer.observe();await tick();assert.equal(h.calls.length,1)}finally{h.close()}});
test('automatic attempts are bounded even for tiny failed clips',async()=>{const h=setup(1);try{h.cards[0].totalBytes=1;h.download=async id=>{h.calls.push(id);throw Error('bad')};h.viewer.start('highlights');await tick();for(let i=1;i<130;i++){h.cards.splice(0,h.cards.length,{clipId:'n'+i,totalBytes:1,expiresAtMs:1000000});h.viewer.observe();await tick()}assert.equal(h.calls.length,128);assert(h.statuses.at(-1).includes('allowance'))}finally{h.close()}});
test('skipping a blocked clip advances to the latest pending highlight',async()=>{const h=setup(1);try{let play=0;h.video.play=()=>++play===1?Promise.reject(Error('blocked')):Promise.resolve();h.viewer.start('highlights');await tick();await tick();assert(h.viewer.canResume);h.cards.push({clipId:'next',totalBytes:10,expiresAtMs:1000000});h.viewer.observe();await tick();h.viewer.request('c0','skip');await tick();await tick();assert.deepEqual(h.calls,['c0','next']);assert.equal(h.viewer.canResume,false)}finally{h.close()}});
test('Play promotes an in-flight Get for the same clip without abort or second transfer',async()=>{const h=setup(1);try{const d=deferred();let signal;h.download=(id,s)=>{h.calls.push(id);signal=s;return d.promise};h.viewer.request('c0','get');await tick();assert.equal(h.calls.length,1);h.viewer.request('c0','play');h.viewer.request('c0','play');h.viewer.request('c0','get');assert.equal(signal.aborted,false);await tick();assert.equal(h.created.length,0);d.resolve([Uint8Array.of(1)]);await tick();assert.deepEqual(h.calls,['c0']);assert.equal(h.created.length,1);assert(h.statuses.includes('Playing clip.'))}finally{h.close()}});
test('stopping or choosing another clip still cancels a promoted Get',async()=>{const h=setup(2);try{const d=deferred();let signal;h.download=(id,s)=>{h.calls.push(id);if(id==='c0'){signal=s;return d.promise}return Promise.resolve([Uint8Array.of(1)])};h.viewer.request('c0','get');await tick();h.viewer.request('c0','play');h.viewer.request('c1','play');assert.equal(signal.aborted,true);d.resolve([Uint8Array.of(1)]);await tick();await tick();assert.deepEqual(h.calls,['c0','c1']);assert.equal(h.created.length,1);h.viewer.stop();assert.equal(h.revoked.length,1)}finally{h.close()}});
test('Stop during a promoted Get aborts and discards an uncooperative late result',async()=>{const h=setup(1);try{const d=deferred();let signal;h.download=(_id,s)=>{signal=s;return d.promise};h.viewer.request('c0','get');await tick();h.viewer.request('c0','play');h.viewer.stop();assert.equal(signal.aborted,true);d.resolve([Uint8Array.of(1)]);await tick();assert.equal(h.created.length,0)}finally{h.close()}});
test('manual choice adopts same automatic transfer and cancels its automatic deadline',async()=>{const h=setup(1),nativeSet=globalThis.setTimeout,nativeClear=globalThis.clearTimeout;try{let deadline,cleared=false,signal;globalThis.setTimeout=(fn,ms,...args)=>{if(ms===45000){deadline=fn;return 123}return nativeSet(fn,ms,...args)};globalThis.clearTimeout=id=>{if(id===123)cleared=true;else nativeClear(id)};const d=deferred();h.download=(id,s)=>{h.calls.push(id);signal=s;return d.promise};h.viewer.start('highlights');await tick();assert(deadline);h.viewer.request('c0','play');assert.equal(signal.aborted,false);assert(cleared);d.resolve([Uint8Array.of(1)]);await tick();assert.deepEqual(h.calls,['c0']);assert.equal(h.created.length,1)}finally{globalThis.setTimeout=nativeSet;globalThis.clearTimeout=nativeClear;h.close()}});
test('manual Get adopts an automatic transfer but does not start video',async()=>{const h=setup(1);try{const d=deferred();let signal;h.download=(id,s)=>{h.calls.push(id);signal=s;return d.promise};h.viewer.start('highlights');await tick();h.viewer.request('c0','get');assert.equal(signal.aborted,false);d.resolve([Uint8Array.of(1)]);await tick();assert.deepEqual(h.calls,['c0']);assert.equal(h.created.length,0);assert(h.statuses.at(-1).includes('Clip ready'))}finally{h.close()}});
test('adopting an automatic transfer does not refund its rolling reservation',async()=>{const h=setup(1);try{const d=deferred();h.cards[0].totalBytes=3*1024*1024;h.download=id=>{h.calls.push(id);return id==='c0'?d.promise:Promise.reject(Error('failed'))};h.viewer.start('highlights');await tick();h.viewer.request('c0','get');d.resolve([Uint8Array.of(1)]);await tick();h.cards.push({clipId:'next',totalBytes:3*1024*1024,expiresAtMs:1000000});h.viewer.observe();await tick();h.cards.push({clipId:'later',totalBytes:1,expiresAtMs:1000000});h.viewer.observe();await tick();assert.deepEqual(h.calls,['c0','next']);assert(h.statuses.at(-1).includes('allowance'))}finally{h.close()}});
function fakeTimers(h){const nativeSet=globalThis.setTimeout,nativeClear=globalThis.clearTimeout;let now=1000,next=0;const timers=new Map();globalThis.setTimeout=(fn,ms)=>{const id=++next;timers.set(id,{at:now+ms,fn});return id};globalThis.clearTimeout=id=>timers.delete(id);return {advance(ms){const end=now+ms;for(;;){const due=[...timers].filter(([,x])=>x.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!due)break;timers.delete(due[0]);now=due[1].at;h.clock=now;due[1].fn()}now=end;h.clock=now},restore(){globalThis.setTimeout=nativeSet;globalThis.clearTimeout=nativeClear}}}
test('verified progress permits automatic retrieval beyond 45 seconds and plays only after completion',async()=>{const h=setup(1),t=fakeTimers(h);try{const d=deferred();let progress,signal;h.download=(_id,s,p)=>{signal=s;progress=p;return d.promise};h.viewer.start('highlights');await tick();t.advance(30000);progress({clipId:'c0',verifiedBytes:100,totalBytes:1024,source:'peer'});t.advance(30000);progress({clipId:'c0',verifiedBytes:200,totalBytes:1024,source:'peer'});assert.equal(signal.aborted,false);assert.equal(h.created.length,0);assert(h.transfers.at(-1).includes('Piece hashes checked; whole clip verification pending'));d.resolve([Uint8Array.of(1)]);await tick();assert.equal(h.created.length,1);assert(h.transfers.at(-1).includes('Last completed clip'));assert(h.transfers.at(-1).includes('not line capacity'))}finally{h.close();t.restore()}});
test('duplicate, zero, malformed and foreign progress cannot postpone idle deadline',async()=>{const h=setup(1),t=fakeTimers(h);try{const d=deferred();let progress,signal;h.download=(_id,s,p)=>{signal=s;progress=p;return d.promise};h.viewer.start('highlights');await tick();t.advance(10000);progress({clipId:'c0',verifiedBytes:100,totalBytes:1024,source:'peer'});t.advance(30000);for(const p of [{clipId:'c0',verifiedBytes:100,totalBytes:1024,source:'peer'},{clipId:'c0',verifiedBytes:0,totalBytes:1024,source:'peer'},{clipId:'foreign',verifiedBytes:500,totalBytes:1024,source:'peer'},{clipId:'c0',verifiedBytes:99999,totalBytes:1024,source:'peer'}])progress(p);t.advance(15000);assert(signal.aborted);d.resolve([Uint8Array.of(1)]);await tick();assert.equal(h.created.length,0)}finally{h.close();t.restore()}});
test('five minute total deadline holds despite continued progress',async()=>{const h=setup(1),t=fakeTimers(h);try{const d=deferred();let progress,signal;h.download=(_id,s,p)=>{signal=s;progress=p;return d.promise};h.viewer.start('highlights');await tick();for(let i=1;i<=9;i++){t.advance(30000);progress({clipId:'c0',verifiedBytes:i,totalBytes:1024,source:'peer'});assert(!signal.aborted)}t.advance(30000);assert(signal.aborted);assert(h.statuses.at(-1).includes('five-minute'));d.resolve([Uint8Array.of(1)]);await tick();assert.equal(h.created.length,0)}finally{h.close();t.restore()}});
test('late progress after stop and expired card cannot revive or update transfer',async()=>{const h=setup(1),t=fakeTimers(h);try{const d=deferred();let progress;h.download=(_id,_s,p)=>{progress=p;return d.promise};h.viewer.start('highlights');await tick();h.viewer.stop();const before=h.transfers.length;progress({clipId:'c0',verifiedBytes:1,totalBytes:1024,source:'peer'});assert.equal(h.transfers.length,before);d.resolve([Uint8Array.of(1)]);await tick();assert.equal(h.created.length,0)}finally{h.close();t.restore()}});
test('manual adoption cancels both automatic limits while verified progress continues',async()=>{const h=setup(1),t=fakeTimers(h);try{const d=deferred();let progress,signal;h.download=(_id,s,p)=>{signal=s;progress=p;return d.promise};h.viewer.start('highlights');await tick();t.advance(30000);progress({clipId:'c0',verifiedBytes:100,totalBytes:1024,source:'peer'});h.viewer.request('c0','play');for(let i=1;i<=10;i++){t.advance(31000);progress({clipId:'c0',verifiedBytes:100+i*50,totalBytes:1024,source:'peer'})}assert(!signal.aborted,'neither automatic limit applies while a chosen video keeps arriving, however slowly');d.resolve([Uint8Array.of(1)]);await tick();assert.equal(h.created.length,1)}finally{h.close();t.restore()}});
test('elapsed total limit rejects completion when browser timers are delayed',async()=>{const h=setup(1),t=fakeTimers(h);try{const d=deferred();let signal;h.download=(_id,s)=>{signal=s;return d.promise};h.viewer.start('highlights');await tick();h.clock=301000;d.resolve([Uint8Array.of(1)]);await tick();assert(signal.aborted);assert.equal(h.created.length,0);assert(h.statuses.at(-1).includes('five-minute'))}finally{h.close();t.restore()}});
test('expiry aborts held retrieval, and stale progress after reattach cannot change the new session',async()=>{const h=setup(1),t=fakeTimers(h);try{const d=deferred();let signal,progress;h.cards[0].expiresAtMs=11000;h.download=(_id,s,p)=>{signal=s;progress=p;return d.promise};h.viewer.start('highlights');await tick();t.advance(10000);assert(signal.aborted);const before=h.transfers.length;h.viewer.suspend();h.viewer.reattach();const after=h.transfers.length;progress({clipId:'c0',verifiedBytes:1,totalBytes:1024,source:'peer'});assert.equal(h.transfers.length,after);assert(after>=before);d.resolve([Uint8Array.of(1)]);await tick();assert.equal(h.created.length,0)}finally{h.close();t.restore()}});
test('last completed transfer survives same-room suspend and can be cleared on leave',async()=>{const h=setup(1);try{h.viewer.start('highlights');await tick();assert(h.transfers.at(-1).includes('Last completed clip'));h.viewer.suspend();assert(h.transfers.at(-1).includes('Last completed clip'));h.viewer.clearTransfer();assert.equal(h.transfers.at(-1),'')}finally{h.close()}});
test('an old queued idle callback cannot cancel after verified progress rearms it',async()=>{const h=setup(1),nativeSet=globalThis.setTimeout;try{const idle=[];let progress,signal;globalThis.setTimeout=(fn,ms,...args)=>{if(ms===45000){idle.push(fn);return nativeSet(()=>{},ms)}return nativeSet(fn,ms,...args)};const d=deferred();h.download=(_id,s,p)=>{signal=s;progress=p;return d.promise};h.viewer.start('highlights');await tick();progress({clipId:'c0',verifiedBytes:20,totalBytes:1024,source:'peer'});assert.equal(idle.length,2);idle[0]();assert.equal(signal.aborted,false);h.viewer.stop();d.resolve([Uint8Array.of(1)]);await tick()}finally{globalThis.setTimeout=nativeSet;h.close()}});
test('monotonic elapsed time enforces total deadline even if wall clock moves backwards',async()=>{const h=setup(1),t=fakeTimers(h);try{h.monotonic=1000;const d=deferred();let progress,signal;h.download=(_id,s,p)=>{signal=s;progress=p;return d.promise};h.viewer.start('highlights');await tick();for(let i=1;i<=9;i++){h.monotonic=1000+i*30000;progress({clipId:'c0',verifiedBytes:i,totalBytes:1024,source:'peer'})}h.clock=0;h.monotonic=301000;d.resolve([Uint8Array.of(1)]);await tick();assert(signal.aborted);assert.equal(h.created.length,0);assert(h.statuses.at(-1).includes('five-minute'))}finally{h.close();t.restore()}});
test('a local completion replaces an older measurement with an honest local label',async()=>{const h=setup(1);try{h.viewer.start('highlights');await tick();assert(h.transfers.at(-1).includes('application payload'));h.viewer.stop();h.local=true;h.viewer.request('c0','get');await tick();assert(h.transfers.at(-1).includes('local copy'));assert(h.transfers.at(-1).includes('No network throughput measured'))}finally{h.close()}});
test('replay requires highlights opt-in and can replay an already consumed cached card once',async()=>{const h=setup(1);try{h.local=true;const cue={id:'r1',clipId:'c0',issuedAtMs:1000,expiresAtMs:5000};h.viewer.start('pictures');h.viewer.replay(cue);await tick();assert.equal(h.calls.length,0);h.viewer.start('highlights');await tick();h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();h.video.ended=false;h.viewer.replay(cue);await tick();assert.equal(h.calls.length,2);assert.deepEqual(h.viewer.selection,{clipId:'c0',replayId:'r1',replayIssuedAtMs:1000});h.viewer.replay(cue);await tick();assert.equal(h.calls.length,2)}finally{h.close()}});
test('new replay replaces held replay without opening another slot, and stop rejects late completion',async()=>{const h=setup(3);try{const d=deferred();h.viewer.start('highlights');await tick();h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();h.download=id=>{h.calls.push(id);return d.promise};h.viewer.replay({id:'r1',clipId:'c0',issuedAtMs:1000,expiresAtMs:5000});await tick();h.viewer.replay({id:'r2',clipId:'c1',issuedAtMs:1000,expiresAtMs:5000});await tick();assert.deepEqual(h.calls,['c2','c0']);h.viewer.stop();d.resolve([Uint8Array.of(1)]);await tick();assert.deepEqual(h.calls,['c2','c0']);assert.equal(h.created.length,1)}finally{h.close()}});
test('expired replay cannot start after held download; manual adoption survives cue expiry',async()=>{const h=setup(2),t=fakeTimers(h);try{const d=deferred();h.viewer.start('highlights');await tick();h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();h.download=()=>d.promise;h.viewer.replay({id:'r1',clipId:'c0',issuedAtMs:1000,expiresAtMs:2000});await tick();h.viewer.request('c0','play',{id:'r1',clipId:'c0',issuedAtMs:1000,expiresAtMs:2000});t.advance(1001);d.resolve([Uint8Array.of(1)]);await tick();assert.equal(h.created.length,2);assert.deepEqual(h.viewer.selection,{clipId:'c0',replayId:'r1',replayIssuedAtMs:1000})}finally{h.close();t.restore()}});
test('expired replay is discarded and same-room recovery retains an unexpired replay',async()=>{const h=setup(2),t=fakeTimers(h);try{const d=deferred();h.viewer.start('highlights');await tick();h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();h.download=id=>{h.calls.push(id);return h.calls.length===2?d.promise:Promise.resolve([Uint8Array.of(1)])};h.viewer.replay({id:'r1',clipId:'c0',issuedAtMs:1000,expiresAtMs:5000});await tick();h.viewer.suspend();h.viewer.reattach();d.resolve([Uint8Array.of(1)]);await tick();await tick();assert.equal(h.calls.filter(x=>x==='c0').length,2);assert.equal(h.viewer.selection.replayId,'r1');h.video.ended=true;h.video.dispatchEvent(new Event('ended'));h.viewer.replay({id:'r2',clipId:'c0',issuedAtMs:1000,expiresAtMs:1001});t.advance(2);await tick();assert.equal(h.calls.filter(x=>x==='c0').length,3);assert.deepEqual(h.viewer.selection,{clipId:'c0'})}finally{h.close();t.restore()}});
test('new original arriving behind a pending replay remains queued and plays afterwards',async()=>{const h=setup(2);try{h.viewer.start('highlights');await tick();h.video.dispatchEvent(new Event('pause'));h.viewer.replay({id:'r',clipId:'c0',issuedAtMs:1000,expiresAtMs:5000});h.cards.push({clipId:'new',totalBytes:10,expiresAtMs:1000000});h.viewer.observe();await tick();assert.deepEqual(h.calls,['c1']);h.viewer.resume();h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();await tick();assert.deepEqual(h.calls,['c1','c0']);h.video.dispatchEvent(new Event('ended'));await tick();await tick();assert.deepEqual(h.calls,['c1','c0','new'])}finally{h.close()}});
test('replay accepts protocol clock skew and rejects excess skew or lifetime',async()=>{const h=setup(2);try{h.viewer.start('highlights');await tick();h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();h.viewer.replay({id:'bad-future',clipId:'c0',issuedAtMs:61001,expiresAtMs:62000});h.viewer.replay({id:'bad-life',clipId:'c0',issuedAtMs:1000,expiresAtMs:301001});await tick();assert.deepEqual(h.calls,['c1']);h.viewer.replay({id:'valid',clipId:'c0',issuedAtMs:61000,expiresAtMs:62000});await tick();assert.deepEqual(h.calls,['c1','c0']);assert.equal(h.viewer.selection.replayId,'valid')}finally{h.close()}});
test('reconnect during replay retains a newly arrived original for after replay',async()=>{const h=setup(2);try{h.viewer.start('highlights');await tick();h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();h.viewer.replay({id:'r',clipId:'c0',issuedAtMs:1000,expiresAtMs:5000});await tick();assert.equal(h.viewer.selection.replayId,'r');h.cards.push({clipId:'new',totalBytes:10,expiresAtMs:1000000});h.viewer.observe();await tick();h.viewer.suspend();h.viewer.reattach();await tick();await tick();assert.equal(h.viewer.selection.replayId,'r');h.video.dispatchEvent(new Event('ended'));await tick();await tick();assert.deepEqual(h.calls,['c1','c0','c0','new'])}finally{h.close()}});
test('manual replay in pictures mode retains presentation after cue expiry without enabling automatic viewing',async()=>{const h=setup(1),t=fakeTimers(h);try{const d=deferred();h.download=id=>{h.calls.push(id);return d.promise};h.viewer.start('pictures');h.viewer.request('c0','play',{id:'r',clipId:'c0',issuedAtMs:1000,expiresAtMs:2000});await tick();assert.equal(h.viewer.mode,'pictures');assert.deepEqual(h.viewer.selection,{clipId:'c0',replayId:'r',replayIssuedAtMs:1000});t.advance(1001);d.resolve([Uint8Array.of(1)]);await tick();assert.equal(h.created.length,1);assert.equal(h.viewer.selection.replayId,'r');assert.deepEqual(h.calls,['c0'])}finally{h.close();t.restore()}});
test('ordinary manual selection clears replay presentation',async()=>{const h=setup(2);try{h.viewer.start('pictures');h.viewer.request('c0','play',{id:'r',clipId:'c0',issuedAtMs:1000,expiresAtMs:5000});await tick();assert.equal(h.viewer.selection.replayId,'r');h.viewer.request('c1','play');await tick();assert.deepEqual(h.viewer.selection,{clipId:'c1'})}finally{h.close()}});
test('manual replay retrieval does not consume automatic download allowance',async()=>{const h=setup(3);try{h.cards.forEach(c=>c.totalBytes=3*1024*1024);h.viewer.start('pictures');h.viewer.request('c0','get',{id:'r',clipId:'c0',issuedAtMs:1000,expiresAtMs:5000});await tick();h.viewer.start('highlights');await tick();h.video.ended=true;h.video.dispatchEvent(new Event('ended'));h.cards.push({clipId:'next',totalBytes:3*1024*1024,expiresAtMs:1000000});h.viewer.observe();await tick();assert.deepEqual(h.calls,['c0','c2','next'])}finally{h.close()}});

test('ordinary original Play adopting a replay transfer clears its replay label',async()=>{const h=setup(2);try{const d=deferred();h.viewer.start('highlights');await tick();h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();h.download=()=>d.promise;h.viewer.replay({id:'r',clipId:'c0',issuedAtMs:1000,expiresAtMs:5000});await tick();assert.equal(h.viewer.selection.replayId,'r');h.viewer.request('c0','play');assert.deepEqual(h.viewer.selection,{clipId:'c0'});d.resolve([Uint8Array.of(1)]);await tick();assert.deepEqual(h.viewer.selection,{clipId:'c0'})}finally{h.close()}});

test('user pause is distinct from an autoplay rejection',async()=>{
 const h=setup(1);try{h.video.play=()=>Promise.reject(Error('blocked'));h.viewer.start('highlights');await tick();await tick();
 assert.equal(h.viewer.canResume,true);assert.equal(h.viewer.userPaused,false);h.video.paused=true;h.video.dispatchEvent(new Event('pause'));
 assert.equal(h.viewer.userPaused,true);h.viewer.suspend();h.viewer.reattach();await tick();assert.equal(h.viewer.userPaused,true);
 }finally{h.close()}
});
test('metadata expiry clears an owned player even before the wall timer runs',async()=>{
 const h=setup(1);try{h.viewer.start('highlights');await tick();assert.equal(h.created.length,1);
 h.clock=1000001;h.viewer.observe();assert.equal(h.viewer.selection,undefined);assert.deepEqual(h.revoked,['blob:0']);
 }finally{h.close()}
});

test('newest-first history sync never auto plays an older late-arriving card',async()=>{
 const h=setup(1);try{h.cards[0].issuedAtMs=500;h.viewer.start('highlights');await tick();
 h.cards.push({clipId:'older',issuedAtMs:100,totalBytes:10,expiresAtMs:1000000});h.viewer.observe();await tick();
 h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();await tick();assert.deepEqual(h.calls,['c0']);
 h.viewer.request('older','play');await tick();await tick();assert.deepEqual(h.calls,['c0','older']);
 }finally{h.close()}
});

test('adaptive denial retains the pending clip and retries when budget expires',async()=>{let allow=false;const events=[],policy={decide:x=>{events.push(x);return allow?{allowed:true,reservationId:1}:{allowed:false,reason:'delivery-budget',retryAtMs:2000}},begin:()=>true,settle:(...x)=>events.push(x),cancel:()=>{}};const h=setup(1,policy),t=fakeTimers(h);try{h.viewer.start('highlights');await tick();assert.equal(h.calls.length,0);assert.deepEqual(h.viewer.automaticWait,{clipId:'c0',reason:'delivery-budget',retryAtMs:2000});assert.equal(events[0].bytes,1124);allow=true;t.advance(1000);await tick();assert.deepEqual(h.calls,['c0']);assert.equal(h.viewer.automaticWait,undefined);assert.equal(h.viewer.ownership.origin,'auto')}finally{h.close();t.restore()}});
test('adaptive probe times out and settles begun charge, even when manually adopted',async()=>{const calls=[],policy={decide:()=>({allowed:true,reservationId:9,probeTimeoutMs:20000}),begin:(...x)=>{calls.push(['begin',...x]);return true},settle:(...x)=>calls.push(['settle',...x]),cancel:(...x)=>calls.push(['cancel',...x])};const h=setup(1,policy),t=fakeTimers(h);try{let signal;const d=deferred();h.download=(_id,s)=>{signal=s;return d.promise};h.viewer.start('highlights');await tick();assert.equal(h.viewer.ownership.phase,'fetching');h.viewer.request('c0','play');assert.equal(h.viewer.hasManualIntent,true);t.advance(21000);assert.equal(signal.aborted,false);d.resolve([Uint8Array.of(1)]);await tick();assert.equal(h.viewer.ownership.origin,'manual');assert.equal(calls.filter(x=>x[0]==='settle').length,1);assert(!calls.some(x=>x[0]==='cancel'));assert.deepEqual(calls.find(x=>x[0]==='settle').slice(3),[1124,false])}finally{h.close();t.restore()}});
test('probe deadline aborts stalled fetch, and pause persists across recovery',async()=>{const policy={decide:()=>({allowed:true,reservationId:1,probeTimeoutMs:20000}),begin:()=>true,settle:()=>true,cancel:()=>true};const h=setup(1,policy),t=fakeTimers(h);try{let signal;const d=deferred();h.download=(_id,s)=>{signal=s;return d.promise};h.viewer.start('highlights');await tick();t.advance(20000);assert(signal.aborted);d.resolve([Uint8Array.of(1)]);await tick();assert.equal(h.created.length,0)}finally{h.close();t.restore()}});
test('local automatic path is guarded and a vanished copy retries through admission',async()=>{const decisions=[],policy={decide:x=>{decisions.push(x);return x.local?{allowed:true}:{allowed:true,reservationId:1}},begin:()=>true,settle:()=>true,cancel:()=>true};const h=setup(1,policy),t=fakeTimers(h);try{h.local=true;let localOnly;h.download=(_id,_signal,_progress,local)=>{localOnly=local;h.local=false;h.download=async()=>[Uint8Array.of(1)];throw Error('Local clip copy unavailable')};h.viewer.start('highlights');await tick();assert.equal(localOnly,true);assert.equal(h.viewer.automaticWait.reason,'local-copy-unavailable');t.advance(1000);await tick();assert.equal(decisions.length,2);assert.equal(decisions[1].local,false);assert.equal(h.created.length,1)}finally{h.close();t.restore()}});

test('policy probe timeout exposes retry only after abort-resistant fetch settles',async()=>{const charges=[],policy={decide:()=>({allowed:true,reservationId:1,probeTimeoutMs:20000}),begin:()=>true,settle:(...x)=>charges.push(x),cancel:()=>true};const h=setup(1,policy),t=fakeTimers(h);try{const d=deferred();h.download=()=>d.promise;h.viewer.start('highlights');await tick();t.advance(20000);assert(h.viewer.busy);assert.equal(h.viewer.automaticWait,undefined);d.reject(Error('aborted'));await tick();assert(!h.viewer.busy);assert.equal(h.viewer.automaticWait.reason,'probe-timeout');assert.equal(charges.length,1);h.viewer.stop();t.advance(10000);await tick();assert.equal(h.viewer.automaticWait,undefined)}finally{h.close();t.restore()}});
test('policy failed and oversized videos remain pending for fallback without burst retries',async()=>{let decisions=0;const policy={decide:()=>{decisions++;return {allowed:true,reservationId:1}},begin:()=>true,settle:()=>true,cancel:()=>true};const h=setup(1,policy),t=fakeTimers(h);try{h.download=async()=>{throw Error('failed')};h.viewer.start('highlights');await tick();assert.equal(h.viewer.automaticWait.reason,'peer-transfer-failed');await tick();assert.equal(decisions,1);h.viewer.stop();h.cards[0].totalBytes=3*1024*1024;h.viewer.start('highlights');await tick();assert.equal(h.viewer.automaticWait.reason,'video-size-limit');assert.equal(decisions,1)}finally{h.close();t.restore()}});

test('30-second parent permits steady verified delivery beyond twenty seconds',async()=>{
 const built=await build({entryPoints:['src/adaptive-delivery.ts'],bundle:true,format:'esm',write:false});const {AdaptiveDeliveryPolicy}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
 const policy=new AdaptiveDeliveryPolicy(),h=setup(1,policy),t=fakeTimers(h);try{h.cards[0].totalBytes=2*1024*1024;h.cards[0].durationMs=30000;const d=deferred();let progress,signal;h.download=(_id,s,p)=>{signal=s;progress=p;return d.promise};h.viewer.start('highlights');await tick();for(let i=1;i<=4;i++){t.advance(5000);if(i<4)progress({clipId:'c0',verifiedBytes:i*400*1024,totalBytes:h.cards[0].totalBytes,source:'peer',remoteVerifiedBytes:i*400*1024})}assert.equal(signal.aborted,false);assert.equal(policy.snapshot(h.clock).estimatedBytesPerSecond,0);progress({clipId:'c0',verifiedBytes:1600*1024,totalBytes:h.cards[0].totalBytes,source:'peer',remoteVerifiedBytes:1600*1024});t.advance(6000);d.resolve([new Uint8Array(h.cards[0].totalBytes)]);await tick();assert.equal(h.created.length,1)}finally{h.close();t.restore()}
});

test('video probe requires substantial recent peer progress before extending',async()=>{
 for(const mode of ['tiny','stale','local','duplicate','foreign']){const policy={decide:()=>({allowed:true,reservationId:1,probeTimeoutMs:20000}),begin:()=>true,settle:()=>true,cancel:()=>true},h=setup(1,policy),t=fakeTimers(h);try{h.cards[0].totalBytes=2*1024*1024;const d=deferred();let progress,signal;h.download=(_id,s,p)=>{signal=s;progress=p;return d.promise};h.viewer.start('highlights');await tick();t.advance(mode==='stale'?10000:19000);const p={clipId:mode==='foreign'?'other':'c0',verifiedBytes:mode==='tiny'?1000:600000,totalBytes:h.cards[0].totalBytes,source:mode==='local'?'local':'peer',remoteVerifiedBytes:mode==='tiny'?1000:600000};if(mode==='duplicate'){progress({...p,verifiedBytes:1000,remoteVerifiedBytes:1000});progress({...p,verifiedBytes:1000,remoteVerifiedBytes:1000})}else progress(p);t.advance(mode==='stale'?10000:1000);assert(signal.aborted,mode);d.reject(Error('aborted'));await tick();assert.equal(h.created.length,0)}finally{h.close();t.restore()}}
});
test('extended video probe is bounded to sixty seconds despite continuing progress',async()=>{const policy={decide:()=>({allowed:true,reservationId:1,probeTimeoutMs:20000}),begin:()=>true,settle:()=>true,cancel:()=>true},h=setup(1,policy),t=fakeTimers(h);try{h.cards[0].totalBytes=2*1024*1024;const d=deferred();let progress,signal;h.download=(_id,s,p)=>{signal=s;progress=p;return d.promise};h.viewer.start('highlights');await tick();t.advance(15000);progress({clipId:'c0',verifiedBytes:600000,totalBytes:h.cards[0].totalBytes,source:'peer',remoteVerifiedBytes:600000});t.advance(5000);assert(!signal.aborted);t.advance(30000);progress({clipId:'c0',verifiedBytes:700000,totalBytes:h.cards[0].totalBytes,source:'peer',remoteVerifiedBytes:700000});t.advance(10000);assert(signal.aborted);d.resolve([Uint8Array.of(1)]);await tick();assert.equal(h.created.length,0)}finally{h.close();t.restore()}});
test('stopping an extended probe aborts and ignores late verified progress',async()=>{const policy={decide:()=>({allowed:true,reservationId:1,probeTimeoutMs:20000}),begin:()=>true,settle:()=>true,cancel:()=>true},h=setup(1,policy),t=fakeTimers(h);try{h.cards[0].totalBytes=2*1024*1024;const d=deferred();let progress,signal;h.download=(_id,s,p)=>{signal=s;progress=p;return d.promise};h.viewer.start('highlights');await tick();t.advance(15000);progress({clipId:'c0',verifiedBytes:600000,totalBytes:h.cards[0].totalBytes,source:'peer',remoteVerifiedBytes:600000});t.advance(5000);h.viewer.stop();assert(signal.aborted);const count=h.transfers.length;progress({clipId:'c0',verifiedBytes:1000000,totalBytes:h.cards[0].totalBytes,source:'peer',remoteVerifiedBytes:1000000});assert.equal(h.transfers.length,count);d.resolve([Uint8Array.of(1)]);await tick();assert.equal(h.created.length,0)}finally{h.close();t.restore()}});
test('delayed probe timer cannot use stale progress to accept a late completion',async()=>{const policy={decide:()=>({allowed:true,reservationId:1,probeTimeoutMs:20000}),begin:()=>true,settle:()=>true,cancel:()=>true},h=setup(1,policy),t=fakeTimers(h);try{h.cards[0].totalBytes=2*1024*1024;const d=deferred();let progress,signal;h.download=(_id,s,p)=>{signal=s;progress=p;return d.promise};h.viewer.start('highlights');await tick();t.advance(10000);progress({clipId:'c0',verifiedBytes:600000,totalBytes:h.cards[0].totalBytes,source:'peer',remoteVerifiedBytes:600000});h.clock=27000;d.resolve([Uint8Array.of(1)]);await tick();assert(signal.aborted);assert.equal(h.created.length,0)}finally{h.close();t.restore()}});
test('extended probe rejects a late completion after absolute deadline even with delayed timers',async()=>{const policy={decide:()=>({allowed:true,reservationId:1,probeTimeoutMs:20000}),begin:()=>true,settle:()=>true,cancel:()=>true},h=setup(1,policy),t=fakeTimers(h);try{h.cards[0].totalBytes=2*1024*1024;const d=deferred();let progress,signal;h.download=(_id,s,p)=>{signal=s;progress=p;return d.promise};h.viewer.start('highlights');await tick();t.advance(15000);progress({clipId:'c0',verifiedBytes:600000,totalBytes:h.cards[0].totalBytes,source:'peer',remoteVerifiedBytes:600000});t.advance(5000);t.advance(30000);progress({clipId:'c0',verifiedBytes:700000,totalBytes:h.cards[0].totalBytes,source:'peer',remoteVerifiedBytes:700000});h.clock=62000;d.resolve([Uint8Array.of(1)]);await tick();assert(signal.aborted);assert.equal(h.created.length,0)}finally{h.close();t.restore()}});
test('cached or malformed progress cannot manufacture a peer probe extension',async()=>{for(const mode of ['missing','mixed','malformed','duplicate']){const policy={decide:()=>({allowed:true,reservationId:1,probeTimeoutMs:20000}),begin:()=>true,settle:()=>true,cancel:()=>true},h=setup(1,policy),t=fakeTimers(h);try{h.cards[0].totalBytes=2*1024*1024;const d=deferred();let progress,signal;h.download=(_id,s,p)=>{signal=s;progress=p;return d.promise};h.viewer.start('highlights');await tick();t.advance(19000);const p={clipId:'c0',verifiedBytes:700000,totalBytes:h.cards[0].totalBytes,source:'peer'};if(mode==='mixed')p.remoteVerifiedBytes=1000;if(mode==='malformed')p.remoteVerifiedBytes=900000;if(mode==='duplicate'){p.remoteVerifiedBytes=1000;progress({...p,verifiedBytes:600000});p.remoteVerifiedBytes=1000}progress(p);t.advance(1000);assert(signal.aborted,mode);d.reject(Error('abort'));await tick()}finally{h.close();t.restore()}}});


test('verified automatic clip settles at retrieval and waits without busy or a second transfer',async()=>{
 let allow=false;const settled=[];const policy={decide:()=>({allowed:true,reservationId:1}),begin:()=>true,settle:(...args)=>settled.push(args),cancel:()=>{}};
 const h=setup(1,policy,{beforeAutomaticPlay:()=>allow});try{
  const d=deferred();h.download=id=>{h.calls.push(id);return d.promise};h.viewer.start('highlights');await tick();h.clock=4000;d.resolve([Uint8Array.of(1)]);await tick();
  assert.equal(h.viewer.readyAutomatic,true);assert.equal(h.viewer.busy,false);assert.equal(settled.length,1);assert.equal(settled[0][1],4000);assert.equal(h.created.length,0);
  h.cards.push({clipId:'later',issuedAtMs:2,totalBytes:1024,expiresAtMs:1000000,manifest:{lengthBytes:100}});h.viewer.observe();await tick();assert.deepEqual(h.calls,['c0']);
  h.clock=24000;allow=true;h.viewer.wakeAutomatic();await tick();assert.equal(h.created.length,1);assert.equal(settled.length,1);assert.equal(h.viewer.selection.clipId,'c0');
 }finally{h.close()}
});
test('manual action, audio hold, stop and expiry fence ready automatic bytes',async()=>{
 for(const action of ['manual','audio','stop','expiry','correction']){
  let allow=false;const h=setup(2,undefined,{beforeAutomaticPlay:()=>allow});try{
   h.viewer.start('highlights');await tick();assert(h.viewer.readyAutomatic);
   if(action==='manual')h.viewer.request('c0','play');else if(action==='audio')h.viewer.setHeld(true);else if(action==='stop')h.viewer.stop();else if(action==='expiry')h.clock=1000001;else h.cards[1]={...h.cards[1],totalBytes:9};
   allow=true;h.viewer.wakeAutomatic();await tick();assert.equal(h.viewer.readyAutomatic,false,action);
   if(action!=='manual')assert.equal(h.created.length,0,action);else assert.equal(h.viewer.selection.clipId,'c0');
  }finally{h.close()}
 }
});
test('natural automatic end signals once and replay bypasses the ready gate',async()=>{
 let allow=true,ends=0;const h=setup(2,undefined,{beforeAutomaticPlay:()=>allow,onAutomaticEnd:()=>ends++});try{
  h.viewer.start('highlights');await tick();h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();assert.equal(ends,1);
  allow=false;h.viewer.replay({id:'replay',clipId:'c0',issuedAtMs:1000,expiresAtMs:3000});await tick();assert.equal(h.viewer.selection.clipId,'c0');assert.equal(h.viewer.readyAutomatic,false);
  h.video.dispatchEvent(new Event('ended'));await tick();assert.equal(ends,1);
 }finally{h.close()}
});
test('reconnect during a ready interlude rediscovers the interrupted clip',async()=>{
 let allow=false;const h=setup(1,undefined,{beforeAutomaticPlay:()=>allow});try{
  h.viewer.start('highlights');await tick();assert(h.viewer.readyAutomatic);h.viewer.suspend();h.viewer.reattach();await tick();
  assert.deepEqual(h.calls,['c0','c0']);assert(h.viewer.readyAutomatic);allow=true;h.viewer.wakeAutomatic();await tick();assert.equal(h.viewer.selection.clipId,'c0');
 }finally{h.close()}
});

test('accepted replay cancels an active director without a stale timed move; invalid and duplicate cues do not',async()=>{
 let director,moves=0,accepted=0,starts=0;const h=setup(2,undefined,{onAutomaticEnd:()=>director.start(),onReplayAccepted:()=>{accepted++;director.cancel()},onPlaybackStart:()=>{starts++;director.cancel()}}),t=fakeTimers(h);
 try{
  director=createStreamDirector({candidates:()=>[{key:'one',kind:'image',words:0,readable:true},{key:'two',kind:'chat',words:4,readable:true}],valid:()=>true,present:()=>{moves++;return true},released(){},now:()=>h.clock});
  h.viewer.start('highlights');await tick();h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();assert.equal(moves,1);assert(director.waiting);
  h.viewer.replay({id:'bad',clipId:'c0',issuedAtMs:1000,expiresAtMs:999});assert.equal(accepted,0);assert(director.waiting);
  h.video.ended=false;const cue={id:'r',clipId:'c0',issuedAtMs:1000,expiresAtMs:50000};h.viewer.replay(cue);assert.equal(accepted,1);assert(!director.waiting);await tick();assert.equal(h.viewer.selection.replayId,'r');
  h.viewer.replay(cue);assert.equal(accepted,1);assert.equal(starts,2);t.advance(32000);assert.equal(moves,1);assert.equal(h.viewer.selection.replayId,'r');
 }finally{h.close();t.restore()}
});
test('replay queued before natural video end suppresses the interlude and plays in full',async()=>{
 let director,moves=0,ends=0;const h=setup(2,undefined,{onAutomaticEnd:()=>{ends++;director.start()},onReplayAccepted:()=>director.cancel(),onPlaybackStart:()=>director.cancel()}),t=fakeTimers(h);
 try{
  director=createStreamDirector({candidates:()=>[{key:'one',kind:'image',words:0,readable:true}],valid:()=>true,present:()=>{moves++;return true},released(){},now:()=>h.clock});
  h.viewer.start('highlights');await tick();h.viewer.replay({id:'r',clipId:'c0',issuedAtMs:1000,expiresAtMs:50000});await tick();assert.equal(h.viewer.selection.clipId,'c1');
  h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();assert.equal(ends,0);assert.equal(moves,0);assert.equal(h.viewer.selection.replayId,'r');t.advance(32000);assert.equal(moves,0);assert.equal(h.viewer.selection.replayId,'r');
 }finally{h.close();t.restore()}
});

test('same-clip replay promotes busy pending automatic work once and copies its cue',async()=>{
 let accepted=0;const h=setup(1,undefined,{onReplayAccepted:()=>accepted++});try{h.busy=true;h.viewer.start('highlights');await tick();const cue={id:'pending-replay',clipId:'c0',issuedAtMs:1000,expiresAtMs:5000};h.viewer.replay(cue);h.viewer.replay({...cue});assert.equal(accepted,1);cue.id='changed';h.busy=false;h.viewer.wakeAutomatic();await tick();assert.deepEqual(h.calls,['c0']);assert.equal(h.viewer.selection.replayId,'pending-replay')}finally{h.close()}
});
test('same-clip replay adopts active automatic transfer without abort or duplicate accounting',async()=>{
 let accepted=0;const settled=[];const policy={decide:()=>({allowed:true,reservationId:7}),begin:()=>true,settle:(...args)=>settled.push(args),cancel:()=>{}};const h=setup(1,policy,{onReplayAccepted:()=>accepted++,beforeAutomaticPlay:()=>false});try{const d=deferred();let signal;h.download=(id,s)=>{h.calls.push(id);signal=s;return d.promise};h.viewer.start('highlights');await tick();const cue={id:'active-replay',clipId:'c0',issuedAtMs:1000,expiresAtMs:5000};h.viewer.replay(cue);h.viewer.replay(cue);cue.id='changed';assert.equal(accepted,1);assert.equal(signal.aborted,false);d.resolve([Uint8Array.of(1)]);await tick();assert.deepEqual(h.calls,['c0']);assert.equal(settled.length,1);assert.equal(h.viewer.selection.replayId,'active-replay');assert.equal(h.viewer.readyAutomatic,false)}finally{h.close()}
});
test('same-clip replay promotes verified ready bytes without another transfer',async()=>{
 let accepted=0;const h=setup(1,undefined,{onReplayAccepted:()=>accepted++,beforeAutomaticPlay:()=>false}),t=fakeTimers(h);try{h.viewer.start('highlights');await tick();assert(h.viewer.readyAutomatic);h.viewer.replay({id:'ready-replay',clipId:'c0',issuedAtMs:1000,expiresAtMs:5000});assert.equal(accepted,1);await tick();assert.deepEqual(h.calls,['c0']);assert.equal(h.viewer.selection.replayId,'ready-replay');assert(!h.viewer.readyAutomatic)}finally{h.close();t.restore()}
});
test('same-clip replay leaves current or manual transfer alone',async()=>{
 let accepted=0;const h=setup(1,undefined,{onReplayAccepted:()=>accepted++});try{h.viewer.start('highlights');await tick();h.viewer.replay({id:'current',clipId:'c0',issuedAtMs:1000,expiresAtMs:5000});assert.equal(accepted,0);h.viewer.start('highlights');const d=deferred();h.download=()=>d.promise;h.viewer.request('c0','get');await tick();h.viewer.replay({id:'manual',clipId:'c0',issuedAtMs:1000,expiresAtMs:5000});assert.equal(accepted,0);d.resolve([Uint8Array.of(1)]);await tick();assert.equal(h.created.length,1)}finally{h.close()}
});

test('manual Play or Get adopts promoted replay past its old cue expiry',async()=>{
 for(const action of ['play','get']){let accepted=0;const settled=[];const policy={decide:()=>({allowed:true,reservationId:9}),begin:()=>true,settle:(...args)=>settled.push(args),cancel:()=>{}};const h=setup(1,policy,{onReplayAccepted:()=>accepted++}),t=fakeTimers(h);try{const d=deferred();let signal;h.download=(id,s)=>{h.calls.push(id);signal=s;return d.promise};h.viewer.start('highlights');await tick();h.viewer.replay({id:'short-replay',clipId:'c0',issuedAtMs:1000,expiresAtMs:2000});assert.equal(accepted,1);h.viewer.request('c0',action);t.advance(1001);assert.equal(signal.aborted,false,action);d.resolve([Uint8Array.of(1)]);await tick();assert.deepEqual(h.calls,['c0']);assert.equal(settled.length,1);assert.equal(h.created.length,action==='play'?1:0,action);if(action==='play')assert.deepEqual(h.viewer.selection,{clipId:'c0'});else assert(h.statuses.at(-1).includes('Clip ready'))}finally{h.close();t.restore()}}
});

test('programme video hands off only after canplay; manual get never selects sound',async()=>{
 const events=[],ready=deferred();const h=setup(1,undefined,{programmeSelect:(...x)=>events.push(['selected',...x]),programmeReady:(id,origin,proof)=>{events.push(['ready',id,origin,proof]);ready.resolve()},programmeEnd:(...x)=>events.push(['end',...x]),programmeResume:()=>events.push(['resume'])});
 // The synthetic bytes cannot prove an audio track; canplay is an explicit fake.
 h.cards[0].durationMs=1000;
 try{h.viewer.request('c0','get');await tick();assert.deepEqual(events,[]);h.viewer.request('c0','play');await tick();assert.deepEqual(events,[['selected','c0','play']]);h.video.readyState=3;h.video.currentSrc=h.video.src;h.video.duration=1;h.video.dispatchEvent(new Event('canplay'));let timer;try{await Promise.race([ready.promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Video readiness timed out')),2000)})])}finally{clearTimeout(timer)}assert.deepEqual(events.at(-1),['ready','c0','manual',{durationSeconds:1,audioTrack:'unknown'}]);h.viewer.resume();assert.deepEqual(events.at(-1),['resume']);h.video.ended=true;h.video.dispatchEvent(new Event('ended'));assert.deepEqual(events.at(-1),['end','c0','ended']);}finally{h.close()}
});

test('critical live audio aborts automatic retrieval but preserves manual choice and allows manual fetch',async()=>{
 const h=setup(2);try{const waiting=deferred();let autoSignal;h.download=(id,signal)=>{h.calls.push(id);if(id==='c1'){autoSignal=signal;return waiting.promise}return Promise.resolve([Uint8Array.of(1)])};
 h.viewer.start('highlights');await tick();assert.equal(autoSignal.aborted,false);h.viewer.setAutomaticHeld(true);assert.equal(autoSignal.aborted,true);
 h.viewer.request('c0','play');waiting.resolve([Uint8Array.of(1)]);await tick();await tick();assert.deepEqual(h.calls,['c1','c0']);assert.equal(h.viewer.selection.clipId,'c0');
 h.viewer.setAutomaticHeld(false);assert.equal(h.viewer.selection.clipId,'c0');
 }finally{h.close()}
});

test('critical audio permits verified local automatic video and does not cancel local retrieval',async()=>{
 const policy={decide:({local})=>({allowed:local,reason:local?'local-cache':'live-audio-critical'}),cancel(){},begin(){return true},settle(){}};
 const h=setup(1,policy);try{h.local=true;const wait=deferred();let signal,localOnly;h.download=(_id,s,_progress,local)=>{signal=s;localOnly=local;return wait.promise};
 h.viewer.setAutomaticHeld(true);h.viewer.start('highlights');await tick();assert(signal);assert.equal(localOnly,true);assert.equal(signal.aborted,false);
 h.viewer.setAutomaticHeld(false);h.viewer.setAutomaticHeld(true);assert.equal(signal.aborted,false);wait.resolve([Uint8Array.of(1)]);await tick();assert.equal(h.created.length,1);
 }finally{h.close()}
});

test('critical audio hold remains quiet under reactive rendering and preserves retry, cached and manual playback',async()=>{
 const oldURL=globalThis.URL;let made=0;globalThis.URL={createObjectURL:()=>`blob:reactive-${++made}`,revokeObjectURL(){}};
 class Video extends EventTarget{classList={add(){},remove(){}};ended=false;src='';play(){return Promise.resolve()}pause(){}load(){}removeAttribute(){this.src=''}}
 function reactive(local=false){let viewer,enabled=true,notifications=0,downloads=0;const card={clipId:'one',totalBytes:1024,expiresAtMs:1000000,manifest:{lengthBytes:100}};
  viewer=createClipViewer({cards:()=>[card],has:()=>local,available:()=>1,current:()=>true,busy:()=>false,video:new Video(),now:()=>1000,monotonic:()=>1000,status:()=>{},transfer:()=>{},download:async()=>{downloads++;return [Uint8Array.of(1)]},changed:()=>{notifications++;if(enabled&&notifications<100)queueMicrotask(()=>{if(enabled)viewer.observe()})}});
  return {viewer,get notifications(){return notifications},get downloads(){return downloads},close(){enabled=false;viewer.stop()}};
 }
 const remote=reactive();let local,manual;
 try{
  remote.viewer.setAutomaticHeld(true);remote.viewer.start('highlights');await tick();assert.ok(remote.notifications<20,`reactive notifications did not settle: ${remote.notifications}`);assert.equal(remote.downloads,0);assert.equal(remote.viewer.automaticWait?.reason,'live-audio-critical');
  remote.viewer.setAutomaticHeld(false);await tick();await tick();assert.equal(remote.downloads,1);
  local=reactive(true);local.viewer.setAutomaticHeld(true);local.viewer.start('highlights');await tick();await tick();assert.equal(local.downloads,1);
  manual=reactive();manual.viewer.setAutomaticHeld(true);manual.viewer.start('highlights');await tick();manual.viewer.request('one','play');await tick();await tick();assert.equal(manual.downloads,1);
 }finally{remote.close();local?.close();manual?.close();globalThis.URL=oldURL}
});

test('seek adoption keeps the mounted video and prevents automatic advancement after end',async()=>{
 let autoEnd=0;const h=setup(1,undefined,{onAutomaticEnd:()=>autoEnd++});try{h.viewer.start('highlights');await tick();const url=h.video.src;
 assert.equal(h.viewer.canTakeManualControl('c0',url),true);assert(h.viewer.takeManualControl('c0',url));assert.equal(h.video.src,url);assert(h.viewer.hasManualIntent);
 h.cards.push({clipId:'next',totalBytes:1,expiresAtMs:1000000,manifest:{lengthBytes:1}});h.viewer.observe();h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();assert.equal(autoEnd,0);assert.deepEqual(h.calls,['c0']);
 h.viewer.releaseManualHold();await tick();assert.deepEqual(h.calls,['c0','next']);
 }finally{h.close()}
});
test('old URL or changed card cannot claim manual video control',async()=>{const h=setup(1);try{h.viewer.start('highlights');await tick();const url=h.video.src;h.cards[0]={...h.cards[0],totalBytes:4};assert.equal(h.viewer.takeManualControl('c0',url),false);assert.equal(h.viewer.takeManualControl('c0','blob:stale'),false)}finally{h.close()}});

test('diagnostic viewer snapshots do not change pending hold, notify, schedule or start playback',async()=>{
 let notifications=0;const h=setup(1,undefined,{changed:()=>notifications++});try{h.viewer.setAutomaticHeld(true);h.viewer.start('highlights');await tick();const initialNotifications=notifications,before=h.viewer.debugSnapshot(),statuses=h.statuses.length,calls=h.calls.length,created=h.created.length;for(let i=0;i<100;i++)assert.deepEqual(h.viewer.debugSnapshot(),before);await tick();assert.deepEqual(h.viewer.debugSnapshot(),before);assert.equal(notifications,initialNotifications);assert.equal(h.statuses.length,statuses);assert.equal(h.calls.length,calls);assert.equal(h.created.length,created);assert.equal(before.automaticWait.reason,'live-audio-critical')}finally{h.close()}
});

test('scroll focus cancels an obsolete automatic transfer and a late result cannot start offscreen',async()=>{const h=setup(2);try{const old=deferred();let firstSignal;h.download=(id,signal)=>{h.calls.push(id);if(id==='c1'){firstSignal=signal;return old.promise}return Promise.resolve([Uint8Array.of(2)])};h.viewer.start('highlights');await tick();h.viewer.focus('c0');assert(firstSignal.aborted);old.resolve([Uint8Array.of(1)]);await tick();await tick();assert.deepEqual(h.calls,['c1','c0']);assert.equal(h.created.length,1);assert.equal(h.viewer.ownership?.clipId,'c0')}finally{h.close()}});
test('leaving focus retains an in-flight automatic transfer until a different clip is selected',async()=>{const h=setup(2);try{const old=deferred();let signal;h.download=(id,s)=>{h.calls.push(id);if(id==='c1'){signal=s;return old.promise}return Promise.resolve([Uint8Array.of(2)])};h.viewer.start('highlights');await tick();h.viewer.focus('c1');h.viewer.focus(undefined);assert.equal(signal.aborted,false);h.viewer.focus('c1');assert.equal(signal.aborted,false);assert.deepEqual(h.calls,['c1']);h.viewer.focus('c0');assert.equal(signal.aborted,true);old.resolve([Uint8Array.of(1)]);await tick();await tick();assert.deepEqual(h.calls,['c1','c0']);assert.equal(h.viewer.ownership?.clipId,'c0')}finally{h.close()}});
test('unfinished video keeps its source on departure; completed video replays only after exit and return',async()=>{const ended=[];const h=setup(1,undefined,{programmeEnd:(id,why)=>ended.push([id,why])});try{h.viewer.start('highlights');await tick();assert.equal(h.viewer.ownership?.clipId,'c0');h.viewer.focus('c0');const source=h.video.src;h.video.currentTime=7;h.viewer.focus(undefined);assert.deepEqual(ended,[]);assert.equal(h.viewer.ownership?.clipId,'c0');assert.equal(h.video.src,source);assert.equal(h.video.currentTime,7);h.viewer.focus('c0');await tick();assert.equal(h.calls.length,1);assert.equal(h.created.length,1);h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();h.viewer.observe();await tick();assert.equal(h.calls.length,1);h.viewer.focus('c0');await tick();assert.equal(h.calls.length,1);h.viewer.focus(undefined);h.video.ended=false;h.viewer.focus('c0');await tick();assert.equal(h.calls.length,2)}finally{h.close()}});
test('scroll focus cannot steal an explicit manual clip or explicit pause',async()=>{const h=setup(2);try{h.viewer.start('highlights');await tick();h.viewer.request('c0','play');await tick();h.viewer.focus('c1');assert.equal(h.viewer.ownership?.clipId,'c0');h.video.paused=true;h.video.dispatchEvent(new Event('pause'));h.viewer.focus(undefined);assert.equal(h.viewer.userPaused,true);assert.equal(h.viewer.ownership?.clipId,'c0')}finally{h.close()}});
test('focused remote video waits under the live-audio bandwidth hold while a local clip can play',async()=>{const h=setup(2);try{h.busy=true;h.viewer.start('highlights');h.viewer.setAutomaticHeld(true);h.viewer.focus('c0');h.busy=false;h.viewer.observe();await tick();assert.deepEqual(h.calls,[]);assert.equal(h.viewer.automaticWait?.reason,'live-audio-critical');h.local=true;h.viewer.setAutomaticHeld(false);h.viewer.observe();await tick();assert.deepEqual(h.calls,['c0'])}finally{h.close()}});
test('same focused selection can be restored after a connection interruption without bypassing pause',async()=>{const h=setup(1);try{h.viewer.start('highlights');await tick();h.viewer.focus('c0');h.viewer.suspend();h.viewer.reattach();h.viewer.focus('c0');await tick();assert.equal(h.calls.length,2);h.video.paused=true;h.video.dispatchEvent(new Event('pause'));h.viewer.suspend();h.viewer.reattach();h.viewer.focus('c0');await tick();assert.equal(h.calls.length,2);assert.equal(h.viewer.userPaused,true)}finally{h.close()}});
test('focused replay retains unfinished media and replays after a completed departure and return',async()=>{const h=setup(2);try{h.viewer.start('highlights');await tick();const replay={id:'r',clipId:'c0',issuedAtMs:1000,expiresAtMs:200000};h.viewer.focus('c0',replay);await tick();assert.equal(h.viewer.selection?.replayId,'r');assert.equal(h.viewer.ownership?.origin,'auto');const source=h.video.src;h.viewer.focus(undefined);h.viewer.focus('c0',replay);await tick();assert.equal(h.video.src,source);assert.equal(h.calls.filter(id=>id==='c0').length,1);h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();h.viewer.focus('c0',replay);await tick();assert.equal(h.calls.filter(id=>id==='c0').length,1);h.viewer.focus(undefined);h.video.ended=false;h.viewer.focus('c0',replay);await tick();assert.equal(h.calls.filter(id=>id==='c0').length,2)}finally{h.close()}});
test('automatic download waits for the reading-control guard before mounting',async()=>{let allow=false;const h=setup(1,undefined,{beforeAutomaticPlay:()=>allow});try{h.viewer.start('highlights');await tick();assert.equal(h.created.length,0);assert.equal(h.viewer.readyAutomatic,true);allow=true;h.viewer.wakeAutomatic();await tick();assert.equal(h.created.length,1)}finally{h.close()}});
test('explicit skip remains consumed after scroll focus leaves and returns',async()=>{const h=setup(1);try{h.viewer.start('highlights');await tick();h.viewer.focus('c0');h.viewer.request('c0','skip');h.viewer.focus(undefined);h.viewer.focus('c0');await tick();assert.equal(h.calls.length,1)}finally{h.close()}});
test('a video that finished before scroll focus was activated waits for a genuine exit and re-entry',async()=>{const h=setup(1);try{h.viewer.start('highlights');await tick();h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();assert.equal(h.viewer.lastEndedFocusKey,'clip:c0');h.viewer.focus('c0');h.viewer.focus('c0');await tick();assert.equal(h.calls.length,1);h.viewer.focus(undefined);h.video.ended=false;h.viewer.focus('c0');await tick();assert.equal(h.calls.length,2)}finally{h.close()}});
test('layout or visibility changes cannot by themselves rearm a finished clip',async()=>{const h=setup(1);try{h.viewer.start('highlights');await tick();h.viewer.focus('c0');h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();h.viewer.focus(undefined,undefined,false);h.video.ended=false;h.viewer.focus('c0',undefined,false);await tick();assert.equal(h.calls.length,1);h.viewer.focus(undefined);h.viewer.focus('c0');await tick();assert.equal(h.calls.length,2)}finally{h.close()}});

test('followLatest keeps an automatic player and offers the newest card seen during focus',async()=>{const h=setup(1);try{h.cards[0].issuedAtMs=1;h.viewer.start('highlights');await tick();h.viewer.focus('c0');const original=h.video.src;h.cards.push({clipId:'new',issuedAtMs:2,totalBytes:1024,expiresAtMs:1000000,manifest:{lengthBytes:100}});h.viewer.observe();h.viewer.followLatest();await tick();assert.equal(h.viewer.focusManaged,false);assert.equal(h.video.src,original);assert.deepEqual(h.revoked,[]);assert.deepEqual(h.calls,['c0']);h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();await tick();assert.deepEqual(h.calls,['c0','new']);assert.equal(h.viewer.ownership?.clipId,'new')}finally{h.close()}});
test('followLatest preserves an explicit pause and does not force playback',async()=>{const h=setup(1);try{h.viewer.start('highlights');await tick();h.viewer.focus('c0');h.video.paused=true;h.video.dispatchEvent(new Event('pause'));const url=h.video.src;h.cards.push({clipId:'new',issuedAtMs:2,totalBytes:1024,expiresAtMs:1000000,manifest:{lengthBytes:100}});h.viewer.observe();h.viewer.followLatest();await tick();assert.equal(h.viewer.userPaused,true);assert.equal(h.video.src,url);assert.equal(h.viewer.canResume,true);assert.deepEqual(h.calls,['c0']);assert.deepEqual(h.revoked,[])}finally{h.close()}});
test('followLatest preserves a blocked player without another play attempt',async()=>{const h=setup(1);try{let plays=0;h.video.play=()=>{plays++;return Promise.reject(Error('blocked'))};h.viewer.start('highlights');await tick();h.viewer.focus('c0');await tick();const url=h.video.src;h.viewer.followLatest();await tick();assert.equal(plays,1);assert.equal(h.viewer.canResume,true);assert.equal(h.video.src,url);assert.deepEqual(h.revoked,[])}finally{h.close()}});
test('followLatest does not cancel a manually selected in-flight transfer',async()=>{const h=setup(2);try{h.viewer.start('highlights');await tick();h.viewer.focus('c1');const d=deferred();let signal;h.download=(id,s)=>{h.calls.push(id);signal=s;return d.promise};h.viewer.request('c0','play');await tick();h.cards.push({clipId:'new',issuedAtMs:2,totalBytes:1024,expiresAtMs:1000000,manifest:{lengthBytes:100}});h.viewer.observe();h.viewer.followLatest();assert.equal(signal.aborted,false);assert.equal(h.viewer.ownership?.origin,'manual');d.resolve([Uint8Array.of(1)]);await tick();assert.equal(h.viewer.ownership?.clipId,'c0');assert.equal(h.viewer.ownership?.origin,'manual')}finally{h.close()}});
test('followLatest does not replay explicitly skipped cards',async()=>{const h=setup(2);try{h.viewer.start('highlights');await tick();h.viewer.focus('c1');h.viewer.request('c0','skip');h.viewer.request('c1','skip');h.viewer.focus(undefined);h.viewer.followLatest();await tick();assert.deepEqual(h.calls,['c1']);assert.equal(h.viewer.debugSnapshot().consumedCount,2)}finally{h.close()}});

test('followLatest keeps failure history until availability really changes',async()=>{const h=setup(1);try{h.download=async id=>{h.calls.push(id);throw Error('offline')};h.viewer.start('highlights');await tick();assert.equal(h.viewer.debugSnapshot().failedCount,1);h.viewer.focus(undefined);h.viewer.followLatest();await tick();assert.deepEqual(h.calls,['c0']);assert.equal(h.viewer.debugSnapshot().failedCount,1);h.peers=2;h.viewer.observe();await tick();assert.deepEqual(h.calls,['c0','c0'])}finally{h.close()}});
test('followLatest keeps an active manual player and its URL',async()=>{const h=setup(2);try{h.viewer.start('highlights');await tick();h.viewer.focus('c1');h.viewer.request('c0','play');await tick();const url=h.video.src,revoked=h.revoked.length;h.cards.push({clipId:'new',issuedAtMs:2,totalBytes:1024,expiresAtMs:1000000,manifest:{lengthBytes:100}});h.viewer.observe();h.viewer.followLatest();await tick();assert.equal(h.viewer.ownership?.origin,'manual');assert.equal(h.viewer.ownership?.clipId,'c0');assert.equal(h.video.src,url);assert.equal(h.revoked.length,revoked)}finally{h.close()}});
test('followLatest retains consumed replay identity',async()=>{const h=setup(2);try{h.viewer.start('highlights');await tick();h.viewer.focus('c1');h.viewer.followLatest();h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();h.video.ended=false;const cue={id:'r',clipId:'c0',issuedAtMs:1000,expiresAtMs:5000};h.viewer.replay(cue);await tick();assert.equal(h.viewer.selection?.replayId,'r');h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();h.video.ended=false;h.viewer.focus(undefined);h.viewer.followLatest();await tick();const callsBefore=h.calls.length;h.viewer.replay(cue);await tick();assert.equal(h.calls.length,callsBefore)}finally{h.close()}});

test('followLatest records departure so deliberate reentry can replay a completed focused clip',async()=>{const h=setup(1);try{h.viewer.start('highlights');await tick();h.viewer.focus('c0');h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();h.viewer.followLatest();h.video.ended=false;h.viewer.focus('c0');await tick();assert.deepEqual(h.calls,['c0','c0'])}finally{h.close()}});
test('followLatest records departure so deliberate reentry can replay a completed focused replay',async()=>{const h=setup(2);try{h.viewer.start('highlights');await tick();const cue={id:'r',clipId:'c0',issuedAtMs:1000,expiresAtMs:5000};h.viewer.focus('c0',cue);await tick();h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();h.busy=true;h.viewer.followLatest();h.video.ended=false;h.viewer.focus('c0',cue);h.busy=false;h.viewer.observe();await tick();assert.equal(h.calls.filter(id=>id==='c0').length,2);assert.equal(h.viewer.selection?.replayId,'r')}finally{h.close()}});
test('followLatest does not make nondeliberate focus replay a completed clip',async()=>{const h=setup(1);try{h.viewer.start('highlights');await tick();h.viewer.focus('c0');h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();h.viewer.followLatest();h.video.ended=false;h.viewer.focus('c0',undefined,false);await tick();assert.deepEqual(h.calls,['c0'])}finally{h.close()}});
test('followLatest does not resurrect an explicitly skipped clip on reentry',async()=>{const h=setup(1);try{h.viewer.start('highlights');await tick();h.viewer.focus('c0');h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();h.viewer.request('c0','skip');h.viewer.followLatest();h.video.ended=false;h.viewer.focus('c0');await tick();assert.deepEqual(h.calls,['c0'])}finally{h.close()}});

test('passive focus adoption retains the next highlight without playing it offscreen',async()=>{
 const h=setup(1,undefined,{beforeAutomaticPlay:()=>true});try{
  h.cards[0].issuedAtMs=1;h.viewer.start('highlights');await tick();
  h.cards.push({clipId:'next',issuedAtMs:2,totalBytes:1024,expiresAtMs:1000000,manifest:{lengthBytes:100}});h.peers=0;h.viewer.observe();
  assert.equal(h.viewer.debugSnapshot().pending.clipId,'next');
  h.viewer.focus('c0',undefined,false);assert.equal(h.viewer.debugSnapshot().pending.clipId,'next');
  h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();assert.deepEqual(h.calls,['c0']);
  h.peers=1;h.viewer.observe();await tick();await tick();assert.deepEqual(h.calls,['c0','next']);assert.equal(h.viewer.debugSnapshot().ready.clipId,'next');assert.equal(h.created.length,1);
  h.viewer.observe();await tick();assert.deepEqual(h.calls,['c0','next']);
  h.video.ended=false;h.viewer.focus('next');await tick();assert.equal(h.viewer.ownership.clipId,'next');assert.equal(h.created.length,2);
 }finally{h.close()}
});

test('passive adoption after end keeps the next highlight for focus or resumed following',async()=>{
 for(const resume of ['focus','following']){
  const h=setup(1,undefined,{beforeAutomaticPlay:()=>true});try{
   h.cards[0].issuedAtMs=1;h.viewer.start('highlights');await tick();
   h.cards.push({clipId:'next',issuedAtMs:2,totalBytes:1024,expiresAtMs:1000000,manifest:{lengthBytes:100}});h.peers=0;h.viewer.observe();
   h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();
   assert.equal(h.viewer.lastEndedFocusKey,'clip:c0');assert.equal(h.viewer.debugSnapshot().pending.clipId,'next');
   h.viewer.focus('c0',undefined,false);assert.equal(h.viewer.debugSnapshot().pending.clipId,'next');
   h.peers=1;h.viewer.observe();await tick();await tick();assert.deepEqual(h.calls,['c0','next']);assert.equal(h.viewer.debugSnapshot().ready.clipId,'next');assert.equal(h.created.length,1);
   h.video.ended=false;if(resume==='focus')h.viewer.focus('next');else h.viewer.followLatest();await tick();assert.equal(h.viewer.ownership.clipId,'next');assert.equal(h.created.length,2);
  }finally{h.close()}
 }
});
test('a different passive focus still replaces the queued automatic choice',async()=>{
 const h=setup(2,undefined,{beforeAutomaticPlay:()=>true});try{h.cards[0].issuedAtMs=1;h.cards[1].issuedAtMs=2;h.viewer.start('highlights');await tick();h.cards.push({clipId:'next',issuedAtMs:3,totalBytes:1024,expiresAtMs:1000000,manifest:{lengthBytes:100}});h.peers=0;h.viewer.observe();h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();h.viewer.focus('c0',undefined,false);assert.equal(h.viewer.debugSnapshot().pending.clipId,'c0');assert.notEqual(h.viewer.debugSnapshot().pending.clipId,'next')}finally{h.close()}
});

test('automatic audio interlude retains an unavailable queued highlight through focus management',async()=>{
 const h=setup(1,undefined,{beforeAutomaticPlay:()=>true});try{
  h.cards[0].issuedAtMs=1;h.viewer.start('highlights');await tick();
  h.cards.push({clipId:'next',issuedAtMs:2,totalBytes:1024,expiresAtMs:1000000,manifest:{lengthBytes:100}});h.peers=0;h.viewer.observe();h.viewer.focus('c0',undefined,false);
  h.viewer.setHeld(true,true);assert.equal(h.viewer.debugSnapshot().pending.clipId,'next');h.peers=1;h.viewer.observe();await tick();assert.deepEqual(h.calls,['c0']);
  h.viewer.setHeld(false);await tick();await tick();assert.deepEqual(h.calls,['c0','next']);assert.equal(h.viewer.debugSnapshot().ready.clipId,'next');assert.equal(h.created.length,1);
  h.viewer.followLatest();await tick();assert.equal(h.viewer.ownership.clipId,'next');assert.deepEqual(h.calls,['c0','next']);
 }finally{h.close()}
});
test('explicit audio choice still cancels queued automatic video under focus management',async()=>{
 const h=setup(1);try{h.cards[0].issuedAtMs=1;h.viewer.start('highlights');await tick();h.cards.push({clipId:'next',issuedAtMs:2,totalBytes:1024,expiresAtMs:1000000,manifest:{lengthBytes:100}});h.peers=0;h.viewer.observe();h.viewer.focus('c0',undefined,false);h.viewer.setHeld(true);assert.equal(h.viewer.debugSnapshot().pending,null);h.peers=1;h.viewer.setHeld(false);await tick();assert.deepEqual(h.calls,['c0'])}finally{h.close()}
});

test('automatic audio interlude retains a progressing transfer ahead of the latest queued clip',async()=>{
 let resume=true;const h=setup(1,undefined,{canResume:()=>resume,beforeAutomaticPlay:()=>true});try{
  h.cards[0].issuedAtMs=1;let signal;h.download=(id,s,progress)=>{h.calls.push(id);if(h.calls.length===1){signal=s;progress({clipId:id,verifiedBytes:10,totalBytes:1024,source:'peer'});return new Promise((_,reject)=>s.addEventListener('abort',()=>reject(Error('held')),{once:true}))}return Promise.resolve([Uint8Array.of(1)])};
  h.viewer.start('highlights');await tick();h.cards.push({clipId:'next',issuedAtMs:2,totalBytes:1024,expiresAtMs:1000000,manifest:{lengthBytes:100}});h.viewer.observe();h.viewer.setHeld(true,true);assert(signal.aborted);assert.equal(h.viewer.debugSnapshot().pending.clipId,'c0');assert.equal(h.viewer.debugSnapshot().deferredAuto.clipId,'next');await tick();h.viewer.setHeld(false);await tick();await tick();assert.deepEqual(h.calls,['c0','c0']);assert.equal(h.viewer.ownership.clipId,'c0');
 }finally{resume=false;h.close()}
});

test('explicit audio supersedes an existing automatic audio hold and its queued video',async()=>{
 let discards=0;const h=setup(2,undefined,{discardResume:()=>discards++});try{
  h.cards[0].issuedAtMs=1;h.cards[1].issuedAtMs=2;h.viewer.start('highlights');await tick();h.cards.push({clipId:'next',issuedAtMs:3,totalBytes:1024,expiresAtMs:1000000,manifest:{lengthBytes:100}});h.peers=0;h.viewer.observe();h.viewer.focus('c1',undefined,false);h.viewer.setHeld(true,true);assert.equal(h.viewer.debugSnapshot().pending.clipId,'next');
  h.viewer.request('c0','skip');h.viewer.setHeld(true,false);assert.equal(h.viewer.debugSnapshot().pending,null);assert.equal(discards,2);h.peers=1;h.viewer.setHeld(false);await tick();assert.deepEqual(h.calls,['c1']);
 }finally{h.close()}
});
test('explicit audio discards staged progress after automatic hold even if old transfer drains late',async()=>{
 let staged=false,discards=0;const h=setup(2,undefined,{canResume:()=>staged,discardResume:id=>{if(!id||id==='c1'){staged=false;discards++}}});try{
  h.cards[0].issuedAtMs=1;h.cards[1].issuedAtMs=2;let signal,finish;h.download=(id,s,progress)=>{h.calls.push(id);signal=s;staged=true;progress({clipId:id,verifiedBytes:10,totalBytes:1024,source:'peer'});return new Promise((_,reject)=>finish=()=>reject(Error('late drain')))};
  h.viewer.start('highlights');await tick();h.cards.push({clipId:'next',issuedAtMs:3,totalBytes:1024,expiresAtMs:1000000,manifest:{lengthBytes:100}});h.viewer.observe();h.viewer.setHeld(true,true);assert(signal.aborted);assert(staged);h.viewer.request('c0','skip');h.viewer.setHeld(true,false);assert.equal(staged,false);assert.equal(discards,1);assert.equal(h.viewer.debugSnapshot().pending,null);assert.equal(h.viewer.debugSnapshot().deferredAuto,null);h.viewer.setHeld(false);finish();await tick();await tick();assert.deepEqual(h.calls,['c1']);assert.equal(h.created.length,0);
 }finally{h.close()}
});
test('explicit audio escalation preserves a newer manual video choice',async()=>{
 const h=setup(2);try{h.viewer.start('highlights');await tick();h.viewer.setHeld(true,true);h.viewer.request('c0','get');h.viewer.setHeld(true,false);assert.equal(h.viewer.debugSnapshot().pending.clipId,'c0');assert.equal(h.viewer.debugSnapshot().pending.action,'get');h.viewer.setHeld(false);await tick();assert.deepEqual(h.calls,['c1','c0'])}finally{h.close()}
});

test('explicit audio discards staged progress even after held transfer has drained',async()=>{
 let staged=false,discards=0;const h=setup(2,undefined,{canResume:()=>staged,discardResume:id=>{if(!id){staged=false;discards++}}});try{
  h.cards[0].issuedAtMs=1;h.cards[1].issuedAtMs=2;h.download=(id,s,progress)=>{h.calls.push(id);staged=true;progress({clipId:id,verifiedBytes:10,totalBytes:1024,source:'peer'});return new Promise((_,reject)=>s.addEventListener('abort',()=>reject(Error('drained')),{once:true}))};
  h.viewer.start('highlights');await tick();h.viewer.setHeld(true,true);await tick();assert(staged);assert.equal(h.viewer.busy,false);h.viewer.request('c0','skip');h.viewer.setHeld(true,false);assert.equal(staged,false);assert.equal(discards,1);h.viewer.setHeld(false);await tick();assert.deepEqual(h.calls,['c1']);
 }finally{h.close()}
});

test('one selected representation controls admission, progress and charging while playback retains the parent identity',async()=>{
 const decisions=[],settled=[],child={clipId:'small',totalBytes:600,expiresAtMs:1000000,manifest:{lengthBytes:80}},d=deferred();
 const policy={decide:x=>{decisions.push(x);return {allowed:true,reservationId:1}},begin:()=>true,settle:(...x)=>settled.push(x),cancel(){}};
 const h=setup(1,policy,{representation:()=>child,representationCurrent:(id,c)=>id==='c0'&&c===child});
 try{
  let progress;h.download=(id,_s,p)=>{h.calls.push(id);progress=p;return d.promise};h.viewer.start('highlights');await tick();
  assert.deepEqual(h.calls,['small']);assert.equal(decisions.length,1);assert.equal(decisions[0].bytes,680);
  progress({clipId:'small',totalBytes:600,verifiedBytes:300,remoteVerifiedBytes:300,source:'peer'});
  assert(h.transfers.at(-1).includes('whole clip verification pending'));assert.equal(h.created.length,0);
  d.resolve([new Uint8Array(600)]);await tick();assert.deepEqual(h.viewer.selection,{clipId:'c0'});assert.equal(settled[0][2],680);
 }finally{h.close()}
});
test('a late smaller copy cannot replace verified original pieces after an audio-safety interruption',async()=>{
 let alternate,progress,firstSignal;const first=deferred(),decisions=[];
 const policy={decide:x=>{decisions.push(x);return {allowed:true,reservationId:decisions.length}},begin:()=>true,settle(){},cancel(){},offerVideoContinuation:()=>undefined};
 let h;h=setup(1,policy,{canResume:()=>true,representation:()=>alternate??h.cards[0],representationCurrent:()=>true});
 try{
  h.download=(id,s,p)=>{h.calls.push(id);if(h.calls.length===1){progress=p;firstSignal=s;return first.promise}return Promise.resolve([Uint8Array.of(1)])};
  h.viewer.start('highlights');await tick();progress({clipId:'c0',totalBytes:1024,verifiedBytes:100,remoteVerifiedBytes:100,source:'peer'});
  alternate={...h.cards[0],clipId:'small',totalBytes:500};h.viewer.setAutomaticHeld(true);assert(firstSignal.aborted);
  first.reject(Error('held'));await tick();h.viewer.setAutomaticHeld(false);await tick();await tick();
  assert.deepEqual(h.calls,['c0','c0']);assert(decisions.every(x=>x.bytes===1124));assert.deepEqual(h.viewer.selection,{clipId:'c0'});
 }finally{h.close()}
});
test('manual adoption keeps the selected smaller asset and a stale binding prevents playback',async()=>{
 for(const stale of [false,true]){
  let valid=true,choices=0;const child={clipId:'small',totalBytes:500,expiresAtMs:1000000,manifest:{lengthBytes:80,sha256:'child-hash'}},d=deferred();
  const policy={decide:()=>({allowed:true,reservationId:1}),begin:()=>true,settle(){},cancel(){}};
  const h=setup(1,policy,{representation:()=>{choices++;return child},representationCurrent:()=>valid});
  try{
   h.download=id=>{h.calls.push(id);return d.promise};h.viewer.start('highlights');await tick();h.viewer.request('c0','play');
   if(stale)valid=false;d.resolve([new Uint8Array(500)]);await tick();assert.deepEqual(h.calls,['small']);assert.equal(choices,1);
   assert.equal(h.viewer.selectedVideoManifest('c0'),stale?undefined:'child-hash');
   assert.equal(h.viewer.selectedVideoManifest('another-post'),undefined);
   assert.equal(h.created.length,stale?0:1);if(!stale)assert.deepEqual(h.viewer.selection,{clipId:'c0'});
  }finally{h.close()}
 }
});

test('sharing after playback ends remembers the watched version until the room or signed post changes',async()=>{
 const child={clipId:'small',totalBytes:500,expiresAtMs:1000000,manifest:{lengthBytes:80,sha256:'played-small'}};
 const h=setup(1,undefined,{representation:()=>child,representationCurrent:()=>true});
 try{
  h.viewer.start('pictures');h.viewer.request('c0','play');await tick();
  assert.equal(h.viewer.selectedVideoManifest('c0'),'played-small');
  h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();
  assert.equal(h.viewer.selection,undefined);
  assert.equal(h.viewer.selectedVideoManifest('c0'),'played-small');
  const original=h.cards[0];h.cards[0]={...original,signature:'replacement'};
  assert.equal(h.viewer.selectedVideoManifest('c0'),undefined);
  h.cards[0]=original;h.viewer.stop();
  assert.equal(h.viewer.selectedVideoManifest('c0'),undefined);
 }finally{h.close()}
});
test('preparation grace spends nothing and an arriving smaller copy can end the wait early',async()=>{
 let child,decisions=0,notifications=0;const policy={decide:()=>{decisions++;return {allowed:true}},begin:()=>true,cancel(){},settle(){}};
 const h=setup(1,policy,{representation:()=>child??{waitMs:5000},changed:()=>notifications++}),t=fakeTimers(h);
 try{h.viewer.start('highlights');await tick();const initial=notifications;for(let i=0;i<5;i++){h.viewer.observe();await tick()}
  assert.equal(decisions,0);assert.deepEqual(h.calls,[]);assert.equal(notifications,initial);
  child={clipId:'small',totalBytes:500,expiresAtMs:1000000,manifest:{lengthBytes:80}};h.viewer.observe();await tick();assert.deepEqual(h.calls,['small']);assert.equal(decisions,1);
 }finally{h.close();t.restore()}
});

test('an available smaller copy lets a deferred moment advance when the old supplier disappears',async()=>{
 let originalAvailable=1,progress;const first=deferred(),small={clipId:'small-next',totalBytes:500,expiresAtMs:1000000,manifest:{lengthBytes:80}};
 const policy={decide:()=>({allowed:true,reservationId:1}),begin:()=>true,settle(){},cancel(){},offerVideoContinuation:()=>undefined};
 let h;h=setup(1,policy,{canResume:()=>true,available:id=>id==='c0'?originalAvailable:id==='small-next'?1:0,availableMoment:id=>id==='c1'?1:originalAvailable,representation:id=>id==='c1'?small:h.cards[0],representationCurrent:()=>true});
 try{
  h.download=(id,_s,p)=>{h.calls.push(id);if(id==='c0'){progress=p;return first.promise}return Promise.resolve([Uint8Array.of(1)])};
  h.viewer.start('highlights');await tick();progress({clipId:'c0',totalBytes:1024,verifiedBytes:100,remoteVerifiedBytes:100,source:'peer'});
  h.viewer.setAutomaticHeld(true);first.reject(Error('held'));await tick();originalAvailable=0;h.cards.push({clipId:'c1',issuedAtMs:2,totalBytes:2000,expiresAtMs:1000000,manifest:{lengthBytes:100}});
  h.viewer.observe();await tick();h.viewer.setAutomaticHeld(false);await tick();await tick();assert.deepEqual(h.calls,['c0','small-next']);assert.deepEqual(h.viewer.selection,{clipId:'c1'});
 }finally{h.close()}
});

test('a small rendition extends its one cold probe on recent verified quarter progress, with the original deadline ceiling',async()=>{
 const child={clipId:'small',totalBytes:360000,expiresAtMs:1000000,manifest:{lengthBytes:100}};
 const policy={decide:()=>({allowed:true,reservationId:1,probeTimeoutMs:20000}),begin:()=>true,settle(){},cancel(){}};
 const h=setup(1,policy,{representation:()=>child,representationCurrent:()=>true}),t=fakeTimers(h),d=deferred();
 try{
  let signal,progress;h.download=(_id,s,p)=>{signal=s;progress=p;return d.promise};h.viewer.start('highlights');await tick();
  t.advance(19000);progress({clipId:'small',verifiedBytes:100000,totalBytes:360000,remoteVerifiedBytes:100000,source:'peer'});
  t.advance(1000);assert.equal(signal.aborted,false,'a useful small transfer must not require a 256 KiB floor');
  t.advance(39000);progress({clipId:'small',verifiedBytes:150000,totalBytes:360000,remoteVerifiedBytes:150000,source:'peer'});
  t.advance(1000);assert.equal(signal.aborted,true,'the one extension keeps the existing 60 second ceiling');d.reject(Error('stopped'));await tick();
 }finally{h.close();t.restore()}
});

test('cached, stale, insufficient and foreign progress cannot extend a smaller-copy probe',async()=>{
 for(const mode of ['cached','stale','insufficient','foreign']){
  const child={clipId:'small',totalBytes:360000,expiresAtMs:1000000,manifest:{lengthBytes:100}};
  const policy={decide:()=>({allowed:true,reservationId:1,probeTimeoutMs:20000}),begin:()=>true,settle(){},cancel(){}};
  const h=setup(1,policy,{representation:()=>child,representationCurrent:()=>true}),t=fakeTimers(h),d=deferred();
  try{
   let signal,progress;h.download=(_id,s,p)=>{signal=s;progress=p;return d.promise};h.viewer.start('highlights');await tick();
   t.advance(mode==='stale'?10000:19000);
   progress({clipId:mode==='foreign'?'c0':'small',verifiedBytes:100000,totalBytes:360000,remoteVerifiedBytes:mode==='cached'?0:mode==='insufficient'?50000:100000,source:'peer'});
   t.advance(mode==='stale'?10000:1000);assert(signal.aborted,mode);d.reject(Error('stopped'));await tick();
  }finally{h.close();t.restore()}
 }
});
test('late card and passive focus preserve an admitted transfer and its verified ready slot',async()=>{
 let allow=false;const h=setup(1,undefined,{beforeAutomaticPlay:()=>allow});try{const d=deferred();let signal,progress;h.cards[0].issuedAtMs=1;h.download=(id,s,p)=>{h.calls.push(id);signal=s;progress=p;return d.promise};h.viewer.start('highlights');await tick();progress({clipId:'c0',verifiedBytes:200,totalBytes:1024,source:'peer'});
 h.cards.push({clipId:'new',issuedAtMs:2,totalBytes:1024,expiresAtMs:1000000,manifest:{lengthBytes:100}});h.viewer.observe();h.viewer.focus('new',undefined,false);assert.equal(signal.aborted,false);assert.deepEqual(h.calls,['c0']);d.resolve([Uint8Array.of(1)]);await tick();assert.equal(h.viewer.debugSnapshot().ready?.clipId,'c0');assert.equal(h.created.length,0);assert.deepEqual(h.calls,['c0']);
 h.viewer.focus('c0',undefined,false);allow=true;h.viewer.wakeAutomatic();await tick();assert.equal(h.viewer.ownership?.clipId,'c0');assert.equal(h.created.length,1);assert.deepEqual(h.calls,['c0']);
 }finally{h.close()}
});
test('passive focus retains ready work, while explicit choice remains authoritative',async()=>{
 let allow=false;const h=setup(2,undefined,{beforeAutomaticPlay:()=>allow});try{h.viewer.start('highlights');await tick();assert.equal(h.viewer.debugSnapshot().ready?.clipId,'c1');h.viewer.focus('c0',undefined,false);assert.equal(h.viewer.debugSnapshot().ready?.clipId,'c1');assert.equal(h.created.length,0);h.viewer.request('c0','play');await tick();assert.equal(h.viewer.ownership?.clipId,'c0');assert.equal(h.viewer.debugSnapshot().ready,null)}finally{h.close()}
});
test('a later replay cue cannot evict verified ready work',async()=>{let allow=false;const h=setup(2,undefined,{beforeAutomaticPlay:()=>allow});try{h.viewer.start('highlights');await tick();assert.equal(h.viewer.debugSnapshot().ready?.clipId,'c1');h.viewer.replay({id:'cue',clipId:'c0',issuedAtMs:1000,expiresAtMs:5000});assert.equal(h.viewer.debugSnapshot().ready?.clipId,'c1');assert.equal(h.viewer.debugSnapshot().pending?.clipId,'c0');allow=true;h.viewer.wakeAutomatic();await tick();assert.equal(h.viewer.ownership?.clipId,'c1');assert.deepEqual(h.calls,['c1'])}finally{h.close()}});
test('ordinary latest survives a later replay behind the admitted transfer',async()=>{const h=setup(1);try{const d=deferred();let signal;h.cards[0].issuedAtMs=1;h.download=(id,s)=>{h.calls.push(id);if(id==='c0'){signal=s;return d.promise}return Promise.resolve([Uint8Array.of(1)])};h.viewer.start('highlights');await tick();h.cards.push({clipId:'new',issuedAtMs:10,totalBytes:1024,expiresAtMs:1000000,manifest:{lengthBytes:100}},{clipId:'old',issuedAtMs:2,totalBytes:1024,expiresAtMs:1000000,manifest:{lengthBytes:100}});h.viewer.observe();h.viewer.replay({id:'r',clipId:'old',issuedAtMs:1000,expiresAtMs:9000});assert.equal(signal.aborted,false);d.resolve([Uint8Array.of(1)]);await tick();h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();await tick();assert.deepEqual(h.calls,['c0','old']);h.video.ended=false;h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();await tick();assert.deepEqual(h.calls,['c0','old','new'])}finally{h.close()}});
test('expired replay promotion preserves the ordinary transfer and verified ready slot',async()=>{for(const phase of ['active','ready']){let allow=false;const h=setup(1,undefined,{beforeAutomaticPlay:()=>allow}),t=fakeTimers(h);try{const d=deferred();let signal;h.download=(id,s)=>{h.calls.push(id);signal=s;return phase==='active'?d.promise:Promise.resolve([Uint8Array.of(1)])};h.viewer.start('highlights');await tick();h.viewer.replay({id:'r',clipId:'c0',issuedAtMs:1000,expiresAtMs:2000});t.advance(1000);if(phase==='active'){assert.equal(signal.aborted,false);d.resolve([Uint8Array.of(1)]);await tick()}assert.equal(h.viewer.debugSnapshot().ready?.clipId,'c0');allow=true;h.viewer.wakeAutomatic();await tick();assert.deepEqual(h.viewer.selection,{clipId:'c0'});assert.equal(h.created.length,1)}finally{h.close();t.restore()}}});
test('card expiry and explicit skip still end an adopted ordinary transfer',async()=>{for(const action of ['expiry','skip']){const h=setup(1),t=fakeTimers(h);try{const d=deferred();let signal;h.cards[0].expiresAtMs=3000;h.download=(_id,s)=>{signal=s;return d.promise};h.viewer.start('highlights');await tick();h.viewer.replay({id:'r',clipId:'c0',issuedAtMs:1000,expiresAtMs:2000});t.advance(1000);assert.equal(signal.aborted,false);if(action==='expiry')t.advance(1000);else h.viewer.request('c0','skip');assert.equal(signal.aborted,true);d.resolve([Uint8Array.of(1)]);await tick();assert.equal(h.created.length,0)}finally{h.close();t.restore()}}});
test('verified automatic clip prepares for native readiness while reading, without presenting until released',async()=>{
 let allowed=false,presentations=0,starts=0,plays=0;const delivered=deferred();const h=setup(1,undefined,{beforeAutomaticPlay:()=>allowed,onPlaybackStart:()=>starts++,programmeReady:()=>{presentations++;delivered.resolve()}});h.cards[0].durationMs=1000;h.video.paused=true;h.video.play=()=>{plays++;return Promise.resolve()};
 try{h.viewer.start('highlights');await tick();await tick();assert.deepEqual(h.calls,['c0']);assert.equal(h.created.length,1,'verified bytes are mounted even while reading');assert.equal(h.video.muted,true);assert.equal(h.video.paused,true);assert.equal(plays,0);assert.equal(starts,0);h.video.readyState=3;h.video.currentSrc=h.video.src;h.video.duration=1;h.video.dispatchEvent(new Event('canplay'));await tick();assert.equal(h.viewer.canPresent('c0'),true,'native readiness makes a real target available');assert.equal(presentations,0);assert.equal(starts,0);h.viewer.focus('c0',undefined,false);await tick();assert.equal(presentations,0);allowed=true;h.viewer.wakeAutomatic();let timer;try{await Promise.race([delivered.promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('deferred presentation timed out')),2000)})])}finally{clearTimeout(timer)}assert.equal(presentations,1);assert.equal(starts,1);assert.equal(plays,0,'programme owns the actual handoff');h.viewer.wakeAutomatic();await tick();assert.equal(presentations,1)}finally{h.close()}
});
test('stopping while a native-ready preparation waits prevents any later presentation',async()=>{
 let allowed=false,presentations=0;const h=setup(1,undefined,{beforeAutomaticPlay:()=>allowed,programmeReady:()=>{presentations++}});h.cards[0].durationMs=1000;h.video.paused=true;
 try{h.viewer.start('highlights');await tick();await tick();h.video.readyState=3;h.video.currentSrc=h.video.src;h.video.duration=1;h.video.dispatchEvent(new Event('canplay'));await tick();assert.equal(h.viewer.canPresent('c0'),true);h.viewer.stop();allowed=true;h.viewer.wakeAutomatic();await tick();assert.equal(presentations,0);assert.equal(h.video.getAttribute('src'),null)}finally{h.close()}
});


test('automatic clip end owns its complete app reflow but never adopts earlier reader movement',async()=>{
 for(const priorReaderMovement of [false,true]){
  const viewport={scrollY:0},container={scrollTop:0,ownerDocument:{defaultView:viewport},getBoundingClientRect(){viewport.scrollY+=pendingShift;pendingShift=0;return {top:0}}};let pendingShift=0;
  const layout=createDirectorScroll(container);layout.move({scrollIntoView(){viewport.scrollY=500}});const intent=createStreamScrollIntent({windowY:500,timelineY:0});
  const h=setup(1,undefined,{layoutAutomaticEnd:change=>layout.layout(change),programmeEnd:()=>{pendingShift-=20},beforeClear:()=>layout.write(()=>{pendingShift-=30}),onAutomaticEnd:()=>{pendingShift-=40}});
  try{h.viewer.start('highlights');await tick();await tick();assert.equal(h.viewer.ownership?.origin,'auto');if(priorReaderMovement)viewport.scrollY+=15;h.video.ended=true;h.video.dispatchEvent(new Event('ended'));
   container.getBoundingClientRect();const reading=intent.observe({windowY:viewport.scrollY,timelineY:0},{window:layout.ownsWindow(),timeline:layout.ownsElement()});
   assert.equal(reading,priorReaderMovement,priorReaderMovement?'prior reader movement remains unowned':'the complete automatic end reflow is owned');
  }finally{h.close()}
 }
});

test('automatic feed preparation verifies a clip without mounting or playing it',async()=>{
 const h=setup(1,undefined,{prepareOnly:true,clickOnly:true,localPlaybackCurrent:()=>true});let plays=0;h.video.play=()=>{plays++;return Promise.resolve()};
 try{h.viewer.start('highlights');await tick();await tick();assert.deepEqual(h.calls,['c0']);assert.equal(h.created.length,0);assert.equal(plays,0);h.viewer.request('c0','play');await tick();await tick();assert.equal(h.created.length,1);assert.equal(plays,1)}finally{h.close()}
});

test('click-only video remembers each post position and reconnect does not start it',async()=>{
 const h=setup(2,undefined,{prepareOnly:true,clickOnly:true,localPlaybackCurrent:()=>true});h.cards.forEach((card,i)=>{card.durationMs=30000;card.manifest.sha256=String(i).repeat(64)});let plays=0;h.video.play=()=>{plays++;return Promise.resolve()};h.video.duration=30;h.video.currentTime=0;
 try{h.viewer.request('c0','play');await tick();await tick();h.video.dispatchEvent(new Event('loadedmetadata'));h.video.currentTime=8;h.viewer.request('c1','play');await tick();await tick();h.video.currentTime=0;h.video.dispatchEvent(new Event('loadedmetadata'));h.video.currentTime=4;h.viewer.request('c0','play');await tick();await tick();h.video.currentTime=0;h.video.dispatchEvent(new Event('loadedmetadata'));assert.equal(h.video.currentTime,8);const before=plays;h.viewer.suspend();h.viewer.reattach();await tick();await tick();assert.equal(plays,before)}finally{h.close()}
});

test('feed preparation continues while a post is paused and visits older available posts',async()=>{
 const local=new Set(),h=setup(3,undefined,{prepareOnly:true,clickOnly:true,localPlaybackCurrent:()=>true,has:id=>local.has(id)});let plays=0;
 h.video.play=()=>{plays++;return Promise.resolve()};h.download=async id=>{h.calls.push(id);local.add(id);return [Uint8Array.of(1)]};
 try{
  h.viewer.start('highlights');await tick();await tick();h.viewer.request('c0','play');await tick();await tick();const before=plays;
  h.video.paused=true;h.video.dispatchEvent(new Event('pause'));h.viewer.observe();await tick();await tick();h.viewer.observe();await tick();await tick();
  assert(local.has('c1')&&local.has('c2'));assert.equal(plays,before,'background preparation must not play another post');
 }finally{h.close()}
});

test('a verified playing video stays mounted through ordinary suspension and never restarts on reattach',async()=>{
 const h=setup(1,undefined,{prepareOnly:true,clickOnly:true,localPlaybackCurrent:()=>true,canContinueLocal:()=>true});let plays=0;h.video.paused=true;h.video.play=()=>{plays++;h.video.paused=false;return Promise.resolve()};
 try{h.viewer.request('c0','play');await tick();await tick();const before=plays;assert.equal(h.created.length,1);h.viewer.suspend();assert.equal(h.revoked.length,0);h.viewer.reattach();await tick();assert.equal(plays,before);assert.equal(h.viewer.selection.clipId,'c0')}finally{h.close()}
});

test('a paused social video keeps its player, mute and position through a tracker reconnect',async()=>{
 const h=setup(1,undefined,{prepareOnly:true,clickOnly:true,localPlaybackCurrent:()=>true,canContinueLocal:()=>false});
 let plays=0;
 h.video.play=()=>{plays++;h.video.paused=false;return Promise.resolve()};
 try{
  h.viewer.request('c0','play');
  await tick();
  h.video.currentTime=8;
  h.video.muted=true;
  h.video.paused=true;
  h.video.dispatchEvent(new Event('pause'));
  const source=h.video.src;
  h.viewer.suspend();
  h.viewer.reattach();
  await tick();
  assert.equal(h.viewer.playbackSelection?.clipId,'c0');
  assert.equal(h.video.src,source);
  assert.equal(h.video.currentTime,8);
  assert.equal(h.video.muted,true);
  assert.equal(h.video.paused,true);
  assert.equal(plays,1);
  assert.deepEqual(h.revoked,[]);
  h.viewer.resume();
  assert.equal(plays,2);
  assert.equal(h.video.currentTime,8);
 }finally{h.close()}
});

test('a changed signed card cannot retain a paused player during reconnect',async()=>{
 const h=setup(1,undefined,{prepareOnly:true,clickOnly:true,localPlaybackCurrent:()=>true,canContinueLocal:()=>false});
 try{
  h.cards[0].signature='original';
  h.viewer.request('c0','play');
  await tick();
  h.video.paused=true;
  h.video.dispatchEvent(new Event('pause'));
  h.cards[0].signature='replacement';
  h.viewer.suspend();
  assert.equal(h.viewer.playbackSelection,undefined);
  assert.deepEqual(h.revoked,h.created);
 }finally{h.close()}
});

test('pending video readiness is retired on reconnect and cannot start later',async()=>{
 const events=[],h=setup(1,undefined,{prepareOnly:true,clickOnly:true,localPlaybackCurrent:()=>true,canContinueLocal:()=>false,programmeSelect(){},programmeReady:()=>events.push('ready')});
 try{h.viewer.request('c0','play');await tick();await tick();h.viewer.suspend();h.viewer.reattach();h.video.dispatchEvent(new Event('canplay'));await tick();assert.deepEqual(events,[]);assert.equal(h.revoked.length,1)}finally{h.close()}
});

test('an oversized automatic feed video does not block a smaller eligible post',async()=>{
 const policy={decide:()=>({allowed:true}),begin:()=>true,cancel(){},settle(){}},h=setup(2,policy,{prepareOnly:true,clickOnly:true});h.cards[1].totalBytes=4*1024*1024;
 try{h.viewer.start('highlights');await tick();h.viewer.observe();await tick();await tick();assert.deepEqual(h.calls,['c0']);assert.equal(h.created.length,0)}finally{h.close()}
});

test('a failed automatic feed transfer permits an older available post to prepare',async()=>{
 const policy={decide:()=>({allowed:true}),begin:()=>true,cancel(){},settle(){}},h=setup(2,policy,{prepareOnly:true,clickOnly:true});
 h.download=async id=>{h.calls.push(id);if(id==='c1')throw Error('supplier unavailable');return [Uint8Array.of(1)]};
 try{h.viewer.start('highlights');await tick();await tick();h.viewer.observe();await tick();await tick();assert.deepEqual(h.calls,['c1','c0']);assert.equal(h.created.length,0)}finally{h.close()}
});

test('manual Get prepares a video without selecting or starting playback',async()=>{
 let plays=0,selections=0;const h=setup(1,undefined,{prepareOnly:true,clickOnly:true,programmeSelect:()=>{selections++}});h.video.play=()=>{plays++;return Promise.resolve()};
 try{h.viewer.request('c0','get');await tick();await tick();assert.deepEqual(h.calls,['c0']);assert.equal(h.created.length,0);assert.equal(plays,0);assert.equal(selections,0)}finally{h.close()}
});

test('durable video seeks only the selected asset and matching native duration',async()=>{
 const calls=[],h=setup(1,undefined,{prepareOnly:true,clickOnly:true,localPlaybackCurrent:()=>true,viewingPosition:(...args)=>{calls.push(args);if(args[1]==='a'.repeat(64)&&args[4]===undefined)return 8}});
 h.cards[0].durationMs=30000;h.cards[0].manifest.sha256='a'.repeat(64);h.video.currentTime=0;h.video.duration=20;
 try{h.viewer.request('c0','play');await tick();await tick();h.video.dispatchEvent(new Event('loadedmetadata'));assert.equal(h.video.currentTime,0,'wrong native duration must not seek');h.video.duration=30;h.video.dispatchEvent(new Event('loadedmetadata'));assert.equal(h.video.currentTime,8);h.video.currentTime=0;h.video.dispatchEvent(new Event('timeupdate'));assert(calls.some(x=>x[1]==='a'.repeat(64)&&x[4]===0),'explicit seek to zero must be saved');
 h.cards[0].manifest.sha256='b'.repeat(64);h.viewer.request('c0','play');await tick();await tick();h.video.currentTime=0;h.video.dispatchEvent(new Event('loadedmetadata'));assert.equal(h.video.currentTime,0,'different asset must not reuse a saved position');assert(calls.some(x=>x[1]==='b'.repeat(64)&&x[4]===undefined));
 }finally{h.close()}
});

test('after owner departure a new survivor post prepares without disturbing a manually selected or paused post',async()=>{
 const local=new Set(['c0']),peers=new Set(['owner','survivor']);let plays=0;
 const h=setup(1,undefined,{prepareOnly:true,clickOnly:true,localPlaybackCurrent:()=>true,has:id=>local.has(id),available:id=>id==='survivor-post'&&peers.has('survivor')?1:0});
 h.video.play=()=>{plays++;h.video.paused=false;return Promise.resolve()};
 h.download=async id=>{h.calls.push(id);local.add(id);return [Uint8Array.of(1)]};
 try{
  h.viewer.start('highlights');await tick();h.viewer.request('c0','play');await tick();await tick();assert.equal(plays,1);assert.equal(h.viewer.selection.clipId,'c0');const source=h.video.src;
  h.video.currentTime=7;h.video.paused=true;h.video.dispatchEvent(new Event('pause'));peers.delete('owner');
  h.cards.push({clipId:'survivor-post',totalBytes:1024,expiresAtMs:1000000,manifest:{lengthBytes:100}});h.viewer.observe();await tick();await tick();
  assert(local.has('survivor-post'));assert.equal(plays,1);assert.equal(h.viewer.selection.clipId,'c0');assert.equal(h.video.src,source);assert.equal(h.video.currentTime,7);assert.equal(h.video.paused,true);
  h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();assert.equal(plays,1);
 }finally{h.close()}
});

test('automatic preparation continues after a manual post finishes and a different source arrives',async()=>{
 const local=new Set(['c0']),peers=new Set(['owner','survivor']);let plays=0;const h=setup(1,undefined,{prepareOnly:true,clickOnly:true,localPlaybackCurrent:()=>true,has:id=>local.has(id),available:id=>id==='survivor-post'&&peers.has('survivor')?1:0});
 h.video.play=()=>{plays++;h.video.paused=false;return Promise.resolve()};h.download=async id=>{h.calls.push(id);local.add(id);return [Uint8Array.of(1)]};
 try{h.viewer.start('highlights');h.viewer.request('c0','play');await tick();await tick();assert.equal(plays,1);peers.delete('owner');h.video.ended=true;h.video.dispatchEvent(new Event('ended'));await tick();h.cards.push({clipId:'survivor-post',totalBytes:1024,expiresAtMs:1000000,manifest:{lengthBytes:100}});h.viewer.observe();await tick();await tick();assert(local.has('survivor-post'));assert.equal(plays,1);assert.equal(h.viewer.selection,undefined)}finally{h.close()}
});

test('a newly deferred post retries at its own earlier deadline without another render',async()=>{
 let attempts=0;const policy={decide:({atMs})=>++attempts===1?{allowed:false,reason:'delivery-budget',retryAtMs:atMs+1000}:{allowed:true},begin:()=>true,cancel(){},settle(){}},local=new Set();
 const h=setup(2,policy,{prepareOnly:true,clickOnly:true,localPlaybackCurrent:()=>true,has:id=>local.has(id)}),timers=fakeTimers(h);h.cards[1].totalBytes=4*1024*1024;h.download=async id=>{h.calls.push(id);local.add(id);return [Uint8Array.of(1)]};
 try{h.viewer.start('highlights');await tick();h.viewer.observe();await tick();assert.equal(attempts,1);assert.deepEqual(h.calls,[]);timers.advance(1000);await tick();await tick();assert.deepEqual(h.calls,['c0']);assert(local.has('c0'))}finally{h.close();timers.restore()}
});

test('an earlier retry firing keeps the later deferred post scheduled without new arrivals',async()=>{
 const local=new Set();let decisions=0;const policy={decide:({bytes,atMs})=>{decisions++;if(bytes===1101&&atMs<2000)return {allowed:false,reason:'delivery-budget',retryAtMs:2000};if(bytes===1100&&atMs<4000)return {allowed:false,reason:'delivery-budget',retryAtMs:4000};return {allowed:true}},begin:()=>true,cancel(){},settle(){}};
 const h=setup(2,policy,{prepareOnly:true,clickOnly:true,localPlaybackCurrent:()=>true,has:id=>local.has(id)}),timers=fakeTimers(h);h.cards[1].totalBytes=1001;h.cards[0].totalBytes=1000;h.download=async id=>{h.calls.push(id);local.add(id);return [Uint8Array.of(1)]};
 try{h.viewer.start('highlights');await tick();h.viewer.observe();await tick();assert.equal(decisions,2);timers.advance(1000);await tick();await tick();assert.deepEqual(h.calls,['c1']);timers.advance(2000);await tick();await tick();assert.deepEqual(h.calls,['c1','c0'])}finally{h.close();timers.restore()}
});

test('arrival-ordered restored posts prepare the latest then fairly reach the older post without autoplay',async()=>{
 const local=new Set(),h=setup(2,undefined,{prepareOnly:true,clickOnly:true,has:id=>local.has(id)}),pending=deferred();let plays=0;h.video.play=()=>{plays++;return Promise.resolve()};h.download=id=>{h.calls.push(id);if(id==='c1')return pending.promise.then(()=>{local.add(id);return [Uint8Array.of(1)]});local.add(id);return Promise.resolve([Uint8Array.of(2)])};
 try{h.viewer.start('highlights');await tick();assert.deepEqual(h.calls,['c1'],'newer restored post must be prepared first');pending.resolve();for(let i=0;i<6;i++)await tick();assert.deepEqual(h.calls,['c1','c0'],'older available post must not starve after the first completes');assert.equal(plays,0);assert.equal(h.created.length,0)}finally{h.close()}
});
test('automatic preparation continues through the queue after a transfer settles without a render callback',async()=>{
 const local=new Set();let plays=0;const h=setup(3,undefined,{prepareOnly:true,clickOnly:true,localPlaybackCurrent:()=>true,has:id=>local.has(id),changed:()=>{}});h.video.play=()=>{plays++;return Promise.resolve()};h.download=async id=>{h.calls.push(id);local.add(id);return [Uint8Array.of(1)]};
 try{h.viewer.start('highlights');for(let i=0;i<6;i++)await tick();assert.deepEqual(new Set(h.calls),new Set(['c0','c1','c2']));assert.equal(plays,0);assert.equal(h.created.length,0)}finally{h.close()}
});

test('unready video does not replace a saved position when switched',async()=>{
 const saved=new Map([['c0',8]]),h=setup(2,undefined,{prepareOnly:true,clickOnly:true,localPlaybackCurrent:()=>true,viewingPosition:(id,_asset,_duration,_expires,time)=>{if(time===undefined)return saved.get(id);if(time===null)saved.delete(id);else saved.set(id,time)}});h.cards.forEach((c,i)=>{c.durationMs=30000;c.manifest.sha256=String(i).repeat(64)});h.video.duration=30;h.video.currentTime=0;
 try{h.viewer.request('c0','play');await tick();await tick();h.viewer.request('c1','play');await tick();await tick();assert.equal(saved.get('c0'),8);h.viewer.request('c0','play');await tick();await tick();h.video.currentTime=0;h.video.dispatchEvent(new Event('loadedmetadata'));assert.equal(h.video.currentTime,8)}finally{h.close()}
});

test('video keeps separate in-memory positions for different signed copies',async()=>{
 let variant='a';const h=setup(1,undefined,{prepareOnly:true,clickOnly:true,localPlaybackCurrent:()=>true,representation:()=>({...h.cards[0],manifest:{...h.cards[0].manifest,sha256:variant.repeat(64)}})});h.cards[0].durationMs=30000;h.cards[0].manifest.sha256='a'.repeat(64);h.video.duration=30;h.video.currentTime=0;
 try{h.viewer.request('c0','play');await tick();await tick();h.video.dispatchEvent(new Event('loadedmetadata'));h.video.currentTime=8;variant='b';h.viewer.request('c0','play');await tick();await tick();h.video.currentTime=0;h.video.dispatchEvent(new Event('loadedmetadata'));h.video.currentTime=4;variant='a';h.viewer.request('c0','play');await tick();await tick();h.video.currentTime=0;h.video.dispatchEvent(new Event('loadedmetadata'));assert.equal(h.video.currentTime,8)}finally{h.close()}
});

test('late restored video position is applied only before movement and never starts playback',async()=>{
 let saved;const h=setup(1,undefined,{prepareOnly:true,clickOnly:true,localPlaybackCurrent:()=>true,viewingPosition:(_id,_asset,_d,_e,time)=>time===undefined?saved:undefined,programmeReady(){}});h.cards[0].durationMs=30000;h.cards[0].manifest.sha256='a'.repeat(64);h.video.duration=30;h.video.currentTime=0;let plays=0;h.video.play=()=>{plays++;return Promise.resolve()};
 try{h.viewer.request('c0','play');await tick();await tick();h.video.dispatchEvent(new Event('loadedmetadata'));saved=8;h.viewer.restorePosition();assert.equal(h.video.currentTime,8);assert.equal(plays,0)}finally{h.close()}
});

test('Save data: only eligible posts are prepared, and a change of eligibility drops queued and running automatic work but never a request',async()=>{
 const local=new Set(),eligible=new Set(['c0','c1','c2']),signals=new Map(),waits=new Map();
 const h=setup(3,undefined,{prepareOnly:true,clickOnly:true,localPlaybackCurrent:()=>true,has:id=>local.has(id),automatic:card=>eligible.has(card.clipId)});
 h.download=(id,signal)=>{h.calls.push(id);signals.set(id,signal);const d=deferred();waits.set(id,d);signal.addEventListener('abort',()=>d.reject(new DOMException('Aborted','AbortError')));return d.promise.then(v=>{local.add(id);return v})};
 const done=id=>waits.get(id).resolve([Uint8Array.of(1)]),settle=async()=>{for(let i=0;i<4;i++)await tick()};
 try{
  // Newest first: c2 starts as automatic work.
  h.viewer.start('highlights');await settle();assert.deepEqual(h.calls,['c2']);
  // The viewer turns Save data on and c2 is routine: the running automatic transfer is stopped.
  eligible.clear();eligible.add('c0');h.viewer.recheckAutomatic();await settle();
  assert.equal(signals.get('c2').aborted,true,'running routine video is stopped');
  // Only the key-moment clip is prepared next; c1 and c2 are left alone.
  assert.deepEqual(h.calls,['c2','c0']);done('c0');await settle();h.viewer.observe();await settle();
  assert.deepEqual(h.calls,['c2','c0'],'no routine video is prepared while the setting is on');assert(local.has('c0')&&!local.has('c1')&&!local.has('c2'));
  // A deliberate Get of a routine clip is honoured, and a recheck does not cancel it.
  h.viewer.request('c1','get');await settle();assert.equal(h.calls.at(-1),'c1');h.viewer.recheckAutomatic();await settle();
  assert.equal(signals.get('c1').aborted,false,'a request the viewer made is preserved');done('c1');await settle();assert(local.has('c1'));
  // Setting turned off again: the remaining routine clip becomes automatic work once more.
  eligible.add('c1');eligible.add('c2');const before=h.calls.length;h.viewer.recheckAutomatic();await settle();
  assert.equal(h.calls.length,before+1);assert.equal(h.calls.at(-1),'c2');assert.equal(signals.get('c2').aborted,false);
 }finally{h.close()}
});

test('Save data: automatic work that is only queued is dropped when it stops being eligible',async()=>{
 const eligible=new Set(['c0','c1']);let busy=true;
 const h=setup(2,undefined,{prepareOnly:true,clickOnly:true,localPlaybackCurrent:()=>true,automatic:card=>eligible.has(card.clipId)});h.busy=true;
 try{
  h.viewer.start('highlights');for(let i=0;i<4;i++)await tick();assert.deepEqual(h.calls,[],'queued behind other work');
  eligible.clear();h.viewer.recheckAutomatic();h.busy=false;h.viewer.observe();for(let i=0;i<4;i++)await tick();
  assert.deepEqual(h.calls,[],'the queued routine video never starts');
  eligible.add('c0');h.viewer.recheckAutomatic();for(let i=0;i<4;i++)await tick();assert.deepEqual(h.calls,['c0']);
 }finally{h.close()}
});

test('received video bytes are counted on the receiver, split by automatic work and the viewer\'s requests',async()=>{
 const local=new Set(),h=setup(2,undefined,{prepareOnly:true,clickOnly:true,localPlaybackCurrent:()=>true,has:id=>local.has(id),automatic:card=>card.clipId==='c1'});
 h.download=async(id,signal,onProgress)=>{h.calls.push(id);onProgress({clipId:id,verifiedBytes:400,totalBytes:1024,source:'peer',remoteVerifiedBytes:400});onProgress({clipId:id,verifiedBytes:1024,totalBytes:1024,source:id==='c1'?'peer':'local',...(id==='c1'?{remoteVerifiedBytes:1024}:{})});local.add(id);return [Uint8Array.of(1)]};
 try{
  assert.deepEqual(h.viewer.receivedPeerBytes(),{automatic:0,manual:0});
  h.viewer.start('highlights');for(let i=0;i<4;i++)await tick();assert.deepEqual(h.calls,['c1']);assert.deepEqual(h.viewer.receivedPeerBytes(),{automatic:1024,manual:0});
  h.viewer.request('c0','get');for(let i=0;i<4;i++)await tick();
  assert.deepEqual(h.viewer.receivedPeerBytes(),{automatic:1024,manual:400},'bytes read from this device\'s own copy are not counted as received');
 }finally{h.close()}
});

test('a clip of a valuable moment is prepared before newer routine clips; without one, newest first as before',async()=>{
 const local=new Set(),key=new Set(['c1']);
 const h=setup(4,undefined,{prepareOnly:true,clickOnly:true,localPlaybackCurrent:()=>true,has:id=>local.has(id),priority:card=>key.has(card.clipId)});
 h.download=async id=>{h.calls.push(id);local.add(id);return [Uint8Array.of(1)]};
 try{
  h.viewer.start('highlights');for(let i=0;i<12;i++){await tick();h.viewer.observe()}
  assert.equal(h.calls[0],'c1','the key moment goes first although c3 and c2 are newer');assert.deepEqual(h.calls.slice(1),['c3','c2','c0'],'then the rest, newest first');
 }finally{h.close()}
 const plain=setup(3,undefined,{prepareOnly:true,clickOnly:true,localPlaybackCurrent:()=>true,priority:()=>{throw Error('priority failed')}});
 try{plain.viewer.start('highlights');for(let i=0;i<4;i++)await tick();assert.equal(plain.calls[0],'c2','a failing priority check falls back to newest first')}finally{plain.close()}
});

// ADR-072: a chosen video either arrives or says that it has not.
test('a deliberate Get that makes no verified progress gives up after forty seconds and marks the post; trying again clears the mark',async()=>{const h=setup(1),native=globalThis.setTimeout;try{const stalls=[];globalThis.setTimeout=(fn,ms,...args)=>{if(ms===40000){stalls.push(fn);return 900+stalls.length}return native(fn,ms,...args)};
 const first=deferred();let signal,progress;h.download=(id,s,onProgress)=>{h.calls.push(id);signal=s;progress=onProgress;return first.promise};
 h.viewer.request('c0','get');await tick();assert.equal(h.viewer.manualGetState('c0'),'preparing');assert.equal(h.viewer.manualGetProgress('c0'),undefined);assert.equal(stalls.length,1,'the watch starts with the request');
 progress({clipId:'c0',totalBytes:1024,verifiedBytes:256,source:'peer'});assert.equal(h.viewer.manualGetProgress('c0'),0.25);assert.equal(stalls.length,2,'progress restarts the watch');
 stalls[0]();assert.equal(signal.aborted,false,'a superseded watch does nothing');
 stalls[1]();assert.equal(signal.aborted,true);assert.match(h.statuses.at(-1),/The video stopped arriving/);first.reject(Error('aborted'));await tick();
 assert.equal(h.viewer.manualGetState('c0'),undefined);assert.equal(h.viewer.manualGetFailed('c0'),true);assert.equal(h.viewer.manualGetProgress('c0'),undefined);
 h.download=async id=>{h.calls.push(id);return [Uint8Array.of(1)]};h.viewer.request('c0','get');assert.equal(h.viewer.manualGetFailed('c0'),false,'asking again clears the mark');await tick();assert(h.statuses.at(-1).includes('Clip ready'));assert.deepEqual(h.calls,['c0','c0']);
}finally{globalThis.setTimeout=native;h.close()}});
test('a Get that the transfer refuses is marked on the post, and an automatic transfer taken over by Get is watched too',async()=>{const h=setup(1),native=globalThis.setTimeout;try{
 h.download=async id=>{h.calls.push(id);throw Error('no supplier')};h.viewer.request('c0','get');await tick();assert.equal(h.viewer.manualGetFailed('c0'),true);assert.match(h.statuses.at(-1),/could not be retrieved/);
 const stalls=[];globalThis.setTimeout=(fn,ms,...args)=>{if(ms===40000){stalls.push(fn);return 800}return native(fn,ms,...args)};const d=deferred();let signal;h.download=(_id,s)=>{signal=s;return d.promise};
 h.viewer.start('highlights');await tick();assert.equal(stalls.length,0,'an automatic transfer keeps its own 45 second rule');h.viewer.request('c0','get');assert.equal(stalls.length,1);stalls[0]();assert.equal(signal.aborted,true);d.reject(Error('aborted'));await tick();assert.equal(h.viewer.manualGetFailed('c0'),true);
}finally{globalThis.setTimeout=native;h.close()}});

test('manual progress watch ignores repeated and unrelated reports and uses elapsed time after timer delays',async()=>{
 const h=setup(1),t=fakeTimers(h);try{const d=deferred();let signal,progress;h.download=(_id,s,p)=>{signal=s;progress=p;return d.promise};h.viewer.request('c0','get');await tick();
 for(let i=1;i<=5;i++){t.advance(30000);progress({clipId:'c0',verifiedBytes:i,totalBytes:1024,source:'peer'});assert.equal(signal.aborted,false,'slow verified progress keeps the chosen transfer alive')}
 t.advance(30000);progress({clipId:'other',verifiedBytes:100,totalBytes:1024,source:'peer'});progress({clipId:'c0',verifiedBytes:5,totalBytes:1024,source:'peer'});t.advance(10000);assert.equal(signal.aborted,true,'unrelated or repeated reports do not reset the deadline');d.reject(Error('aborted'));await tick();assert.equal(h.viewer.manualGetFailed('c0'),true);assert.equal(h.created.length,0);
 }finally{h.close();t.restore()}
});
test('late verified report cannot revive a stalled manual transfer when its timer is delayed',async()=>{
 const h=setup(1);try{const d=deferred();let signal,progress;h.download=(_id,s,p)=>{signal=s;progress=p;return d.promise};h.viewer.request('c0','get');await tick();h.clock=41001;progress({clipId:'c0',verifiedBytes:1,totalBytes:1024,source:'peer'});assert.equal(signal.aborted,true);d.reject(Error('aborted'));await tick();assert.equal(h.viewer.manualGetFailed('c0'),true);assert.equal(h.created.length,0)}finally{h.close()}
});

test('a pending deliberate Play stalls and cannot autoplay after timeout',async()=>{const h=setup(1),t=fakeTimers(h);try{const d=deferred();let signal;h.download=(_id,s)=>{signal=s;return d.promise};h.viewer.request('c0','play');await tick();assert.equal(h.viewer.manualGetState('c0'),'preparing');t.advance(40000);assert.equal(signal.aborted,true);d.resolve([Uint8Array.of(1)]);await tick();assert.equal(h.created.length,0);assert.equal(h.viewer.manualGetFailed('c0'),true)}finally{h.close();t.restore()}});
test('a retry waits for an abort-ignoring manual transfer to settle and rejects its late result',async()=>{
 const h=setup(1),t=fakeTimers(h);try{const old=deferred();let firstSignal;h.download=(id,signal)=>{h.calls.push(id);if(h.calls.length===1){firstSignal=signal;return old.promise}return Promise.resolve([Uint8Array.of(1)])};h.viewer.request('c0','get');await tick();t.advance(40000);assert.equal(firstSignal.aborted,true);assert.equal(h.viewer.manualGetFailed('c0'),true);h.viewer.request('c0','get');await tick();assert.deepEqual(h.calls,['c0'],'an uncooperative operation keeps the only transfer slot');assert.equal(h.viewer.manualGetState('c0'),'queued');assert.equal(h.created.length,0);old.resolve([Uint8Array.of(9)]);await tick();await tick();assert.deepEqual(h.calls,['c0','c0']);assert.equal(h.created.length,0,'neither a stale result nor a Get starts playback');assert.match(h.statuses.at(-1),/Clip ready/)}finally{h.close();t.restore()}
});

test('Play waits for bookmark hydration and reads the exact local copy before the normal selector',async()=>{
 const hydrated=deferred(),requests=[];
 let saved,normalSelections=0;
 const h=setup(1,undefined,{
  clickOnly:true,prepareOnly:true,localPlaybackCurrent:()=>true,
  has:id=>id==='saved',
  waitForBookmark:()=>hydrated.promise,
  bookmarkedLocal:()=>saved,
  representation(){normalSelections++},
 });
 try{
  h.download=async(id,_signal,_progress,localOnly)=>{requests.push({id,localOnly});return [Uint8Array.of(1)]};
  h.viewer.request('c0','play');await tick();
  assert.deepEqual(requests,[]);
  assert.equal(h.viewer.manualGetState('c0'),'queued');
  assert.equal(h.viewer.hasManualIntent,true);
  saved={...h.cards[0],clipId:'saved',signature:'saved',manifest:{lengthBytes:100,sha256:'exact'}};
  hydrated.resolve();await tick();
  assert.deepEqual(requests,[{id:'saved',localOnly:true}]);
  assert.equal(normalSelections,0);
  assert.equal(h.viewer.selectedVideoManifest('c0'),'exact');
  assert.equal(h.created.length,1);
 }finally{h.close()}
});

test('a stalled or rejected bookmark read leaves one Play using the normal boolean selector',async()=>{
 for(const outcome of ['timeout','rejected']){
  const hydrated=deferred(),selectorCalls=[];
  let saved;
  const h=setup(1,undefined,{
   clickOnly:true,prepareOnly:true,localPlaybackCurrent:()=>true,
   has:id=>id==='saved',
   waitForBookmark:()=>hydrated.promise,
   bookmarkedLocal:()=>saved,
   representation(id,automatic){selectorCalls.push([id,automatic]);return h.cards[0]},
  }), timers=fakeTimers(h);
  try{
   h.viewer.request('c0','play');
   timers.advance(1499);await tick();assert.deepEqual(h.calls,[],outcome);
   if(outcome==='timeout')timers.advance(1);
   else hydrated.reject(Error('Bookmark store unavailable'));
   await tick();
   assert.deepEqual(selectorCalls,[['c0',false]],outcome);
   assert.deepEqual(h.calls,['c0'],outcome);
   saved={...h.cards[0],clipId:'saved',manifest:{lengthBytes:100,sha256:'late'}};
   hydrated.resolve();await tick();
   assert.deepEqual(h.calls,['c0'],outcome);
   assert.equal(h.created.length,1,outcome);
  }finally{h.close();timers.restore()}
 }
});

test('manual Play preserves or replaces an automatic or Get transfer according to its exact local bookmark',async()=>{
 for(const origin of ['auto','get'])for(const match of ['different','same','none']){
  const earlier=deferred(),selected=[];
  let retainedSignal,prepared,saved,bookmarks=0;
  const h=setup(1,undefined,{
   clickOnly:true,prepareOnly:true,localPlaybackCurrent:()=>true,
   has:id=>id==='saved',
   bookmarkedLocal(){bookmarks++;return saved},
   representation(id,automatic){selected.push([id,automatic]);return prepared},
  });
  try{
   const parent=h.cards[0];
   const local={...parent,clipId:'saved',signature:'saved',manifest:{lengthBytes:100,sha256:'exact'}};
   prepared=match==='same'?local:{...parent,clipId:'prefetched',signature:'prefetched',manifest:{lengthBytes:100,sha256:'other'}};
   saved=match==='none'?undefined:local;
   h.download=(id,signal)=>{
    h.calls.push(id);
    if(h.calls.length===1){retainedSignal=signal;return earlier.promise}
    return Promise.resolve([Uint8Array.of(2)]);
   };
   if(origin==='auto')h.viewer.start('highlights');else h.viewer.request('c0','get');
   await tick();
   assert.deepEqual(selected,[['c0',origin==='auto']],origin);
   assert.equal(bookmarks,0,origin);
   h.peers=0;
   h.viewer.request('c0','play');
   assert.equal(retainedSignal.aborted,match==='different',origin+' '+match);
   await tick();
   assert.deepEqual(h.calls,[prepared.clipId],origin+' '+match+' should retain the slot until it settles');
   earlier.resolve([Uint8Array.of(1)]);await tick();
   assert.deepEqual(h.calls,match==='different'?[prepared.clipId,'saved']:[prepared.clipId],origin+' '+match);
   assert.equal(h.viewer.selectedVideoManifest('c0'),match==='different'?'exact':prepared.manifest.sha256);
   assert.equal(h.created.length,1,origin+' '+match);
  }finally{h.close()}
 }
});

test('Play rechecks its local copy, signed parent and authority after a displaced transfer drains',async()=>{
 for(const loss of ['local copy','parent','authority']){
  const earlier=deferred();
  let saved,authorized=true;
  const h=setup(1,undefined,{
   clickOnly:true,prepareOnly:true,localPlaybackCurrent:()=>authorized,
   has:id=>id==='saved'&&!!saved,
   bookmarkedLocal:()=>saved,
   representation:()=>h.cards[0],
  });
  try{
   saved={...h.cards[0],clipId:'saved',signature:'saved',manifest:{lengthBytes:100,sha256:'exact'}};
   h.download=id=>{h.calls.push(id);return h.calls.length===1?earlier.promise:Promise.resolve([Uint8Array.of(1)])};
   h.viewer.request('c0','get');await tick();
   h.viewer.request('c0','play');await tick();
   assert.equal(h.viewer.debugSnapshot().active.aborted,true);
   if(loss==='local copy')saved=undefined;
   if(loss==='parent')h.cards[0]={...h.cards[0],signature:'changed'};
   if(loss==='authority')authorized=false;
   earlier.resolve([Uint8Array.of(1)]);await tick();
   assert.deepEqual(h.calls,loss==='local copy'?['c0','c0']:['c0'],loss);
   assert.equal(h.created.length,loss==='local copy'?1:0,loss);
  }finally{h.close()}
 }
});

test('Get stays queued behind a deliberate Play waiting for bookmark hydration',async()=>{
 for(const cancelGet of [false,true]){
  const hydrated=deferred();
  const selections=[];
  const h=setup(2,undefined,{
   clickOnly:true,prepareOnly:true,localPlaybackCurrent:()=>true,
   waitForBookmark:()=>hydrated.promise,
   bookmarkedLocal:()=>undefined,
   programmeSelect:(id,action)=>selections.push([id,action]),
  });
  try{
   h.viewer.request('c0','play');
   h.viewer.request('c0','get');
   h.viewer.request('c1','get');
   assert.equal(h.viewer.manualGetState('c1'),'queued');
   if(cancelGet)assert.equal(h.viewer.cancelGet(),true);
   await tick();assert.deepEqual(h.calls,[]);
   hydrated.resolve();await tick();
   assert.deepEqual(h.calls,cancelGet?['c0']:['c0','c1']);
   assert.deepEqual(selections,[['c0','play']]);
   assert.equal(h.viewer.playbackSelection.clipId,'c0');
   assert.equal(h.created.length,1);
  }finally{h.close()}
 }
});

test('new Play, skip, cancellation, pause, suspension and signed card changes retire a delayed Play',async()=>{
 for(const replacement of ['play','skip','cancel','native pause','pause','suspend','stop','expiry','replacement','authority']){
  const hydrated=deferred(),selections=[];
  let waiting=false,authorized=true;
  const h=setup(2,undefined,{
   clickOnly:true,prepareOnly:true,localPlaybackCurrent:()=>authorized,
   waitForBookmark:()=>waiting?hydrated.promise:undefined,
   bookmarkedLocal:()=>undefined,
   programmeSelect:(id,action)=>selections.push([id,action]),
  });
  try{
   if(replacement==='native pause'){h.viewer.request('c1','play');await tick();assert.deepEqual(h.calls,['c1']);}
   waiting=true;h.viewer.request('c0','play');
   if(replacement==='play')h.viewer.request('c1','play');
   if(replacement==='skip')h.viewer.request('c0','skip');
   if(replacement==='cancel')assert.equal(h.viewer.cancelGet(),true);
   if(replacement==='native pause'){h.video.paused=true;h.video.dispatchEvent(new Event('pause'));}
   if(replacement==='pause')assert.equal(h.viewer.cancelPendingBookmarkPlay(),true);
   if(replacement==='suspend'){h.viewer.suspend();h.viewer.reattach();}
   if(replacement==='stop')h.viewer.stop();
   if(replacement==='expiry')h.clock=h.cards[0].expiresAtMs;
   if(replacement==='replacement')h.cards[0]={...h.cards[0],signature:'replacement'};
   if(replacement==='authority')authorized=false;
   hydrated.resolve();await tick();
   assert.deepEqual(h.calls,['play','native pause'].includes(replacement)?['c1']:[],replacement);
   assert.equal(selections.some(([id,action])=>id==='c0'&&action==='play'),false,replacement);
   assert.equal(h.viewer.manualGetState('c0'),undefined,replacement);
  }finally{h.close()}
 }
});

test('only a positive position from a watched signed file is offered as a session bookmark',async()=>{
 let preferred='small';
 const inputs=[];
 const h=setup(1,undefined,{
  clickOnly:true,prepareOnly:true,localPlaybackCurrent:()=>true,
  has:id=>id==='small',
  bookmarkedLocal(_parent,hash){inputs.push(hash);return hash==='small-hash'?small:undefined},
  representation:()=>preferred==='small'?small:original,
 });
 const original=Object.assign(h.cards[0],{signature:'parent',durationMs:10000,manifest:{sha256:'parent-hash',lengthBytes:100}});
 const small={...original,clipId:'small',signature:'small',manifest:{sha256:'small-hash',lengthBytes:100}};
 try{
  h.video.currentTime=0;h.video.duration=10;
  h.viewer.request('c0','play');await tick();h.video.dispatchEvent(new Event('loadedmetadata'));
  h.video.currentTime=3;h.video.dispatchEvent(new Event('timeupdate'));
  preferred='original';h.viewer.request('c0','play');await tick();
  assert.deepEqual(inputs,[undefined,'small-hash']);
  assert.deepEqual(h.calls,['small','small']);
  h.video.ended=true;h.video.dispatchEvent(new Event('ended'));h.video.ended=false;
  h.viewer.request('c0','play');await tick();
  assert.deepEqual(inputs,[undefined,'small-hash',undefined]);
  assert.deepEqual(h.calls,['small','small','c0']);
 }finally{h.close()}
});

test('a video put off in a prepare-on-press room never goes on saying it is being prepared',async()=>{
 const policy={decide:()=>({allowed:true,reservationId:1}),begin:()=>true,settle:()=>true,cancel:()=>true};
 const large=setup(1,policy,{prepareOnly:true,clickOnly:true,localPlaybackCurrent:()=>true}),t=fakeTimers(large);
 try{
  large.cards[0].totalBytes=3*1024*1024;large.viewer.start('highlights');await tick();await tick();
  assert.equal(large.statuses.at(-1),'This video is large. Press Get video to fetch it.');
  assert.notEqual(large.statuses.at(-1),'Preparing the video in view…');
 }finally{large.close();t.restore()}
 const busy={decide:()=>({allowed:false,reason:'capacity',retryAtMs:NaN}),begin:()=>true,settle:()=>true,cancel:()=>true};
 const waiting=setup(1,busy,{prepareOnly:true,clickOnly:true,localPlaybackCurrent:()=>true}),u=fakeTimers(waiting);
 try{
  waiting.viewer.start('highlights');await tick();await tick();
  assert.equal(waiting.statuses.at(-1),'Automatic video is waiting for delivery capacity.');
 }finally{waiting.close();u.restore()}
 const probe={...policy,decide:()=>({allowed:true,reservationId:1,probeTimeoutMs:20000})};
 const stalled=setup(1,probe,{prepareOnly:true,clickOnly:true,localPlaybackCurrent:()=>true}),timers=fakeTimers(stalled);
 try{
  let signal;
  const attempt=deferred();
  stalled.download=(_id,s)=>{signal=s;return attempt.promise;};
  stalled.viewer.start('highlights');await tick();
  timers.advance(20000);
  assert(signal.aborted);
  attempt.reject(Error('Transfer stopped'));
  await tick();await tick();
  assert.equal(stalled.statuses.at(-1),'The video did not arrive in time. You can try again from its post.');
  assert.equal(stalled.viewer.debugSnapshot().lastPreparationDeferralReason,'transfer-timeout');
  assert.equal(stalled.created.length,0);
 }finally{stalled.close();timers.restore()}
});


for(const action of ['auto','get','probe'])test(`highlight survives deliberate live preemption beyond its watchdog (${action})`,async()=>{
 let heldAt,spent=0;
 const bulkNow=()=>((heldAt??h.clock)-spent);
 const policy=action==='probe'?{decide:()=>({allowed:true,reservationId:1,probeTimeoutMs:20000}),
  begin:()=>true,settle:()=>true,cancel:()=>true}:undefined;
 const h=setup(1,policy,{bulkClock:()=>bulkNow}),t=fakeTimers(h),d=deferred();
 try{
  let signal,progress;
  h.download=(_id,s,p)=>{signal=s;progress=p;return d.promise};
  if(action==='get')h.viewer.request('c0','get');else h.viewer.start('highlights');
  await tick();assert(signal);
  t.advance(1000);
  progress({clipId:'c0',verifiedBytes:64,totalBytes:1024,source:'peer'});
  heldAt=h.clock;
  t.advance(55000);
  assert.equal(signal.aborted,false);
  spent+=h.clock-heldAt;heldAt=undefined;
  t.advance(1000);
  progress({clipId:'c0',verifiedBytes:1024,totalBytes:1024,source:'peer'});
  d.resolve([Uint8Array.of(1)]);await tick();
  assert.equal(signal.aborted,false);
  if(action==='get')assert(h.statuses.includes('Clip ready. Press Play in the timeline.'));
  else assert.equal(h.created.length,1);
 }finally{h.close();t.restore();}
});
