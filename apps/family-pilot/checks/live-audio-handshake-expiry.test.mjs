import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

// This fake models negotiation and connection state, not a browser or real media transport.
const fake = `export function isCleanPeerFetchAbort(){return false}
export function createObjectPeerEngine(o){let open=false, closed=false;const send=(id,kind)=>o.sendSignal(id,{kind},()=>!closed);return {
 async connect(id,initiator){closed=false;if(initiator)send(id,'offer')},
 async handleSignal(id,s){if(s.kind==='offer')send(id,'answer');else if(s.kind==='answer'){send(id,'ack');open=true;o.onState(id,'connected')}else if(s.kind==='ack'){open=true;o.onState(id,'connected')}},
 closePeer(){closed=true;open=false},stats(){return {fakeConnected:open}},close(){closed=true;open=false},drop(){},async fetch(){return new Uint8Array()},async put(){throw Error('not used')}
}}`;
const out=await build({stdin:{contents:`export {createLiveAudioRoom} from './src/live-audio-room';export {createRoomMessageBudget} from './src/room-message-budget';`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'fake-peer',setup(b){b.onResolve({filter:/\.\/peer-engine$/},()=>({path:'fake',namespace:'fake'}));b.onLoad({filter:/.*/,namespace:'fake'},()=>({contents:fake,loader:'js'}))}}]});
const {createLiveAudioRoom,createRoomMessageBudget}=await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].contents).toString('base64')}`);
const pair=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
const key=Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url');
function fixture(blockedId){
 let time=100000,seq=0,blocked=true,clockValid=true;const timers=new Map(),rooms={},queues={},events=[];
 const setTimer=(fn,ms)=>{const id=++seq;timers.set(id,{at:time+ms,fn});return id},clearTimer=id=>timers.delete(id);
 for(const id of ['a','b']){
  const other=id==='a'?'b':'a';
  queues[id]=createRoomMessageBudget((_,raw)=>{const msg=JSON.parse(raw);if(blocked&&id===blockedId&&['live-audio-signal','live-audio-reset','live-audio-reset-request'].includes(msg.type))return false;events.push([id,msg.type,msg.round]);rooms[other].receive(id,raw);return true},()=>time,{setTimeout:setTimer,clearTimeout:clearTimer,valid:(peer,raw)=>rooms[id].canSend(peer,raw),onExpired:(peer,raw)=>{const m=JSON.parse(raw);events.push([id,'expired:'+m.type,m.round]);rooms[id].queueExpired(peer,raw)}});
  rooms[id]=createLiveAudioRoom({selfId:id,roomId:'r',sourceKey:key,privateKey:id==='a'?pair.privateKey:undefined,iceServers:[],send:(peer,raw)=>{const m=JSON.parse(raw);events.push([id,'queued:'+m.type,m.round]);return queues[id].send(peer,raw)},current:()=>true,canForward:()=>false,now:()=>time,clock:()=>clockValid?time:NaN,setTimer,clearTimer});
 }
 async function advance(ms){const end=time+ms;while(time<end){time=Math.min(end,time+50);for(const [id,t] of [...timers])if(t.at<=time){timers.delete(id);t.fn()}for(const room of Object.values(rooms))room.tick();await Promise.resolve();await Promise.resolve()}}
 return {rooms,queues,events,advance,open(){blocked=false},clock(valid){clockValid=valid},close(){for(const r of Object.values(rooms))r.close();for(const q of Object.values(queues))q.clear()}};
}
for(const blockedId of ['a','b'])test(`silent expired signalling recovers on ${blockedId} with real queue and fake peer`,async()=>{
 const f=fixture(blockedId);try{
  f.rooms.a.ready('b');f.rooms.b.ready('a');await f.advance(12500);
  assert.equal(f.rooms.a.stats().fakeConnected,false);assert.equal(f.rooms.b.stats().fakeConnected,false);
  f.open();await f.advance(30000);
  assert.equal(f.rooms.a.stats().fakeConnected,true,'initiator receives a fresh answer');
  assert.equal(f.rooms.b.stats().fakeConnected,true,'receiver accepts fresh offer and acknowledgement');
 }finally{f.close()}
});

for(const blockedId of ['a','b'])test(`last locally expired reset on ${blockedId} re-arms bounded recovery`,async()=>{
 const f=fixture(blockedId);try{
  f.rooms.a.ready('b');f.rooms.b.ready('a');await f.advance(35000);
  const expired=f.events.filter(([id,type])=>id===blockedId&&type===(blockedId==='a'?'expired:live-audio-reset':'expired:live-audio-reset-request'));
  assert.ok(expired.length>=1,'a reset or request really expired in the production queue');
  const expiryIndex=f.events.indexOf(expired[0]);
  const kind=blockedId==='a'?'queued:live-audio-reset':'queued:live-audio-reset-request';
  assert.ok(f.events.slice(0,expiryIndex).filter(([id,type])=>id===blockedId&&type===kind).length>=3,'the existing three attempts were consumed before the expiry');
  assert.ok(f.events.slice(expiryIndex+1).some(([id,type])=>id===blockedId&&type===kind),'a proven local expiry re-armed recovery');
  assert.equal(f.rooms.a.stats().fakeConnected,false);
  f.open();await f.advance(30000);
  assert.equal(f.rooms.a.stats().fakeConnected,true);
  assert.equal(f.rooms.b.stats().fakeConnected,true);
 }finally{f.close()}
});

for(const blockedId of ['a','b'])test(`chat re-ready after queue discard re-negotiates for ${blockedId}`,async()=>{
 const f=fixture(blockedId);try{
  f.rooms.a.ready('b');f.rooms.b.ready('a');await f.advance(1000);
  f.queues[blockedId].forget(blockedId==='a'?'b':'a');f.open();
  f.rooms[blockedId].ready(blockedId==='a'?'b':'a');await f.advance(20000);
  assert.equal(f.rooms.a.stats().fakeConnected,true);assert.equal(f.rooms.b.stats().fakeConnected,true);
 }finally{f.close()}
});
for(const blockedId of ['a','b'])test(`proven local losses remain rate bounded for ${blockedId}`,async()=>{
 const f=fixture(blockedId);try{
  f.rooms.a.ready('b');f.rooms.b.ready('a');await f.advance(130000);
  const kind=blockedId==='a'?'queued:live-audio-reset':'queued:live-audio-reset-request';
  const attempts=f.events.filter(([id,type])=>id===blockedId&&type===kind).length;
  assert.ok(attempts<=6,`local expiry cannot create an endless reset loop (${attempts})`);
  await f.advance(30000);
  assert.equal(f.events.filter(([id,type])=>id===blockedId&&type===kind).length,attempts);
 }finally{f.close()}
});
test('expired stale signals and connected peer expiries cannot reset the audio peer',async()=>{
 const f=fixture('a');try{
  f.rooms.a.ready('b');f.rooms.b.ready('a');await f.advance(1000);
  f.rooms.a.queueExpired('b',JSON.stringify({type:'live-audio-signal',version:1,round:999,signal:{kind:'offer'}}));
  await f.advance(2500);
  assert.equal(f.events.some(([id,type,round])=>id==='a'&&type==='queued:live-audio-reset'&&round>1),false);
  f.open();await f.advance(20000);
  assert.equal(f.rooms.a.stats().fakeConnected,true);assert.equal(f.rooms.b.stats().fakeConnected,true);
  const resets=f.events.filter(([,type])=>type==='queued:live-audio-reset').length;
  const round=Math.max(0,...f.events.filter(([,type])=>type==='queued:live-audio-reset').map(x=>x[2]));
  f.rooms.a.queueExpired('b',JSON.stringify({type:'live-audio-signal',version:1,round,signal:{kind:'offer'}}));
  f.rooms.a.ready('b');await f.advance(10000);
  assert.equal(f.events.filter(([,type])=>type==='queued:live-audio-reset').length,resets);
  assert.equal(f.rooms.a.stats().fakeConnected,true);
 }finally{f.close()}
});

test('invalid clock waits for a valid clock and the full pacing delay',async()=>{
 const f=fixture('a');try{
  f.rooms.a.ready('b');f.rooms.b.ready('a');await f.advance(100);
  f.clock(false);f.rooms.a.queueExpired('b',JSON.stringify({type:'live-audio-signal',version:1,round:0,signal:{kind:'offer'}}));
  await f.advance(5000);assert.equal(f.events.some(([id,type])=>id==='a'&&type==='queued:live-audio-reset'),false);
  f.clock(true);await f.advance(2950);assert.equal(f.events.some(([id,type])=>id==='a'&&type==='queued:live-audio-reset'),false);
  await f.advance(200);assert.equal(f.events.some(([id,type])=>id==='a'&&type==='queued:live-audio-reset'),true);
 }finally{f.close()}
});
for(const action of ['forget','close'])test(`deferred expiry cannot outlive ${action}`,async()=>{
 const f=fixture('a');try{
  f.rooms.a.ready('b');f.rooms.b.ready('a');await f.advance(100);
  f.rooms.a.queueExpired('b',JSON.stringify({type:'live-audio-signal',version:1,round:0,signal:{kind:'offer'}}));
  if(action==='forget')f.rooms.a.forgetPeer('b');else f.rooms.a.close();
  await f.advance(4000);
  assert.equal(f.events.some(([id,type])=>id==='a'&&type==='queued:live-audio-reset'),false);
 }finally{f.close()}
});
for(const blockedId of ['a','b'])test(`duplicate same-round expiries coalesce on ${blockedId}`,async()=>{
 const f=fixture(blockedId);try{
  f.rooms.a.ready('b');f.rooms.b.ready('a');await f.advance(100);
  const other=blockedId==='a'?'b':'a',room=f.rooms[blockedId];
  const signal=JSON.stringify({type:'live-audio-signal',version:1,round:0,signal:{kind:'offer'}});
  const reset=JSON.stringify({type:blockedId==='a'?'live-audio-reset':'live-audio-reset-request',version:1,round:0});
  for(let i=0;i<5;i++){room.queueExpired(other,signal);room.queueExpired(other,reset)}
  await f.advance(3100);
  const kind=blockedId==='a'?'queued:live-audio-reset':'queued:live-audio-reset-request';
  assert.equal(f.events.filter(([id,type])=>id===blockedId&&type===kind).length,1,'one coalesced recovery, not one per expired frame');
 }finally{f.close()}
});

for(const blockedId of ['a','b'])test(`capture replacement preserves current transport recovery for ${blockedId}`,async()=>{
 const f=fixture(blockedId);try{
  f.rooms.a.ready('b');f.rooms.b.ready('a');await f.advance(100);
  const other=blockedId==='a'?'b':'a';
  f.rooms[blockedId].queueExpired(other,JSON.stringify({type:'live-audio-signal',version:1,round:0,signal:{kind:'offer'}}));
  f.rooms.a.beginCapture('A'.repeat(43));
  f.open();await f.advance(20000);
  assert.equal(f.rooms.a.stats().fakeConnected,true);
  assert.equal(f.rooms.b.stats().fakeConnected,true);
 }finally{f.close()}
});
