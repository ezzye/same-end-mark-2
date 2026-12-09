// Guests' sources on the host's desk (ADR-137): asking, accepting, looking, going on air and coming off, undoing,
// a full desk, people leaving, and words from an earlier visit or from the wrong person changing nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({stdin:{contents:"export * from './src/desk-room'",resolveDir:process.cwd(),loader:'ts'},bundle:true,format:'esm',platform:'node',write:false});
const {createDeskRoom,DESK_TYPE,DESK_MAX_REQUESTS,deskKindWords}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));

class Track extends EventTarget{constructor(kind){super();this.kind=kind;this.readyState='live';this.enabled=true}stop(){this.readyState='ended'}end(){this.readyState='ended';this.dispatchEvent(new Event('ended'))}}
class Stream{constructor(tracks){this.tracks=tracks}getTracks(){return this.tracks}getVideoTracks(){return this.tracks.filter(t=>t.kind==='video')}getAudioTracks(){return this.tracks.filter(t=>t.kind==='audio')}}
const camera=()=>new Stream([new Track('video'),new Track('audio')]);
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const settle=async()=>{for(let i=0;i<8;i++)await tick()};

// Stand-ins for the browser's connections: an offer and its answer meet through this table.
function network(){
 const offers=new Map();let made=0;
 class Pc extends EventTarget{
  constructor(){super();this.iceGatheringState='complete';this.connectionState='new';this.localDescription=null;this.senders=[];this.closed=false}
  addTrack(track){const sender={track,replaced:[],getParameters:()=>({}),setParameters:async()=>{},replaceTrack:async next=>{sender.track=next;sender.replaced.push(next)}};this.senders.push(sender);return sender}
  getSenders(){return this.senders}
  async createOffer(){return {type:'offer',sdp:'offer-'+(++made)}}
  async createAnswer(){return {type:'answer',sdp:'answer-for-'+this.remote}}
  async setLocalDescription(d){this.localDescription=d;if(d.type==='offer')offers.set(d.sdp,this)}
  async setRemoteDescription(d){
   if(d.type==='offer'){this.remote=d.sdp;this.other=offers.get(d.sdp);if(!this.other)throw Error('unknown offer');
    this.dispatchEvent(Object.assign(new Event('track'),{streams:[new Stream(this.other.senders.map(s=>s.track))]}))}
   else{const answerer=[...pcs].find(pc=>pc.other===this);if(!answerer)throw Error('unknown answer');for(const pc of [this,answerer]){pc.connectionState='connected';pc.dispatchEvent(new Event('connectionstatechange'))}}
  }
  close(){this.closed=true;this.connectionState='closed'}
  drop(){this.connectionState='failed';this.dispatchEvent(new Event('connectionstatechange'))}
 }
 const pcs=new Set();
 return {connection:()=>{const pc=new Pc();pcs.add(pc);return pc},pcs};
}
function room(names=['host','ama','kofi'],options={}){
 const net=network(),people=new Map(),gone=new Set();let sessions=0;
 const add=name=>{
  const log={changed:0,streams:[],lost:[],air:[]};
  const desk=createDeskRoom({selfId:()=>name,isHost:()=>name==='host',host:()=>name==='host'||gone.has('host')?undefined:'host',
   peers:()=>[...people.keys()].filter(other=>other!==name&&!gone.has(other)),
   send:(peer,raw)=>{
    if(gone.has(peer)||options.blockSend?.(name,peer,raw))return false;
    queueMicrotask(()=>people.get(peer)?.desk.receive(name,raw));return true
   },
   iceServers:()=>[],changed:()=>{log.changed++},stream:(peer,stream)=>log.streams.push([peer,!!stream]),lost:peer=>log.lost.push(peer),air:(on,kind)=>log.air.push([on,kind]),
   connection:net.connection,session:()=>'session'+String(++sessions).padStart(4,'0'),...(options.maxRequests?{maxRequests:()=>options.maxRequests}:{})});
  people.set(name,{desk,log});
 };
 for(const name of names)add(name);
 const leave=name=>{gone.add(name);for(const [other,{desk}] of people)if(other!==name)desk.peerGone(name)};
 return {net,people,leave,desk:name=>people.get(name).desk,log:name=>people.get(name).log};
}
const states=desk=>desk.requests().map(r=>`${r.peer}:${r.kind}:${r.state}${r.connected?':connected':''}${r.cued?':cued':''}${r.onAir?':on-air':''}`).join(' ');

test('a guest asks once; the host accepts, looks, puts them on air and takes them off as often as they like',async()=>{
 const r=room(),host=r.desk('host'),ama=r.desk('ama');
 const offered=camera();
 await ama.ask('camera',async()=>offered);await settle();
 assert.equal(ama.guest().phase,'asking');
 assert.equal(states(host),'ama:camera:asking');
 assert(offered.getTracks().every(t=>!t.enabled),'nothing is sent until the host asks for it');
 assert.equal(ama.offering(),offered);

 host.accept('ama');await settle();
 assert.equal(ama.guest().phase,'desk');assert.equal(ama.guest().connected,true);
 assert.equal(states(host),'ama:camera:ready:connected');
 assert.deepEqual(r.log('host').streams,[['ama',true]]);
 assert(offered.getTracks().every(t=>!t.enabled),'accepted, and still not sending');

 host.cue('ama');await settle();
 assert.equal(ama.guest().sending,true);assert(offered.getTracks().every(t=>t.enabled));
 assert.equal(states(host),'ama:camera:ready:connected:cued');

 const stream=host.air('ama');await settle();
 assert(stream&&stream===host.streamOf('ama'));assert.equal(host.shares(stream),true);
 assert.equal(ama.guest().phase,'air');
 assert.deepEqual(r.log('ama').air,[[true,'camera']]);

 host.cue(undefined);await settle();
 assert.equal(ama.guest().sending,true,'a source on air keeps sending when the host stops looking');
 host.air(undefined);await settle();
 assert.equal(ama.guest().phase,'desk');assert.equal(ama.guest().sending,false);
 assert(offered.getTracks().every(t=>!t.enabled&&t.readyState==='live'),'off air: paused, and still open for next time');
 assert.deepEqual(r.log('ama').air,[[true,'camera'],[false,'camera']]);

 // The same request, on air again without asking.
 assert(host.air('ama'));await settle();
 assert.equal(ama.guest().phase,'air');assert.equal(ama.guest().sending,true);
 assert.deepEqual(r.log('host').lost,[]);
});

test('only a camera, file, or confirmed browser tab is eligible for hosted transcription on air',async()=>{
 for(const [kind,surface,eligible] of [
  ['camera',undefined,true],
  ['file',undefined,true],
  ['display','browser',true],
  ['display','monitor',false],
  ['display','window',false],
  ['display',undefined,false],
 ]){
  const r=room(['host','ama']),host=r.desk('host'),ama=r.desk('ama'),stream=camera();
  if(surface)stream.getVideoTracks()[0].getSettings=()=>({displaySurface:surface});
  await ama.ask(kind,async()=>stream);await settle();
  host.accept('ama');host.cue('ama');await settle();
  assert.equal(host.allowsHostedTranscription('ama'),false,'preview only');
  assert(host.air('ama'));
  assert.equal(host.allowsHostedTranscription('ama'),eligible,`${kind}: ${surface}`);
  host.air(undefined);
  assert.equal(host.allowsHostedTranscription('ama'),false,'off air');
  ama.undo();await settle();
 }
});

test('undoing the request lets the camera go and takes the source off the desk, and off air',async()=>{
 const r=room(),host=r.desk('host'),ama=r.desk('ama'),offered=camera();
 await ama.ask('camera',async()=>offered);await settle();host.accept('ama');await settle();host.air('ama');await settle();
 ama.undo();await settle();
 assert.deepEqual(ama.guest(),{phase:'idle',sending:false,connected:false,problem:''});
 assert(offered.getTracks().every(t=>t.readyState==='ended'));
 assert.equal(states(host),'');
 assert.deepEqual(r.log('host').lost,['ama'],'the host is told the source on air has gone');
 assert.deepEqual(r.log('host').streams.at(-1),['ama',false]);
 assert.deepEqual(r.log('ama').air.at(-1),[false,'camera']);
 assert.equal(host.air('ama'),undefined);
});

test('the host says not now, or takes an accepted source off the desk, and the guest is told which',async()=>{
 const r=room(),host=r.desk('host'),ama=r.desk('ama'),kofi=r.desk('kofi'),a=camera(),k=camera();
 await ama.ask('camera',async()=>a);await kofi.ask('display',async()=>k);await settle();
 assert.equal(states(host),'ama:camera:asking kofi:display:asking');
 host.decline('ama');await settle();
 assert.equal(ama.guest().phase,'idle');assert.equal(ama.guest().problem,'The host did not take up your request this time.');
 assert(a.getTracks().every(t=>t.readyState==='ended'));
 host.accept('kofi');await settle();host.decline('kofi');await settle();
 assert.equal(kofi.guest().problem,'The host took your source off the desk.');
 assert.equal(states(host),'');
 // Asking again is a new request.
 await ama.ask('file',async()=>camera());await settle();
 assert.equal(states(host),'ama:file:asking');assert.equal(ama.guest().problem,'');
});

test('a desk holds eight requests unless the room says otherwise, and the next person is told it is full',async()=>{
 assert.equal(DESK_MAX_REQUESTS,8);
 const r=room(['host','ama','kofi','priya'],{maxRequests:2}),host=r.desk('host');
 await r.desk('ama').ask('camera',async()=>camera());await r.desk('kofi').ask('camera',async()=>camera());await settle();
 const late=camera();await r.desk('priya').ask('camera',async()=>late);await settle();
 assert.equal(host.requests().length,2);
 assert.equal(r.desk('priya').guest().problem,'The host’s desk is full just now. Try again later.');
 assert(late.getTracks().every(t=>t.readyState==='ended'));
 r.desk('ama').undo();await settle();
 await r.desk('priya').ask('camera',async()=>camera());await settle();
 assert.equal(states(host),'kofi:camera:asking priya:camera:asking');
});

test('a delayed decline releases the camera and cannot affect a later request',async()=>{
 let blocked=true, firstSession;
 const delivered=[];
 const r=room(['host','ama'],{blockSend:(name,peer,raw)=>{
  const message=JSON.parse(raw);
  if(message.op==='ask')firstSession??=message.from;
  if(message.op!=='drop')return false;
  if(blocked)return true;
  delivered.push(raw);
  return false;
 }});
 const host=r.desk('host'),ama=r.desk('ama'),offered=camera();
 await ama.ask('camera',async()=>offered);await settle();
 host.decline('ama');
 assert.equal(states(host),'');
 blocked=false;
 for(let tries=0;tries<20&&ama.guest().phase!=='idle';tries++){
  await new Promise(resolve=>setTimeout(resolve,20));
 }
 assert.equal(ama.guest().phase,'idle');
 assert(offered.getTracks().every(track=>track.readyState==='ended'));

 await ama.ask('camera',async()=>camera());await settle();
 ama.receive('host',delivered[0]);
 host.receive('ama',JSON.stringify({type:DESK_TYPE,op:'undo',from:firstSession}));
 assert.equal(ama.guest().phase,'asking');
 assert.equal(states(host),'ama:camera:asking');
});

test('only one guest is looked at at a time, and only one is on air',async()=>{
 const r=room(),host=r.desk('host'),ama=r.desk('ama'),kofi=r.desk('kofi');
 await ama.ask('camera',async()=>camera());await kofi.ask('file',async()=>camera());await settle();
 host.accept('ama');host.accept('kofi');await settle();
 host.cue('ama');await settle();host.cue('kofi');await settle();
 assert.equal(ama.guest().sending,false);assert.equal(kofi.guest().sending,true);
 host.air('ama');await settle();
 assert.equal(ama.guest().phase,'air');assert.equal(kofi.guest().phase,'desk');
 host.air('kofi');await settle();
 assert.equal(ama.guest().phase,'desk');assert.equal(ama.guest().sending,false);
 assert.equal(kofi.guest().phase,'air');
 assert.equal(states(host),'ama:camera:ready:connected kofi:file:ready:connected:cued:on-air');
 // Someone who has only asked cannot be looked at or put on air.
 const r2=room(),h2=r2.desk('host');await r2.desk('ama').ask('camera',async()=>camera());await settle();
 h2.cue('ama');assert.equal(h2.air('ama'),undefined);await settle();
 assert.equal(r2.desk('ama').guest().phase,'asking');assert.equal(states(h2),'ama:camera:asking');
});

test('a camera that cannot start, a cancelled picker, and a source that stops',async()=>{
 const r=room(),host=r.desk('host'),ama=r.desk('ama');
 await ama.ask('camera',async()=>{throw new Error('The camera or microphone is blocked for this site.')});
 assert.equal(ama.guest().phase,'idle');assert.equal(ama.guest().problem,'The camera or microphone is blocked for this site.');
 await ama.ask('display',async()=>{throw Object.assign(new Error('Permission denied'),{name:'NotAllowedError'})});
 assert.equal(ama.guest().problem,'','a cancelled tab picker is not a problem');
 await ama.ask('file',async()=>{throw new Error('No file was chosen.')});
 assert.equal(ama.guest().problem,'');
 await settle();assert.equal(states(host),'','nothing reached the host');

 const tab=camera();await ama.ask('display',async()=>tab);await settle();host.accept('ama');await settle();host.air('ama');await settle();
 tab.getVideoTracks()[0].end();await settle();
 assert.equal(ama.guest().phase,'idle');assert.equal(ama.guest().problem,'Your tab or screen stopped, so your request ended.');
 assert.equal(states(host),'');assert.deepEqual(r.log('host').lost,['ama']);

 // Undo while the browser is still asking: whatever opens afterwards is let go.
 let release;const slow=new Promise(resolve=>{release=resolve});
 const asking=ama.ask('camera',()=>slow);await tick();
 assert.equal(ama.guest().phase,'opening');
 ama.undo();const late=camera();release(late);await asking;await settle();
 assert.equal(ama.guest().phase,'idle');assert(late.getTracks().every(t=>t.readyState==='ended'));assert.equal(states(host),'');
});

test('when the guest leaves the host forgets them; when the host leaves the guest lets go',async()=>{
 const r=room(),host=r.desk('host'),ama=r.desk('ama'),kofi=r.desk('kofi'),a=camera(),k=camera();
 await ama.ask('camera',async()=>a);await kofi.ask('camera',async()=>k);await settle();host.accept('ama');await settle();host.air('ama');await settle();
 r.leave('ama');await settle();
 assert.equal(states(host),'kofi:camera:asking');assert.deepEqual(r.log('host').lost,['ama']);
 r.leave('host');await settle();
 assert.equal(kofi.guest().phase,'idle');assert.equal(kofi.guest().problem,'The host left, so your request ended.');
 assert(k.getTracks().every(t=>t.readyState==='ended'));
 await kofi.ask('camera',async()=>camera());
 assert.equal(kofi.guest().problem,'The host is not connected just now. Try again in a moment.');
});

for (const failure of ['host first', 'guest first', 'with chat interrupted']) {
 test(`a failed on-air link returns the guest to the desk and can reconnect (${failure})`,async()=>{
  const timers=[];
  const net=network(),people=new Map();let sessions=0,hostChatReady=true;
  const make=name=>{const log={lost:[],air:[]};people.set(name,{log,desk:createDeskRoom({selfId:()=>name,isHost:()=>name==='host',host:()=>name==='host'?undefined:'host',
   peers:()=>name==='host'&&!hostChatReady?[]:[...people.keys()].filter(o=>o!==name),
   send:(peer,raw)=>{queueMicrotask(()=>people.get(peer).desk.receive(name,raw));return true},iceServers:()=>[],changed:()=>{},
   lost:peer=>log.lost.push([peer,people.get(name).desk.streamOf(peer),states(people.get(name).desk)]),air:on=>log.air.push(on),connection:net.connection,
   session:()=>'session'+String(++sessions).padStart(4,'0'),setTimer:(task,ms)=>{const t={task,ms};timers.push(t);return t},clearTimer:t=>{const i=timers.indexOf(t);if(i>=0)timers.splice(i,1)}})})};
  make('host');make('ama');
  const host=people.get('host').desk,ama=people.get('ama').desk,offered=camera();
  await ama.ask('camera',async()=>offered);await settle();host.accept('ama');await settle();host.air('ama');await settle();
  assert.equal(ama.guest().phase,'air');
  const [guestPc,hostPc]=[...net.pcs];
  if(failure==='with chat interrupted')hostChatReady=false;
  if(failure!=='guest first')hostPc.drop();
  guestPc.drop();await settle();
  assert.equal(ama.guest().connected,false);
  if(failure==='host first')assert.equal(ama.guest().phase,'desk','the guest comes off air without waiting for a reconnect');
  hostChatReady=true;
  const retry=timers.find(t=>t.ms===2500);assert(retry,'the guest waits, then offers again');
  timers.splice(timers.indexOf(retry),1);retry.task();await settle();
  assert.deepEqual(people.get('host').log.lost,[['ama',undefined,'ama:camera:ready']],'the old stream is retired before listeners redraw or stop capture');
  assert.deepEqual(people.get('ama').log.air,[true,false]);
  assert.equal(states(host),'ama:camera:ready:connected');assert.equal(ama.guest().connected,true);
  assert.equal(ama.guest().phase,'desk');
  assert(offered.getTracks().every(track=>!track.enabled),'an off-air guest without a cue stops sending');
 });
}

test('a phone flips its camera without asking again',async()=>{
 const r=room(),host=r.desk('host'),ama=r.desk('ama'),back=camera(),front=camera();
 await ama.ask('camera',async()=>back);await settle();host.accept('ama');await settle();host.cue('ama');await settle();
 assert.equal(await ama.swap(async()=>front),true);
 assert(back.getTracks().every(t=>t.readyState==='ended'),'the first camera is let go before the second opens');
 assert.equal(ama.offering(),front);assert(front.getTracks().every(t=>t.enabled));
 const senders=[...r.net.pcs][0].getSenders();
 assert.deepEqual(senders.map(s=>s.track),front.getTracks(),'the link carries the new camera');
 assert.equal(states(host),'ama:camera:ready:connected:cued');
 // A tab cannot be flipped.
 const r2=room();await r2.desk('ama').ask('display',async()=>camera());await settle();
 assert.equal(await r2.desk('ama').swap(async()=>camera()),false);
});

test('words from the wrong person, an earlier visit or another kind of message change nothing',async()=>{
 const r=room(),host=r.desk('host'),ama=r.desk('ama'),kofi=r.desk('kofi'),offered=camera();
 assert.equal(host.receive('ama','{"type":"semk2-voice/1","op":"in"}'),false);
 assert.equal(host.receive('ama','hello'),false);
 assert.equal(host.receive('ama',`{"type":"${DESK_TYPE}","op":"ask","from":"short","kind":"camera"}`),true);
 assert.equal(host.receive('ama',`{"type":"${DESK_TYPE}","op":"ask","from":"session9999","kind":"microphone"}`),true);
 assert.equal(states(host),'');
 await ama.ask('camera',async()=>offered);await settle();
 const guestSession='session0004';
 // Another guest cannot accept, cue or put Ama on air, even with the right session names.
 for(const op of [{op:'accept'},{op:'cue',send:true},{op:'air',on:true},{op:'drop',reason:'removed'}])
  ama.receive('kofi',JSON.stringify({type:DESK_TYPE,...op,from:'session0001',to:guestSession}));
 assert.equal(ama.guest().phase,'asking');assert.equal(ama.guest().sending,false);
 // The host's words for an earlier request are ignored.
 ama.receive('host',JSON.stringify({type:DESK_TYPE,op:'accept',from:'session0001',to:'session0000'}));
 assert.equal(ama.guest().phase,'asking');
 // An undo naming another session does not remove this request.
 host.receive('ama',JSON.stringify({type:DESK_TYPE,op:'undo',from:'session7777'}));
 assert.equal(states(host),'ama:camera:asking');
 // A guest is not a host: asks sent to a guest are dropped.
 kofi.receive('ama',JSON.stringify({type:DESK_TYPE,op:'ask',from:'session8888',kind:'camera'}));
 assert.deepEqual(kofi.requests(),[]);
 // The host cannot ask itself, and a guest cannot accept.
 await host.ask('camera',async()=>camera());assert.equal(host.guest().phase,'idle');
 kofi.accept('ama');kofi.cue('ama');assert.equal(kofi.air('ama'),undefined);
 assert.deepEqual(['camera','display','file'].map(deskKindWords),['camera','tab or screen','video file']);
});

test('a room reconnection ends every request on both sides, and says so to a guest who had one',async()=>{
 const r=room(),host=r.desk('host'),ama=r.desk('ama'),offered=camera();
 await ama.ask('camera',async()=>offered);await settle();host.accept('ama');await settle();host.air('ama');await settle();
 ama.reset(true);host.reset(true);await settle();
 assert.equal(ama.guest().phase,'idle');
 assert.equal(ama.guest().problem,'The room connection was interrupted, so your request ended. Ask again when you are back.');
 assert(offered.getTracks().every(t=>t.readyState==='ended'));
 assert.equal(states(host),'');assert.deepEqual(r.log('host').lost,[],'the host already knows its room was interrupted');
 assert.deepEqual(r.log('ama').air.at(-1),[false,'camera']);
 r.desk('kofi').reset(true);assert.equal(r.desk('kofi').guest().problem,'');
});
