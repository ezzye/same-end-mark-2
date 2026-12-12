import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const stub=`import {createHash} from 'node:crypto';export function isCleanPeerFetchAbort(e){return e?.cleanEngineAbort===true}export function createObjectPeerEngine(){return {async connect(){},async handleSignal(){},async put(x){const {bytes,...m}=x;return {...m,lengthBytes:bytes.length,infoHash:createHash('sha1').update(bytes).digest('hex'),sha256:createHash('sha256').update(bytes).digest('hex')}},drop(){},closePeer(){},stats(){return {}},close(){}}}`;
const built=await build({stdin:{contents:"export {createLiveAudioRoom} from './src/live-audio-room';export {createRoomMessageBudget} from './src/room-message-budget'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'fake-peer',setup(b){b.onResolve({filter:/\.\/peer-engine$/},()=>({path:'fake',namespace:'fake'}));b.onLoad({filter:/.*/,namespace:'fake'},()=>({contents:stub,loader:'js'}))}}]});
const {createLiveAudioRoom,createRoomMessageBudget}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const map={timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000};
for (const modern of [false,true]) test(`a signed ${modern?'rendition terminal':'legacy current'} head admitted then expired is retried when chat recovers`,async()=>{
 const pair=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']),key=Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url');let now=100000,allow=true,next=0,room;const timers=new Map(),sent=[],failures=[];const set=(fn,ms)=>{const id=++next;timers.set(id,{fn,at:now+ms});return id},clear=id=>timers.delete(id);
 const budget=createRoomMessageBudget((id,raw)=>{if(!allow)return false;sent.push(JSON.parse(raw));return true},()=>now,{setTimeout:set,clearTimeout:clear,valid:(id,raw)=>room.canSend(id,raw),onFailure:r=>failures.push(r),onExpired:(id,raw)=>room.queueExpired?.(id,raw)});
 room=createLiveAudioRoom({selfId:'a',roomId:'r',sourceKey:key,privateKey:pair.privateKey,iceServers:[],enableRenditions:modern,send:(id,raw)=>budget.send(id,raw),current:()=>true,canForward:()=>false,now:()=>now,clock:()=>now,setTimer:set,clearTimer:clear});
 const advance=target=>{while(true){const due=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];if(!due||due[1].at>target)break;timers.delete(due[0]);now=due[1].at;due[1].fn()}now=target};
 try{room.ready('b');room.receive('b',JSON.stringify({type:'live-audio-hello',version:1}));if(modern)room.receive('b',JSON.stringify({type:'live-audio-rendition-subscribe',version:2,profiles:['aac96']}));advance(now+500);sent.length=0;allow=false;room.beginCapture(Buffer.alloc(32,1).toString('base64url'));await room.publish({kind:'init',sequence:0,bytes:new Uint8Array([1]),mapping:map});await room.publish({kind:'media',sequence:1,bytes:new Uint8Array([2]),mapping:map,fragment:{startTicks:0,durationTicks:48000}});if(modern){await room.finish();await room.whenRenditionsSettled()}const head=modern?room.currentRenditionHead('aac96'):room.currentHead();assert(head?.signature);if(modern)assert.equal(head.state,'ended');advance(now+10001);assert(failures.includes('expired'));assert.equal(sent.filter(m=>m.type===(modern?'live-audio-rendition-head':'live-audio-head')).length,0);allow=true;advance(now+3000);room.tick();advance(now+1000);assert(sent.some(m=>m.type===(modern?'live-audio-rendition-head':'live-audio-head')&&m.signature===head.signature),'current signed metadata should recover after its local queue expiry');}finally{room.close();budget.clear()}
});
for(const modern of [false,true]) test(`rejected ${modern?'rendition':'legacy'} head retries are paced and fenced`,async()=>{
 const pair=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']),key=Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url');let now=100000,allow=false,active=true;const attempts=[];
 const room=createLiveAudioRoom({selfId:'a',roomId:'r',sourceKey:key,privateKey:pair.privateKey,iceServers:[],enableRenditions:modern,current:()=>active,canForward:()=>false,now:()=>now,clock:()=>now,send:(id,raw)=>{const m=JSON.parse(raw);if(m.type===(modern?'live-audio-rendition-head':'live-audio-head')){attempts.push({at:now,m});return allow}return true}});
 try{room.ready('b');room.receive('b',JSON.stringify({type:'live-audio-hello',version:1}));if(modern)room.receive('b',JSON.stringify({type:'live-audio-rendition-subscribe',version:2,profiles:['aac96']}));room.beginCapture(Buffer.alloc(32,1).toString('base64url'));await room.publish({kind:'init',sequence:0,bytes:new Uint8Array([1]),mapping:map});await room.publish({kind:'media',sequence:1,bytes:new Uint8Array([2]),mapping:map,fragment:{startTicks:0,durationTicks:48000}});await room.whenRenditionsSettled();const n=attempts.length;assert(n>0);for(let i=0;i<29;i++){now+=100;room.tick()}assert.equal(attempts.length,n);allow=true;now+=100;room.tick();assert.equal(attempts.length,n+1);for(let i=0;i<20;i++){now+=100;room.tick()}assert.equal(attempts.length,n+1,'admitted retry does not repeat');
 allow=false;await room.finish();await room.whenRenditionsSettled();const count=attempts.length;room.beginCapture(Buffer.alloc(32,2).toString('base64url'));now+=3000;room.tick();assert.equal(attempts.length,count,'replacement capture fences old retry');room.forgetPeer('b');active=false;now+=3000;room.tick();assert.equal(attempts.length,count);
 }finally{room.close()}
});
test('expired signed head is never resurrected by a queued retry',async()=>{
 const pair=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']),key=Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url');let now=100000,allow=true;const sent=[];const room=createLiveAudioRoom({selfId:'a',roomId:'r',sourceKey:key,privateKey:pair.privateKey,iceServers:[],current:()=>true,canForward:()=>false,now:()=>now,clock:()=>now,send:(id,raw)=>{const m=JSON.parse(raw);if(m.type==='live-audio-head')sent.push(m);return allow}});
 try{room.ready('b');room.receive('b',JSON.stringify({type:'live-audio-hello',version:1}));room.beginCapture(Buffer.alloc(32,1).toString('base64url'));allow=false;await room.publish({kind:'init',sequence:0,bytes:Uint8Array.of(1),mapping:map});await room.publish({kind:'media',sequence:1,bytes:Uint8Array.of(2),mapping:map,fragment:{startTicks:0,durationTicks:48000}});const count=sent.length;now+=15000;allow=true;room.tick();assert.equal(room.currentHead(),undefined);assert.equal(sent.length,count)}finally{room.close()}
});
test('paced legacy heads send first, newest and terminal promptly to the right peer', async () => {
 const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']);
 const key = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString('base64url');
 const sent = [];
 const timers = new Map();
 let now = 100000, timerId = 0, interval = 2000;
 const setTimer = (fn, delay) => {
  const id = ++timerId;
  timers.set(id, {at: now + delay, fn});
  return id;
 };
 const advance = target => {
  while (true) {
   const next = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
   if (!next || next[1].at > target) break;
   timers.delete(next[0]);
   now = next[1].at;
   next[1].fn();
  }
  now = target;
 };
 const room = createLiveAudioRoom({
  selfId: 'a', roomId: 'r', sourceKey: key, privateKey: pair.privateKey, iceServers: [],
  current: () => true, canForward: () => false, legacyHeadIntervalMs: () => interval,
  now: () => now, clock: () => now, setTimer, clearTimer: id => timers.delete(id),
  send(id, raw) {
   const head = JSON.parse(raw);
   if (head.type === 'live-audio-head') sent.push({id, raw, head});
   return true;
  },
 });
 const publishInit = () => room.publish({kind:'init', sequence:0, bytes:Uint8Array.of(1), mapping:map});
 const publish = sequence => room.publish({
  kind:'media', sequence, bytes:Uint8Array.of(2), mapping:map,
  fragment:{startTicks:(sequence-1)*24000, durationTicks:24000},
 });
 const hello = JSON.stringify({type:'live-audio-hello', version:1});
 const attach = async id => {
  room.ready(id);
  room.receive(id, hello);
  await Promise.resolve();
 };
 try {
  room.beginCapture(Buffer.alloc(32, 1).toString('base64url'));
  await publishInit();
  await publish(1);
  assert.equal(sent.length, 0);

  await attach('b');
  assert.deepEqual(sent.map(row => [row.id, row.head.sequence]), [['b', 1]]);
  const first = sent[0].raw;
  room.receive('b', hello);
  for (let sequence = 2; sequence <= 4; sequence++) {
   advance(now + 500);
   await publish(sequence);
  }
  assert.equal(sent.length, 1);
  advance(102000);
  assert.deepEqual(sent.map(row => [row.id, row.head.sequence]), [['b', 1], ['b', 4]]);
  assert.deepEqual(sent.at(-1).head, room.currentHead(), 'send the latest signed head as produced');
  assert.deepEqual(sent.at(-1).head.media.map(part => part.sequence), [1, 2, 3, 4]);

  await attach('c');
  assert.deepEqual(sent.slice(2).map(row => [row.id, row.head.sequence]), [['c', 4]]);
  const current = sent.at(-1).raw;
  room.queueExpired('b', first);
  room.queueExpired('b', current);
  advance(105000);
  room.tick();
  assert.deepEqual(sent.slice(3).map(row => [row.id, row.raw]), [['b', current]], 'retry only the current queued head');

  advance(105050);
  await publish(5);
  advance(105100);
  const beforeFinish = sent.length;
  await room.finish();
  assert.deepEqual(sent.slice(beforeFinish).map(row => [row.id, row.head.state]), [['b', 'ended'], ['c', 'ended']]);
  const expiredCapture = sent.at(-1).head.epochId;

  const beforeNewCapture = sent.length;
  room.beginCapture(Buffer.alloc(32, 2).toString('base64url'));
  await publishInit();
  await publish(1);
  assert.deepEqual(sent.slice(beforeNewCapture).map(row => [row.id, row.head.state]), [['b', 'running'], ['c', 'running']]);
  assert.notEqual(sent.at(-1).head.epochId, expiredCapture);
  room.forgetPeer('c');

  const beforeUnpaced = sent.length;
  interval = 0;
  advance(105200);
  await publish(2);
  advance(105300);
  await publish(3);
  assert.deepEqual(sent.slice(beforeUnpaced).map(row => [row.id, row.head.sequence]), [['b', 2], ['b', 3]]);
 } finally { room.close(); }
});

for (const [replyMs,compact] of [[30,true],[80,true],[30,false]]) {
 test(`paced audio handshake with a ${compact?'compact':'legacy'} viewer replying at ${replyMs} ms`,async()=>{
  const keys=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
  const sourceKey=Buffer.from(await crypto.subtle.exportKey('raw',keys.publicKey)).toString('base64url');
  let now=100000,id=0;
  const timers=new Map(),hellos=[],heads=[],accepted=[];
  function advance(ms){
   const until=now+ms;
   while(true){
    const due=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];
    if(!due||due[1].at>until)break;
    timers.delete(due[0]);now=due[1].at;due[1].fn();
   }
   now=until;
  }
  const common={roomId:'r',sourceKey,iceServers:[],current:()=>true,canForward:()=>false,now:()=>now,clock:()=>now};
  const source=createLiveAudioRoom({...common,selfId:'a',privateKey:keys.privateKey,compactAudioHeads:true,
   send(_id,raw){if(JSON.parse(raw).type==='live-audio-head')heads.push(raw);return true}});
  const budget=createRoomMessageBudget((_id,raw)=>{
   const message=JSON.parse(raw);
   if(message.type==='live-audio-hello')hellos.push([now-100000,message.version]);
   return source.receive('b',raw);
  },()=>now,{
   setTimeout(fn,ms){timers.set(++id,{at:now+ms,fn});return id},
   clearTimeout:id=>timers.delete(id),valid:(peer,raw)=>viewer.canSend(peer,raw),
  });
  const viewer=createLiveAudioRoom({...common,selfId:'b',compactAudioHeads:compact,send:budget.send,
   onHead:head=>accepted.push(head)});
  try{
   source.ready('b');viewer.ready('a');
   // The first v1 has gone out. Its v2 is still queued when the reply arrives at 30 ms.
   advance(replyMs);viewer.receive('a',JSON.stringify({type:'live-audio-hello',version:1}));
   advance(500);await Promise.resolve();
   source.beginCapture(Buffer.alloc(32,1).toString('base64url'));
   await source.publish({kind:'init',sequence:0,bytes:Uint8Array.of(1),mapping:map});
   for(let n=1;n<=8;n++){
    advance(500);
    await source.publish({kind:'media',sequence:n,bytes:Uint8Array.of(n),mapping:map,
     fragment:{startTicks:(n-1)*24000,durationTicks:24000}});
    viewer.receive('a',heads.at(-1));
   }
   assert.equal(JSON.parse(heads[0]).version,1,'the first signed head remains full');
   assert.equal(JSON.parse(heads.at(-1)).version,compact?2:1,'the last negotiated capability survives pacing');
   assert.deepEqual(accepted.at(-1),source.currentHead(),'the viewer verifies the latest signed head');
   assert.deepEqual(hellos,compact?[[0,1],[65,2],[130,1],[195,2]]:[[0,1],[65,1]]);
   assert.equal(budget.inspect().frames,0);
  }finally{viewer.close();source.close();budget.clear()}
 });
}

test('legacy heads use compact wire only after opt-in and keep full fallback on rejoin and termination',async()=>{
 const keys=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
 const sourceKey=Buffer.from(await crypto.subtle.exportKey('raw',keys.publicKey)).toString('base64url');
 let at=100000, rejectCompact=false;
 const outbound=[],received=[];
 const source=createLiveAudioRoom({selfId:'a',roomId:'r',sourceKey,privateKey:keys.privateKey,iceServers:[],compactAudioHeads:true,
  current:()=>true,canForward:()=>false,now:()=>at,clock:()=>at,send:(id,raw)=>{assert.equal(source.canSend(id,raw),true);
   const wire=JSON.parse(raw);
   if(rejectCompact&&id==='b'&&wire.type==='live-audio-head'&&wire.version===2)return false;
   outbound.push({id,raw,...wire});return true}});
 const viewer=createLiveAudioRoom({selfId:'b',roomId:'r',sourceKey,iceServers:[],compactAudioHeads:true,
  current:()=>true,canForward:()=>false,now:()=>at,clock:()=>at,onHead:head=>received.push(head),send:(id,raw)=>source.receive('b',raw)});
 const heads=id=>outbound.filter(x=>x.type==='live-audio-head'&&x.id===id);
 const hello=(room,id,version=1)=>room.receive(id,JSON.stringify({type:'live-audio-hello',version}));
 try{
  source.ready('b');source.ready('c');viewer.ready('a');hello(source,'c');hello(viewer,'a');
  await Promise.resolve();
  source.beginCapture(Buffer.alloc(32,1).toString('base64url'));
  await source.publish({kind:'init',sequence:0,bytes:Uint8Array.of(1),mapping:map});
  const publish=n=>source.publish({kind:'media',sequence:n,bytes:Uint8Array.of(n+1),mapping:map,fragment:{startTicks:(n-1)*24000,durationTicks:24000}});
  await publish(1);
  assert.equal(heads('b').at(-1).version,1);
  assert.equal(heads('c').at(-1).version,1);
  viewer.receive('a',heads('b').at(-1).raw);
  assert.equal(received.at(-1).media.at(-1).sequence,1);
  at+=500;await publish(2);
  const compact=heads('b').at(-1);
  assert.equal(compact.version,2);
  assert.equal(heads('c').at(-1).version,1);
  // A missing compact update does not accumulate state or block decoding the newest one.
  at+=500;await publish(3);
  const newest=heads('b').at(-1);
  assert.equal(newest.version,2);
  viewer.receive('a',newest.raw);
  assert.deepEqual(received.at(-1),source.currentHead());
  at=newest.expires;
  const beforeDelayed=heads('b').length;
  viewer.receive('a',newest.raw);
  assert.equal(heads('b').length,beforeDelayed,'expiry does not request a legacy replacement');
  at+=500;await publish(4);
  assert.equal(heads('b').at(-1).version,2,'the peer continues using compact heads after ordinary expiry');
  const malformed={...JSON.parse(heads('b').at(-1).raw),proof:'A'.repeat(86)};
  viewer.receive('a',JSON.stringify(malformed));
  assert.equal(received.at(-1).media.at(-1).sequence,3);
  assert.equal(heads('b').at(-1).version,1);
  assert.equal(viewer.canSend('a',JSON.stringify({type:'live-audio-hello',version:2})),false,'queued capability is invalid after downgrade');
  viewer.receive('a',heads('b').at(-1).raw);
  assert.deepEqual(received.at(-1),source.currentHead());
  at+=500;await publish(5);
  assert.equal(heads('b').at(-1).version,1,'the downgraded peer stays on v1');
  at+=500;source.ready('b');viewer.ready('a');
  assert.equal(heads('b').at(-1).version,1);
  at+=500;await publish(6);
  assert.equal(heads('b').at(-1).version,2,'a new ready event negotiates again');
  rejectCompact=true;at+=500;await publish(7);
  assert.equal(heads('b').at(-1).sequence,6,'a rejected send is not delivered');
  at+=3000;source.tick();
  assert.equal(heads('b').at(-1).version,1,'the existing retry deadline sends v1');
  assert.equal(heads('b').at(-1).sequence,7);
  at+=500;await source.finish();
  assert.equal(heads('b').at(-1).version,1);
  assert.equal(heads('b').at(-1).state,'ended');
  at+=500;source.beginCapture(Buffer.alloc(32,2).toString('base64url'));
  await source.publish({kind:'init',sequence:0,bytes:Uint8Array.of(1),mapping:map});
  await publish(1);
  assert.equal(heads('b').at(-1).version,1,'a new epoch starts with v1');
 }finally{viewer.close();source.close()}
});

for (const lost of ['admission', 'expiry']) test(`a lost compact capability recovers after ${lost} without repeating the legacy hello`, async () => {
 const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign','verify']);
 const sourceKey = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString('base64url');
 let at = 100000, loseCompact = true;
 const heads = [], helloAttempts = [];
 const source = createLiveAudioRoom({selfId:'a',roomId:'r',sourceKey,privateKey:pair.privateKey,
  iceServers:[],compactAudioHeads:true,current:()=>true,canForward:()=>false,now:()=>at,clock:()=>at,
  send(_id,raw){const message=JSON.parse(raw);if(message.type==='live-audio-head')heads.push(message);return true;}});
 const viewer = createLiveAudioRoom({selfId:'b',roomId:'r',sourceKey,iceServers:[],
  compactAudioHeads:true,current:()=>true,canForward:()=>false,now:()=>at,clock:()=>at,
  send(_id,raw){
   const message=JSON.parse(raw);
   if(message.type==='live-audio-hello')helloAttempts.push(message.version);
   if(loseCompact&&message.type==='live-audio-hello'&&message.version===2)return lost==='expiry';
   return source.receive('b',raw);
  }});
 const hello1 = JSON.stringify({type:'live-audio-hello',version:1});
 const hello2 = JSON.stringify({type:'live-audio-hello',version:2});
 try {
  source.ready('b');viewer.ready('a');viewer.receive('a',hello1);
  if(lost==='expiry')viewer.queueExpired('a',hello2);
  await Promise.resolve();
  source.beginCapture(Buffer.alloc(32,1).toString('base64url'));
  await source.publish({kind:'init',sequence:0,bytes:Uint8Array.of(1),mapping:map});
  const publish=n=>source.publish({kind:'media',sequence:n,bytes:Uint8Array.of(n+1),mapping:map,
   fragment:{startTicks:(n-1)*24000,durationTicks:24000}});
  await publish(1);
  assert.equal(heads.at(-1).version,1);
  loseCompact=false;
  const before=helloAttempts.length;
  at+=2999;viewer.tick();
  assert.equal(helloAttempts.length,before);
  at++;viewer.tick();
  assert.deepEqual(helloAttempts.slice(before),[2]);
  await publish(2);
  assert.equal(heads.at(-1).version,2);
  at+=3000;viewer.tick();
  assert.deepEqual(helloAttempts.slice(before),[2],'a successful retry is not repeated');
 } finally { viewer.close();source.close(); }
});

test('a compact capability received before a retried legacy hello is remembered without starting audio early', async () => {
 const pair=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
 const sourceKey=Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url');
 let at=100000;
 const heads=[];
 const source=createLiveAudioRoom({selfId:'a',roomId:'r',sourceKey,privateKey:pair.privateKey,iceServers:[],
  compactAudioHeads:true,current:()=>true,canForward:()=>false,now:()=>at,clock:()=>at,
  send(_id,raw){const message=JSON.parse(raw);if(message.type==='live-audio-head')heads.push(message);return true;}});
 const publish=n=>source.publish({kind:'media',sequence:n,bytes:Uint8Array.of(n+1),mapping:map,
  fragment:{startTicks:(n-1)*24000,durationTicks:24000}});
 try {
  source.ready('b');
  source.receive('b',JSON.stringify({type:'live-audio-hello',version:2}));
  source.beginCapture(Buffer.alloc(32,1).toString('base64url'));
  await source.publish({kind:'init',sequence:0,bytes:Uint8Array.of(1),mapping:map});
  await publish(1);
  assert.deepEqual(heads,[],'the legacy hello still guards the audio handshake and head');
  source.receive('b',JSON.stringify({type:'live-audio-hello',version:1}));
  await Promise.resolve();
  assert.equal(heads.at(-1).version,1);
  at+=500;await publish(2);
  assert.equal(heads.at(-1).version,2);
 } finally { source.close(); }
});
