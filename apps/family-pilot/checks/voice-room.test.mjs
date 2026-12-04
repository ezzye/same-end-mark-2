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
 localDescription=null;iceGatheringState='new';connectionState='new';tracks=[];closed=false;
 constructor(configuration,owner){super();this.configuration=configuration;this.owner=owner;this.n=++serial;owner.pcs.push(this)}
 addTrack(track){this.tracks.push(track)}
 async createOffer(){return {type:'offer',sdp:'v=0 offer '+this.n+' '+'x'.repeat(this.owner.sdpPadding)}}
 async createAnswer(){return {type:'answer',sdp:'v=0 answer '+this.n+' to '+this.remote.sdp.split(' ')[2]}}
 async setLocalDescription(d){if(this.owner.failLocal)throw Error('no');this.localDescription=d;if(d.type==='offer')offers.set(String(this.n),this);if(!this.owner.delayGather){this.iceGatheringState='complete';this.dispatchEvent(new Event('icegatheringstatechange'))}}
 async setRemoteDescription(d){
  if(this.closed)throw Error('closed');
  this.remote=d;
  if(d.type==='offer'){this.peer=offers.get(d.sdp.split(' ')[2]);this.dispatchEvent(Object.assign(new Event('track'),{streams:[{from:this.peer.owner.id}]}))}
  else{
   const other=[...this.owner.world.values()].flatMap(o=>o.pcs).find(pc=>pc.peer===this&&!pc.closed);
   if(!other)throw Error('no answerer');
   this.peer=other;this.dispatchEvent(Object.assign(new Event('track'),{streams:[{from:other.owner.id}]}));
   for(const pc of [this,other]){pc.connectionState='connected';pc.dispatchEvent(new Event('connectionstatechange'))}
  }
 }
 fail(){this.connectionState='failed';this.dispatchEvent(new Event('connectionstatechange'))}
 close(){this.closed=true;this.connectionState='closed'}
}
function world(ids,{deny=[],sdpPadding=0}={}){
 const people=new Map(),log=[];
 for(const id of ids){
  const me={id,pcs:[],playing:new Map(),changes:0,world:people,sdpPadding,mics:[],reachable:new Set(ids.filter(x=>x!==id)),blocked:false};
  let sessions=0;
  me.voice=createVoiceRoom({selfId:()=>id,peers:()=>[...me.reachable],iceServers:()=>[{urls:'stun:stun.example:3478'}],
   send:(peer,raw)=>{if(me.blocked)return false;assert.ok(raw.length<=4096,'a room message is at most 4,096 characters');log.push({from:id,to:peer,m:JSON.parse(raw)});const other=people.get(peer);
    if(other&&other.reachable.has(id))setImmediate(()=>other.voice.receive(id,raw));return true},
   play:(peer,stream)=>{if(stream)me.playing.set(peer,stream);else me.playing.delete(peer)},changed:()=>{me.changes++},
   microphone:async()=>{if(deny.includes(id))throw Object.assign(new Error('denied'),{name:'NotAllowedError'});const mic=new Mic();me.mics.push(mic);return mic},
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

test('waits for the final gathered candidates before sending a description',async()=>{
 const w=world(['alice','bob']),a=w.get('alice'),b=w.get('bob');
 a.delayGather=true;
 await a.voice.join();await b.voice.join();await flush();
 assert.equal(w.log.filter(e=>e.from==='alice'&&e.m.op==='sdp').length,0);
 const pc=live(a)[0];pc.localDescription.sdp+=' late-relay-candidate';pc.iceGatheringState='complete';pc.dispatchEvent(new Event('icegatheringstatechange'));
 await flush();
 assert.match(w.log.find(e=>e.from==='alice'&&e.m.op==='sdp').m.data,/late-relay-candidate/);
 assert.equal(a.voice.state().people[0].connected,true);
 a.voice.close();b.voice.close();
});

test('mute silences the microphone and tells the call; leaving stops the microphone, closes the links and tells the call',async()=>{
 const w=world(['alice','bob']),a=w.get('alice'),b=w.get('bob');
 await a.voice.join();await b.voice.join();await flush();
 const track=a.mics[0].tracks[0];
 a.voice.press();await flush();
 assert.equal(track.enabled,false);assert.equal(a.voice.state().muted,true);
 assert.equal(b.voice.state().people[0].muted,true,'Bob sees that Alice is muted');
 assert.equal(track.readyState,'live','muted, not gone: the link stays up');assert.equal(live(a).length,1);
 a.voice.press();await flush();
 assert.equal(track.enabled,true);assert.equal(b.voice.state().people[0].muted,false);
 a.voice.leave();await flush();
 assert.equal(track.readyState,'ended','the microphone is released');
 assert.equal(live(a).length,0);assert.equal(live(b).length,0,'Bob’s side of the link closes too');
 assert.equal(a.playing.size,0);assert.equal(b.playing.size,0);
 assert.equal(a.voice.state().phase,'off');assert.equal(a.voice.state().others,1,'Bob is still in the call');
 assert.deepEqual(b.voice.state().people,[]);
 // Alice can come back, with a fresh session.
 await a.voice.join();await flush();
 assert.equal(live(a).length,1);assert.deepEqual(b.voice.state().people,[{id:'alice',muted:false,connected:true}]);
 assert.notEqual(w.log.filter(e=>e.from==='alice'&&e.m.op==='in').at(-1).m.from,w.log.find(e=>e.from==='alice'&&e.m.op==='in').m.from);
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
 live(a)[0].fail();await flush();
 assert.equal(a.voice.state().people[0].connected,false);assert.equal(a.playing.size,0);
 await new Promise(r=>setTimeout(r,2700));await flush();
 assert.equal(a.voice.state().people[0].connected,true,'Alice asked again and Bob answered');
 assert.equal(live(a).length,1);assert.equal(live(b).length,1,'Bob dropped his old side of the link');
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
 await a.voice.join();for(let i=0;i<200;i++)a.voice.setMuted(i%2===0);
 assert.equal(a.voice.state().phase,'on');a.voice.close();
 assert.equal(voicePeopleLine({phase:'on',muted:false,people:[],others:0,problem:''},()=>''),'Nobody else is in the call yet. They join with Talk.');
 assert.equal(voicePeopleLine({phase:'on',muted:false,people:[{id:'b',muted:false,connected:true},{id:'c',muted:false,connected:true}],others:0,problem:''},id=>id==='b'?'Bea':''),'In the call with Bea and Someone.');
 assert.equal(voicePeopleLine({phase:'off',muted:false,people:[],others:2,problem:''},()=>''),'');
 const html=await readFile('index.html','utf8');
 for(const id of ['voice-talk','voice-talk-label','voice-leave','voice-bar','voice-people','voice-status','voice-audio'])assert.equal(html.split(`id="${id}"`).length,2,id);
 assert.match(html,/<button id="voice-talk" type="button" class="voice-talk" data-voice="off" aria-pressed="false" hidden>/,'hidden until the page is in a room that can talk');
});
