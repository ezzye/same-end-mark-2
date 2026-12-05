import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['src/clip-picture-viewer.ts'],bundle:true,format:'esm',write:false});
const {createClipPictureViewer}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
// Synthetic envelope; tests exercise scheduling and validation, not actual JPEG decode.
const seg=(m,d)=>[255,m,(d.length+2)>>8,(d.length+2)&255,...d],table=[0,1,...Array(15).fill(0),0];
const bytes=Uint8Array.from([255,216,...seg(0xdb,[0,...Array(64).fill(1)]),...seg(0xc4,[...table,16,...table.slice(1)]),...seg(0xc0,[8,0,18,0,32,1,1,17,0]),...seg(0xda,[1,1,0,0,63,0]),1,255,217]);
const tick=()=>new Promise(r=>setImmediate(r));
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
function setup(n=5,options={}){
 const h={cards:Array.from({length:n},(_,i)=>({clipId:`c${i}`,signature:`s${i}`,issuedAtMs:i,expiresAtMs:Date.now()+60000,width:32,height:18,imageDescriptor:{lengthBytes:bytes.length}})),downloads:[],revoked:[],created:[],closed:0,peers:1,current:true,status:[],changes:0};
 const oldURL=globalThis.URL,oldBitmap=globalThis.createImageBitmap;
 globalThis.URL={createObjectURL(){const u=`blob:${h.created.length}`;h.created.push(u);return u},revokeObjectURL(u){h.revoked.push(u)}};
 globalThis.createImageBitmap=async()=>({width:32,height:18,close(){h.closed++}});
 h.download=async id=>{h.downloads.push(id);return bytes};
 const viewer=createClipPictureViewer({cards:()=>h.cards,available:id=>options.available?options.available(id):h.peers,has:()=>!!options.local,delivery:options.delivery,download:(id,signal,localOnly)=>h.download(id,signal,localOnly),current:()=>h.current,holdRemoteAutomatic:options.holdRemoteAutomatic,changed:()=>{h.changes++},status:s=>h.status.push(s)});
 h.restore=()=>{viewer.clear();globalThis.URL=oldURL;globalThis.createImageBitmap=oldBitmap};return {h,viewer};
}
test('live picture delays automatic clip pictures while explicit loading still works',async()=>{
 let hold=true;
 const {h,viewer}=setup(2,{holdRemoteAutomatic:()=>hold});
 try{
  viewer.enableAuto(true);await tick();assert.deepEqual(h.downloads,[]);
  await viewer.open('c0');assert.deepEqual(h.downloads,['c0']);
  hold=false;viewer.refresh();await tick();assert.deepEqual(h.downloads,['c0','c1']);
 }finally{h.restore()}
});
test('manual pending request takes priority over automatic download',async()=>{const {h,viewer}=setup();try{const d=deferred();h.download=(id,signal)=>{h.downloads.push(id);if(id==='c4')return d.promise;return Promise.resolve(bytes)};viewer.enableAuto(true);await tick();const p=viewer.open('c0');await tick();assert.deepEqual(h.downloads,['c4']);d.resolve(bytes);await p;assert.deepEqual(h.downloads.slice(0,2),['c4','c0']);await tick();assert(viewer.get('c0'));assert.equal(h.created.includes('blob:0'),true)}finally{h.restore()}});
test('rejects corrupt data and mismatched bitmap, caches failure until manual retry',async()=>{const {h,viewer}=setup(1);try{h.download=async id=>{h.downloads.push(id);return Uint8Array.of(1)};viewer.enableAuto(true);for(let i=0;i<5;i++)await tick();assert.equal(h.downloads.length,1);assert.equal(h.created.length,0);globalThis.createImageBitmap=async()=>({width:33,height:18,close(){h.closed++}});h.download=async id=>{h.downloads.push(id);return bytes};await viewer.open('c0');assert.equal(h.closed,1);assert.equal(h.created.length,0);assert.equal(h.status.length,1)}finally{h.restore()}});
test('clear cancels and closes late bitmap without creating a URL',async()=>{const {h,viewer}=setup(1);try{const d=deferred();globalThis.createImageBitmap=()=>d.promise;const p=viewer.open('c0');await tick();viewer.clear();await p;d.resolve({width:32,height:18,close(){h.closed++}});await tick();assert.equal(h.closed,1);assert.equal(h.created.length,0)}finally{h.restore()}});
test('availability change permits a single retry after failure',async()=>{const {h,viewer}=setup(1);try{h.download=async id=>{h.downloads.push(id);throw Error('bad')};viewer.enableAuto(true);for(let i=0;i<4;i++)await tick();assert.equal(h.downloads.length,1);h.peers=2;viewer.refresh();for(let i=0;i<4;i++)await tick();assert.equal(h.downloads.length,2)}finally{h.restore()}});
test('disabling auto aborts an automatic request and does not restart it',async()=>{const {h,viewer}=setup(1);try{const d=deferred();let signal;h.download=(id,s)=>{h.downloads.push(id);signal=s;return d.promise};viewer.enableAuto(true);await tick();viewer.enableAuto(false);assert(signal.aborted);d.resolve(bytes);for(let i=0;i<4;i++)await tick();assert.equal(h.downloads.length,1);assert.equal(h.created.length,0)}finally{h.restore()}});
test('latest pending manual request replaces earlier one',async()=>{const {h,viewer}=setup(3);try{const d=deferred();h.download=(id)=>{h.downloads.push(id);return id==='c0'?d.promise:Promise.resolve(bytes)};const first=viewer.open('c0');await tick();const second=viewer.open('c1');const third=viewer.open('c2');await second;d.resolve(bytes);await first;await third;assert.deepEqual(h.downloads,['c0','c2']);assert(viewer.get('c2'))}finally{h.restore()}});
test('card replacement during decode cannot create a URL',async()=>{const {h,viewer}=setup(1);try{const d=deferred();globalThis.createImageBitmap=()=>d.promise;const p=viewer.open('c0');await tick();h.cards[0]={...h.cards[0],signature:'new'};d.resolve({width:32,height:18,close(){h.closed++}});await p;assert.equal(h.closed,1);assert.equal(h.created.length,0)}finally{h.restore()}});

test('expiry refresh revokes and emits one display update',async()=>{const {h,viewer}=setup(1);try{await viewer.open('c0');await tick();const before=h.changes;h.cards[0].expiresAtMs=0;viewer.refresh();assert.equal(viewer.get('c0'),undefined);assert.equal(h.revoked.length,1);assert.equal(h.changes,before+1);viewer.refresh();assert.equal(h.changes,before+1)}finally{h.restore()}});

test('a successful manual retry clears the earlier picture failure status',async()=>{const {h,viewer}=setup(1);try{globalThis.createImageBitmap=async()=>{throw Error('decode failed')};await viewer.open('c0');assert(h.status.at(-1).includes('unavailable'));globalThis.createImageBitmap=async()=>({width:32,height:18,close(){h.closed++}});await viewer.open('c0');assert(viewer.get('c0'));assert.equal(h.status.at(-1),'')}finally{h.restore()}});
test('demand loading waits for the selected picture and gives that request its own busy state',async()=>{
 const {h,viewer}=setup(2);
 try{
  const transfer=deferred();
  h.download=id=>{h.downloads.push(id);return transfer.promise};
  viewer.enableAuto(false);
  viewer.refresh();
  await tick();
  assert.deepEqual(h.downloads,[]);
  const open=viewer.open('c0');
  assert.equal(viewer.busyFor('c0'),true);
  await tick();
  assert.equal(viewer.busyFor('c0'),true);
  assert.equal(viewer.busyFor('c1'),false);
  transfer.resolve(bytes);
  await open;
  assert.deepEqual(h.downloads,['c0']);
  assert.equal(viewer.busyFor('c0'),false);
  assert(viewer.get('c0'));
 }finally{h.restore()}
});
test('repeated replay does not clear failure suppression; changed availability allows retry',async()=>{const {h,viewer}=setup(2);try{h.download=async id=>{h.downloads.push(id);if(id==='c0')throw Error('bad');return bytes};viewer.enableAuto(true);await tick();viewer.showReplay('c0');for(let i=0;i<5;i++)await tick();for(let i=0;i<20;i++)viewer.showReplay('c0');for(let i=0;i<5;i++)await tick();assert.equal(h.downloads.filter(x=>x==='c0').length,1);h.peers=2;viewer.refresh();for(let i=0;i<5;i++)await tick();assert.equal(h.downloads.filter(x=>x==='c0').length,2)}finally{h.restore()}});

test('automatic picture admission denial stays retryable and started work settles on abort',async()=>{
 let allowed=false,started=0,settled=0;const policy={decide:()=>allowed?{allowed:true,reservationId:5,probeTimeoutMs:10000}:{allowed:false,retryAtMs:performance.now()+60000},begin:()=>{started++;return true},settle:()=>{settled++;return true},cancel:()=>true};
 const {h,viewer}=setup(1,{delivery:()=>policy});try{const d=deferred();h.download=()=>d.promise;viewer.enableAuto(true);await tick();assert.equal(started,0);
 allowed=true;viewer.refresh();await tick();assert.equal(started,1);viewer.enableAuto(false);await tick();assert.equal(settled,1);d.resolve(bytes);await tick();assert.equal(h.created.length,0);
 }finally{h.restore()}
});
test('automatic cached picture uses local-only path without admission',async()=>{
 let localOnly=false;const policy={decide:({local})=>({allowed:local}),begin:()=>{throw Error('local begin')},settle:()=>{},cancel:()=>{}};
 const {h,viewer}=setup(1,{delivery:()=>policy,local:true});try{h.download=async(_id,_signal,local)=>{localOnly=local;return bytes};viewer.enableAuto(true);for(let i=0;i<4;i++)await tick();assert(localOnly);assert(viewer.get('c0'));}finally{h.restore()}
});

test('same picture supplier retries after backoff and recovers without availability change',async()=>{
 const oldNow=Date.now;let time=oldNow(),attempts=0;Date.now=()=>time;const {h,viewer}=setup(1);try{
 h.download=async()=>{attempts++;if(attempts===1)throw Error('temporary');return bytes};viewer.enableAuto(true);await tick();assert.equal(attempts,1);
 time+=4999;viewer.refresh();await tick();assert.equal(attempts,1);time++;viewer.refresh();for(let i=0;i<4;i++)await tick();assert.equal(attempts,2);assert(viewer.get('c0'));
 }finally{h.restore();Date.now=oldNow}
});

test('normally admitted automatic image can finish after ten seconds and remains bounded at sixty',async()=>{
 const oldSet=globalThis.setTimeout,oldClear=globalThis.clearTimeout,recorded=[];let next=0,time=0;
 const advance=ms=>{time+=ms;for(const t of recorded)if(!t.cleared&&t.due<=time){t.cleared=true;t.fn()}};
 globalThis.setTimeout=(fn,ms,...args)=>{if(ms===10000||ms===60000){const t={fake:++next,fn,ms,due:time+ms,cleared:false};recorded.push(t);return t}return oldSet(fn,ms,...args)};
 globalThis.clearTimeout=t=>{if(t?.fake)t.cleared=true;else oldClear(t)};
 const policy={decide:()=>({allowed:true,reservationId:7}),begin:()=>true,settle:()=>true,cancel:()=>true};
 const one=setup(1,{delivery:()=>policy});try{let signal;const d=deferred();one.h.download=(_id,s)=>{signal=s;return d.promise};one.viewer.enableAuto(true);await tick();
 assert.equal(recorded.at(-1).ms,60000);assert(!recorded.some(t=>t.ms===10000));advance(11000);assert.equal(signal.aborted,false);d.resolve(bytes);for(let i=0;i<4;i++)await tick();assert(one.viewer.get('c0'));assert.equal(signal.aborted,false);
 }finally{one.h.restore()}
 const two=setup(1,{delivery:()=>policy});try{let signal;const d=deferred();two.h.download=(_id,s)=>{signal=s;return d.promise};two.viewer.enableAuto(true);await tick();const timer=recorded.at(-1);assert.equal(timer.ms,60000);advance(60000);assert(signal.aborted);d.resolve(bytes);await tick();assert.equal(two.viewer.get('c0'),undefined);
 }finally{two.h.restore();globalThis.setTimeout=oldSet;globalThis.clearTimeout=oldClear}
});

test('both image versions retain their decoded pictures and use automatic delivery admission',async()=>{
 const decisions=[];const policy={decide:x=>{decisions.push(x);return {allowed:true,reservationId:decisions.length,probeTimeoutMs:10000}},begin:()=>true,settle:()=>{},cancel:()=>{}};
 const {h,viewer}=setup(4,{delivery:()=>policy});try{h.cards.push({...h.cards[3],version:'semk2-clip-still/2',signature:'extra',issuedAtMs:10,atMs:8,imageDescriptor:{lengthBytes:bytes.length,sha256:'a'.repeat(64)}});viewer.enableAuto(true);for(let i=0;i<12;i++)await tick();
 assert(h.downloads.includes('extra:c3:8:'+'a'.repeat(64)));assert(h.downloads.includes('c3'));assert.equal(h.created.length-h.revoked.length,5);assert.equal(decisions.length,5);assert(decisions.every(x=>x.kind==='image'));
 }finally{h.restore()}
});

test('automatic loading retains every valid picture across arrivals and revisits',async()=>{const {h,viewer}=setup(6);try{viewer.refresh();await tick();assert.equal(h.downloads.length,0);viewer.enableAuto(true);for(let i=0;i<20;i++)await tick();assert.equal(h.created.length,6);const original=viewer.get('c0').url;h.cards.push({...h.cards[0],clipId:'new',signature:'new',issuedAtMs:100});viewer.refresh();for(let i=0;i<10;i++)await tick();assert.equal(h.created.length,7);assert.equal(viewer.get('c0').url,original);assert.equal(h.revoked.length,0);viewer.showReplay('c0');await tick();assert.equal(h.downloads.filter(x=>x==='c0').length,1)}finally{h.restore()}});
test('suspend preserves cached images, cancels late work and resumes automatic loading',async()=>{const {h,viewer}=setup(2);try{await viewer.open('c0');const first=viewer.get('c0').url;const d=deferred();let signal;h.download=(id,s)=>{h.downloads.push(id);signal=s;return d.promise};viewer.enableAuto(true);await tick();viewer.suspend();h.current=false;viewer.refresh();assert(signal.aborted);assert.equal(viewer.get('c0').url,first);d.resolve(bytes);for(let i=0;i<5;i++)await tick();assert.equal(h.created.length,1);h.current=true;h.download=async id=>{h.downloads.push(id);return bytes};viewer.enableAuto(true);for(let i=0;i<8;i++)await tick();assert(viewer.get('c1'));assert.equal(viewer.get('c0').url,first)}finally{h.restore()}});
test('expired and replaced cards revoke pictures even detached; clear revokes all',async()=>{const {h,viewer}=setup(3);try{viewer.enableAuto(true);for(let i=0;i<12;i++)await tick();viewer.suspend();h.current=false;h.cards[0].expiresAtMs=0;h.cards[1]={...h.cards[1],signature:'replacement'};viewer.refresh();assert.equal(viewer.get('c0'),undefined);assert.equal(viewer.get('c1'),undefined);assert(viewer.get('c2'));assert.equal(h.revoked.length,2);viewer.clear();assert.equal(h.revoked.length,3)}finally{h.restore()}});
test('full room-bound cache pauses admission without revoking; invalidation admits new card',async()=>{const {h,viewer}=setup(65);try{viewer.enableAuto(true);for(let i=0;i<150;i++)await tick();assert.equal(h.created.length,64);assert.equal(h.revoked.length,0);assert.equal(h.downloads.length,64);const retained=viewer.get('c1').url;await viewer.open('c0');assert.equal(h.downloads.length,64);assert.equal(viewer.get('c1').url,retained);h.cards=h.cards.filter(c=>c.clipId!=='c64');viewer.refresh();for(let i=0;i<10;i++)await tick();assert(viewer.get('c0'));assert.equal(h.revoked.length,1);assert.equal(viewer.get('c1').url,retained)}finally{h.restore()}});
test('suspend fences late bitmap and keeps auto disabled after opted out',async()=>{const {h,viewer}=setup(1);try{const d=deferred();globalThis.createImageBitmap=()=>d.promise;viewer.enableAuto(true);await tick();viewer.suspend();h.current=false;d.resolve({width:32,height:18,close(){h.closed++}});for(let i=0;i<5;i++)await tick();assert.equal(h.closed,1);assert.equal(h.created.length,0);h.current=true;viewer.enableAuto(false);viewer.refresh();for(let i=0;i<5;i++)await tick();assert.equal(h.downloads.length,1)}finally{h.restore()}});

// The real policy is retained: fairness changes only which eligible image is offered.
const policyBundle=await build({entryPoints:['src/adaptive-delivery.ts'],bundle:true,format:'esm',write:false});const {AdaptiveDeliveryPolicy}=await import('data:text/javascript;base64,'+Buffer.from(policyBundle.outputFiles[0].text).toString('base64'));
test('newest initially wins but a waiting older image takes a later real recovery slot',async()=>{const oldPerf=globalThis.performance,oldNow=Date.now;let clock=0;globalThis.performance={now:()=>clock};Date.now=()=>1700000000000+clock;const policy=new AdaptiveDeliveryPolicy(),healthy=()=>policy.setLiveAudio({required:true,atMs:clock,bufferSeconds:4,stalled:false});healthy();const first=policy.decide({kind:'image',bytes:bytes.length,local:false,atMs:clock});assert.equal(first.reason,'recovery-probe');assert(policy.begin(first.reservationId,clock));assert(policy.settle(first.reservationId,clock,bytes.length));const {h,viewer}=setup(1,{delivery:()=>policy});try{h.cards[0].expiresAtMs=Date.now()+300000;clock=22000;healthy();viewer.enableAuto(true);await tick();assert.deepEqual(h.downloads,[]);clock=23000;healthy();h.cards.push({...h.cards[0],clipId:'newer',signature:'newer',issuedAtMs:2});viewer.refresh();await tick();clock=30000;healthy();viewer.refresh();for(let i=0;i<8;i++)await tick();assert.deepEqual(h.downloads,['newer']);clock=59000;healthy();h.cards.push({...h.cards[0],clipId:'newest',signature:'newest',issuedAtMs:3});viewer.refresh();await tick();assert.deepEqual(h.downloads,['newer']);clock=60000;healthy();viewer.refresh();for(let i=0;i<8;i++)await tick();assert.deepEqual(h.downloads,['newer','c0']);assert.equal(policy.liveAudioHealth(clock).required,true);assert.equal(policy.snapshot(clock).usedBytes,3*bytes.length)}finally{viewer.clear();h.restore();globalThis.performance=oldPerf;Date.now=oldNow}});
test('unavailable aged image cannot block an available image and retains its turn on availability',async()=>{const oldPerf=globalThis.performance;let clock=0;globalThis.performance={now:()=>clock};let available=false;const {h,viewer}=setup(1,{available:id=>id==='c0'?(available?1:0):1});try{viewer.enableAuto(true);await tick();clock=31000;h.cards.push({...h.cards[0],clipId:'new',signature:'new',issuedAtMs:2});viewer.refresh();for(let i=0;i<8;i++)await tick();assert.deepEqual(h.downloads,['new']);available=true;viewer.refresh();for(let i=0;i<8;i++)await tick();assert.deepEqual(h.downloads,['new','c0'])}finally{h.restore();globalThis.performance=oldPerf}});
test('expired aged image is removed before prioritisation',async()=>{const oldPerf=globalThis.performance;let clock=0;globalThis.performance={now:()=>clock};const {h,viewer}=setup(1,{available:id=>id==='c0'?0:1});try{viewer.enableAuto(true);await tick();clock=31000;h.cards[0].expiresAtMs=0;h.cards.push({...h.cards[0],clipId:'new',signature:'new',issuedAtMs:2,expiresAtMs:Date.now()+60000});viewer.refresh();for(let i=0;i<8;i++)await tick();assert.deepEqual(h.downloads,['new'])}finally{h.restore();globalThis.performance=oldPerf}});
test('aged retry respects failure backoff while another available picture proceeds',async()=>{const oldPerf=globalThis.performance,oldNow=Date.now;let clock=0;globalThis.performance={now:()=>clock};Date.now=()=>1700000000000+clock;let available=false,attempts=0;const {h,viewer}=setup(1,{available:id=>id==='c0'?(available?1:0):1});try{viewer.enableAuto(true);await tick();clock=31000;available=true;h.download=async id=>{h.downloads.push(id);if(id==='c0'&&attempts++===0)throw Error('controlled failure');return bytes};viewer.refresh();for(let i=0;i<5;i++)await tick();assert.deepEqual(h.downloads,['c0']);clock=32000;h.cards.push({...h.cards[0],clipId:'new',signature:'new',issuedAtMs:2});viewer.refresh();for(let i=0;i<8;i++)await tick();assert.deepEqual(h.downloads,['c0','new']);clock=36001;viewer.refresh();for(let i=0;i<8;i++)await tick();assert.deepEqual(h.downloads,['c0','new','c0']);assert(viewer.get('c0'))}finally{h.restore();globalThis.performance=oldPerf;Date.now=oldNow}});
test('real constrained policy denies aged large picture but admits smaller without extra charge; older retains next probe',async()=>{
 const oldPerf=globalThis.performance,oldNow=Date.now;let clock=0;globalThis.performance={now:()=>clock};Date.now=()=>1700000000000+clock;const policy=new AdaptiveDeliveryPolicy(),sink=policy.generationSink(),healthy=()=>policy.setLiveAudio({required:true,atMs:clock,bufferSeconds:4,stalled:false});
 const emit=(kind,at,remote)=>sink.consume({kind,id:1,atMs:at,startedAtMs:0,expectedBytes:18500,remoteVerifiedBytes:remote,pathEpoch:0});emit('start',0,0);clock=1000;emit('complete',1000,18500);healthy();assert.equal(policy.snapshot(clock).estimatedBytesPerSecond,18500);
 const takeProbe=()=>{const d=policy.decide({kind:'image',bytes:48000,local:false,atMs:clock});assert.equal(d.reason,'recovery-probe');assert(policy.begin(d.reservationId,clock));assert(policy.settle(d.reservationId,clock,0))};takeProbe();
 const calls={begin:0,decisions:[]},wrapped={decide:x=>{const d=policy.decide(x);calls.decisions.push({bytes:x.bytes,allowed:d.allowed,reason:d.reason});return d},begin:(...x)=>{calls.begin++;return policy.begin(...x)},cancel:id=>policy.cancel(id),settle:(...x)=>policy.settle(...x)};const {h,viewer}=setup(1,{delivery:()=>wrapped});
 const jpeg=size=>Uint8Array.from([...bytes.slice(0,-2),...Array(size-bytes.length).fill(0),255,217]);h.cards[0].imageDescriptor.lengthBytes=48000;h.cards[0].expiresAtMs=Date.now()+300000;h.download=async id=>{h.downloads.push(id);return jpeg(id==='c0'?48000:10000)};
 try{clock=2000;healthy();viewer.enableAuto(true);await tick();assert.deepEqual(h.downloads,[]);clock=31900;healthy();takeProbe();clock=32000;healthy();h.cards.push({...h.cards[0],clipId:'small',signature:'small',issuedAtMs:2,imageDescriptor:{lengthBytes:10000}});viewer.refresh();for(let i=0;i<8;i++)await tick();assert.deepEqual(h.downloads,['small']);const tail=calls.decisions.slice(-3);assert(tail.some(x=>x.bytes===48000&&!x.allowed&&x.reason==='delivery-budget'));assert(tail.some(x=>x.bytes===10000&&x.allowed&&x.reason==='measured-delivery'));assert.equal(calls.begin,1);assert.equal(policy.snapshot(clock).usedBytes,106000);assert.equal(policy.liveAudioHealth(clock).reserveBytesPerSecond,18000);
 clock=61900;healthy();viewer.refresh();for(let i=0;i<8;i++)await tick();assert.deepEqual(h.downloads,['small','c0']);assert.equal(calls.begin,2);assert.equal(policy.snapshot(clock).usedBytes,154000);
 }finally{h.restore();globalThis.performance=oldPerf;Date.now=oldNow}
});
