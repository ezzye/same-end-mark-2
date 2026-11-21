import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const stub=`export function isCleanPeerFetchAbort(e){return e?.cleanEngineAbort===true}export function createObjectPeerEngine(o){return {async connect(id){globalThis.__connects.push([o.selfId,id])},async handleSignal(){},async put(x){return {...Object.fromEntries(Object.entries(x).filter(([k])=>k!=='bytes')),lengthBytes:x.bytes.length,infoHash:(x.kind==='init'?'a':'b').repeat(40),sha256:(x.kind==='init'?'c':'d').repeat(64)}},async fetch(d){return new Uint8Array(d.lengthBytes)},drop(){},closePeer(){},stats(){return {}},close(){}}}`;
const result=await build({stdin:{contents:"export {createLiveAudioRoom} from './src/live-audio-room';export {createRoomMessageBudget} from './src/room-message-budget'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'fake-peer',setup(b){b.onResolve({filter:/\.\/peer-engine$/},()=>({path:'fake',namespace:'fake'}));b.onLoad({filter:/.*/,namespace:'fake'},()=>({contents:stub,loader:'js'}))}}]});const {createLiveAudioRoom,createRoomMessageBudget}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));
test('both full real send budgets reject initial hello, drain later and recover running audio',async()=>{
 globalThis.__connects=[];const keypair=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']),key=Buffer.from(await crypto.subtle.exportKey('raw',keypair.publicKey)).toString('base64url');let now=100000,allow=false,next=0;const timers=new Map(),sent=[],rooms={};const set=(fn,delay)=>{const id=++next;timers.set(id,{fn,at:now+delay});return id},clear=id=>timers.delete(id);const budgets={};
 for(const [self,other] of [['a','b'],['b','a']]){budgets[self]=createRoomMessageBudget((to,raw)=>{if(!allow)return false;const m=JSON.parse(raw);sent.push({self,type:m.type});if(m.type.startsWith('live-audio-'))rooms[to].receive(self,raw);return true},()=>now,{setTimeout:set,clearTimeout:clear,valid:()=>true});rooms[self]=createLiveAudioRoom({selfId:self,roomId:'r',sourceKey:key,iceServers:[],...(self==='a'?{privateKey:keypair.privateKey}:{}),send:(id,raw)=>budgets[self].send(id,raw),current:()=>true,canForward:()=>false,now:()=>now,clock:()=>now});
  for(let i=0;i<64;i++)assert.equal(budgets[self].send(other,JSON.stringify({type:'text',id:`queued-${i}`})),true);
 }
 try{assert.equal(rooms.a.ready('b'),false);assert.equal(rooms.b.ready('a'),false);allow=true;
  // Real budget pump drains already-admitted frames at its normal pace.
  const advance=target=>{while(true){const due=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];if(!due||due[1].at>target)break;timers.delete(due[0]);now=due[1].at;due[1].fn()}now=target};advance(now+6000);assert.equal(sent.filter(x=>x.type==='text').length,128);
  const map={timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000};rooms.a.beginCapture('A'.repeat(43));await rooms.a.publish({kind:'init',sequence:0,bytes:new Uint8Array([1,2]),mapping:map});await rooms.a.publish({kind:'media',sequence:1,bytes:new Uint8Array([1,2]),mapping:map,fragment:{startTicks:0,durationTicks:48000}});assert.ok(rooms.a.currentHead(),'host really published an authenticated running head');
  for(let i=0;i<60;i++){advance(now+1000);if(i%5===0){const seq=2+Math.floor(i/5);await rooms.a.publish({kind:'media',sequence:seq,bytes:new Uint8Array([1,2]),mapping:map,fragment:{startTicks:(seq-1)*48000,durationTicks:48000}})}rooms.a.tick();rooms.b.tick();await new Promise(r=>setImmediate(r))}assert.ok(sent.some(x=>x.type==='live-audio-hello'),'expected hello recovery after queue drains');await new Promise(r=>setImmediate(r));advance(now+1000);assert.ok(globalThis.__connects.length>0,'audio peer connection was attempted');assert.ok(sent.some(x=>x.type==='live-audio-head'),'signed head is sent');assert.ok(rooms.b.currentHead(),'viewer accepts current signed head');
 }finally{rooms.a.close();rooms.b.close();budgets.a.clear();budgets.b.clear();delete globalThis.__connects}
});
test('only rejected hello is paced and stops permanently after queue admission',()=>{
 let now=100000,allow=false,calls=0;const r=createLiveAudioRoom({selfId:'a',roomId:'r',sourceKey:'x',iceServers:[],current:()=>true,canForward:()=>false,now:()=>now,clock:()=>now,send:()=>{calls++;return allow}});
 try{assert.equal(r.ready('b'),false);for(let i=0;i<20;i++){now+=1000;r.tick()}assert.equal(calls,7);allow=true;now+=1000;r.tick();assert.equal(calls,8);for(let i=0;i<100;i++){now+=1000;r.tick()}assert.equal(calls,8,'an accepted queued hello is never duplicated by retry')}finally{r.close()}
});
test('peer removal, replacement, inactive owner and close fence pending retries',()=>{
 let now=100000,current=true,calls=0;const r=createLiveAudioRoom({selfId:'a',roomId:'r',sourceKey:'x',iceServers:[],current:()=>current,canForward:()=>false,now:()=>now,clock:()=>now,send:()=>{calls++;return false}});
 r.ready('b');r.forgetPeer('b');now+=3000;r.tick();assert.equal(calls,1);r.ready('b');current=false;now+=3000;r.tick();assert.equal(calls,2);current=true;r.forgetPeer('b');now+=3000;r.tick();assert.equal(calls,2);r.ready('b');r.close();now+=3000;r.tick();assert.equal(calls,3);
});
test('each ready peer gets audio hello retries, including later arrivals',()=>{
 let now=100000;
 const calls=new Map();
 const room=createLiveAudioRoom({selfId:'a',roomId:'r',sourceKey:'x',iceServers:[],current:()=>true,canForward:()=>false,now:()=>now,clock:()=>now,
  send:id=>{calls.set(id,(calls.get(id)??0)+1);return false}});
 const ids=Array.from({length:12},(_,i)=>'peer'+i);
 try{
  for(const id of ids)room.ready(id);
  assert.deepEqual(ids.map(id=>calls.get(id)),ids.map(()=>1));
  room.forgetPeer(ids[0]);
  now+=3000;room.tick();
  assert.deepEqual(ids.map(id=>calls.get(id)),[1,...ids.slice(1).map(()=>2)]);
 }finally{room.close()}
});
test('a rejected hello reply is retried without disturbing an admitted initial hello',async()=>{
 let now=100000,calls=0;globalThis.__connects=[];const r=createLiveAudioRoom({selfId:'a',roomId:'r',sourceKey:'x',iceServers:[],current:()=>true,canForward:()=>false,now:()=>now,clock:()=>now,send:()=>++calls!==2});
 try{assert.equal(r.ready('b'),true);r.receive('b',JSON.stringify({type:'live-audio-hello',version:1}));assert.equal(calls,2);now+=3000;r.tick();assert.equal(calls,3);now+=6000;r.tick();assert.equal(calls,3);await new Promise(resolve=>setImmediate(resolve))}finally{r.close();delete globalThis.__connects}
});
test('invalid clock waits for a valid clock and a full pacing interval',()=>{
 let now=NaN,calls=0;const r=createLiveAudioRoom({selfId:'a',roomId:'r',sourceKey:'x',iceServers:[],current:()=>true,canForward:()=>false,now:()=>100000,clock:()=>now,send:()=>{calls++;return false}});
 try{r.ready('b');r.tick();assert.equal(calls,1);now=100;r.tick();now=3099;r.tick();assert.equal(calls,1);now=3100;r.tick();assert.equal(calls,2)}finally{r.close()}
});
test('reentrant clock cannot reinstall an older rejected hello after newer admission',()=>{
 let now=100000,calls=0,reenter=true,r;const clock=()=>{if(reenter){reenter=false;r.ready('b')}return now};
 r=createLiveAudioRoom({selfId:'a',roomId:'r',sourceKey:'x',iceServers:[],current:()=>true,canForward:()=>false,now:()=>now,clock,send:()=>++calls>1});
 try{assert.equal(r.ready('b'),false);assert.equal(calls,2);now+=3000;r.tick();assert.equal(calls,2)}finally{r.close()}
});
test('clock replacement of peer cannot give retired retry to replacement',()=>{
 let now=100000,calls=0,reenter=true,r;const clock=()=>{if(reenter){reenter=false;r.forgetPeer('b');r.ready('b')}return now};
 r=createLiveAudioRoom({selfId:'a',roomId:'r',sourceKey:'x',iceServers:[],current:()=>true,canForward:()=>false,now:()=>now,clock,send:()=>++calls>1});
 try{r.ready('b');assert.equal(calls,2);now+=3000;r.tick();assert.equal(calls,2)}finally{r.close()}
});
test('tick clock reentry cannot send a retry already superseded by admission',()=>{
 let now=100000,calls=0,reenter=false,r;const clock=()=>{if(reenter){reenter=false;r.ready('b')}return now};
 r=createLiveAudioRoom({selfId:'a',roomId:'r',sourceKey:'x',iceServers:[],current:()=>true,canForward:()=>false,now:()=>now,clock,send:()=>++calls>1});
 try{r.ready('b');reenter=true;now+=3000;r.tick();assert.equal(calls,2);now+=3000;r.tick();assert.equal(calls,2)}finally{r.close()}
});
test('tick clock peer replacement cannot send a stale retry into the new peer',()=>{
 let now=100000,calls=0,reenter=false,r;const clock=()=>{if(reenter){reenter=false;r.forgetPeer('b');r.ready('b')}return now};
 r=createLiveAudioRoom({selfId:'a',roomId:'r',sourceKey:'x',iceServers:[],current:()=>true,canForward:()=>false,now:()=>now,clock,send:()=>++calls>1});
 try{r.ready('b');reenter=true;now+=3000;r.tick();assert.equal(calls,2);now+=3000;r.tick();assert.equal(calls,2)}finally{r.close()}
});
