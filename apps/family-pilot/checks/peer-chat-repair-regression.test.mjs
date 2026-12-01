import {test} from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';import Module from 'node:module';import {createHash,webcrypto} from 'node:crypto';
globalThis.crypto??=webcrypto;
const {outputFiles}=await build({stdin:{contents:"export {createPeerEngine} from './src/peer-engine';export {buildObjectInfo} from './src/object-integrity';export {createSharedSendArbiter} from './src/shared-send-arbiter';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false});const mod=new Module(process.cwd()+'/peer-chat-regression.cjs');mod.filename=process.cwd()+'/peer-chat-regression.cjs';mod.paths=Module._nodeModulePaths(process.cwd());mod._compile(outputFiles[0].text,mod.filename);const {createPeerEngine,buildObjectInfo,createSharedSendArbiter}=mod.exports;
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function setup(repair=true,legacy=false,openChannels=true,live=false,sharedSender){const pcs=[],signals=[],chatStates=[],states=[];let allowed=true;class PC{constructor(){this.channels=[];this.signalingState='stable';this.iceGatheringState='complete';this.connectionState='connected';pcs.push(this)}createDataChannel(label){const ch={label,readyState:'open',ordered:true,maxRetransmits:null,maxPacketLifeTime:null,bufferedAmount:0,sent:[],send(v){this.sent.push(v)},close(){if(this.readyState==='closed')return;this.readyState='closed';this.onclose?.()}};this.channels.push(ch);return ch}async createOffer(){return {type:'offer',sdp:'v=0\r\na=ice-ufrag:one\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n'}}async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}}async setRemoteDescription(d){this.remoteDescription=d}close(){this.closed=true}}
 const previous=globalThis.RTCPeerConnection;globalThis.RTCPeerConnection=PC;const engine=createPeerEngine({selfId:'a',roomId:'r',iceServers:[],chatAllowed:()=>true,...(repair?{allowLinkRepair:()=>allowed}:{}),...(live?{liveControl:{allowed:()=>allowed,isStreamHash:()=>true,onReady(){},onMessage(){}}}:{}),sharedSender,sendSignal:(_id,s)=>signals.push(s),onState:(...state)=>states.push(state),onChatState:(_id,ready)=>chatStates.push(ready)});await engine.connect('b',true);const pc=pcs[0];if(repair){const offer=signals[0].description;await engine.handleSignal('b',{description:{type:'answer',sdp:legacy?offer.sdp.split('\r\n').filter(line=>!line.startsWith('a=x-same-end-link:')).join('\r\n'):offer.sdp}})}if(openChannels)for(const ch of pc.channels)ch.onopen?.();return {pc,pcs,engine,signals,chatStates,states,revoke(){allowed=false},chat:pc.channels.find(x=>x.label==='room-chat-1'),close(){engine.close();globalThis.RTCPeerConnection=previous}}}
test('a formerly ready control-chat channel closing retires its stale connected link and schedules bounded repair',async()=>{const f=await setup();try{assert(f.chatStates.includes(true));f.chat.close();assert.equal(f.pc.closed,true,'a connected peer with no signed-message channel must not remain as the current link');assert.equal(f.engine.stats().activePC,0);for(let i=0;i<160&&(f.pcs.length<2||f.signals.length<2);i++)await pause(10);assert(f.pcs.length>=2,'negotiated repair creates a replacement');const offer=f.signals.at(-1).description;assert.match(offer.sdp,/x-same-end-link:1 1 /);await f.engine.handleSignal('b',{description:{type:'answer',sdp:offer.sdp}});const replacement=f.pcs.at(-1);for(const ch of replacement.channels)ch.onopen?.();assert.equal(f.engine.sendChat('b','{\"type\":\"test\"}'),true);assert.equal(replacement.channels.find(ch=>ch.label==='room-chat-1').sent.length,1,'signed-message channel becomes usable again');const old=f.chat.onclose;old?.();assert.equal(replacement.closed,undefined,'old channel callback cannot close replacement')}finally{f.close()}});
test('without the opt-in repair capability chat close preserves the legacy peer',async()=>{const f=await setup(false);try{f.chat.close();assert.equal(f.pc.closed,undefined);assert.equal(f.engine.stats().activePC,1)}finally{f.close()}});
test('an unresponsive canceled live transfer repairs only its authenticated room edge', async () => {
 const f = await setup(true, false, true, true);
 const nativeSet = globalThis.setTimeout;
 const abort = new AbortController();
 try {
  const initialOffer = f.signals[0].description;
  await f.engine.connect('c', true);
  const healthy = f.pcs.at(-1);
  await f.engine.handleSignal('c', {description: {...f.signals.at(-1).description, type: 'answer'}});
  for (const channel of healthy.channels) channel.onopen?.();
  const healthyIdentity = f.engine.peekPeers().find(peer => peer.id === 'c').identity;
  const initialOfferCount = f.signals.length;

  const control = f.pc.channels.find(channel => channel.label === 'control');
  f.chat.onmessage({data: '{"type":"edge-stream/1"}'});
  control.onmessage({data: '{"op":"LIVE_HEAD","head":{"capability":"edge-stream/2"}}'});
  assert.deepEqual(f.engine.livePeers(), ['b']);
  const bytes = new Uint8Array([1, 2, 3]);
  const {info} = await buildObjectInfo(bytes);
  const descriptor = {
   kind: 'media', track: 'muxed', sequence: 1, mediaStartMs: 0, durationMs: 2000,
   mime: 'video/mp4', codecConfigId: 'fixture', lengthBytes: bytes.length,
   infoHash: createHash('sha1').update(info).digest('hex'),
   sha256: createHash('sha256').update(bytes).digest('hex'),
  };
  let waitingForOpenAck = false;
  const send = control.send.bind(control);
  control.send = raw => {
   send(raw);
   const frame = JSON.parse(raw);
   if (frame.op === 'META_REQ') {
    queueMicrotask(() => control.onmessage({data: JSON.stringify({
     op: 'META', req: frame.req, hash: frame.hash, info: Buffer.from(info).toString('base64'),
    })}));
   }
   if (frame.op === 'OPEN') waitingForOpenAck = true;
  };
  // Withhold the remote OPEN_ACK past the cancellation deadline. Bound just
  // that timer so the real transfer state and repair timers still run.
  globalThis.setTimeout = (fn, ms, ...args) => nativeSet(fn, ms === 12000 ? 30 : ms, ...args);
  const pending = assert.rejects(f.engine.fetch(descriptor, ['b'], abort.signal), {name: 'AbortError'});
  for (let i = 0; i < 100 && !waitingForOpenAck; i++) await pause(5);
  assert(waitingForOpenAck, 'transfer entered its ordered cancellation handshake');
  abort.abort();
  await pending;
  assert.equal(f.pc.closed, true);
  assert.equal(f.engine.has(descriptor.infoHash), false);
  assert.equal(f.engine.sendChat('c', 'unrelated edge remains usable'), true);
  assert.equal(f.engine.peekPeers().find(peer => peer.id === 'c').identity, healthyIdentity);

  for (let i = 0; i < 150 && f.signals.length === initialOfferCount; i++) await pause(10);
  assert.equal(f.signals.length, initialOfferCount + 1, 'only the failed edge is repaired');
  const offer = f.signals.at(-1).description;
  const anchor = /^a=x-same-end-link:1 0 (\S+) -$/m.exec(initialOffer.sdp)?.[1];
  assert(anchor, 'initial connection negotiated a repair anchor');
  assert.match(offer.sdp, /^a=x-same-end-link:1 1 \S+ \S+$/m);
  assert(offer.sdp.split('\r\n').some(line => line.startsWith('a=x-same-end-link:') && line.endsWith(' ' + anchor)));
  await f.engine.handleSignal('b', {description: {...offer, type: 'answer'}});
  const replacement = f.pcs.at(-1);
  for (const channel of replacement.channels) channel.onopen?.();
  assert.equal(f.engine.sendChat('b', 'replacement is usable'), true);
  control.onclose?.();
  assert.equal(replacement.closed, undefined, 'stale callbacks cannot retire the replacement');
 } finally {
  abort.abort();
  globalThis.setTimeout = nativeSet;
  f.close();
 }
});
test('a live source can repair a negotiated edge after its real sender queue times out', async () => {
 const sender = createSharedSendArbiter();
 let sourceWriteQueued = false;
 const f = await setup(true, false, true, true, {
  register(channel, peer, kind) {
   const handle = sender.register(channel, peer, kind);
   if (peer !== 'b' || channel.label !== 'slot-1') return handle;
   return {
    ...handle,
    send(...args) {
     const pending = handle.send(...args);
     sourceWriteQueued = true;
     return pending;
    },
   };
  },
  close: () => sender.close(),
 });
 const nativeNow = Date.now;
 let now = nativeNow();
 Date.now = () => now;
 try {
  const control = f.pc.channels.find(channel => channel.label === 'control');
  const slot = f.pc.channels.find(channel => channel.label === 'slot-1');
  f.chat.onmessage({data: '{"type":"edge-stream/1"}'});
  control.onmessage({data: '{"op":"LIVE_HEAD","head":{"capability":"edge-stream/2"}}'});
  assert.deepEqual(f.engine.livePeers(), ['b']);
  const asset = await f.engine.put({
   kind: 'media', track: 'muxed', sequence: 1, mediaStartMs: 0, durationMs: 2000,
   mime: 'video/mp4', codecConfigId: 'fixture', bytes: new Uint8Array([1, 2, 3]),
  });

  // Essential protocol frames still fit while the real arbiter has no room to
  // hand its optional data to the browser.
  control.bufferedAmount = 8192;
  control.onmessage({data: JSON.stringify({op: 'OPEN', slot: 1, g: 1, hash: asset.infoHash})});
  for (let i = 0; i < 100 && !sourceWriteQueued; i++) await pause(5);
  assert(sourceWriteQueued);
  assert(control.sent.some(raw => JSON.parse(raw).op === 'OPEN_ACK'));
  assert.equal(slot.sent.length, 0);
  // The peer canceled. The source waits to drain before the ordered FIN.
  slot.onmessage({data: new Uint8Array([0, 0, 0, 1, 1]).buffer});
  now += 12000;
  for (let i = 0; i < 100 && !f.pc.closed; i++) await pause(5);
  assert(f.states.some(([peer, state, reason]) => peer === 'b' && state === 'closed' && reason === 'sender queue timed out'));
  assert.equal(slot.sent.length, 0);

  for (let i = 0; i < 150 && f.signals.length < 2; i++) await pause(10);
  assert.equal(f.signals.length, 2, 'the real arbiter deadline schedules one replacement edge');
  const offer = f.signals.at(-1).description;
  assert.match(offer.sdp, /^a=x-same-end-link:1 1 [^ ]+ [^ ]+$/m);
  await f.engine.handleSignal('b', {description: {...offer, type: 'answer'}});
  const replacement = f.pcs.at(-1);
  for (const channel of replacement.channels) channel.onopen?.();
  assert.equal(f.engine.sendChat('b', 'replacement is usable'), true);
 } finally {
  Date.now = nativeNow;
  f.close();
  sender.close();
 }
});
for(const rateReceiver of ['a','b'])test(`two engines recover with a rate rejection on lexical ${rateReceiver}`,async()=>{
 const previous=globalThis.RTCPeerConnection,nativeSet=globalThis.setTimeout,nativeClear=globalThis.clearTimeout,pcs=[],engines={},received=[],states=[],delayed=[];let signalErrors=[];
 class Channel{constructor(label){this.label=label;this.readyState='connecting';this.ordered=true;this.maxRetransmits=null;this.maxPacketLifeTime=null;this.bufferedAmount=0}send(raw){if(this.readyState!=='open')throw Error('closed');queueMicrotask(()=>this.peer?.onmessage?.({data:raw}))}close(){if(this.readyState==='closed')return;this.readyState='closed';const other=this.peer;queueMicrotask(()=>{this.onclose?.();if(other&&other.readyState!=='closed'){other.readyState='closed';other.onclose?.()}})}}
 class PC{constructor(){this.channels=[];this.signalingState='stable';this.iceGatheringState='complete';this.connectionState='connected';pcs.push(this)}createDataChannel(label){const ch=new Channel(label);this.channels.push(ch);return ch}async createOffer(){return {type:'offer',sdp:'v=0\r\na=ice-ufrag:source\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n'}}async createAnswer(){return {type:'answer',sdp:'v=0\r\na=ice-ufrag:viewer\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n'}}async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}}async setRemoteDescription(d){this.remoteDescription=d}async addIceCandidate(){}close(){this.closed=true}}
 globalThis.RTCPeerConnection=PC;
 const pair=()=>{const a=pcs.filter(x=>x.owner==='a'&&!x.closed).at(-1),b=pcs.filter(x=>x.owner==='b'&&!x.closed).at(-1);if(!a||!b||!b.ondatachannel)return;for(const local of a.channels){if(local.peer)continue;const remote=new Channel(local.label);local.peer=remote;remote.peer=local;b.channels.push(remote);b.ondatachannel({channel:remote});local.readyState=remote.readyState='open';local.onopen?.();remote.onopen?.()}};
 const opts=self=>({selfId:self,roomId:'r',iceServers:[],allowLinkRepair:()=>true,chatAllowed:()=>true,onLinkCreated(){pcs.at(-1).owner=self},sendSignal(to,signal){queueMicrotask(async()=>{try{await engines[to].handleSignal(self,signal);const a=pcs.filter(p=>p.owner==='a'&&!p.closed).at(-1),b=pcs.filter(p=>p.owner==='b'&&!p.closed).at(-1);if(a?.remoteDescription&&b?.localDescription)pair()}catch(e){signalErrors.push(e.message)}})},onState(){},onChatState(_peer,ready){states.push({self,ready})},onChatMessage(_peer,raw){received.push({self,raw})}});
 try{engines.a=createPeerEngine(opts('a'));engines.b=createPeerEngine(opts('b'));await engines.b.connect('a',false);await engines.a.connect('b',true);for(let i=0;i<100&&!states.some(x=>x.self==='b'&&x.ready);i++)await pause(10);assert(states.some(x=>x.self==='a'&&x.ready)&&states.some(x=>x.self==='b'&&x.ready));assert(engines.a.sendChat('b','first'));await pause(10);assert(received.some(x=>x.self==='b'&&x.raw==='first'));const old=pcs.find(p=>p.owner==='a');old.channels.find(c=>c.label==='room-chat-1').close();for(let i=0;i<250&&(pcs.filter(p=>p.owner==='a').length<2||states.filter(x=>x.self==='b'&&x.ready).length<2);i++)await pause(10);assert.equal(signalErrors.length,0,signalErrors.join(','));assert(pcs.filter(p=>p.owner==='a').length>=2,'replacement link created');assert(states.filter(x=>x.self==='b'&&x.ready).length>=2,'receiver signed-message channel reopened');assert(engines.a.sendChat('b','after-repair'));await pause(10);assert(received.some(x=>x.self==='b'&&x.raw==='after-repair'),'post-repair message reaches receiver');
 globalThis.setTimeout=(fn,ms,...args)=>{if(ms>50000){const timer={fn,ms};delayed.push(timer);return timer}return nativeSet(fn,ms,...args)};globalThis.clearTimeout=id=>{if(delayed.includes(id))return;return nativeClear(id)};
 const aBefore=pcs.filter(p=>p.owner==='a'&&!p.closed).at(-1),bBefore=pcs.filter(p=>p.owner==='b'&&!p.closed).at(-1),victim=rateReceiver==='a'?aBefore:bBefore,victimChat=victim.channels.find(c=>c.label==='room-chat-1');for(let i=0;i<162;i++)victimChat.onmessage?.({data:'valid'});await pause(20);assert(aBefore.closed&&bBefore.closed,'both old links retire before any cooldown');assert.equal(delayed.length,1,'only lexical initiator schedules the delayed retry');assert(delayed[0].ms>50000&&delayed[0].ms<=60000);delayed[0].fn();for(let i=0;i<250&&(pcs.filter(p=>p.owner==='a').length<3||states.filter(x=>x.self==='b'&&x.ready).length<3);i++)await pause(10);assert.equal(signalErrors.length,0,signalErrors.join(','));assert(pcs.filter(p=>p.owner==='a').length>=3,'replacement created after delayed retry');assert(states.filter(x=>x.self==='b'&&x.ready).length>=3,'receiver reopens signed-message channel');assert(engines.a.sendChat('b','after-rate-repair'));await pause(10);assert(received.some(x=>x.self==='b'&&x.raw==='after-rate-repair'));
 }finally{engines.a?.close();engines.b?.close();globalThis.setTimeout=nativeSet;globalThis.clearTimeout=nativeClear;globalThis.RTCPeerConnection=previous}
});

test('malformed input closes chat but cannot launch or later revive repair',async()=>{const f=await setup();try{f.chat.onmessage({data:new Uint8Array([1])});assert.equal(f.chat.readyState,'closed');assert.equal(f.pc.closed,undefined);f.pc.channels.find(c=>c.label==='control').close();assert.equal(f.pc.closed,true);await pause(700);assert.equal(f.pcs.length,1,'policy-rejected peer cannot initiate bounded repair');assert.equal(f.signals.length,1)}finally{f.close()}});
test('cooldown-delayed rate repair rechecks room authority before replacement',async()=>{const f=await setup(),nativeSet=globalThis.setTimeout,nativeClear=globalThis.clearTimeout;let delayed,cancelled=false;try{for(let i=0;i<162;i++)f.chat.onmessage?.({data:'valid'});assert.equal(f.pc.closed,true);for(let i=0;i<160&&(f.pcs.length<2||f.signals.length<2);i++)await pause(10);assert(f.pcs.length>=2);const offer=f.signals.at(-1).description;await f.engine.handleSignal('b',{description:{type:'answer',sdp:offer.sdp}});const second=f.pcs.at(-1);for(const ch of second.channels)ch.onopen?.();globalThis.setTimeout=(fn,ms,...args)=>{if(ms>10000){delayed={fn,ms};return delayed}return nativeSet(fn,ms,...args)};globalThis.clearTimeout=id=>{if(id===delayed){cancelled=true;return}return nativeClear(id)};const chat=second.channels.find(c=>c.label==='room-chat-1');for(let i=0;i<162;i++)chat.onmessage?.({data:'valid'});assert(delayed&&delayed.ms>50000&&delayed.ms<=60000,'repeated burst enters cooldown');assert.equal(second.closed,true,'failed link retires before the cooldown');f.revoke();delayed.fn();assert.equal(f.pcs.length,2,'revoked room cannot create a replacement')}finally{globalThis.setTimeout=nativeSet;globalThis.clearTimeout=nativeClear;f.close()}});
test('pending cooldown cannot replace a link after explicit close',async()=>{const f=await setup(),nativeSet=globalThis.setTimeout,nativeClear=globalThis.clearTimeout;let delayed,cancelled=false;try{for(let i=0;i<162;i++)f.chat.onmessage?.({data:'valid'});for(let i=0;i<160&&(f.pcs.length<2||f.signals.length<2);i++)await pause(10);const offer=f.signals.at(-1).description;await f.engine.handleSignal('b',{description:{type:'answer',sdp:offer.sdp}});const second=f.pcs.at(-1);for(const ch of second.channels)ch.onopen?.();globalThis.setTimeout=(fn,ms,...args)=>{if(ms>10000){delayed={fn,ms};return delayed}return nativeSet(fn,ms,...args)};globalThis.clearTimeout=id=>{if(id===delayed){cancelled=true;return}return nativeClear(id)};const chat=second.channels.find(c=>c.label==='room-chat-1');for(let i=0;i<162;i++)chat.onmessage?.({data:'valid'});assert(delayed);f.engine.closePeer('b');assert(cancelled,'pending cooldown timer is cancelled on explicit close');delayed.fn();assert.equal(f.pcs.length,2,'late timer cannot rearm a closed member')}finally{globalThis.setTimeout=nativeSet;globalThis.clearTimeout=nativeClear;f.close()}});
test('repair allowance exhaustion retires the exact link and leaves no retry',async()=>{
 const f=await setup(),nativeSet=globalThis.setTimeout,nativeClear=globalThis.clearTimeout,timers=[];try{globalThis.setTimeout=(fn,ms,...args)=>{if(ms>=400){const t={fn,ms,cancelled:false};timers.push(t);return t}return nativeSet(fn,ms,...args)};globalThis.clearTimeout=id=>{if(timers.includes(id)){id.cancelled=true;return}return nativeClear(id)};
 for(let attempt=0;attempt<12;attempt++){const old=f.pcs.at(-1),chat=old.channels.find(c=>c.label==='room-chat-1');const previousSignals=f.signals.length;chat.close();assert(old.closed,'old link is retired immediately');const pending=timers.filter(t=>!t.cancelled).at(-1);assert(pending,'a bounded retry is scheduled');pending.cancelled=true;pending.fn();for(let i=0;i<30&&f.signals.length===previousSignals;i++)await Promise.resolve();assert.equal(f.signals.length,previousSignals+1,'one replacement offer');const offer=f.signals.at(-1).description;await f.engine.handleSignal('b',{description:{type:'answer',sdp:offer.sdp}});for(const ch of f.pcs.at(-1).channels)ch.onopen?.();}
 const last=f.pcs.at(-1),signalCount=f.signals.length;last.channels.find(c=>c.label==='room-chat-1').close();assert(last.closed,'the capped stale link is retired');assert.equal(f.engine.stats().activePC,0);assert.equal(timers.filter(t=>!t.cancelled).length,0,'session cap leaves no retry timer');assert.equal(f.signals.length,signalCount);
 }finally{globalThis.setTimeout=nativeSet;globalThis.clearTimeout=nativeClear;f.close()}
});

test('repair-enabled endpoint preserves an unmarked legacy-negotiated peer',async()=>{const f=await setup(true,true);try{f.chat.close();assert.equal(f.pc.closed,undefined,'legacy negotiated link is not needlessly retired');assert.equal(f.engine.stats().activePC,1);await pause(700);assert.equal(f.pcs.length,1)}finally{f.close()}});

test('never-ready channel does not start unanchored repair or retire the peer',async()=>{const f=await setup(true,false,false);try{f.chat.close();assert.equal(f.pc.closed,undefined);assert.equal(f.engine.stats().activePC,1);await pause(700);assert.equal(f.pcs.length,1)}finally{f.close()}});
