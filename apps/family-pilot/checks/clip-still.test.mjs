import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto,createHash} from 'node:crypto';
import {build} from 'esbuild';
import 'fake-indexeddb/auto';
Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
const built=await build({stdin:{contents:"export * from './src/social-feed-disk';export * from './src/clip-still-room';export * from './src/clip-still-contract';export * from './src/clip-contract';export * from './src/authority';export * from './src/object-integrity';",resolveDir:process.cwd(),sourcefile:'still-test.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createSourceIdentity,randomKey,signClipCard,signClipStillCard,validateClipStillCard,createClipStillRoom,buildObjectInfo,stillId,openSocialFeedDisk,deleteSocialFeedDisk}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const jpeg=Uint8Array.from(Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDi6KKK+ZP3E//Z','base64'));
const sha=(algorithm,data)=>createHash(algorithm).update(data).digest('hex');
async function fixture(){const identity=await createSourceIdentity(),now=Date.now();const card=await signClipCard({type:'clip-card',version:'semk2-clip/1',roomId:'room',sourceKey:identity.publicKey,clipId:randomKey(),caption:'label',issuedAtMs:now,expiresAtMs:now+30000,durationMs:20000,totalBytes:100,objectCount:2,manifest:{kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'application/vnd.same-end.clip+json',codecConfigId:'clip-manifest/1',lengthBytes:120,infoHash:'a'.repeat(40),sha256:'b'.repeat(64)}},identity.privateKey);return {identity,card}}
function engine(shared){return {async put(x){const {bytes,...d}=x;const {info}=await buildObjectInfo(bytes);const descriptor={...d,lengthBytes:bytes.length,infoHash:sha('sha1',info),sha256:sha('sha256',bytes)};shared.set(descriptor.infoHash,bytes.slice());return descriptor},async fetch(d,peers){assert(peers.length);return shared.get(d.infoHash).slice()},drop(){},peek(h){return shared.has(h)},has(h){return shared.has(h)}}}
function setup(card,engine,privateKey,wire,cardFn=()=>card){return {roomId:card.roomId,sourceKey:card.sourceKey,engine,privateKey,current:()=>true,peers:()=>['p'],send:(_p,r)=>{wire.push(r);return true},canForward:()=>true,changed:()=>{},card:cardFn}}
test('signed still binds clip, image, dimensions and time; no inline bytes',async()=>{const {identity,card}=await fixture(),wire=[],room=createClipStillRoom();room.attach(setup(card,engine(new Map()),identity.privateKey,wire));const still=await room.publish(card,{bytes:jpeg,width:2,height:2,atMs:100},new AbortController().signal);assert.equal(validateClipStillCard(still,card.roomId,card.sourceKey,card),still);assert(Buffer.byteLength(JSON.stringify(still))<=4096);assert(!JSON.stringify(still).includes(Buffer.from(jpeg).toString('base64')));for(const bad of [{...still,width:3},{...still,manifestSha256:'f'.repeat(64)},{...still,atMs:card.durationMs},{...still,expiresAtMs:card.expiresAtMs+1},{...still,imageDescriptor:{...still.imageDescriptor,lengthBytes:49153}},{...still,signature:'bad'}])assert.throws(()=>validateClipStillCard(bad,card.roomId,card.sourceKey,card));const unsigned={...still,atMs:card.durationMs};delete unsigned.signature;assert.throws(()=>validateClipStillCard({...unsigned,signature:still.signature},card.roomId,card.sourceKey,card));await assert.rejects(room.publish(card,{bytes:jpeg,width:2,height:2,atMs:0},new AbortController().signal));});
test('late join requests metadata, downloads from explicit supplier, and can relay after host leaves',async()=>{const {identity,card}=await fixture(),shared=new Map(),hostWire=[],viewerWire=[],host=createClipStillRoom(),viewer=createClipStillRoom(),eng=engine(shared);host.attach(setup(card,eng,identity.privateKey,hostWire));await host.publish(card,{bytes:jpeg,width:2,height:2,atMs:1},new AbortController().signal);let known;viewer.attach(setup(card,eng,undefined,viewerWire,()=>known));viewer.receive('p',hostWire[0]);assert.equal(viewer.list().length,0);known=card;viewer.request('p',card.clipId);host.receive('p',viewerWire.pop());await new Promise(r=>setTimeout(r,10));for(const raw of hostWire.slice(2))viewer.receive('p',raw);assert.equal(viewer.list().length,1);assert.equal(viewer.available(card.clipId),1);assert.deepEqual(await viewer.download(card.clipId,new AbortController().signal),jpeg);host.detach();assert(viewer.canServeHash(viewer.list()[0].imageDescriptor.infoHash));assert.deepEqual((await viewer.loadObject(viewer.list()[0].imageDescriptor.infoHash)).bytes,jpeg);});
test('corruption, wrong dimensions, cancellation and expiry never commit',async()=>{const {identity,card}=await fixture(),shared=new Map(),wire=[],host=createClipStillRoom(),eng=engine(shared);host.attach(setup(card,eng,identity.privateKey,wire));await assert.rejects(host.publish(card,{bytes:jpeg,width:3,height:2,atMs:1},new AbortController().signal));const still=await host.publish(card,{bytes:jpeg,width:2,height:2,atMs:1},new AbortController().signal);const viewer=createClipStillRoom();viewer.attach(setup(card,eng,undefined,[]));viewer.receive('p',JSON.stringify(still));viewer.receive('p',JSON.stringify({type:'clip-still-have',clipIds:[card.clipId]}));shared.set(still.imageDescriptor.infoHash,new Uint8Array(jpeg.length));await assert.rejects(viewer.download(card.clipId,new AbortController().signal));assert.equal(viewer.has(card.clipId),false);const ac=new AbortController();ac.abort();await assert.rejects(viewer.download(card.clipId,ac.signal));const old=Date.now;try{Date.now=()=>card.expiresAtMs;assert.equal(viewer.list().length,0);assert.equal(host.has(card.clipId),false)}finally{Date.now=old}});
test('detach fences delayed fetch, same-room rejoin can retry, and relay opt-out denies serving',async()=>{const {identity,card}=await fixture(),shared=new Map(),wire=[],host=createClipStillRoom(),base=engine(shared);host.attach(setup(card,base,identity.privateKey,wire));const still=await host.publish(card,{bytes:jpeg,width:2,height:2,atMs:1},new AbortController().signal);let release;const delayed={...base,fetch:async()=>new Promise(r=>{release=()=>r(jpeg.slice())})};const room=createClipStillRoom(),incoming=[];const context=setup(card,delayed,undefined,incoming);room.attach(context);room.receive('p',JSON.stringify(still));room.receive('p',JSON.stringify({type:'clip-still-have',clipIds:[card.clipId]}));const old=room.download(card.clipId,new AbortController().signal);room.detach();room.attach({...context,engine:base});room.receive('p',JSON.stringify({type:'clip-still-have',clipIds:[card.clipId]}));assert.deepEqual(await room.download(card.clipId,new AbortController().signal),jpeg);release();await assert.rejects(old);assert(room.has(card.clipId));room.detach();room.attach({...context,engine:base,canForward:()=>false});assert.equal(room.canServeHash(still.imageDescriptor.infoHash),false);assert.equal(await room.authorizeObject(still.imageDescriptor.infoHash),false);assert.equal(await room.loadObject(still.imageDescriptor.infoHash),undefined);room.clear();assert.equal(room.list().length,0)});
test('queued pacing timers are cancelled on peer, detach, clear and rebind',async()=>{const {identity,card}=await fixture(),wire=[],room=createClipStillRoom(),context=setup(card,engine(new Map()),identity.privateKey,wire);room.attach(context);await room.publish(card,{bytes:jpeg,width:2,height:2,atMs:1},new AbortController().signal);const realSet=globalThis.setTimeout,realClear=globalThis.clearTimeout,active=new Set();globalThis.setTimeout=(fn,ms,...args)=>{let id;id=realSet(()=>{active.delete(id);fn(...args)},ms);active.add(id);return id};globalThis.clearTimeout=id=>{active.delete(id);return realClear(id)};try{for(const cleanup of [()=>room.forgetPeer('p'),()=>room.detach(),()=>room.attach(context),()=>room.clear()]){room.attach(context);room.receive('p',JSON.stringify({type:'clip-still-want',clipId:card.clipId}));room.receive('p',JSON.stringify({type:'clip-still-want',clipId:card.clipId}));assert(active.size>0);cleanup();assert.equal(active.size,0);await Promise.resolve()} }finally{for(const id of active)realClear(id);globalThis.setTimeout=realSet;globalThis.clearTimeout=realClear}});
test('read paths preserve immutable accepted cards and purge on binding or expiry changes',async()=>{const {identity,card}=await fixture(),wire=[],room=createClipStillRoom();let live=card;room.attach(setup(card,engine(new Map()),identity.privateKey,wire,()=>live));const still=await room.publish(card,{bytes:jpeg,width:2,height:2,atMs:1},new AbortController().signal);const accepted=room.list()[0];assert(Object.isFrozen(accepted));assert(Object.isFrozen(accepted.imageDescriptor));for(let i=0;i<20;i++){assert(room.has(card.clipId));assert.equal(room.list()[0],accepted);assert(room.canServeHash(still.imageDescriptor.infoHash));assert.equal(room.available(card.clipId),0)}live={...card,signature:'different'};assert.equal(room.list().length,0);assert.equal(room.has(card.clipId),false);});
test('queued frames are checked again at send time for expiry and forwarding',async()=>{const {identity,card}=await fixture(),wire=[],room=createClipStillRoom();let forward=true,live=card;room.attach({...setup(card,engine(new Map()),identity.privateKey,wire,()=>live),canForward:()=>forward});const still=await room.publish(card,{bytes:jpeg,width:2,height:2,atMs:1},new AbortController().signal),raw=JSON.stringify(still),have=JSON.stringify({type:'clip-still-have',clipIds:[card.clipId]});assert(room.canSend('p',raw));assert(room.canSend('p',have));assert(!room.canSend('unknown',raw));assert(!room.canSend('p',JSON.stringify({...still,width:3})));forward=false;assert(!room.canSend('p',have));assert(room.canSend('p',raw));const viewer=createClipStillRoom();viewer.attach({...setup(card,engine(new Map()),undefined,[],()=>live),canForward:()=>forward});viewer.receive('p',raw);assert(!viewer.canSend('p',raw));assert(!viewer.canSend('p',have));assert(viewer.canSend('p',JSON.stringify({type:'clip-still-hello'})));assert(viewer.canSend('p',JSON.stringify({type:'clip-still-want',clipId:card.clipId})));const old=Date.now;try{Date.now=()=>card.expiresAtMs;assert(!room.canSend('p',raw));assert(!room.canSend('p',have));assert(!viewer.canSend('p',JSON.stringify({type:'clip-still-want',clipId:card.clipId})));assert(viewer.canSend('p',JSON.stringify({type:'clip-still-hello'})))}finally{Date.now=old}});

test('local-only still cannot fall back to an available remote supplier',async()=>{
 const {identity,card}=await fixture(), shared=new Map(), wire=[], host=createClipStillRoom(), viewer=createClipStillRoom(), base=engine(shared);let fetches=0;
 host.attach(setup(card,base,identity.privateKey,wire));const still=await host.publish(card,{bytes:jpeg,width:2,height:2,atMs:1},new AbortController().signal);
 viewer.attach(setup(card,{...base,fetch:async(...args)=>{fetches++;return base.fetch(...args)}},undefined,[]));viewer.receive('p',JSON.stringify(still));viewer.receive('p',JSON.stringify({type:'clip-still-have',clipIds:[card.clipId]}));
 await assert.rejects(viewer.download(card.clipId,new AbortController().signal,true),/no longer local/);assert.equal(fetches,0);
 assert.deepEqual(await viewer.download(card.clipId,new AbortController().signal),jpeg);assert.equal(fetches,1);
 assert.deepEqual(await viewer.download(card.clipId,new AbortController().signal,true),jpeg);assert.equal(fetches,1);host.clear();viewer.clear();
});

test('v2 requires peer capability, binds the parent and keeps two distinct bounded identities',async()=>{
 const {identity,card}=await fixture(),shared=new Map(),wire=[],host=createClipStillRoom(),viewer=createClipStillRoom(),eng=engine(shared);
 host.attach(setup(card,eng,identity.privateKey,wire));viewer.attach(setup(card,eng,undefined,[]));
 const first=await host.publish(card,{bytes:jpeg,width:2,height:2,atMs:100},new AbortController().signal);
 const distinct=Uint8Array.from([255,216,255,254,0,3,1,...jpeg.slice(2)]);
 const second=await host.publish(card,{bytes:distinct,width:2,height:2,atMs:12000},new AbortController().signal,()=>true,true);
 assert.equal(second.type,'clip-still-v2-card');assert.equal(second.version,'semk2-clip-still/2');assert.notEqual(first.imageDescriptor.sha256,second.imageDescriptor.sha256);
 assert.equal(wire.some(x=>JSON.parse(x).type==='clip-still-v2-card'),false);
 assert.throws(()=>validateClipStillCard({...second,type:'clip-still-card',version:'semk2-clip-still/1'},card.roomId,card.sourceKey,card));
 for(const change of [{manifestSha256:'f'.repeat(64)},{atMs:card.durationMs},{expiresAtMs:card.expiresAtMs+1},{signature:'bad'}])assert.throws(()=>validateClipStillCard({...second,...change},card.roomId,card.sourceKey,card));
 viewer.receive('p',JSON.stringify(first));viewer.receive('p',JSON.stringify(second));assert.equal(viewer.list().length,1);
 viewer.receive('p',JSON.stringify({type:'clip-still-v2-hello'}));viewer.receive('p',JSON.stringify(second));assert.equal(viewer.list().length,2);
 viewer.receive('p',JSON.stringify({type:'clip-still-v2-have',imageIds:[stillId(second)]}));assert.equal(viewer.available(stillId(second)),1);
 assert.deepEqual(await viewer.download(stillId(second),new AbortController().signal),distinct);
 await assert.rejects(host.publish(card,{bytes:distinct,width:2,height:2,atMs:13000},new AbortController().signal,()=>true,true));
 host.receive('p',JSON.stringify({type:'clip-still-v2-hello'}));assert(host.canSend('p',JSON.stringify(second)));
 host.forgetPeer('p');assert(!host.canSend('p',JSON.stringify(second)));host.clear();viewer.clear();
});

test('a withdrawn page photo stops serving while an independent photo shares the same bytes',async()=>{
 const {identity,card}=await fixture(),{signature,...unsigned}=card;
 const other=await signClipCard({...unsigned,clipId:randomKey()},identity.privateKey);
 const parents=new Map([[card.clipId,card],[other.clipId,other]]),removed=new Set(),room=createClipStillRoom();
 room.attach({...setup(card,engine(new Map()),identity.privateKey,[],id=>parents.get(id)),canOfferPost:id=>!removed.has(id)});
 try{
  const input={bytes:jpeg,width:2,height:2,atMs:100},signal=new AbortController().signal;
  const a=await room.publish(card,input,signal),b=await room.publish(other,input,signal);
  const hash=a.imageDescriptor.infoHash;
  assert.equal(hash,b.imageDescriptor.infoHash);
  assert.equal(room.canSend('p',JSON.stringify(a)),true);
  removed.add(stillId(a));
  assert.equal(room.canSend('p',JSON.stringify(a)),false);
  assert.equal(room.canSend('p',JSON.stringify(b)),true);
  assert.deepEqual((await room.loadObject(hash)).bytes,jpeg);
  removed.add(stillId(b));
  assert.equal(await room.authorizeObject(hash),false);
  assert.equal(await room.loadObject(hash),undefined);
 }finally{room.clear();}
});

test('extra picture rejects duplicate sample time and duplicate image content',async()=>{
 const {identity,card}=await fixture(),room=createClipStillRoom();room.attach(setup(card,engine(new Map()),identity.privateKey,[]));
 await room.publish(card,{bytes:jpeg,width:2,height:2,atMs:100},new AbortController().signal);
 await assert.rejects(room.publish(card,{bytes:jpeg,width:2,height:2,atMs:100},new AbortController().signal,()=>true,true));
 await assert.rejects(room.publish(card,{bytes:jpeg,width:2,height:2,atMs:500},new AbortController().signal,()=>true,true));
 assert.equal(room.list().length,1);room.clear();
});

test('v1 and v2 share the 64 card ceiling and 20 extra ceiling',async()=>{
 const {identity,card:base}=await fixture(),cards=new Map(),room=createClipStillRoom(),eng=engine(new Map());
 room.attach({...setup(base,eng,identity.privateKey,[]),card:id=>cards.get(id)});
 const signal=new AbortController().signal,distinct=Uint8Array.from([255,216,255,254,0,3,1,...jpeg.slice(2)]);
 for(let i=0;i<44;i++){
  const {signature,...unsigned}=base;const card=await signClipCard({...unsigned,clipId:randomKey()},identity.privateKey);cards.set(card.clipId,card);
  await room.publish(card,{bytes:jpeg,width:2,height:2,atMs:100},signal);
  if(i<20)await room.publish(card,{bytes:distinct,width:2,height:2,atMs:10000},signal,()=>true,true);
  if(i===20){await new Promise(r=>setTimeout(r,3));await room.publish(card,{bytes:distinct,width:2,height:2,atMs:10000},signal,()=>true,true)}
 }
 assert.equal(room.list().length,64);assert.equal(room.list().filter(x=>x.version==='semk2-clip-still/2').length,20);
 const {signature,...unsigned}=base,overflow=await signClipCard({...unsigned,clipId:randomKey()},identity.privateKey);cards.set(overflow.clipId,overflow);
 await assert.rejects(room.publish(overflow,{bytes:jpeg,width:2,height:2,atMs:100},signal));room.clear();
});

test('untrusted v2 inventory cannot claim an unknown asset or bypass negotiation',async()=>{
 const {identity,card}=await fixture(),shared=new Map(),host=createClipStillRoom(),viewer=createClipStillRoom();host.attach(setup(card,engine(shared),identity.privateKey,[]));viewer.attach(setup(card,engine(shared),undefined,[]));
 const first=await host.publish(card,{bytes:jpeg,width:2,height:2,atMs:1},new AbortController().signal),second={...first,version:'semk2-clip-still/2'};viewer.receive('p',JSON.stringify(first));
 viewer.receive('p',JSON.stringify({type:'clip-still-v2-have',imageIds:[stillId(second)]}));assert.equal(viewer.available('unknown'),0);
 viewer.receive('p',JSON.stringify({type:'clip-still-v2-hello'}));viewer.receive('p',JSON.stringify({type:'clip-still-v2-have',imageIds:[stillId(second)]}));assert.equal(viewer.available('unknown'),0);
 assert.equal(viewer.canSend('p',JSON.stringify({type:'clip-still-v2-have',imageIds:[stillId(second)]})),false);host.clear();viewer.clear();
});

test('late parent and first metadata permit later v2 retry; reconnect renegotiates capability',async()=>{
 const {identity,card}=await fixture(),shared=new Map(),host=createClipStillRoom(),viewer=createClipStillRoom(),wire=[],eng=engine(shared);let known;
 host.attach(setup(card,eng,identity.privateKey,wire));const first=await host.publish(card,{bytes:jpeg,width:2,height:2,atMs:100},new AbortController().signal);
 const distinct=Uint8Array.from([255,216,255,254,0,3,1,...jpeg.slice(2)]),second=await host.publish(card,{bytes:distinct,width:2,height:2,atMs:15000},new AbortController().signal,()=>true,true);
 viewer.attach(setup(card,eng,undefined,[],()=>known));viewer.receive('p',JSON.stringify({type:'clip-still-v2-hello'}));viewer.receive('p',JSON.stringify(second));assert.equal(viewer.list().length,0);
 known=card;viewer.receive('p',JSON.stringify(second));assert.equal(viewer.list().length,0);viewer.receive('p',JSON.stringify(first));viewer.receive('p',JSON.stringify(second));assert.equal(viewer.list().length,2);
 viewer.forgetPeer('p');viewer.receive('p',JSON.stringify({type:'clip-still-v2-have',imageIds:[stillId(second)]}));assert.equal(viewer.available(stillId(second)),0);
 viewer.receive('p',JSON.stringify({type:'clip-still-v2-hello'}));viewer.receive('p',JSON.stringify({type:'clip-still-v2-have',imageIds:[stillId(second)]}));assert.equal(viewer.available(stillId(second)),1);
 known={...card,signature:'changed'};assert.equal(viewer.list().length,0);host.clear();viewer.clear();
});

test('cancelled same-hash fetch cannot drop another in-flight picture',async()=>{
 const {identity,card:a}=await fixture(),{signature,...unsigned}=a,b=await signClipCard({...unsigned,clipId:randomKey()},identity.privateKey),parents=new Map([[a.clipId,a],[b.clipId,b]]),shared=new Map(),base=engine(shared),host=createClipStillRoom(),viewer=createClipStillRoom(),pending=[],drops=[];
 const signal=new AbortController().signal;host.attach({...setup(a,base,identity.privateKey,[]),card:id=>parents.get(id)});
 const first=await host.publish(a,{bytes:jpeg,width:2,height:2,atMs:1},signal),second=await host.publish(b,{bytes:jpeg,width:2,height:2,atMs:2},signal);
 assert.equal(first.imageDescriptor.infoHash,second.imageDescriptor.infoHash);
 viewer.attach({...setup(a,{...base,fetch:()=>new Promise(resolve=>pending.push(resolve)),drop:hash=>drops.push(hash)},undefined,[]),card:id=>parents.get(id)});
 for(const c of [first,second])viewer.receive('p',JSON.stringify(c));viewer.receive('p',JSON.stringify({type:'clip-still-have',clipIds:[a.clipId,b.clipId]}));
 const cancelled=new AbortController(),one=viewer.download(a.clipId,cancelled.signal),two=viewer.download(b.clipId,signal);cancelled.abort();pending[0](jpeg.slice());await assert.rejects(one);assert.deepEqual(drops,[]);
 pending[1](jpeg.slice());assert.deepEqual(await two,jpeg);assert.deepEqual(drops,[]);assert(viewer.has(b.clipId));host.clear();viewer.clear();
});

test('v2 full image identity gates wants and inventory without trusting parent-only or forged identity',async()=>{
 const {identity,card}=await fixture(),shared=new Map(),host=createClipStillRoom(),viewer=createClipStillRoom(),eng=engine(shared),signal=new AbortController().signal;
 host.attach(setup(card,eng,identity.privateKey,[]));viewer.attach(setup(card,eng,undefined,[]));
 const first=await host.publish(card,{bytes:jpeg,width:2,height:2,atMs:100},signal),distinct=Uint8Array.from([255,216,255,254,0,3,1,...jpeg.slice(2)]),second=await host.publish(card,{bytes:distinct,width:2,height:2,atMs:12000},signal,()=>true,true),id=stillId(second);
 viewer.receive('p',JSON.stringify({type:'clip-still-v2-hello'}));viewer.receive('p',JSON.stringify(first));viewer.receive('p',JSON.stringify(second));
 for(const bad of [card.clipId,id.replace(':12000:',':12001:'),id.slice(0,-1)+(id.endsWith('f')?'e':'f')]){viewer.receive('p',JSON.stringify({type:'clip-still-v2-have',imageIds:[bad]}));assert.equal(viewer.available(id),0);assert(!viewer.canSend('p',JSON.stringify({type:'clip-still-v2-want',imageId:bad})))}
 assert(viewer.canSend('p',JSON.stringify({type:'clip-still-v2-want',imageId:id})));viewer.receive('p',JSON.stringify({type:'clip-still-v2-have',imageIds:[id]}));assert.equal(viewer.available(id),1);host.clear();viewer.clear();
});

test('capability arriving during paced initial announce triggers v2 resync',async()=>{
 const {identity,card}=await fixture(),wire=[],room=createClipStillRoom(),eng=engine(new Map()),signal=new AbortController().signal;room.attach(setup(card,eng,identity.privateKey,wire));
 await room.publish(card,{bytes:jpeg,width:2,height:2,atMs:100},signal);await room.publish(card,{bytes:Uint8Array.from([255,216,255,254,0,3,1,...jpeg.slice(2)]),width:2,height:2,atMs:12000},signal,()=>true,true);
 wire.length=0;room.ready('p');room.receive('p',JSON.stringify({type:'clip-still-v2-hello'}));await new Promise(r=>setTimeout(r,2200));
 assert(wire.some(raw=>JSON.parse(raw).type==='clip-still-v2-card'));room.clear();
});

test('newer extra evicts only the oldest extra and an evicted identity cannot revive',async()=>{
 const {identity,card:base}=await fixture(),cards=new Map(),shared=new Map(),eng=engine(shared),room=createClipStillRoom(),signal=new AbortController().signal,realNow=Date.now,baseNow=realNow();let oldest;
 room.attach({...setup(base,eng,identity.privateKey,[]),card:id=>cards.get(id)});
 try{for(let i=0;i<21;i++){
  Date.now=()=>baseNow+i*10;const {signature,...unsigned}=base,card=await signClipCard({...unsigned,clipId:randomKey()},identity.privateKey);cards.set(card.clipId,card);
  await room.publish(card,{bytes:jpeg,width:2,height:2,atMs:100},signal);
  const different=Uint8Array.from([255,216,255,254,0,3,i+1,...jpeg.slice(2)]),extra=await room.publish(card,{bytes:different,width:2,height:2,atMs:10000},signal,()=>true,true);if(i===0)oldest=extra;
 }
 assert.equal(room.list().filter(c=>c.version==='semk2-clip-still/1').length,21);assert.equal(room.list().filter(c=>c.version==='semk2-clip-still/2').length,20);
 assert(!room.has(stillId(oldest)));assert(!room.canServeHash(oldest.imageDescriptor.infoHash));room.receive('p',JSON.stringify({type:'clip-still-v2-hello'}));room.receive('p',JSON.stringify(oldest));room.receive('p',JSON.stringify({type:'clip-still-v2-have',imageIds:[stillId(oldest)]}));
 assert(!room.has(stillId(oldest)));assert.equal(room.available(stillId(oldest)),0);assert(!room.list().some(c=>stillId(c)===stillId(oldest)));
 }finally{Date.now=realNow;room.clear()}
});

test('deferred drop drains after final concurrent put rejects before a descriptor exists',async()=>{
 const {identity,card:a}=await fixture(),{signature,...unsigned}=a,b=await signClipCard({...unsigned,clipId:randomKey()},identity.privateKey),parents=new Map([[a.clipId,a],[b.clipId,b]]),shared=new Map(),base=engine(shared),host=createClipStillRoom(),room=createClipStillRoom(),drops=[];let rejectPut;
 host.attach({...setup(a,base,identity.privateKey,[]),card:id=>parents.get(id)});const first=await host.publish(a,{bytes:jpeg,width:2,height:2,atMs:1},new AbortController().signal);
 const testEngine={...base,put:()=>new Promise((_,reject)=>{rejectPut=reject}),fetch:async()=>{throw Error('failed fetch')},drop:hash=>drops.push(hash)};
 room.attach({...setup(a,testEngine,identity.privateKey,[]),card:id=>parents.get(id)});room.receive('p',JSON.stringify(first));room.receive('p',JSON.stringify({type:'clip-still-have',clipIds:[a.clipId]}));
 const put=room.publish(b,{bytes:jpeg,width:2,height:2,atMs:1},new AbortController().signal);await assert.rejects(room.download(a.clipId,new AbortController().signal));assert.deepEqual(drops,[]);
 rejectPut(Error('put failed'));await assert.rejects(put);assert.deepEqual(drops,[first.imageDescriptor.infoHash]);room.clear();host.clear();
});

test('stalled put bounds deferred image objects and refuses further remote fetches',async()=>{
 const {identity,card:baseCard}=await fixture(),parents=new Map(),shared=new Map(),base=engine(shared),host=createClipStillRoom(),room=createClipStillRoom(),cards=[],drops=[];let rejectPut,fetches=0;
 host.attach({...setup(baseCard,base,identity.privateKey,[]),card:id=>parents.get(id)});
 for(let i=0;i<65;i++){const {signature,...unsigned}=baseCard,c=await signClipCard({...unsigned,clipId:randomKey()},identity.privateKey);parents.set(c.clipId,c);cards.push(c);if(i<64){const data=Uint8Array.from([255,216,255,254,0,3,i+1,...jpeg.slice(2)]);await host.publish(c,{bytes:data,width:2,height:2,atMs:1},new AbortController().signal)}}
 room.attach({...setup(baseCard,{...base,put:()=>new Promise((_,reject)=>{rejectPut=reject}),fetch:async()=>{fetches++;throw Error('fetch failed')},drop:hash=>drops.push(hash)},identity.privateKey,[]),card:id=>parents.get(id)});
 const stalled=room.publish(cards[64],{bytes:jpeg,width:2,height:2,atMs:1},new AbortController().signal);
 for(const [i,c] of host.list().entries()){if(i&&i%30===0)room.forgetPeer('p');room.receive('p',JSON.stringify(c))}for(let i=0;i<64;i+=12)room.receive('p',JSON.stringify({type:'clip-still-have',clipIds:cards.slice(i,Math.min(i+12,64)).map(c=>c.clipId)}));
 assert.equal(room.list().length,64);for(let i=0;i<64;i++)assert.equal(room.available(cards[i].clipId),1,`supplier ${i}`);
 for(let i=0;i<63;i++)await assert.rejects(room.download(cards[i].clipId,new AbortController().signal),/fetch failed/);
 assert.equal(fetches,63);assert.deepEqual(drops,[]);await assert.rejects(room.download(cards[63].clipId,new AbortController().signal),/storage is busy/);assert.equal(fetches,63);
 rejectPut(Error('stalled put failed'));await assert.rejects(stalled);assert.equal(drops.length,63);room.clear();host.clear();
});

test('same-engine reattach retains deferred cleanup until the old put settles',async()=>{
 const {identity,card:a}=await fixture(),{signature,...unsigned}=a,b=await signClipCard({...unsigned,clipId:randomKey()},identity.privateKey),parents=new Map([[a.clipId,a],[b.clipId,b]]),shared=new Map(),base=engine(shared),host=createClipStillRoom(),room=createClipStillRoom(),drops=[];let rejectPut;
 host.attach({...setup(a,base,identity.privateKey,[]),card:id=>parents.get(id)});const first=await host.publish(a,{bytes:jpeg,width:2,height:2,atMs:1},new AbortController().signal);
 const eng={...base,put:()=>new Promise((_,reject)=>{rejectPut=reject}),fetch:async()=>{throw Error('fetch failed')},drop:hash=>drops.push(hash)},context={...setup(a,eng,identity.privateKey,[]),card:id=>parents.get(id)};
 room.attach(context);room.receive('p',JSON.stringify(first));room.receive('p',JSON.stringify({type:'clip-still-have',clipIds:[a.clipId]}));
 const put=room.publish(b,{bytes:jpeg,width:2,height:2,atMs:1},new AbortController().signal);await assert.rejects(room.download(a.clipId,new AbortController().signal));assert.deepEqual(drops,[]);
 room.detach();room.attach(context);assert.deepEqual(drops,[]);rejectPut(Error('put failed'));await assert.rejects(put);assert.deepEqual(drops,[first.imageDescriptor.infoHash]);room.clear();host.clear();
});

test('late old-engine cleanup does not mistake a new-engine object for its owner',async()=>{
 const {identity,card:a}=await fixture(),{signature,...unsigned}=a,b=await signClipCard({...unsigned,clipId:randomKey()},identity.privateKey),c=await signClipCard({...unsigned,clipId:randomKey()},identity.privateKey),parents=new Map([[a.clipId,a],[b.clipId,b],[c.clipId,c]]),base=engine(new Map()),host=createClipStillRoom(),room=createClipStillRoom(),oldDrops=[];let rejectPut;
 host.attach({...setup(a,base,identity.privateKey,[]),card:id=>parents.get(id)});const first=await host.publish(a,{bytes:jpeg,width:2,height:2,atMs:1},new AbortController().signal);
 const oldEngine={...base,put:()=>new Promise((_,reject)=>{rejectPut=reject}),fetch:async()=>{throw Error('fetch failed')},drop:hash=>oldDrops.push(hash)};
 room.attach({...setup(a,oldEngine,identity.privateKey,[]),card:id=>parents.get(id)});room.receive('p',JSON.stringify(first));room.receive('p',JSON.stringify({type:'clip-still-have',clipIds:[a.clipId]}));
 const oldPut=room.publish(b,{bytes:jpeg,width:2,height:2,atMs:1},new AbortController().signal);await assert.rejects(room.download(a.clipId,new AbortController().signal));room.detach();
 const newEngine=engine(new Map());room.attach({...setup(a,newEngine,identity.privateKey,[]),card:id=>parents.get(id)});const newCard=await room.publish(c,{bytes:jpeg,width:2,height:2,atMs:2},new AbortController().signal);assert.equal(newCard.imageDescriptor.infoHash,first.imageDescriptor.infoHash);
 rejectPut(Error('old put failed'));await assert.rejects(oldPut);assert.deepEqual(oldDrops,[first.imageDescriptor.infoHash]);assert(room.has(c.clipId));room.clear();host.clear();
});

test('a missing old engine weak reference never drops the current engine object',async()=>{
 const {identity,card}=await fixture(),realWeakRef=globalThis.WeakRef,oldEngine=engine(new Map()),newDrops=[];let forgetOld=false,live=card;
 const newEngine={...engine(new Map()),drop:hash=>newDrops.push(hash)},room=createClipStillRoom();
 globalThis.WeakRef=class {constructor(target){this.target=target}deref(){return forgetOld&&this.target===oldEngine?undefined:this.target}};
 try{
  room.attach(setup(card,oldEngine,identity.privateKey,[],()=>live));const still=await room.publish(card,{bytes:jpeg,width:2,height:2,atMs:1},new AbortController().signal);
  room.detach();room.attach(setup(card,newEngine,identity.privateKey,[],()=>live));forgetOld=true;live={...card,signature:'changed'};
  assert.equal(room.list().length,0);assert.deepEqual(newDrops,[]);assert.equal(room.has(card.clipId),false);
  // The current engine may independently own an object of this hash.
  assert.equal(still.imageDescriptor.infoHash.length,40);
 }finally{room.clear();globalThis.WeakRef=realWeakRef}
});

test('parent batch performs one checked list per still purge and rejects changed, expired and switched parents',async()=>{
 const {identity,card:base}=await fixture(),parents=[],room=createClipStillRoom(),eng=engine(new Map());let batches=0,individual=0;
 const current={value:true};room.attach({...setup(base,eng,identity.privateKey,[]),current:()=>current.value,card:id=>{individual++;return parents.find(x=>x.clipId===id)},cards:()=>{batches++;return parents.slice()}});
 for(let i=0;i<30;i++){const {signature,...unsigned}=base;const card=await signClipCard({...unsigned,clipId:randomKey()},identity.privateKey);parents.push(card);await room.publish(card,{bytes:jpeg,width:2,height:2,atMs:100},new AbortController().signal)}
 batches=individual=0;assert.equal(room.list().length,30);assert.equal(batches,1);assert.equal(individual,0);
 room.attach({...setup(base,eng,identity.privateKey,[]),card:id=>{individual++;return parents.find(x=>x.clipId===id)}});individual=0;for(let i=0;i<30;i++)assert.equal(room.list().length,30);assert.equal(individual,900,'previous per-parent calls across 30 reads');
 room.attach({...setup(base,eng,identity.privateKey,[]),card:id=>{individual++;return parents.find(x=>x.clipId===id)},cards:()=>{batches++;return parents.slice()}});batches=individual=0;for(let i=0;i<30;i++)assert.equal(room.list().length,30);assert.equal(batches,30,'one current parent snapshot per read');assert.equal(individual,0);
 const changed=parents[0];parents[0]={...changed,signature:'changed'};parents[1]={...parents[1],expiresAtMs:Date.now()-1};assert.equal(room.list().length,28);
 parents.splice(0);assert.equal(room.list().length,0);current.value=false;room.clear();
});

test('a reentrant room switch during parent snapshot does not purge the replacement room',async()=>{
 const {identity,card}=await fixture(),room=createClipStillRoom(),eng=engine(new Map());let switched=false;const next=setup(card,eng,identity.privateKey,[]);room.attach({...next,cards:()=>{if(!switched){switched=true;room.attach(next)}return []}});
 await room.publish(card,{bytes:jpeg,width:2,height:2,atMs:100},new AbortController().signal);assert(switched);assert.equal(room.list().length,1);room.clear();
});

test('failed parent batch falls back to live per-card checks without keeping a removed parent',async()=>{
 const {identity,card}=await fixture(),room=createClipStillRoom(),eng=engine(new Map());let held=card,lookups=0,broken=false;
 room.attach({...setup(card,eng,identity.privateKey,[]),card:()=>{lookups++;return held},cards:()=>{if(broken)throw Error('unavailable');return held?[held]:[]}});
 await room.publish(card,{bytes:jpeg,width:2,height:2,atMs:100},new AbortController().signal);held=undefined;broken=true;lookups=0;assert.equal(room.list().length,0);assert.equal(lookups,1);room.clear();
});


test('verified stills persist, recover, respect opt-out and fence cancelled restore',async()=>{
 const {identity,card}=await fixture(),map=new Map(),host=createClipStillRoom(),engine1=engine(map),retained=[];
 host.attach({...setup(card,engine1,identity.privateKey,[]),retained:(...args)=>retained.push(args)});
 const first=await host.publish(card,{bytes:jpeg,width:2,height:2,atMs:1},new AbortController().signal);
 const distinct=Uint8Array.from([255,216,255,254,0,3,1,...jpeg.slice(2)]);
 const second=await host.publish(card,{bytes:distinct,width:2,height:2,atMs:100},new AbortController().signal,()=>true,true);
 const disk=await openSocialFeedDisk(card.roomId,card.sourceKey);for(const [p,c,b] of retained)await disk.saveStill(p,c,b);
 assert.equal((await disk.savedStills()).length,2);await assert.rejects(disk.saveStill(card,first,new Uint8Array(jpeg.length)));
 const target=createClipStillRoom(),map2=new Map(),eng2=engine(map2);target.attach(setup(card,eng2,undefined,[]));
 for(const row of await disk.savedStills())await target.restoreLocal(row.card,row.bytes,()=>true);
 assert.equal(target.hasLocal(card.clipId),true);assert.equal(target.objectAssociations(first.imageDescriptor.infoHash)[0].clipId,card.clipId);assert.deepEqual(target.getBytes(stillId(second)),distinct);
 target.clearLocal();assert.equal(target.hasLocal(card.clipId),false);
 let release;const delayed={...eng2,put:x=>new Promise(resolve=>{release=async()=>resolve(await eng2.put(x))})};target.attach(setup(card,delayed,undefined,[]));
 let allowed=true;const pending=target.restoreLocal(first,jpeg,()=>allowed);while(!release)await new Promise(r=>setTimeout(r,0));allowed=false;release();await assert.rejects(pending);assert.equal(target.hasLocal(card.clipId),false);
 const now=Date.now;try{Date.now=()=>card.expiresAtMs;assert.deepEqual(await disk.savedStills(),[])}finally{Date.now=now}
 await deleteSocialFeedDisk(card.roomId,card.sourceKey);await assert.rejects(disk.savedStills(),/changed/);disk.close();target.clear();host.clear();
});


test('still disk quota is global, expired entries reclaim space, and corrupted bytes are ignored',async()=>{
 const {identity,card}=await fixture(),host=createClipStillRoom(),map=new Map();host.attach(setup(card,engine(map),identity.privateKey,[]));const still=await host.publish(card,{bytes:jpeg,width:2,height:2,atMs:1},new AbortController().signal),disk=await openSocialFeedDisk(card.roomId,card.sourceKey);
 const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('same-end-social-feed-v1');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
 const fill=(expired)=>new Promise((resolve,reject)=>{const tx=db.transaction('audio','readwrite'),store=tx.objectStore('audio');for(let i=0;i<128;i++)store.put({ns:'other',id:`still:${i}`,sourceKey:'other',until:expired&&i===0?1:Date.now()+30000,bytes:Uint8Array.of(1)});tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)});
 await fill(false);await assert.rejects(disk.saveStill(card,still,jpeg),/full/);await fill(true);await disk.saveStill(card,still,jpeg);
 await new Promise((resolve,reject)=>{const tx=db.transaction('audio','readwrite'),store=tx.objectStore('audio'),request=store.get([JSON.stringify([card.roomId,card.sourceKey]),`still:${card.clipId}`,card.sourceKey]);request.onsuccess=()=>{const row=request.result;row.bytes[10]^=1;store.put(row)};tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)});
 assert.deepEqual(await disk.savedStills(),[]);db.close();disk.close();await deleteSocialFeedDisk(card.roomId,card.sourceKey);host.clear();
});

test('shared hashes retain each parent association across a reattach and failed old restore',async()=>{
 const {identity,card}=await fixture(),{signature,...unsigned}=card,other=await signClipCard({...unsigned,clipId:randomKey()},identity.privateKey),parents=new Map([[card.clipId,card],[other.clipId,other]]),map=new Map(),eng=engine(map),room=createClipStillRoom(),context={...setup(card,eng,identity.privateKey,[],id=>parents.get(id)),cards:()=>[...parents.values()]};room.attach(context);
 const a=await room.publish(card,{bytes:jpeg,width:2,height:2,atMs:1},new AbortController().signal),b=await room.publish(other,{bytes:jpeg,width:2,height:2,atMs:2},new AbortController().signal);assert.equal(a.imageDescriptor.infoHash,b.imageDescriptor.infoHash);assert.equal(room.objectAssociations(a.imageDescriptor.infoHash).length,2);
 room.detach();room.attach(context);assert.equal(room.objectAssociations(a.imageDescriptor.infoHash).length,2);parents.delete(card.clipId);assert.deepEqual(room.objectAssociations(a.imageDescriptor.infoHash).map(x=>x.clipId),[other.clipId]);room.clear();
});
