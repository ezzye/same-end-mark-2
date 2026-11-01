// Controlled protocol peer: no app playback, autofetch, or synthetic metadata.
import { createPeerEngine } from '../../src/peer-engine';
import { createPeerEngineV2 } from '../../src/peer-engine-v2';
import { verifyHead } from '../../src/authority';
import { verifyHeadV2 } from '../../src/authority-v2';
import { createMobileWireObserver } from '../mobile-wire-observer.mjs';

// Observe control identity only; no metadata or media payloads are retained.
const nativeSend = RTCDataChannel.prototype.send;
const observed = new WeakSet<RTCDataChannel>(), wire = createMobileWireObserver();
RTCDataChannel.prototype.send = function(data: any) {
  if (typeof data === 'string' && this.label.endsWith('control')) {
    let message: any; try { message = JSON.parse(data); } catch { /* Preserve native behaviour. */ }
    if (message?.op === 'OPEN') wire.open(this.label,message);
    if (message?.op === 'META_REQ') {
      wire.request(this.label,message);
      if (!observed.has(this)) {
        observed.add(this);
        this.addEventListener('message', event => {
          if (typeof event.data !== 'string') return;
          let reply: any; try { reply = JSON.parse(event.data); } catch { return; }
          wire.response(this.label,reply);
        });
      }
    }
  }
  return (nativeSend as any).call(this,data);
};
let socket: WebSocket | undefined, engine: any, latest: any, profile: string | null = null;
// Bounded diagnostic-only channel state; no SDP, addresses or payloads.
const nativePC = globalThis.RTCPeerConnection;
const observedPCs: {pc: RTCPeerConnection; channels: RTCDataChannel[]}[] = [];
let pcOverflow = false;
if (nativePC) {
  globalThis.RTCPeerConnection = class extends nativePC {
    constructor(config?: RTCConfiguration) {
      super(config);
      const entry = {pc:this as RTCPeerConnection,channels:[] as RTCDataChannel[]};
      if(observedPCs.length<32) observedPCs.push(entry); else pcOverflow=true;
      this.addEventListener('datachannel',event=>{if(entry.channels.length<16)entry.channels.push(event.channel);else pcOverflow=true;});
    }
    createDataChannel(label:string, options?:RTCDataChannelInit) {
      const channel=super.createDataChannel(label,options);
      const entry=observedPCs.find(item=>item.pc===this);
      if(entry){if(entry.channels.length<16)entry.channels.push(channel);else pcOverflow=true;}
      return channel;
    }
  };
}
const safeReason=(value:unknown)=>{
  const text=value instanceof Error?value.message:String(value||'');
  return ['peer timeout','object unavailable','control unavailable','control closed','control error','signalling failed','transfer failed','peer closed','addressed fetch timed out','no supplier available'].includes(text)?text:(text?'other':'none');
};
const diagnostic=(target?:string)=>({
  ready:!!engine, stopped, error:safeReason(error), backlog, backlogBytes, pcOverflow,
  members:members.size, targetLanes:target ? laneStates.get(target) ?? {} : {}, peerStates:[...states.values()].map(value=>['new','connecting','connected','disconnected','failed','closed','lane-closed'].includes(value)?value:'other').slice(0,32),
  stats:Object.fromEntries(Object.entries(engine?.stats() ?? {}).filter(([key,value])=>/^(?:(?:audio|muxed)\.)?(?:pcCreated|activePC|channels|offers|staleIceCandidates)$/.test(key)&&typeof value==='number')),
  pcs:observedPCs.map(({pc,channels})=>({state:pc.connectionState,signalingState:pc.signalingState,channels:channels.map(channel=>({label:/^(?:v2-(?:audio|muxed)-)?(?:control|slot-[01])$/.test(channel.label)?channel.label:'other',state:channel.readyState}))})),
  wire:wire.snapshot().records.map(record=>({track:record.track,channel:record.channel,request:!!record.request,response:record.response,openAcknowledged:record.openAcknowledged})),
  unexpectedCount:wire.snapshot().unexpected.length,
});

let selfId = '', stopped = false, error = '', backlog = 0, backlogBytes = 0;
let startupTimer: ReturnType<typeof setTimeout> | undefined, startupReady = false;
const lifetime = new AbortController();
const members = new Map<string, any>(), states = new Map<string, string>();
const laneStates = new Map<string, Record<string,string>>();
let serial: Promise<void> = Promise.resolve();
const ensure = () => { if (stopped) throw new DOMException('Closed', 'AbortError'); };
const send = (message: unknown) => { ensure(); if (socket?.readyState !== WebSocket.OPEN) throw Error('Control socket unavailable'); socket.send(JSON.stringify(message)); };
async function accept(head: any, roomId: string, key: string) {
  if (profile) latest = await verifyHeadV2(head, roomId, key, latest);
  else { await verifyHead(head, roomId, key); if (!latest || head.sequence > latest.sequence) latest = head; }
}
async function link(peer: any) {
  if(members.get(peer.id)!==peer)laneStates.delete(peer.id);
  members.set(peer.id, peer);
  if (selfId < peer.id) await engine.connect(peer.id, true);
}
async function start(invitation: string) {
  if (socket || stopped) throw Error('Requester is single-use');
  startupTimer = setTimeout(() => { if (!startupReady && !stopped) { error='requester startup timeout'; stopped=true; lifetime.abort(); engine?.close(); socket?.close(); } }, 15000);
  const url = new URL(invitation); if (url.origin !== location.origin) throw Error('Unexpected invitation origin');
  const hash = new URLSearchParams(url.hash.slice(1));
  const roomId = hash.get('room'), token = hash.get('join'), key = hash.get('source'); profile = hash.get('mode');
  if (!roomId || !token || !key || (profile && profile !== 'independent-audio-v2')) throw Error('Invalid invitation');
  const response = await fetch('/api/config',{signal:lifetime.signal}); const config = await response.json(); if (!response.ok) throw Error('Config failed');
  const endpoint = config.signalUrl || new URL(config.signalPath, location.href).href.replace(/^http/, 'ws');
  let ticket: string | undefined;
  if (config.socketAuth === 'ticket') {
    const response = await fetch('/api/socket-ticket', {method:'POST',headers:{'Content-Type':'application/json'},signal:lifetime.signal,body:JSON.stringify({roomId,token,sourceKey:key,forwarding:false,...(profile?{profile}:{})})});
    const data = await response.json(); if (!response.ok) throw Error('Ticket failed'); ticket = data.ticket;
  }
  socket = new WebSocket(endpoint, ticket ? ['semk2', ticket] : undefined);
  socket.onopen = () => send({type:'auth',roomId,token,sourceKey:key,forwarding:false,...(profile?{profile}:{})});
  socket.onmessage = (event) => {
    if (typeof event.data !== 'string') { error='invalid control'; socket?.close(); return; }
    const size = new TextEncoder().encode(event.data).length;
    if (size > 32768 || backlog >= 64 || backlogBytes + size > 1024 * 1024) { error='control bounds exceeded'; socket?.close(); return; }
    backlog++; backlogBytes += size;
    serial = serial.then(async () => {
      ensure(); const m = JSON.parse(event.data);
      if (m.type === 'welcome') {
        if (engine || m.roomId !== roomId || m.sourceKey !== key || m.role !== 'viewer' || (m.profile ?? null) !== profile) throw Error('Invalid welcome');
        selfId = m.selfId;
        const options = {selfId,roomId,iceServers:m.iceServers,canServe:false,sendSignal:(to:string,data:unknown)=>send({type:'signal',to,data}),onState:(id:string,state:string)=>states.set(id,state),onLaneState:(id:string,track:string,state:string)=>{const current=laneStates.get(id)??{};if(track==='audio'||track==='muxed')current[track]=['new','connecting','connected','disconnected','failed','closed'].includes(state)?state:'other';laneStates.set(id,current)}};
        engine = profile ? createPeerEngineV2(options) : createPeerEngine(options);
        if (m.head) await accept(m.head,roomId,key);
        ensure(); startupReady = true; clearTimeout(startupTimer); startupTimer = undefined;
        for (const peer of m.peers || []) await link(peer);
      } else if (!engine) throw Error('Control before welcome');
      else if (m.type === 'peer-joined') await link(m.peer);
      else if (m.type === 'peer-left') { members.delete(m.id); laneStates.delete(m.id); engine.closePeer(m.id); }
      else if (m.type === 'signal') { if (!members.has(m.from)) throw Error('Signal from unknown member'); await engine.handleSignal(m.from,m.data); }
      else if (m.type === 'head') await accept(m.head,roomId,key);
      else if (m.type === 'error') throw Error('Control rejected');
      else throw Error('Unknown control message');
    }).catch(e => { error = e instanceof Error ? e.message : String(e); socket?.close(); }).finally(() => { backlog--; backlogBytes -= size; });
  };
  socket.onerror = () => { error = 'Control socket error'; };
}
const has = (d: any) => profile ? engine.has(d.infoHash,d.track) : engine.has(d.infoHash);
(window as any).mobileRequester = {
  start,
  diagnostic,
  readyFor: (id:string) => !!engine && members.has(id) && !!profile && laneStates.get(id)?.audio==='connected' && laneStates.get(id)?.muxed==='connected',
  has: (descriptor: any) => !!engine && has(descriptor),
  state: () => ({ready:!!engine, selfId, error, peers:[...members.values()].map(p=>({id:p.id,role:p.role,forwarding:p.forwarding,state:states.get(p.id)})), candidates:latest ? (profile ? [...latest.tracks.audio.media,...latest.tracks.muxed.media] : latest.objects.filter((x:any)=>x.kind==='media')).map((d:any)=>({descriptor:d,present:has(d)})) : [], stats:engine?.stats() ?? null, wire:wire.snapshot()}),
  async request(descriptor:any, peer:string) { ensure(); if (!engine || !members.has(peer) || has(descriptor)) throw Error('Requester lacks eligible uncached request'); const signed = latest && (profile ? [...latest.tracks.audio.media,...latest.tracks.muxed.media] : latest.objects).some((d:any)=>JSON.stringify(d)===JSON.stringify(descriptor)); if (!signed) throw Error('Descriptor not in verified latest head'); wire.begin(peer, descriptor.track, descriptor.infoHash, !!profile); try {const bytes=await engine.fetch(descriptor,[peer]); return {length:bytes.length,sha256:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes as BufferSource)),x=>x.toString(16).padStart(2,'0')).join(''),present:has(descriptor)};} finally {wire.end();} },
  close() { stopped=true; lifetime.abort(); clearTimeout(startupTimer); engine?.close(); socket?.close(); RTCDataChannel.prototype.send = nativeSend; if(nativePC)globalThis.RTCPeerConnection=nativePC; },
};
