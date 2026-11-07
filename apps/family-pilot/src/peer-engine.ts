import {PeerFetchUnavailable} from './peer-fetch-errors';
import {trace} from './pipeline-trace';
import {createChatReceiveLimit} from './chat-receive-limit';
import {buildObjectInfo} from './object-integrity';
import {fetchPieceWindow} from './piece-window';
import {createDeliveryObserver} from './peer-delivery-observer';
// Browser-only, bounded BEP 3 object transport. Signalling and descriptor trust are supplied by the caller.
// @ts-ignore packages ship JavaScript without TypeScript declarations
import Wire from 'bittorrent-protocol';
// @ts-ignore packages ship JavaScript without TypeScript declarations
import bencode from 'bencode';
import type {MediaInput, ObjectDescriptor, ObjectFetchProgress, PeerEngine, PeerOptions} from './contracts';

/** The wire protocol moves immutable objects; each instance owns exactly one media track. */
export type ObjectTrack = 'muxed' | 'audio';
export type WireInput<T extends ObjectTrack> = Omit<MediaInput, 'track'> & {track: T};
export type WireDescriptor<T extends ObjectTrack> = Omit<ObjectDescriptor, 'track'> & {track: T};
export interface ObjectPeerEngine<T extends ObjectTrack> {
 connect(peerId: string, initiator: boolean): Promise<void>;
 sendChat(peerId:string,raw:string): boolean;
 handleSignal(peerId: string, data: unknown): Promise<void>;
 put(input: WireInput<T>): Promise<WireDescriptor<T>>;
 fetch(descriptor: WireDescriptor<T>, suppliers: string[], signal?: AbortSignal, onProgress?: (progress:ObjectFetchProgress)=>void): Promise<Uint8Array>;
 has(infoHash: string): boolean;
 peek(infoHash: string): boolean;
 drop(infoHash: string): void;
 closePeer(peerId: string): void;
 stats(): Record<string, number | string>;
 close(): void;
}


const PIECE = 16384, TTL = 120000, TIMEOUT = 12000, CANCEL_TIMEOUT = TIMEOUT, LIMIT = 65536;
const hex = (b: Uint8Array) => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
const digest = async (algorithm: string, b: Uint8Array) => new Uint8Array(await crypto.subtle.digest(algorithm, b as BufferSource));
const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
const validHash = (x: unknown, n: number): x is string => typeof x === 'string' && new RegExp(`^[0-9a-f]{${n}}$`).test(x);
const b64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const frame = (g: number, type: number, bytes = new Uint8Array()) => { const a = new Uint8Array(5 + bytes.length); new DataView(a.buffer).setUint32(0, g); a[4] = type; a.set(bytes, 5); return a; };
interface Entry<T extends ObjectTrack> { bytes: Uint8Array; info: Uint8Array; hashes: Uint8Array; descriptor: WireDescriptor<T>; touched: number }
interface Transfer { gen: number; hash: string; wire: any; serving: boolean; pending: Promise<void>; queued: number; failed?: Error; remoteFin: boolean; closeAck: boolean; ownFin: boolean; handshake: boolean; ack: boolean; finished: boolean }
interface QueueJob { run: () => void; reject: (error: Error) => void; signal?: AbortSignal; abort?: () => void }
interface Slot { channel?: RTCDataChannel; gen: number; transfer?: Transfer; active: boolean; queue: QueueJob[] }
interface Link { pc: RTCPeerConnection; control?: RTCDataChannel; chat?: RTCDataChannel; chatLimit:ReturnType<typeof createChatReceiveLimit>; slots: [Slot, Slot]; candidates: RTCIceCandidateInit[]; makingOffer: boolean; signalGeneration: number; iceUfrag?: string; oldIceUfrags: Set<string>; iceSuperseded: boolean; closed: boolean; closeCause?:Error; metas: Map<string, {resolve: (v: Uint8Array) => void; reject: (e: Error) => void}>; signalChain: Promise<void>; controlChain:Promise<void>; controlQueued:number }

export interface ObjectPeerOptions extends PeerOptions { pieceWindow?: number }
export function createObjectPeerEngine<T extends ObjectTrack>(options: ObjectPeerOptions, track: T, namespace = ''): ObjectPeerEngine<T> {
 const pieceWindow=options.pieceWindow ?? 1;
 if(!Number.isInteger(pieceWindow)||pieceWindow<1||pieceWindow>4)throw Error('invalid piece window');
 const maxObject = options.maxObjectBytes ?? 8 * 1024 * 1024, maxCache = options.maxCacheBytes ?? 64 * 1024 * 1024;
 const links = new Map<string, Link>(), cache = new Map<string, Entry<T>>(); let closed = false, cacheBytes = 0, progressDigests = 0; const pendingLoads=new Map<string,Promise<void>>();let loadTail:Promise<void>=Promise.resolve();
 const delivery = createDeliveryObserver(options.onDelivery);
 const counters: Record<string, number | string> = {pcCreated: 0, activePC: 0, channels: 0, offers: 0, bytesSent: 0, bytesReceived: 0, objectsVerified: 0, objectsServed: 0, integrityRejected: 0, staleFrames: 0, staleIceCandidates: 0, route: 'unknown'};
 const count = (k: string, n = 1) => { counters[k] = Number(counters[k] || 0) + n; };
 const report = () => options.onStats?.({...counters, cacheBytes});
 const ensureOpen = () => { if (closed) throw Error('engine closed'); };
 const servingAllowed = (hash:string) => (typeof options.canServe === 'function' ? options.canServe() : options.canServe !== false) && (options.canServeHash?.(hash) ?? true);
 const purge = () => { const now = Date.now(); for (const [key, entry] of cache) if ((options.expireInit || entry.descriptor.kind !== 'init') && now - entry.touched > (options.cacheTtlMs ?? TTL)) { cache.delete(key); cacheBytes -= entry.bytes.length; } };
 const get = (key: string) => { purge(); const e = cache.get(key); if (e) {e.touched = Date.now(); cache.delete(key); cache.set(key, e);} return e; };
 const store = (e: Entry<T>) => { ensureOpen(); purge(); const previous = cache.get(e.descriptor.infoHash); if (previous) {cache.delete(e.descriptor.infoHash); cacheBytes -= previous.bytes.length;} while (cacheBytes + e.bytes.length > maxCache && cache.size) { const key = options.cacheEviction === 'lru' ? cache.keys().next().value as string : ([...cache].find(([, value]) => value.descriptor.kind !== 'init')?.[0] ?? cache.keys().next().value as string); const old = cache.get(key)!; cache.delete(key); cacheBytes -= old.bytes.length; } if (e.bytes.length <= maxCache) {cache.set(e.descriptor.infoHash,e); cacheBytes += e.bytes.length;} report(); };
 const validateDescriptor = (d: WireDescriptor<T>) => { if (!d || !validHash(d.infoHash,40) || !validHash(d.sha256,64) || !Number.isSafeInteger(d.lengthBytes) || d.lengthBytes <= 0 || d.lengthBytes > maxObject || !['init','media'].includes(d.kind) || d.track !== track || !Number.isSafeInteger(d.sequence) || d.sequence < 0 || !Number.isFinite(d.mediaStartMs) || !Number.isFinite(d.durationMs) || typeof d.mime !== 'string' || d.mime.length > 256 || typeof d.codecConfigId !== 'string' || d.codecConfigId.length > 256) throw Error('invalid descriptor'); };
 const getInfo = buildObjectInfo;
 const parseInfo = async (info: Uint8Array, d: WireDescriptor<T>) => { if (info.length > Math.ceil(maxObject / PIECE)*20 + 256 || hex(await digest('SHA-1',info)) !== d.infoHash) throw Error('invalid info hash'); let parsed: any; try {parsed = bencode.decode(info);} catch {throw Error('invalid metadata');} if (!parsed || parsed.length !== d.lengthBytes || parsed['piece length'] !== PIECE || !(parsed.pieces instanceof Uint8Array) || parsed.pieces.length !== Math.ceil(d.lengthBytes / PIECE)*20 || new TextDecoder().decode(parsed.name) !== 'object' || hex(new Uint8Array(bencode.encode(parsed))) !== hex(info)) throw Error('invalid metadata'); return new Uint8Array(parsed.pieces); };
 const verify = async (bytes: Uint8Array, d: WireDescriptor<T>, hashes: Uint8Array) => { if (bytes.length !== d.lengthBytes) throw Error('object length mismatch'); for (let i=0;i<bytes.length;i+=PIECE) if (hex(await digest('SHA-1',bytes.subarray(i,i+PIECE))) !== hex(hashes.subarray(i/PIECE*20,i/PIECE*20+20))) throw Error('piece hash mismatch'); if (hex(await digest('SHA-256',bytes)) !== d.sha256) throw Error('object hash mismatch'); };
 const sendControl = (l: Link, data: object) => { if (l.control?.readyState !== 'open') throw new PeerFetchUnavailable('control unavailable'); if (l.control.bufferedAmount > LIMIT) throw new PeerFetchUnavailable('control backpressure'); l.control.send(JSON.stringify(data)); };
 const failure = (t: Transfer | undefined, error: Error) => { if (t && !t.failed) t.failed = error; };
 const stop = (id: string, reason = 'closed', expected?: Link, cause:Error = new Error(reason)) => { const l=links.get(id); if (!l || l.closed || (expected && l !== expected)) return; l.closeCause=cause;l.closed=true;links.delete(id);if(l.chat)try{options.onChatState?.(id,false)}catch{} delivery.resetPath(); for (const m of l.metas.values()) m.reject(cause); l.metas.clear(); for (const slot of l.slots) { for (const job of slot.queue.splice(0)) { if(job.abort)job.signal?.removeEventListener('abort',job.abort); job.reject(cause); } failure(slot.transfer,cause); try {slot.transfer?.wire.destroy();slot.channel?.close();} catch {} } try {l.chat?.close();l.control?.close();l.pc.close();} catch {} counters.activePC = Math.max(0,Number(counters.activePC)-1); options.onState(id,'closed',reason); report(); };
 const until = async (predicate: () => boolean, l: Link, t?: Transfer, signal?: AbortSignal, ms=TIMEOUT) => { const end=Date.now()+ms; while (true) { if (signal?.aborted) throw new DOMException('Aborted','AbortError'); if (t?.failed) throw t.failed; if (l.closed) throw l.closeCause ?? Error('peer closed'); if (predicate()) return; if (Date.now()>end) throw new PeerFetchUnavailable('peer timeout'); await wait(10); } };
 const enqueue = <T>(s: Slot, task: () => Promise<T>, signal?: AbortSignal): Promise<T> => {
  ensureOpen(); if(signal?.aborted) return Promise.reject(new DOMException('Aborted','AbortError'));
  if(s.queue.length >= 16) return Promise.reject(new PeerFetchUnavailable('peer queue full'));
  return new Promise<T>((resolve,reject)=>{
   const pump = () => { if(s.active)return; const next=s.queue.shift(); if(!next)return; s.active=true; if(next.abort)next.signal?.removeEventListener('abort',next.abort); next.run(); };
   const job: QueueJob = {signal,reject,run:()=>{Promise.resolve().then(task).then(resolve,reject).finally(()=>{s.active=false;pump();});}};
   job.abort=()=>{const index=s.queue.indexOf(job);if(index<0)return;s.queue.splice(index,1);signal?.removeEventListener('abort',job.abort!);reject(new DOMException('Aborted','AbortError'));};
   s.queue.push(job);signal?.addEventListener('abort',job.abort,{once:true});pump();
  });
 };
 const attach = (id: string, l: Link, slotIndex: number, gen: number, hash: string, serving: boolean, entry?: Entry<T>) => { const s=l.slots[slotIndex], w=new Wire('webrtc'); const t: Transfer = {gen,hash,wire:w,serving,pending:Promise.resolve(),queued:0,remoteFin:false,closeAck:false,ownFin:false,handshake:false,ack:false,finished:false}; s.transfer=t;
  w.on('error',(e: Error)=>failure(t,e));
  w.on('data',(chunk: Uint8Array)=>{ const copy=new Uint8Array(chunk); t.queued+=copy.length; if(t.queued>LIMIT*4){failure(t,Error('wire queue exceeded'));return;} t.pending=t.pending.then(async()=>{ for(let i=0;i<copy.length;){await until(()=>!!s.channel && s.channel.readyState==='open' && s.channel.bufferedAmount <= LIMIT,l,t); const size=Math.min(16379, Math.max(1,(l.pc.sctp?.maxMessageSize || 16384)-5),copy.length-i); const data=frame(gen,0,copy.subarray(i,i+size)); s.channel!.send(data); count('bytesSent',size); i+=size;} t.queued-=copy.length; }).catch((e: Error)=>failure(t,e)); });
  w.on('handshake',(h: string)=>{if(h!==hash){failure(t,Error('wrong handshake'));return;} t.handshake=true; if(serving)w.unchoke();});
  if(serving && entry) w.on('request',(index: number,offset: number,length: number,cb: (err: Error|null,b?: Uint8Array)=>void)=>{let allowed=false;try{allowed=servingAllowed(hash)}catch{}if(!allowed){cb(Error('object authorization revoked'));return;}const start=index*PIECE+offset; if(!Number.isSafeInteger(index)||!Number.isSafeInteger(offset)||!Number.isSafeInteger(length)||index<0||offset<0||length<=0||length>PIECE||offset+length>PIECE||start+length>entry.bytes.length){cb(Error('invalid request'));return;} cb(null,entry.bytes.slice(start,start+length));});
  return t; };
 const startHandshake = (t: Transfer) => t.wire.handshake(t.hash,crypto.getRandomValues(new Uint8Array(20)));
 // Acknowledging FIN proves all earlier ordered data arrived, even if bufferedAmount
 // accounting has not yet updated. Retire serving slots synchronously on ACK so an
 // immediately following OPEN cannot race the asynchronous finish poll.
 const retire = (s: Slot, t: Transfer) => {if(t.finished)return;t.finished=true;if(t.serving){count('objectsServed');report();}t.wire.destroy();if(s.transfer===t)s.transfer=undefined;};
 const finish = async (l: Link, s: Slot, t: Transfer, signal?: AbortSignal) => { await t.pending; if(t.failed)throw t.failed; if(l.closed)throw l.closeCause ?? Error('peer closed'); if(s.transfer!==t && !t.finished)throw Error('transfer replaced'); if(!t.ownFin){s.channel!.send(frame(t.gen,1));t.ownFin=true;} await until(()=>t.finished||t.remoteFin&&t.closeAck,l,t,signal);retire(s,t); };
 // OPEN and slot frames use different channels: wait for the acknowledgement before
 // sending FIN, then retire the generation with the same ordered FIN exchange.
 // The deadline also bounds pending wire writes; timeout closes the link below.
 const cancelTransfer = async (l: Link, s: Slot, t: Transfer) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
   await Promise.race([
    (async()=>{await until(()=>t.ack,l,t);await finish(l,s,t);})(),
    new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('cancel cleanup timeout')),CANCEL_TIMEOUT);})
   ]);
  } finally {if(timer)clearTimeout(timer);}
 };
 const setupChat = (id:string,l:Link,ch:RTCDataChannel) => {
  const current=()=>!closed&&!l.closed&&links.get(id)===l&&l.chat===ch&&!!options.chatAllowed?.(id);
  try {
   if(!options.chatAllowed?.(id)||l.chat||!ch.ordered||ch.maxRetransmits!==null||ch.maxPacketLifeTime!==null){ch.close();return;}
   l.chat=ch;
   ch.onopen=()=>{if(current())try{options.onChatState?.(id,true)}catch{}};
   ch.onclose=()=>{if(current())try{options.onChatState?.(id,false)}catch{}};
   ch.onerror=()=>{try{ch.close()}catch{}};
   ch.onmessage=e=>{if(!current())return;if(!l.chatLimit.accept(e.data)){try{ch.close()}catch{}return;}try{options.onChatMessage?.(id,e.data)}catch{}};
  } catch {try{ch.close()}catch{}}
 };
 const setupChannel = (id: string,l: Link,ch: RTCDataChannel) => { if(ch.label===namespace+'room-chat-1'){setupChat(id,l,ch);return;} if(closed||l.closed){ch.close();return;} if(!ch.label.startsWith(namespace)){ch.close();stop(id,'invalid channel namespace',l);return;} const label=ch.label.slice(namespace.length); if(label==='control'){if(l.control){stop(id,'duplicate control',l);return;} l.control=ch; ch.onmessage=e=>{if(!options.loadObject&&!options.authorizeObject){void controlMessage(id,l,e.data);return}if(++l.controlQueued>16){stop(id,'control queue exceeded',l);return}l.controlChain=l.controlChain.then(()=>controlMessage(id,l,e.data)).finally(()=>{l.controlQueued--})}; ch.onopen=()=>{if(closed||l.closed||links.get(id)!==l)return;options.onState(id,'connected');report();}; ch.onclose=()=>stop(id,'control closed',l,new PeerFetchUnavailable('control closed')); ch.onerror=()=>stop(id,'control error',l,new PeerFetchUnavailable('control error')); }
  else { const match=/^slot-([01])$/.exec(label); if(!match){ch.close();stop(id,'invalid channel',l);return;} const index=Number(match[1]),s=l.slots[index]; if(s.channel){ch.close();stop(id,'duplicate slot',l);return;} s.channel=ch;ch.binaryType='arraybuffer';ch.onclose=()=>stop(id,'slot closed',l,new PeerFetchUnavailable('slot closed'));ch.onerror=()=>stop(id,'slot error',l,new PeerFetchUnavailable('slot error'));ch.onmessage=e=>{if(closed||l.closed||links.get(id)!==l)return;try {if(!(e.data instanceof ArrayBuffer)||e.data.byteLength<5||e.data.byteLength>16384)throw Error('bad frame');const a=new Uint8Array(e.data),g=new DataView(a.buffer).getUint32(0),t=s.transfer;if(g<s.gen){count('staleFrames');return;}if(g!==s.gen||!t||t.gen!==g)throw Error('unexpected generation');if(a[4]===0&&a.length>5&&!t.remoteFin){count('bytesReceived',a.length-5);t.wire.write(a.subarray(5));}else if(a[4]===1&&a.length===5&&!t.remoteFin){t.remoteFin=true;sendControl(l,{op:'CLOSE_ACK',slot:index,g}); if(t.serving)void finish(l,s,t).catch(err=>stop(id,err.message,l,err instanceof Error?err:Error(String(err))));}else throw Error('bad frame');}catch(err){const cause=err instanceof Error?err:Error(String(err));stop(id,cause.message,l,cause);}}; }
 };
 const within=async<T>(work:Promise<T>,ms=5000):Promise<T>=>{let timer:ReturnType<typeof setTimeout>|undefined;try{return await Promise.race([work,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Object storage timed out')),ms)})])}finally{if(timer)clearTimeout(timer)}};
 function loadVerified(hash:string):Promise<void>{
  const existing=pendingLoads.get(hash);if(existing)return existing;if(pendingLoads.size>=16)return Promise.reject(Error('Object storage queue full'));
  const task=loadTail.catch(()=>{}).then(async()=>{if(closed||!servingAllowed(hash)||!options.loadObject)return;const loaded=await options.loadObject(hash);if(closed||!servingAllowed(hash)||!loaded)return;const d=loaded.descriptor as WireDescriptor<T>;validateDescriptor(d);if(d.infoHash!==hash||loaded.bytes.length!==d.lengthBytes)return;const {info,hashes}=await getInfo(loaded.bytes);if(closed||!servingAllowed(hash)||hex(await digest('SHA-1',info))!==hash||hex(await digest('SHA-256',loaded.bytes))!==d.sha256)return;store({bytes:loaded.bytes,info,hashes,descriptor:Object.freeze({...d}),touched:Date.now()})});
  pendingLoads.set(hash,task);loadTail=task.catch(()=>{});void task.finally(()=>{if(pendingLoads.get(hash)===task)pendingLoads.delete(hash)}).catch(()=>{});return task;
 }
 async function getForServe(hash:string,id:string,l:Link){
  const current=()=>!closed&&!l.closed&&links.get(id)===l&&servingAllowed(hash);
  if(!current())return undefined;
  try{if(options.authorizeObject&&!await within(options.authorizeObject(hash)))return undefined}catch{return undefined}
  if(!current())return undefined;
  let entry=get(hash);
  if(!entry&&options.loadObject){try{await within(loadVerified(hash))}catch{return undefined}if(!current())return undefined;entry=get(hash)}
  if(!current())return undefined;try{if(options.authorizeObject&&!await within(options.authorizeObject(hash)))return undefined}catch{return undefined}if(!current())return undefined;
  return entry;
 }
 async function controlMessage(id: string,l: Link,raw: unknown) { if(closed||l.closed||links.get(id)!==l)return; try { if(typeof raw!=='string'||raw.length>Math.ceil(maxObject/PIECE)*30+1024)throw Error('invalid control'); const m=JSON.parse(raw); if(!m||typeof m!=='object'||typeof m.op!=='string')throw Error('invalid control');
   if(m.op==='META_REQ'){if(!validHash(m.hash,40)||typeof m.req!=='string'||m.req.length>80)throw Error('invalid metadata request');const e=options.loadObject||options.authorizeObject?await getForServe(m.hash,id,l):(servingAllowed(m.hash)?get(m.hash):undefined);if(closed||l.closed||links.get(id)!==l)return;sendControl(l,{op:'META',req:m.req,hash:m.hash,info:e?b64(e.info):null});}
   else if(m.op==='META'){if(typeof m.req!=='string'||!validHash(m.hash,40)||!(m.info===null||typeof m.info==='string'))throw Error('invalid metadata response');const pending=l.metas.get(m.req);if(pending){l.metas.delete(m.req);if(m.info===null)pending.reject(new PeerFetchUnavailable('object unavailable'));else pending.resolve(unb64(m.info));}}
   else if(m.op==='OPEN'){if(!Number.isInteger(m.slot)||m.slot<0||m.slot>1||!Number.isInteger(m.g)||m.g<1||!validHash(m.hash,40))throw Error('invalid open');const s=l.slots[m.slot], expectedRemoteSlot=options.selfId<id?1:0;if(m.slot!==expectedRemoteSlot||s.transfer||m.g!==s.gen+1||s.channel?.readyState!=='open')throw Error('slot unavailable');const entry=options.loadObject||options.authorizeObject?await getForServe(m.hash,id,l):(servingAllowed(m.hash)?get(m.hash):undefined);if(closed||l.closed||links.get(id)!==l)return;if(s.transfer||m.g!==s.gen+1||s.channel?.readyState!=='open')throw Error('slot unavailable');if(!entry){sendControl(l,{op:'OPEN_FAIL',slot:m.slot,g:m.g});s.gen=m.g;return;}s.gen=m.g;const t=attach(id,l,m.slot,m.g,m.hash,true,entry);sendControl(l,{op:'OPEN_ACK',slot:m.slot,g:m.g,hash:m.hash});startHandshake(t);}
   else if(m.op==='OPEN_ACK'||m.op==='OPEN_FAIL'||m.op==='CLOSE_ACK'){if(!Number.isInteger(m.slot)||m.slot<0||m.slot>1||!Number.isInteger(m.g))throw Error('invalid ack');const s=l.slots[m.slot],t=s.transfer;if(m.g<s.gen){count('staleFrames');return;}if(!t||t.gen!==m.g)throw Error('unexpected ack');if(m.op==='OPEN_ACK'){if(m.hash!==t.hash||t.serving||t.ack)throw Error('invalid open ack');t.ack=true;}else if(m.op==='OPEN_FAIL')failure(t,new PeerFetchUnavailable('object unavailable'));else {if(t.closeAck||!t.ownFin)throw Error('unexpected close ack');t.closeAck=true;if(t.serving&&t.remoteFin)retire(s,t);}}
   else throw Error('unknown control');
  } catch(e){const cause=e instanceof Error?e:Error(String(e));stop(id,cause.message,l,cause);} }
 // A description may contain several media sections. Only one distinct credential
 // is unambiguous for this connection; absent or conflicting credentials are unknown.
 const descriptionUfrag = (description: RTCSessionDescriptionInit) => {
  if(typeof description.sdp!=='string')return undefined;
  const values=[...description.sdp.matchAll(/^a=ice-ufrag:([^\r\n]+)\r?$/gm)].map(match=>match[1]);
  if(!values.length || values.some(value=>!/^[A-Za-z0-9+/]{1,256}$/.test(value)||value!==values[0]))return undefined;
  return values[0];
 };
 const supersedeIce = (l: Link) => {
  if(l.iceUfrag){
   if(l.oldIceUfrags.size>=8&&!l.oldIceUfrags.has(l.iceUfrag))return false;
   l.oldIceUfrags.add(l.iceUfrag);
  }
  l.iceSuperseded=true;l.iceUfrag=undefined;delivery.resetPath();return true;
 };
 const failIceOwnership = (id: string, l: Link) => {
  stop(id,'signalling failed',l);
  try{options.onSignalError?.();}catch{/* Observer failure cannot escape an RTC event. */}
 };
 // Each closure owns a single link and local negotiation phase, not a wire field.
 const signalOwner = (id: string, link: Link) => {
  const generation=link.signalGeneration;
  return () => !closed && !link.closed && links.get(id)===link && link.signalGeneration===generation;
 };
 const create = (id: string, initiator: boolean) => {if(closed)throw Error('engine closed');if(!id||id===options.selfId||id.length>256)throw Error('invalid peer');let l=links.get(id);if(l)return l; const pc=new RTCPeerConnection({iceServers:options.iceServers});l={pc,chatLimit:createChatReceiveLimit(),slots:[{gen:0,active:false,queue:[]},{gen:0,active:false,queue:[]}],candidates:[],makingOffer:false,signalGeneration:0,oldIceUfrags:new Set(),iceSuperseded:false,closed:false,metas:new Map(),signalChain:Promise.resolve(),controlChain:Promise.resolve(),controlQueued:0};links.set(id,l);delivery.resetPath();count('pcCreated');count('activePC'); const link=l;pc.onicecandidate=e=>{
  if(!e.candidate||link.closed||links.get(id)!==link)return;
  try{
   const candidate=e.candidate.toJSON();
   const fragment=e.candidate.usernameFragment ?? candidate.usernameFragment;
   if(link.iceSuperseded){
    if(!link.iceUfrag || typeof fragment!=='string'||!fragment){failIceOwnership(id,link);return;}
    if(fragment!==link.iceUfrag){
     if(link.oldIceUfrags.has(fragment)){counters.staleIceCandidates=Math.min(255,Number(counters.staleIceCandidates)+1);report();return;}
     failIceOwnership(id,link);return;
    }
   }
   const current=signalOwner(id,link);
   options.sendSignal(id,{candidate},current);
  }catch{failIceOwnership(id,link);}
 };pc.ondatachannel=e=>setupChannel(id,link,e.channel);pc.onconnectionstatechange=()=>{if(closed||link.closed)return;options.onState(id,pc.connectionState);if(pc.connectionState==='disconnected')delivery.resetPath();if(['failed','closed'].includes(pc.connectionState))stop(id,pc.connectionState,link,new PeerFetchUnavailable('peer connection unavailable'));if(pc.connectionState==='connected')void pc.getStats().then(stats=>{if(closed||link.closed)return;stats.forEach(x=>{if(x.type==='transport'&&x.selectedCandidatePairId){const pair=stats.get(x.selectedCandidatePairId),local=pair&&stats.get(pair.localCandidateId),remote=pair&&stats.get(pair.remoteCandidateId);counters.route=[local?.candidateType,remote?.candidateType].filter(Boolean).join('/')||'unknown';report();}})}).catch(()=>{});};if(initiator){for(const name of ['control','slot-0','slot-1']){setupChannel(id,link,pc.createDataChannel(namespace+name,{ordered:true}));count('channels');}if(options.chatAllowed?.(id))try{setupChat(id,link,pc.createDataChannel(namespace+'room-chat-1',{ordered:true}));}catch{}}return l; };
 const api: ObjectPeerEngine<T> = {
  async connect(id,initiator){
   initiator=initiator && options.selfId < id;
   const l=create(id,initiator);
   if(!initiator||l.makingOffer||l.pc.signalingState!=='stable')return;
   l.makingOffer=true;
   if(l.signalGeneration>0&&!supersedeIce(l)){failIceOwnership(id,l);l.makingOffer=false;return;}
   l.signalGeneration++;
   const current=signalOwner(id,l);
   try{
    const offer=await l.pc.createOffer();ensureOpen();if(l.closed||links.get(id)!==l)throw Error('peer closed');if(!current())return;
    l.iceUfrag=descriptionUfrag(offer);
    await l.pc.setLocalDescription(offer);ensureOpen();if(l.closed||links.get(id)!==l)throw Error('peer closed');if(!current())return;
    count('offers');options.sendSignal(id,{description:l.pc.localDescription?.toJSON()},current);report();
   }catch(e){if(current())stop(id,'offer failed',l);throw e;}
   finally{l.makingOffer=false;}
  },
  async handleSignal(id,data){
   const l=create(id,false);
   let owned=signalOwner(id,l);
   l.signalChain=l.signalChain.then(async()=>{
    owned=signalOwner(id,l);
    ensureOpen();if(l.closed)throw l.closeCause ?? Error('peer closed');
    if(!data||typeof data!=='object')throw Error('invalid signal');
    const msg=data as {description?: RTCSessionDescriptionInit;candidate?: RTCIceCandidateInit};
    if(msg.description){
     const d=msg.description;
     if(!['offer','answer'].includes(d.type)||typeof d.sdp!=='string'||d.sdp.length>100000)throw Error('invalid description');
     if(d.type==='offer'){
      if((l.makingOffer||l.pc.signalingState!=='stable')&&options.selfId<id)return;
      // A remote offer supersedes any queued local negotiation signals.
      if((l.signalGeneration>0||l.iceUfrag!==undefined)&&!supersedeIce(l)){failIceOwnership(id,l);return;}
      l.signalGeneration++;
      if(l.makingOffer||l.pc.signalingState!=='stable'){await l.pc.setLocalDescription({type:'rollback'});ensureOpen();if(l.closed||links.get(id)!==l)throw new PeerFetchUnavailable('peer closed');}
     }
     const current=owned=signalOwner(id,l);
     await l.pc.setRemoteDescription(d);if(l.closed||links.get(id)!==l)throw new PeerFetchUnavailable('peer closed');if(!current())return;
     for(const c of l.candidates.splice(0)){await l.pc.addIceCandidate(c);if(l.closed||links.get(id)!==l)throw new PeerFetchUnavailable('peer closed');if(!current())return;}
     if(d.type==='offer'){
      const answer=await l.pc.createAnswer();if(l.closed||links.get(id)!==l)throw Error('peer closed');if(!current())return;
      l.iceUfrag=descriptionUfrag(answer);
      await l.pc.setLocalDescription(answer);ensureOpen();if(l.closed||links.get(id)!==l)throw Error('peer closed');if(!current())return;
      options.sendSignal(id,{description:l.pc.localDescription?.toJSON()},current);
     }
    }else if(msg.candidate){
     if(typeof msg.candidate.candidate!=='string'||msg.candidate.candidate.length>4096)throw Error('invalid candidate');
     if(l.pc.remoteDescription)await l.pc.addIceCandidate(msg.candidate);
     else {if(l.candidates.length>=128)throw Error('too many candidates');l.candidates.push(msg.candidate);}
    }else throw Error('invalid signal');
   }).catch(e=>{if(owned())stop(id,'signalling failed',l);throw e;});
   return l.signalChain;
  },
  async put(input){trace('put-start',{seq:input.sequence,bytes:input.bytes.length});if(closed)throw Error('engine closed');const bytes=new Uint8Array(input.bytes);if(!bytes.length||bytes.length>maxObject)throw Error('object too large or empty');const {info,hashes}=await getInfo(bytes);ensureOpen();const descriptor: WireDescriptor<T>={kind:input.kind,track:input.track,sequence:input.sequence,mediaStartMs:input.mediaStartMs,durationMs:input.durationMs,mime:input.mime,codecConfigId:input.codecConfigId,lengthBytes:bytes.length,infoHash:hex(await digest('SHA-1',info)),sha256:hex(await digest('SHA-256',bytes))};ensureOpen();validateDescriptor(descriptor);store({bytes,info,hashes,descriptor:Object.freeze({...descriptor}),touched:Date.now()});ensureOpen();trace('put-end',{seq:input.sequence,bytes:bytes.length});return Object.freeze(descriptor);},
  async fetch(d,suppliers,signal,onProgress){trace('fetch-start',{seq:d.sequence,bytes:d.lengthBytes});ensureOpen();validateDescriptor(d);if(signal?.aborted)throw new DOMException('Aborted','AbortError');const observation=delivery.start(d.lengthBytes);let fatalFetchError:unknown;try{if(signal?.aborted)throw new DOMException('Aborted','AbortError');const own=get(d.infoHash);if(own){try{await verify(own.bytes,d,own.hashes);ensureOpen();if(signal?.aborted)throw new DOMException('Aborted','AbortError');trace('fetch-end',{seq:d.sequence,bytes:own.bytes.length});observation.complete();return own.bytes.slice();}catch(e){ensureOpen();if(signal?.aborted)throw new DOMException('Aborted','AbortError');fatalFetchError=e;count('integrityRejected');}}
   // Prefer links already ready at selection time; later readiness is not raced.
   const ordered=[...new Set(suppliers)],ready:string[]=[],waiting:string[]=[];
   const reportedPieces = new Set<number>(); let verifiedBytes=0;
   for(const id of ordered){const l=links.get(id),slot=l?.slots[options.selfId<id?0:1];(l&&!l.closed&&l.control?.readyState==='open'&&slot?.channel?.readyState==='open'?ready:waiting).push(id);}
   let last: Error=new PeerFetchUnavailable('no supplier available');for(const id of [...ready,...waiting]){ensureOpen();if(signal?.aborted)throw new DOMException('Aborted','AbortError');const l=links.get(id);if(!l||l.closed)continue;const slotIndex=options.selfId<id?0:1,s=l.slots[slotIndex];const task=async()=>{await until(()=>l.control?.readyState==='open'&&s.channel?.readyState==='open',l,undefined,signal);const req=crypto.randomUUID();let info: Uint8Array|undefined,metaError: Error|undefined; l.metas.set(req,{resolve:v=>{info=v},reject:e=>{metaError=e}}); try{sendControl(l,{op:'META_REQ',hash:d.infoHash,req});await until(()=>!!info||!!metaError,l,undefined,signal);if(metaError)throw metaError;}finally{l.metas.delete(req);}const hashes=await parseInfo(info!,d);ensureOpen();if(signal?.aborted)throw new DOMException('Aborted','AbortError');if(s.gen>=0xfffffffe)throw Error('generation exhausted');const gen=++s.gen,t=attach(id,l,slotIndex,gen,d.infoHash,false);try{sendControl(l,{op:'OPEN',slot:slotIndex,g:gen,hash:d.infoHash});await until(()=>t.ack,l,t,signal);startHandshake(t);await until(()=>t.handshake,l,t,signal);t.wire.interested();await until(()=>!t.wire.peerChoking,l,t,signal);const bytes=await fetchPieceWindow(d.lengthBytes,PIECE,pieceWindow,(index,length,callback)=>{
     if(!onProgress && !options.onDelivery){t.wire.request(index,0,length,callback);return;}
     let received=false;
     t.wire.request(index,0,length,(error:Error|null,block?:Uint8Array)=>{
      if(received)return;received=true;
      if(error || !(block instanceof Uint8Array) || block.length!==length){callback(error,block);return;}
      // Retain a global permit until WebCrypto settles, even after cancellation.
      // This bounds work across peers and repeated aborted generations.
      const owned=block.slice();
      void (async()=>{
       while(true){
        await until(()=>progressDigests<pieceWindow,l,t,signal);
        if(closed || signal?.aborted || l.closed || links.get(id)!==l || s.transfer!==t || s.gen!==gen || t.failed)throw Error('stale piece');
        // Several waiters can awaken together: recheck and acquire synchronously.
        if(progressDigests<pieceWindow){progressDigests++;break;}
       }
       try{return await digest('SHA-1',owned);}finally{progressDigests--;}
      })().then(hash=>{
       if(closed || signal?.aborted || l.closed || links.get(id)!==l || s.transfer!==t || s.gen!==gen || t.failed)return;
       if(hex(hash)!==hex(hashes.subarray(index*20,index*20+20))){count('integrityRejected');callback(Error('piece hash mismatch'));return;}
       callback(null,owned);
       if(!reportedPieces.has(index)){reportedPieces.add(index);verifiedBytes+=owned.length;observation.piece(index,owned.length);try{onProgress?.({verifiedBytes,totalBytes:d.lengthBytes});}catch{}}
      }).catch(error=>{if(!closed && !signal?.aborted && !l.closed && links.get(id)===l && s.transfer===t && s.gen===gen && !t.failed)callback(error instanceof Error?error:Error('piece digest failed'));});
     });
    },predicate=>until(predicate,l,t,signal),()=>{ensureOpen();if(signal?.aborted)throw new DOMException('Aborted','AbortError');if(t.failed)throw t.failed;if(l.closed)throw l.closeCause ?? Error('peer closed');});try{await verify(bytes,d,hashes);}catch(e){count('integrityRejected');throw e;}await finish(l,s,t,signal);ensureOpen();if(signal?.aborted)throw new DOMException('Aborted','AbortError');store({bytes:bytes.slice(),info:info!,hashes,descriptor:Object.freeze({...d}),touched:Date.now()});count('objectsVerified');report();ensureOpen();trace('fetch-end',{seq:d.sequence,bytes:bytes.length});observation.complete();return bytes;}catch(e){if((e as Error)?.name==='AbortError' && signal?.aborted && !t.failed){try{await cancelTransfer(l,s,t);}catch{stop(id,'cancel cleanup failed',l);}}else{const cause=e instanceof Error?e:Error(String(e));failure(t,cause);stop(id,'transfer failed',l,cause);}throw e;}};try{return await enqueue(s,task,signal);}catch(e){ensureOpen();if(signal?.aborted)throw new DOMException('Aborted','AbortError');last=e as Error;if(!(e instanceof PeerFetchUnavailable)&&fatalFetchError===undefined)fatalFetchError=e;}}
   throw fatalFetchError ?? last;}catch(error){observation.fail();throw error;}},
  sendChat(id,raw){const l=links.get(id),ch=l?.chat;if(!l||l.closed||!options.chatAllowed?.(id)||!ch||ch.readyState!=='open'||typeof raw!=='string'||raw.length>4096)return false;const bytes=new TextEncoder().encode(raw).length;if(bytes>4096||!Number.isFinite(ch.bufferedAmount)||ch.bufferedAmount<0||ch.bufferedAmount+bytes>16384)return false;try{ch.send(raw);return true}catch{return false}},
  has(hash){return !closed && !!get(hash);},peek(hash){if(closed)return false;purge();return cache.has(hash);},drop(hash){const e=cache.get(hash);if(e){cache.delete(hash);cacheBytes-=e.bytes.length;report()}},closePeer(id){stop(id,'closed',undefined,new PeerFetchUnavailable('peer closed'));},stats(){purge();return {...counters,cacheBytes};},close(){if(closed)return;closed=true;for(const id of [...links.keys()])stop(id);cache.clear();cacheBytes=0;report();}
 };return api;
}

/** Legacy rooms retain the same channels, cache, signaling and failure behavior. */
export function createPeerEngine(options: PeerOptions): PeerEngine {
 return createObjectPeerEngine(options, 'muxed');
}
