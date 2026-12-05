// Talking in a room (ADR-130). Real voice-room logic for several people on a pretend network: the room messages, the
// microphone and the peer connections are stand-ins, so this checks who is linked to whom and when, not sound.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
const built=await build({stdin:{contents:"export * from './src/voice-room';export * from './src/voice-view'",resolveDir:process.cwd(),loader:'ts'},bundle:true,format:'esm',platform:'node',write:false});
const {VOICE_TYPE,VOICE_MAX_PEOPLE,createVoiceRoom,microphoneProblem,voiceButton,voicePeopleLine}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));

const flush=async()=>{for(let i=0;i<40;i++)await new Promise(r=>setImmediate(r))};
class Track extends EventTarget{kind='audio';enabled=true;readyState='live';stop(){this.readyState='ended'}}
class Mic{tracks=[new Track()];getAudioTracks(){return this.tracks}getTracks(){return this.tracks}}
// A stand-in connection. Two of them are joined when an offer made by one is answered by the other.
const offers=new Map();let serial=0;
class Pc extends EventTarget{
 localDescription=null;iceGatheringState='new';connectionState='new';tracks=[];candidates=[];closed=false;
 constructor(configuration,owner){super();this.configuration=configuration;this.owner=owner;this.n=++serial;owner.pcs.push(this)}
 addTrack(track){
  const index=this.tracks.push(track)-1;
  return {replaceTrack:async next=>{
   if(this.owner.replaceGate)await this.owner.replaceGate;
   if(this.closed||this.owner.rejectReplace)throw Error('Cannot replace track');
   this.tracks[index]=next;
  }};
 }
 addTransceiver(kind,{direction}){
  const t={sender:this.addTrack(null),receiver:{track:{kind}},direction};
  this.transceiver=t;return t;
 }
 getTransceivers(){return this.transceiver?[this.transceiver]:[]}
 async createOffer(){return {type:'offer',sdp:'v=0 offer '+this.n+' '+'x'.repeat(this.owner.sdpPadding)}}
 async createAnswer(){return {type:'answer',sdp:'v=0 answer '+this.n+' to '+this.remote.sdp.split(' ')[2]}}
 async setLocalDescription(d){if(this.owner.failLocal)throw Error('no');this.localDescription=d;if(d.type==='offer')offers.set(String(this.n),this);if(this.owner.earlyCandidate)this.candidate('early');if(!this.owner.delayGather){this.iceGatheringState='complete';this.dispatchEvent(new Event('icegatheringstatechange'))}}
 async setRemoteDescription(d){
  if(this.closed)throw Error('closed');
  if(this.owner.remoteGate)await this.owner.remoteGate;
  if(this.closed)throw Error('closed');
  this.remote=d;
  if(d.type==='offer'){if(!this.tracks.length)this.addTransceiver('audio',{direction:'recvonly'});this.peer=offers.get(d.sdp.split(' ')[2]);this.dispatchEvent(Object.assign(new Event('track'),{streams:[{from:this.peer.owner.id}]}))}
  else{
   const other=[...this.owner.world.values()].flatMap(o=>o.pcs).find(pc=>pc.peer===this&&!pc.closed);
   if(!other)throw Error('no answerer');
   this.peer=other;this.dispatchEvent(Object.assign(new Event('track'),{streams:[{from:other.owner.id}]}));
   for(const pc of [this,other]){pc.connectionState='connected';pc.dispatchEvent(new Event('connectionstatechange'))}
  }
 }
 async addIceCandidate(c){if(this.closed)throw Error('closed');this.candidates.push(c)}
 candidate(value){this.dispatchEvent(Object.assign(new Event('icecandidate'),{candidate:{candidate:'candidate:'+value,sdpMid:'0',sdpMLineIndex:0,usernameFragment:'ufrag'}}))}
 fail(){this.connectionState='failed';this.dispatchEvent(new Event('connectionstatechange'))}
 close(){this.closed=true;this.connectionState='closed'}
}
function world(ids,{deny=[],sdpPadding=0}={}){
 const people=new Map(),log=[];
 for(const id of ids){
  const me={id,pcs:[],playing:new Map(),changes:0,world:people,sdpPadding,mics:[],micRequests:0,reachable:new Set(ids.filter(x=>x!==id)),blocked:false};
  let sessions=0;
  me.voice=createVoiceRoom({selfId:()=>id,peers:()=>[...me.reachable],iceServers:()=>[{urls:'stun:stun.example:3478'}],
   send:(peer,raw)=>{if(me.blocked)return false;assert.ok(raw.length<=4096,'a room message is at most 4,096 characters');log.push({from:id,to:peer,m:JSON.parse(raw)});const other=people.get(peer);
    if(other&&other.reachable.has(id))setImmediate(()=>other.voice.receive(id,raw));return true},
   play:(peer,stream)=>{if(stream)me.playing.set(peer,stream);else me.playing.delete(peer)},changed:()=>{me.changes++},
   microphone:async()=>{me.micRequests++;if(me.micGate)await me.micGate;if(deny.includes(id)||me.denyMic)throw Object.assign(new Error('denied'),{name:'NotAllowedError'});const mic=new Mic();me.mics.push(mic);return mic},
   connection:configuration=>new Pc(configuration,me),session:()=>`${id}-session-${++sessions}`.padEnd(12,'0')});
  people.set(id,me);
 }
 return {people,log,get:id=>people.get(id)};
}
const live=person=>person.pcs.filter(pc=>!pc.closed);

test('two people who choose Talk are linked once, by the one with the lower id, and each hears the other',async()=>{
 const w=world(['alice','bob']),a=w.get('alice'),b=w.get('bob');
 assert.deepEqual(a.voice.state(),{phase:'off',muted:false,people:[],others:0,problem:''});
 await a.voice.join();await flush();
 assert.equal(a.voice.state().phase,'on');assert.deepEqual(a.voice.state().people,[],'alone in the call');
 assert.equal(b.voice.state().phase,'off');assert.equal(b.voice.state().others,1,'Bob sees that someone is talking');
 assert.equal(a.pcs.length,0,'no link until someone else joins');
 await b.voice.join();await flush();
 assert.equal(live(a).length,1);assert.equal(live(b).length,1);
 assert.equal(live(a)[0].localDescription.type,'offer','alice < bob, so Alice asks');assert.equal(live(b)[0].localDescription.type,'answer');
 assert.deepEqual(a.voice.state().people,[{id:'bob',muted:false,connected:true}]);
 assert.deepEqual(b.voice.state().people,[{id:'alice',muted:false,connected:true}]);
 assert.deepEqual(a.playing.get('bob'),{from:'bob'});assert.deepEqual(b.playing.get('alice'),{from:'alice'});
 assert.equal(live(a)[0].tracks.length,1,'only the microphone is sent');
 assert.deepEqual(live(a)[0].configuration.iceServers,[{urls:'stun:stun.example:3478'}],'the room’s own STUN and TURN servers are used');
 assert.ok(w.log.every(e=>e.m.type===VOICE_TYPE));
 assert.ok(w.log.filter(e=>e.m.op==='sdp').length<=4,'setting a link up costs a handful of room messages');
});

test('trickles early and late relay candidates even while gathering never completes',async()=>{
 const w=world(['alice','bob'],{sdpPadding:7000}),a=w.get('alice'),b=w.get('bob');
 a.delayGather=true;a.earlyCandidate=true;
 await a.voice.join();await b.voice.join();await flush();
 const pc=live(a)[0];assert.notEqual(pc.iceGatheringState,'complete');
 const sent=w.log.filter(e=>e.from==='alice');
 const parts=sent.filter(e=>e.m.op==='sdp');assert.equal(parts.length,3);
 const early=sent.findIndex(e=>e.m.op==='ice');
 assert(early>sent.findLastIndex(e=>e.m.op==='sdp'),'all SDP parts precede ICE');
 pc.candidate('relay-late');await flush();
 assert.deepEqual(live(b)[0].candidates.map(c=>c.candidate),['candidate:early','candidate:relay-late']);
 assert.equal(a.voice.state().people[0].connected,true);
 a.voice.close();b.voice.close();
});

test('queues ICE while remote description is pending and ignores stale negotiations and sessions',async()=>{
 const w=world(['alice','bob']),a=w.get('alice'),b=w.get('bob');let release;
 b.remoteGate=new Promise(r=>release=r);
 await a.voice.join();await b.voice.join();await flush();
 const first=live(a)[0],answerer=live(b)[0];
 const offer=w.log.find(e=>e.from==='alice'&&e.m.op==='sdp').m;
 first.candidate('queued');await flush();assert.equal(answerer.candidates.length,0);
 release();await flush();assert.deepEqual(answerer.candidates.map(c=>c.candidate),['candidate:queued']);
 const sessionB=w.log.find(e=>e.from==='bob'&&e.m.op==='in').m.from;
 const inject=(m)=>b.voice.receive('alice',JSON.stringify({type:VOICE_TYPE,...m}));
 inject({op:'ice',from:offer.from,to:sessionB,id:'stale-link-000',candidate:{candidate:'candidate:stale',sdpMid:'0',sdpMLineIndex:0}});
 inject({op:'ice',from:'stale-session',to:sessionB,id:offer.id,candidate:{candidate:'candidate:stale',sdpMid:'0',sdpMLineIndex:0}});
 inject({op:'ice',from:offer.from,to:'wrong-session',id:offer.id,candidate:{candidate:'candidate:stale',sdpMid:'0',sdpMLineIndex:0}});
 // Replaying a completed old offer cannot replace the active link.
 inject(offer);await flush();assert.equal(live(b)[0],answerer);assert.equal(answerer.candidates.length,1);
 a.voice.close();b.voice.close();
});

test('candidate queues are bounded and pending candidates are cancelled on leave',async()=>{
 const w=world(['alice','bob']),a=w.get('alice'),b=w.get('bob');let release;
 b.remoteGate=new Promise(r=>release=r);
 await a.voice.join();await b.voice.join();await flush();
 const sender=live(a)[0],receiver=live(b)[0];
 for(let i=0;i<80;i++)sender.candidate(String(i));
 await flush();assert.equal(w.log.filter(e=>e.from==='alice'&&e.m.op==='ice').length,32);
 b.voice.leave();release();await flush();assert.equal(receiver.candidates.length,0);
 a.voice.close();b.voice.close();
});

test('mute silences the microphone and tells the call; leaving stops the microphone, closes the links and tells the call',async()=>{
 const w=world(['alice','bob']),a=w.get('alice'),b=w.get('bob');
 await a.voice.join();await b.voice.join();await flush();
 const track=a.mics[0].tracks[0];
 a.voice.press();await flush();
 assert.equal(track.readyState,'ended');assert.equal(a.voice.state().muted,true);
 assert.equal(b.voice.state().people[0].muted,true,'Bob sees that Alice is muted');
 assert.equal(a.micRequests,1,'Mute did not ask for the mic');assert.equal(live(a).length,1);
 const before=live(a)[0],sdp=w.log.filter(row=>row.m.op==='sdp').length;
 await a.voice.press();await flush();
 const replacement=a.mics[1].tracks[0];
 assert.equal(replacement.enabled,true);assert.equal(b.voice.state().people[0].muted,false);
 assert.equal(live(a)[0],before);assert.equal(before.tracks[0],replacement);
 assert.equal(w.log.filter(row=>row.m.op==='sdp').length,sdp,'Unmute keeps the old connection and protocol');
 a.voice.leave();await flush();
 assert.equal(replacement.readyState,'ended','the new microphone is released');
 assert.equal(live(a).length,0);assert.equal(live(b).length,0,'Bob’s side of the link closes too');
 assert.equal(a.playing.size,0);assert.equal(b.playing.size,0);
 assert.equal(a.voice.state().phase,'off');assert.equal(a.voice.state().others,1,'Bob is still in the call');
 assert.deepEqual(b.voice.state().people,[]);
 // Alice can come back, with a fresh session.
 await a.voice.join();await flush();
 assert.equal(live(a).length,1);assert.deepEqual(b.voice.state().people,[{id:'alice',muted:false,connected:true}]);
 assert.notEqual(w.log.filter(e=>e.from==='alice'&&e.m.op==='in').at(-1).m.from,w.log.find(e=>e.from==='alice'&&e.m.op==='in').m.from);
});

test('a peer joining a muted member can listen and talk once that member chooses Unmute',async()=>{
 for(const [mutedId,joiningId] of [['alice','bob'],['bob','alice']]){
  const w=world(['alice','bob']),a=w.get(mutedId),b=w.get(joiningId);
  await a.voice.join();a.voice.setMuted(true);
  await b.voice.join();await flush();
  const pc=live(a)[0];assert.ok(pc);
  assert.deepEqual(pc.tracks,[null]);
  assert.equal(pc.transceiver.direction,'sendrecv');
  assert.equal(a.playing.has(joiningId),true);
  assert.equal(b.voice.state().people[0].muted,true);
  assert.equal(a.micRequests,1);
  await a.voice.press();await flush();
  assert.equal(pc.tracks[0],a.mics[1].tracks[0]);
  assert.equal(b.voice.state().people[0].muted,false);
  a.voice.close();b.voice.close();
 }
});

test('Unmute stays private and retryable if permission or sender replacement fails',async()=>{
 const w=world(['alice','bob']),a=w.get('alice'),b=w.get('bob');
 await a.voice.join();await b.voice.join();await flush();a.voice.setMuted(true);
 const pc=live(a)[0];a.denyMic=true;
 await a.voice.press();
 assert.match(a.voice.state().problem,/site settings, then choose Unmute again/);
 assert.equal(a.voice.state().phase,'on');assert.equal(a.voice.state().muted,true);
 a.denyMic=false;a.rejectReplace=true;
 await a.voice.press();await flush();
 assert.equal(a.mics[1].tracks[0].readyState,'ended');
 assert.equal(b.voice.state().people[0].muted,true);
 a.rejectReplace=false;
 await a.voice.press();await flush();
 assert.equal(pc.tracks[0],a.mics[2].tracks[0]);assert.equal(b.voice.state().people[0].muted,false);
 a.voice.close();b.voice.close();
});

test('leaving during an Unmute prompt stops a late track and cannot affect the rejoined session',async()=>{
 const w=world(['alice','bob']),a=w.get('alice'),b=w.get('bob');
 await a.voice.join();await b.voice.join();await flush();a.voice.setMuted(true);
 let release;a.micGate=new Promise(resolve=>{release=resolve});
 const pending=a.voice.press();
 assert.equal(voiceButton(a.voice.state()).busy,true);
 await a.voice.press();assert.equal(a.micRequests,2,'a second press does not ask twice');
 a.voice.leave();a.micGate=undefined;
 await a.voice.join();await flush();
 const active=a.mics[1].tracks[0];
 release();await pending;await flush();
 assert.equal(a.mics[2].tracks[0].readyState,'ended');
 assert.equal(live(a)[0].tracks[0],active);
 assert.equal(b.voice.state().people[0].muted,false);
 a.voice.close();b.voice.close();
});

test('muting during sender replacement fences every track until the next explicit Unmute',async()=>{
 const w=world(['alice','bob']),a=w.get('alice'),b=w.get('bob');
 let unblock;b.remoteGate=new Promise(resolve=>{unblock=resolve});
 await a.voice.join();await b.voice.join();await flush();
 const pc=live(a)[0];assert.equal(pc.connectionState,'new');a.voice.setMuted(true);
 assert.equal(a.mics[0].tracks[0].readyState,'ended');
 let release;a.replaceGate=new Promise(resolve=>{release=resolve});
 const pending=a.voice.press();await flush();
 const pendingTrack=a.mics[1].tracks[0];
 assert.equal(pendingTrack.enabled,false);
 a.voice.setMuted(true);assert.equal(pendingTrack.readyState,'ended');
 release();await pending;unblock();await flush();
 assert.equal(a.voice.state().muted,true);
 assert.equal(b.voice.state().people[0].muted,true);
 a.replaceGate=undefined;await a.voice.press();await flush();
 assert.equal(pc.tracks[0],a.mics[2].tracks[0]);
 assert.equal(b.voice.state().people[0].muted,false);
 a.voice.close();b.voice.close();
});

test('four people form one link per pair; someone who has not chosen Talk sends and hears nothing',async()=>{
 const ids=['a1','b2','c3','d4','e5'],w=world(ids);
 for(const id of ids.slice(0,4))await w.get(id).voice.join();
 await flush();
 for(const id of ids.slice(0,4)){
  const me=w.get(id);
  assert.equal(live(me).length,3,id);assert.equal(me.voice.state().people.length,3);assert.ok(me.voice.state().people.every(p=>p.connected));assert.equal(me.playing.size,3);
 }
 const quiet=w.get('e5');
 assert.equal(quiet.pcs.length,0);assert.equal(quiet.mics.length,0,'no microphone was asked for');assert.equal(quiet.playing.size,0);assert.equal(quiet.voice.state().others,4);
 assert.equal(w.log.filter(e=>e.from==='e5').length,0);
 assert.equal(voiceButton(quiet.voice.state()).label,'Talk · 4 in');
});

test('a refused microphone is explained and nothing is announced; the button says what it will do',async()=>{
 const w=world(['alice','bob'],{deny:['alice']}),a=w.get('alice');
 await a.voice.join();await flush();
 assert.equal(a.voice.state().phase,'off');assert.match(a.voice.state().problem,/microphone is blocked/);
 assert.equal(w.log.length,0);
 assert.match(microphoneProblem({name:'NotFoundError'}),/No microphone/);assert.match(microphoneProblem({name:'NotReadableError'}),/in use/);assert.match(microphoneProblem(undefined),/could not be started/);
 const state=(phase,muted=false,others=0)=>({phase,muted,people:[],others,problem:''});
 assert.deepEqual(voiceButton(state('off')),{label:'Talk',hint:'Talk out loud with the people in this room',pressed:false,busy:false});
 assert.equal(voiceButton(state('asking')).busy,true);
 assert.equal(voiceButton(state('on')).label,'Mute');assert.equal(voiceButton(state('on',true)).label,'Unmute');assert.equal(voiceButton(state('on',true)).pressed,true);
});

test('words from an earlier visit, from the wrong side, or not about voice change nothing',async()=>{
 const w=world(['alice','bob']),a=w.get('alice'),b=w.get('bob');
 assert.equal(a.voice.receive('bob','{"type":"chat","text":"hello"}'),false,'other room messages pass through untouched');
 assert.equal(a.voice.receive('bob','not json'),false);
 assert.equal(a.voice.receive('bob','{"type":"'+VOICE_TYPE+'",broken'),true,'a broken voice message is swallowed, not shown as chat');
 await a.voice.join();await b.voice.join();await flush();
 const mine=w.log.find(e=>e.from==='alice'&&e.m.op==='in').m.from,theirs=w.log.find(e=>e.from==='bob'&&e.m.op==='in').m.from;
 const send=m=>a.voice.receive('bob',JSON.stringify({type:VOICE_TYPE,...m}));
 send({op:'out',from:'bob-session-old0'});await flush();
 assert.equal(a.voice.state().people.length,1,'an old session cannot hang up the new one');
 send({op:'mute',from:theirs,muted:'yes'});assert.equal(a.voice.state().people[0].muted,false);
 // Bob has the higher id: an offer from him is refused, as is a description aimed at another session.
 const before=a.pcs.length;
 send({op:'sdp',from:theirs,to:mine,kind:'offer',id:'offer0000001',part:0,total:1,data:'v=0 offer 999'});await flush();
 send({op:'sdp',from:theirs,to:'someone-else0',kind:'answer',id:'answer000001',part:0,total:1,data:'v=0 answer 1 to 1'});await flush();
 send({op:'sdp',from:theirs,to:mine,kind:'answer',id:'answer000002',part:1,total:2,data:'tail without a head'});await flush();
 send({op:'sdp',from:theirs,to:mine,kind:'answer',id:'answer000003',part:0,total:99,data:'too many parts'});await flush();
 assert.equal(a.pcs.length,before);assert.deepEqual(a.voice.state().people,[{id:'bob',muted:false,connected:true}],'the working link is untouched');
 assert.equal(a.voice.receive('alice',JSON.stringify({type:VOICE_TYPE,op:'in',from:'alice-self-000',muted:false})),true);
 assert.equal(a.voice.state().people.length,1,'a message that claims to be from this device is ignored');
});

test('a long description travels in parts and is put back together',async()=>{
 const w=world(['alice','bob'],{sdpPadding:7000}),a=w.get('alice'),b=w.get('bob');
 await a.voice.join();await b.voice.join();await flush();
 const parts=w.log.filter(e=>e.from==='alice'&&e.m.op==='sdp'&&e.m.kind==='offer');
 assert.equal(parts.length,3);assert.deepEqual(parts.map(e=>e.m.part),[0,1,2]);
 assert.equal(live(b)[0].remote.sdp.length,parts.reduce((n,e)=>n+e.m.data.length,0));
 assert.equal(a.voice.state().people[0].connected,true);
});

test('a link that fails is tried again by the same side, a few times and no more',async()=>{
 const timers=[];const w=world(['alice','bob']),a=w.get('alice'),b=w.get('bob');
 await a.voice.join();await b.voice.join();await flush();
 const oldOffer=w.log.find(e=>e.from==='alice'&&e.m.op==='sdp').m;
 const oldAnswer=w.log.find(e=>e.from==='bob'&&e.m.op==='sdp').m;
 live(a)[0].fail();await flush();
 assert.equal(a.voice.state().people[0].connected,false);assert.equal(a.playing.size,0);
 await new Promise(r=>setTimeout(r,2700));await flush();
 assert.equal(a.voice.state().people[0].connected,true,'Alice asked again and Bob answered');
 assert.equal(live(a).length,1);assert.equal(live(b).length,1,'Bob dropped his old side of the link');
 const freshA=live(a)[0],freshB=live(b)[0];
 const send=(who,peer,m)=>who.voice.receive(peer,JSON.stringify({type:VOICE_TYPE,...m}));
 send(a,'bob',oldAnswer);send(b,'alice',oldOffer);
 send(a,'bob',{op:'ice',from:oldAnswer.from,to:oldAnswer.to,id:oldAnswer.id,candidate:{candidate:'candidate:old',sdpMid:'0',sdpMLineIndex:0}});
 send(b,'alice',{op:'ice',from:oldOffer.from,to:oldOffer.to,id:oldOffer.id,candidate:{candidate:'candidate:old',sdpMid:'0',sdpMLineIndex:0}});
 await flush();assert.equal(live(a)[0],freshA);assert.equal(live(b)[0],freshB);
 assert.equal(freshA.candidates.length,0);assert.equal(freshB.candidates.length,0);
});

test('someone who becomes unreachable leaves the call, and a torn-down room ends it with a word why',async()=>{
 const w=world(['alice','bob','carol']),a=w.get('alice'),b=w.get('bob'),c=w.get('carol');
 for(const p of [a,b,c])await p.voice.join();await flush();
 a.reachable.delete('carol');a.voice.peerGone('carol');
 assert.deepEqual(a.voice.state().people.map(p=>p.id),['bob']);assert.equal(a.playing.has('carol'),false);
 assert.equal(live(a).length,1);
 const track=a.mics[0].tracks[0];
 a.voice.interrupted(true);
 assert.equal(a.voice.state().phase,'off');assert.equal(track.readyState,'ended');assert.equal(live(a).length,0);
 assert.match(a.voice.state().problem,/interrupted/);assert.equal(a.voice.state().others,0);
 b.voice.interrupted(false);assert.equal(b.voice.state().problem,'');
 // A microphone that is unplugged ends the call for that person, plainly.
 const mic=c.mics[0].tracks[0];mic.readyState='ended';mic.dispatchEvent(new Event('ended'));
 assert.equal(c.voice.state().phase,'off');assert.match(c.voice.state().problem,/microphone stopped/);
});

test('a call holds as many people as a room, the room message queue is bounded, and the page has the controls',async()=>{
 assert.equal(VOICE_MAX_PEOPLE,8);
 const ids=Array.from({length:9},(_,i)=>'p'+i),w=world(ids);
 for(const id of ids.slice(0,8))await w.get(id).voice.join();await flush();
 for(const id of ids.slice(0,8)){assert.equal(w.get(id).voice.state().phase,'on',id);assert.equal(live(w.get(id)).length,7,id)}
 const last=w.get('p8');
 assert.equal(last.voice.state().others,8,'a ninth device sees a full call');
 await last.voice.join();await flush();
 assert.equal(last.voice.state().phase,'off');assert.equal(last.voice.state().problem,'The call is full.');
 // A blocked channel does not grow an unbounded queue.
 const x=world(['alice','bob']),a=x.get('alice');a.blocked=true;
 await a.voice.join();for(let i=0;i<200;i++)await a.voice.setMuted(i%2===0);
 assert.equal(a.voice.state().phase,'on');a.voice.close();
 assert.equal(voicePeopleLine({phase:'on',muted:false,people:[],others:0,problem:''},()=>''),'Nobody else is in the call yet. They join with Talk.');
 assert.equal(voicePeopleLine({phase:'on',muted:false,people:[{id:'b',muted:false,connected:true},{id:'c',muted:false,connected:true}],others:0,problem:''},id=>id==='b'?'Bea':''),'In the call with Bea and Someone.');
 assert.equal(voicePeopleLine({phase:'off',muted:false,people:[],others:2,problem:''},()=>''),'');
 const html=await readFile('index.html','utf8');
 for(const id of ['voice-talk','voice-talk-label','voice-leave','voice-bar','voice-people','voice-status','voice-audio'])assert.equal(html.split(`id="${id}"`).length,2,id);
 assert.match(html,/<button id="voice-talk" type="button" class="voice-talk" data-voice="off" aria-pressed="false" hidden>/,'hidden until the page is in a room that can talk');
});
