import {registerIcePeer, unregisterIcePeer, currentIceServers, prepareIceServers} from './ice-config';
import {SenderWriteStale,SenderQueueTimeout,type SendClass,type SharedSendHandle} from './shared-send-arbiter';
import {PeerFetchTimeout,PeerFetchUnavailable,PartialSupplierUnresponsive} from './peer-fetch-errors';
import {createPeerLinkRepair} from './peer-link-repair';
import {trace} from './pipeline-trace';
import {createChatReceiveQueue} from './chat-receive-queue';
import {createChatRateRepairPolicy} from './chat-rate-repair-policy';
import {buildObjectInfo} from './object-integrity';
import {readHaveMessage} from './have-map';
import {createStreamServeGate} from './stream-serve-gate';
import {createLiveDuplicateYield} from './live-duplicate-yield';
import {fetchPieceWindow,MAX_PIECE_WINDOW,type PreservePieces} from './piece-window';
import {createLiveObjectBandwidth,type BulkCheckpoint} from './live-object-bandwidth';
import {createDeliveryObserver} from './peer-delivery-observer';
import {createSupplierSelection} from './supplier-selection';
import {isAudioSafetyHold,isClipReconnect,isAutomaticClipTimeout,isManualClipStall,markClipResumableError} from './audio-safety-cancellation';
import {engineAbort,isEngineAbort,markCleanPeerFetchAbort,isPartialSupplierDeadline} from './peer-fetch-abort';
export {isCleanPeerFetchAbort} from './peer-fetch-abort';
// Browser-only, bounded BEP 3 object transport. Signalling and descriptor trust are supplied by the caller.
// The browser BitTorrent wire converts peer IDs and info hashes with these methods.
import 'core-js-typed-arrays/modules/es.uint8-array.to-hex.js';
import 'core-js-typed-arrays/modules/es.uint8-array.from-hex.js';
// @ts-ignore packages ship JavaScript without TypeScript declarations
import Wire from 'bittorrent-protocol';
// @ts-ignore packages ship JavaScript without TypeScript declarations
import bencode from 'bencode';
import type {MediaInput, ObjectDescriptor, ObjectFetchProgress, ObjectResumeLease, KeptPageFetchPolicy, LiveHead, LiveObjectCapacity, LiveUploadDemand, PeerEngine, PeerOptions, VerifiedObjectWrite} from './contracts';

/** The wire protocol moves immutable objects; each instance owns exactly one media track. */
export type ObjectTrack = 'muxed' | 'audio';
export type WireInput<T extends ObjectTrack> = Omit<MediaInput, 'track'> & {track: T};
export type WireDescriptor<T extends ObjectTrack> = Omit<ObjectDescriptor, 'track'> & {track: T};
export interface ObjectPeerEngine<T extends ObjectTrack> {
 connect(peerId: string, initiator: boolean): Promise<void>;
 sendChat(peerId:string,raw:string,current?:()=>boolean): boolean;
 pageChannelOpen?(peerId:string):boolean;
 announceLiveHave(peerId:string,descriptor:WireDescriptor<T>):boolean;
 sendLiveDropped(peerId:string,below:number):boolean;
 sendLiveHead(peerId:string,head:unknown):boolean;
 sendLiveWithdraw(peerId:string,epochId:string,descriptor:WireDescriptor<T>):boolean;
 sendLiveUrgent(peerId:string,epochId:string,descriptor:WireDescriptor<T>):boolean;
 leadingLiveRelay?(hash:string):string|undefined;
 partialLivePieceAge?(peer:string,hash:string,signal:AbortSignal):number|undefined;
 observeLiveUploads?(listener:(peer:string,hash:string,elapsedMs:number)=>void):()=>void;
 observeLiveUploadDemand?(listener:(peer:string,hash:string)=>LiveUploadDemand|undefined):()=>void;
 livePeers():string[];
 liveCompact(peerId:string):boolean;
 handleSignal(peerId: string, data: unknown): Promise<void>;
 put(input: WireInput<T>, expected?:VerifiedObjectWrite): Promise<WireDescriptor<T>>;
 fetch(descriptor: WireDescriptor<T>, suppliers: string[], signal?: AbortSignal, onProgress?: (progress:ObjectFetchProgress)=>void, resume?:ObjectResumeLease, onVerifiedRemote?: (current:()=>boolean)=>void, keptPage?:KeptPageFetchPolicy): Promise<Uint8Array>;
 bulkClock?:()=>number;
  setLiveObjectCapacity?(capacity:LiveObjectCapacity):void;
 whenDigestsSettled():Promise<void>;
 readCached(descriptor:WireDescriptor<T>):Uint8Array|undefined;
 has(infoHash: string): boolean;
 peek(infoHash: string): boolean;
 inspectCache(infoHash:string):boolean;
 drop(infoHash: string): void;
 closePeer(peerId: string): void;
 /** Archive-only: retire an active serving transfer on permission release. */
 revokeServe(peerId:string,hash:string): void;
 endLiveServing(): void;
 stats(): Record<string, number | string>;
 peekStats(): Record<string, number | string>;
 peekPeers(): {id:string;identity:object;channel:string;state:string;bytesSent:number;bytesReceived:number}[];
 close(reason?:'reconnect'): void;
}


// Bounded private identity only; never exported or logged. A missing candidate
// string means path identity cannot be attested.
function selectedPairKey(ice: RTCIceTransport | undefined): string | undefined {
 try {
  const pair = ice?.getSelectedCandidatePair();
  const local = pair?.local?.candidate, remote = pair?.remote?.candidate;
  if (typeof local !== 'string' || !local || local.length > 2048 ||
      typeof remote !== 'string' || !remote || remote.length > 2048) return undefined;
  return `${local.length}:${local}${remote.length}:${remote}`;
 } catch { return undefined; }
}
const LIVE_CONTROL_LIMIT = 65536;
const PIECE = 16384, TTL = 120000, TIMEOUT = 12000, CANCEL_TIMEOUT = TIMEOUT, LIMIT = 65536;
const LIVE_RELAY_GRACE_MS = 16000;
const LIVE_CONTROL_WINDOW_MS = 1000, LIVE_CONTROL_RESUMED_BYTES = 2048, LIVE_RELAY_RESPONSE_MS = 1500;
const bulkYield=Error('bulk transfer yielded to live picture');
class OpenRejected extends PeerFetchUnavailable {
 constructor(){super('object unavailable');}
}
const transferUnavailable=(error:unknown):error is PeerFetchUnavailable|SenderQueueTimeout=>
 error instanceof SenderQueueTimeout||error instanceof PeerFetchUnavailable&&!(error instanceof OpenRejected);
const hex = (b: Uint8Array) => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
const digest = async (algorithm: string, b: Uint8Array) => new Uint8Array(await crypto.subtle.digest(algorithm, b as BufferSource));
const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
const validHash = (x: unknown, n: number): x is string => typeof x === 'string' && new RegExp(`^[0-9a-f]{${n}}$`).test(x);
const b64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const frame = (g: number, type: number, bytes = new Uint8Array()) => { const a = new Uint8Array(5 + bytes.length); new DataView(a.buffer).setUint32(0, g); a[4] = type; a.set(bytes, 5); return a; };
interface Entry<T extends ObjectTrack> { bytes: Uint8Array; info: Uint8Array; hashes: Uint8Array; descriptor: WireDescriptor<T>; touched: number }
interface Transfer {
 /** This hint belongs to ONE live receive generation, not the neighbour or the whole channel. */
 pendingPiece?:{signal:AbortSignal;lastFrame?:number};
 duplicate?:ReturnType<ReturnType<typeof createLiveDuplicateYield>['admit']>; demand?:LiveUploadDemand; completeUpload?:()=>void; liveStream?: boolean; servingDrainTimer?: ReturnType<typeof setTimeout>; gen: number; hash: string; wire: any; serving: boolean; pending: Promise<void>; queued: number; receivedAt?:number; failed?: Error; remoteFin: boolean; closeAck: boolean; ownFin: boolean; finishWrite?: Promise<void>; handshake: boolean; ack: boolean; finished: boolean; releaseServing?:()=>void; clearServingEntry?:()=>void }
interface QueueJob { run: (onePieceTurn:boolean) => void; reject: (error: Error) => void; signal?: AbortSignal; abort?: () => void; live:boolean; urgent?:()=>boolean }
interface Slot { channel?: RTCDataChannel; gen: number; transfer?: Transfer; active: boolean; queue: QueueJob[]; verifiedLiveTurn?:boolean; retiredAck?:number }
interface Link { liveAnnounced?:boolean; liveCap?:boolean; liveV2?:boolean; liveReady?:boolean; liveControlWindow?:{since:number;bytes:number}; liveControlResumedAt?:number; token: object; bytesSent:number;bytesReceived:number; pathEpoch:number; pathMonitor?:RTCIceTransport; senders: Map<RTCDataChannel,SharedSendHandle>; pc: RTCPeerConnection; control?: RTCDataChannel; chat?: RTCDataChannel; chatQueue?:ReturnType<typeof createChatReceiveQueue>; slots: [Slot, Slot]; candidates: RTCIceCandidateInit[]; makingOffer: boolean; signalGeneration: number; iceUfrag?: string; oldIceUfrags: Set<string>; iceSuperseded: boolean; closed: boolean; closeCause?:Error; metas: Map<string, {resolve: (v: Uint8Array) => void; reject: (e: Error) => void}>; signalChain: Promise<void>; controlChain:Promise<void>; controlQueued:number }

export type ObjectPeerOptions<T extends ObjectTrack = 'muxed'> = Omit<PeerOptions,'loadObject'> & {
 pieceWindow?:number;
 loadObject?:(hash:string,peerId:string)=>Promise<{descriptor:WireDescriptor<T>;bytes:Uint8Array;release?:()=>void}|undefined>;
 /** Optional archive-only controls; defaults preserve existing live behavior. */
 dataSendClass?: SendClass;
 /** Only enable for room-scoped, non-live clip assets. */
 measuredSupplierSelection?: boolean;
 /** Enables selective renegotiation for current members of an explicit-play room. */
 allowLinkRepair?: (peerId:string)=>boolean;
 /** Track selected ICE-pair generation for optional audio timing evidence. */
 verifiedPathProvenance?: boolean;
 onDataReady?: (peerId:string,ready:boolean,linkToken:object)=>void;
 onLinkCreated?: (peerId:string,linkToken:object)=>void;
 onLinkClosed?: (peerId:string,linkToken:object)=>void;
 captureServe?: (hash:string, peerId:string, phase:'metadata'|'open') => {current:()=>boolean; accepts:(descriptor:WireDescriptor<ObjectTrack>)=>boolean; acquire?:()=>((()=>void)|null)}|null;
 captureReceive?: (hash:string, peerId:string) => (()=>boolean)|null;
};
export function createObjectPeerEngine<T extends ObjectTrack>(options: ObjectPeerOptions<T>, track: T, namespace = ''): ObjectPeerEngine<T> {
 if(options.dataSendClass==='optional'&&!options.sharedSender)throw Error('optional data requires shared sender');
 if(options.dataSendClass==='playback-repair'&&!options.sharedSender)throw Error('playback repair requires shared sender');
 const pieceWindow=options.pieceWindow ?? 1;
 if(!Number.isInteger(pieceWindow)||pieceWindow<1||pieceWindow>MAX_PIECE_WINDOW)throw Error('invalid piece window');
 const maxObject = options.maxObjectBytes ?? 8 * 1024 * 1024, maxCache = options.maxCacheBytes ?? 64 * 1024 * 1024;
 const receiveBandwidth=track==='muxed'&&options.isLiveReceiveHash?createLiveObjectBandwidth(maxObject):undefined;
 let uploadListener:((peer:string,hash:string,elapsedMs:number)=>void)|undefined;
 let demandListener:((peer:string,hash:string)=>LiveUploadDemand|undefined)|undefined;
 const duplicateYield=options.liveControl?.yieldDuplicateSourceCopies?createLiveDuplicateYield():undefined;
 const serveGate=options.liveControl?.isStreamHash?createStreamServeGate(options.liveControl.maxServing??2,undefined,options.liveControl.serialServing):undefined;
 const digestTasks=new Set<Promise<unknown>>();
 const drainDigests=async()=>{while(digestTasks.size)await Promise.allSettled([...digestTasks])};
 const preparingPeers = new Map<string, object>();
 const links = new Map<string, Link>(), cache = new Map<string, Entry<T>>(); let closed = false, cacheBytes = 0, progressDigests = 0;const reconnectShutdown=Error('engine reconnect shutdown');let reconnectClosing=false; const pendingLoads=new Map<string,Promise<void>>();let loadTail:Promise<void>=Promise.resolve();
 const dataChannelsOpen = (link:Link) => link.control?.readyState==='open' && link.slots.every(slot => slot.channel?.readyState==='open');
 const repairReady = (link:Link) => dataChannelsOpen(link) && link.chat?.readyState==='open';
 const allowRepair=options.allowLinkRepair;
 // For the opted-in primary chat link, authority is rechecked at retirement.
 // Malformed frames block repair. Repairable chat closes share a 60-second
 // retry cooldown and at most twelve reservations per peer in this session.
 const policyBlockedPeers=new Set<string>(),ratePolicy=createChatRateRepairPolicy();let policyHistoryFull=false;
 const policyLimit=256;
 const repair = allowRepair && createPeerLinkRepair({
  selfId:options.selfId,
  allowed:id=>!closed && !policyHistoryFull && !policyBlockedPeers.has(id) && allowRepair(id),
  onRetire(id,token){
   const link=links.get(id);
   if(link?.token===token && !repairReady(link))stop(id,'repair attempt expired',link,new PeerFetchUnavailable('peer repair timed out'));
  },
  onRepair(id,previousToken) {
   const link=links.get(id);
   if(link){
    if(link.token!==previousToken || repairReady(link))return;
    stop(id,'repair attempt expired',link,new PeerFetchUnavailable('peer repair timed out'));
   }
   void api.connect(id,true).catch(()=>{ /* The repair controller owns the bounded retry. */ });
  }
 });
 const delivery = createDeliveryObserver(options.onDelivery);
 const supplierSelection=createSupplierSelection<Link>();
 const rankSuppliers=track==='muxed'&&options.measuredSupplierSelection===true;
 const counters: Record<string, number | string> = {pcCreated: 0, activePC: 0, channels: 0, offers: 0, bytesSent: 0, bytesReceived: 0, objectsVerified: 0, objectsServed: 0, integrityRejected: 0, staleFrames: 0, staleIceCandidates: 0, route: 'unknown'};
 const count = (k: string, n = 1) => { counters[k] = Number(counters[k] || 0) + n; };
 const report = () => options.onStats?.({...counters, cacheBytes});
 const ensureOpen = () => { if (closed) throw Error('engine closed'); };
 const servingAllowed = (hash:string,peerId:string) => (typeof options.canServe === 'function' ? options.canServe() : options.canServe !== false) && (options.canServeHash?.(hash,peerId) ?? true);
 const purge = () => { const now = Date.now(); for (const [key, entry] of cache) if ((options.expireInit || entry.descriptor.kind !== 'init') && now - entry.touched > (options.cacheTtlMs ?? TTL)) { cache.delete(key); cacheBytes -= entry.bytes.length; } };
 const get = (key: string) => { purge(); const e = cache.get(key); if (e) {e.touched = Date.now(); cache.delete(key); cache.set(key, e);} return e; };
 const removeCached = (key:string) => {
  const old=cache.get(key);
  if(old){cache.delete(key);cacheBytes-=old.bytes.length;}
 };
 const store = (e: Entry<T>) => {
  ensureOpen();purge();
  const hash=e.descriptor.infoHash;
  const header=options.liveInitHash?.();
  const reserved=header&&header!==hash?cache.get(header)?.bytes.length??0:0;
  if(reserved+e.bytes.length>maxCache)return;
  removeCached(hash);
  while(cacheBytes+e.bytes.length>maxCache&&cache.size){
   // Only the live decoder header is irreplaceable in a chat room. Saved clips
   // and manifests also have init descriptors and must remain ordinary LRU entries.
   let victim:string|undefined;
   for(const [key,value] of cache){
    if(key===header)continue;
    victim??=key;
    if(options.cacheEviction==='lru'||value.descriptor.kind!=='init'){victim=key;break;}
   }
   if(victim===undefined)return;
   removeCached(victim);
  }
  cache.set(hash,e);cacheBytes+=e.bytes.length;report();
 };
 const validateDescriptor = (d: WireDescriptor<T>) => { if (!d || !validHash(d.infoHash,40) || !validHash(d.sha256,64) || !Number.isSafeInteger(d.lengthBytes) || d.lengthBytes <= 0 || d.lengthBytes > maxObject || !['init','media'].includes(d.kind) || d.track !== track || !Number.isSafeInteger(d.sequence) || d.sequence < 0 || !Number.isFinite(d.mediaStartMs) || !Number.isFinite(d.durationMs) || typeof d.mime !== 'string' || d.mime.length > 256 || typeof d.codecConfigId !== 'string' || d.codecConfigId.length > 256) throw Error('invalid descriptor'); };
 const getInfo = buildObjectInfo;
 const parseInfo = async (info: Uint8Array, d: WireDescriptor<T>) => { if (info.length > Math.ceil(maxObject / PIECE)*20 + 256 || hex(await digest('SHA-1',info)) !== d.infoHash) throw Error('invalid info hash'); let parsed: any; try {parsed = bencode.decode(info);} catch {throw Error('invalid metadata');} if (!parsed || parsed.length !== d.lengthBytes || parsed['piece length'] !== PIECE || !(parsed.pieces instanceof Uint8Array) || parsed.pieces.length !== Math.ceil(d.lengthBytes / PIECE)*20 || new TextDecoder().decode(parsed.name) !== 'object' || hex(new Uint8Array(bencode.encode(parsed))) !== hex(info)) throw Error('invalid metadata'); return new Uint8Array(parsed.pieces); };
 const verify = async (bytes: Uint8Array, d: WireDescriptor<T>, hashes: Uint8Array) => { if (bytes.length !== d.lengthBytes) throw Error('object length mismatch'); for (let i=0;i<bytes.length;i+=PIECE) if (hex(await digest('SHA-1',bytes.subarray(i,i+PIECE))) !== hex(hashes.subarray(i/PIECE*20,i/PIECE*20+20))) throw Error('piece hash mismatch'); if (hex(await digest('SHA-256',bytes)) !== d.sha256) throw Error('object hash mismatch'); };
 const sendControl = (l: Link, data: object, permit:()=>boolean=()=>true, purpose?:'live-head') => {
  const ch=l.control;
  if(ch?.readyState!=='open')throw new PeerFetchUnavailable('control unavailable');
  if(ch.bufferedAmount>LIMIT)throw new PeerFetchUnavailable('control backpressure');
  const raw=JSON.stringify(data),handle=l.senders.get(ch);
  if(handle){
   const current=()=>!closed&&!l.closed&&l.control===ch&&ch.readyState==='open'&&permit();
   if(!handle.trySend(raw,current,purpose))throw new PeerFetchUnavailable('control backpressure');
  }else{
   if(!permit())throw Error('object authorization revoked');
   ch.send(raw);
  }
 };
 const failure = (t: Transfer | undefined, error: Error) => {
  if(!t||t.failed)return;
  t.failed=error;
  if(t.duplicate){t.duplicate.release(false);serveGate?.wake();}
 };
 // A serving wire owns its entry even after cache eviction. Retain its charge
 // until the wire is destroyed and every already queued write has settled.
 const disposeTransfer = (t:Transfer|undefined,interrupted=false) => {
  if(!t || t.finished)return;
  t.finished=true;clearTimeout(t.servingDrainTimer);
  t.demand?.end(interrupted);t.demand=undefined;
  t.clearServingEntry?.();t.clearServingEntry=undefined;
  try{t.wire.destroy()}catch{}
  const release=t.releaseServing;t.releaseServing=undefined;
  if(release)void t.pending.then(()=>{try{release()}catch{}},()=>{try{release()}catch{}});
 };
 const stop = (id: string, reason = 'closed', expected?: Link, cause:Error = new Error(reason), repairDelayMs=0) => {
  const l=links.get(id);
  if (!l || l.closed || (expected && l !== expected)) return;
  // Only a current arbiter job that exceeded its deadline is a transport
  // outage. Revoked writes and malformed frames still take the terminal path.
  if(cause instanceof SenderQueueTimeout&&repair?.canRepair(id,l.token))cause=new PeerFetchUnavailable(cause.message);
  l.closeCause=cause;l.closed=true;unregisterIcePeer(options.iceServers,l.pc);supplierSelection.reset(l);links.delete(id);if(l.liveReady){l.liveReady=false;try{options.liveControl?.onReady(id,false)}catch{}}if(repair){if(cause instanceof PeerFetchUnavailable && reason!=='archive permission revoked')repair.closed(id,l.token,repairDelayMs);else repair.forget(id);}for(const handle of l.senders.values())handle.close();l.senders.clear();l.chatQueue?.close();l.chatQueue=undefined;if(l.chat)try{options.onChatState?.(id,false)}catch{} delivery.resetPath(); for (const m of l.metas.values()) m.reject(cause); l.metas.clear(); for (const slot of l.slots) { for (const job of slot.queue.splice(0)) { if(job.abort)job.signal?.removeEventListener('abort',job.abort); job.reject(cause); } failure(slot.transfer,cause); disposeTransfer(slot.transfer,!closed&&cause instanceof PeerFetchUnavailable); slot.transfer=undefined; try {slot.channel?.close();} catch {} } try {l.chat?.close();l.control?.close();l.pc.close();} catch {} try{options.onLinkClosed?.(id,l.token)}catch{} counters.activePC = Math.max(0,Number(counters.activePC)-1); options.onState(id,'closed',reason); report(); };
 const until = async (predicate: () => boolean, l: Link, t?: Transfer, signal?: AbortSignal, ms=TIMEOUT, phase='unknown', keepLiveRelay?:()=>boolean) => {
  const end=Date.now()+ms, graceEnd=end+LIVE_RELAY_GRACE_MS;
  while(true){
   if(signal?.aborted)throw engineAbort();
   if(t?.failed)throw t.failed;
   if(l.closed)throw l.closeCause??Error('peer closed');
   if(predicate())return;
   const at=Date.now();
   if(at>end&&(at>graceEnd||!keepLiveRelay?.()))throw new PeerFetchTimeout(phase);
   await wait(10);
  }
 };
 // A closed page or cancelled request can leave WebCrypto work outstanding.
 // Disk and wire verification draw from the same permits and drain together.
 function hashPiece(bytes:Uint8Array, link:Link, transfer:Transfer|undefined, signal:AbortSignal|undefined, checkCurrent:()=>void, onDigestError?:()=>void) {
  const task = (async () => {
   do {
    await until(() => progressDigests < pieceWindow, link, transfer, signal);
    checkCurrent();
   } while (progressDigests >= pieceWindow);
   progressDigests++;
   try { return await digest('SHA-1', bytes); }
   catch (error) { onDigestError?.(); throw error; }
   finally { progressDigests--; }
  })();
  digestTasks.add(task);
  const settled = () => digestTasks.delete(task);
  void task.then(settled, settled);
  return task;
 }
 const enqueue = <T>(s: Slot, task: (onePieceTurn:boolean) => Promise<T>, signal?: AbortSignal,live=false,urgent?:()=>boolean): Promise<T> => {
  ensureOpen(); if(signal?.aborted) return Promise.reject(engineAbort());
  if(s.queue.length >= 16) return Promise.reject(new PeerFetchUnavailable('peer queue full'));
  return new Promise<T>((resolve,reject)=>{
   const pump = () => {
    if(s.active)return;
    const canShare=s.verifiedLiveTurn&&receiveBandwidth?.canShareBusyLink()&&!s.queue.some(job=>job.urgent?.());
    const ordinary=canShare&&s.queue[0]?.live?s.queue.findIndex(job=>!job.live):-1;
    const next=s.queue.splice(Math.max(0,ordinary),1)[0];
    if(!next){s.verifiedLiveTurn=false;return;}
    if(!next.live)s.verifiedLiveTurn=false;
    s.active=true;
    if(next.abort)next.signal?.removeEventListener('abort',next.abort);
    // A one-request-per-peer swarm may queue its next fragment while the
    // ordinary job has already started reading metadata.
    next.run(!next.live&&!!canShare);
   };
   const job: QueueJob = {signal,reject,live,urgent,run:onePieceTurn=>{
    Promise.resolve().then(()=>task(onePieceTurn)).then(value=>{
     if(live)s.verifiedLiveTurn=true;
     resolve(value);
    },reject).finally(()=>{s.active=false;pump();});
   }};
   job.abort=()=>{const index=s.queue.indexOf(job);if(index<0)return;s.queue.splice(index,1);signal?.removeEventListener('abort',job.abort!);reject(engineAbort());};
   const later=live?s.queue.findIndex(queued=>!queued.live):-1;
   if(later<0)s.queue.push(job);else s.queue.splice(later,0,job);
   signal?.addEventListener('abort',job.abort,{once:true});pump();
  });
 };
 // A withdrawn object can no longer send payload. Keep the admitted slot just
 // for its ordered FIN/ACK exchange, bounded even if the receiver never ends it.
 const drainServing = (id:string,l:Link,s:Slot,t:Transfer,reason:string) => {
  if(t.finished||t.servingDrainTimer!==undefined)return;
  t.clearServingEntry?.();
  t.demand?.end(false);t.demand=undefined;
  if(t.duplicate){t.duplicate.release(false);serveGate?.wake();}
  t.servingDrainTimer=setTimeout(()=>{
   if(s.transfer===t)stop(id,reason,l,new PeerFetchUnavailable(reason));
  },CANCEL_TIMEOUT);
 };
 const attach = (id: string, l: Link, slotIndex: number, gen: number, hash: string, serving: boolean, entry?: Entry<T>, permit:()=>boolean=()=>true, releaseServing?:()=>void, duplicate?:Transfer['duplicate'],demand?:LiveUploadDemand) => { const s=l.slots[slotIndex], w=new Wire('webrtc'); let preferred=false; if(serving)try{preferred=options.preferUploadObject?.(hash,id)===true}catch{/* Optional hint fails closed. */} let servingEntry=entry; entry=undefined; const t: Transfer = {gen,hash,wire:w,serving,pending:Promise.resolve(),queued:0,remoteFin:false,closeAck:false,ownFin:false,handshake:false,ack:false,finished:false,releaseServing,duplicate,demand,clearServingEntry:()=>{servingEntry=undefined}}; s.transfer=t;
  const progress=demand?{payload:new WeakMap<Uint8Array,number>(),emitted:new Set<number>(),explicit:false}:undefined;
  w.on('error',(e: Error)=>failure(t,e));
  w.on('data',(chunk:Uint8Array)=>{
   if(t.finished||t.finishWrite||t.servingDrainTimer!==undefined)return;
   const piece=progress?.payload.get(chunk);
   const copy=new Uint8Array(chunk);
   const descriptor=servingEntry?.descriptor;
   const liveCopy=t.liveStream&&descriptor?.kind==='media'
    ?{hash:descriptor.infoHash,sequence:descriptor.sequence}:undefined;
   t.queued+=copy.length;
   if(t.queued>LIMIT*4){failure(t,Error('wire queue exceeded'));return;}
   t.pending=t.pending.then(async()=>{
    // Only a locally accepted live head can promote wire data.
    const live = serving ? t.liveStream : options.isLiveReceiveHash?.(hash);
    const priority = live ? 'realtime' : preferred;
    // The wire emits a whole chunk, but WebRTC accepts it one frame at a time.
    // Reserve only while there are real bytes in hand, including across awaits.
    const release = live && s.channel ? l.senders.get(s.channel)?.beginLiveWrite?.() : undefined;
    try {
     const frameLimit=options.sharedSender&&(track==='muxed'||options.dataSendClass!==undefined)?1019:16379;
     for(let offset=0;offset<copy.length;){
      await until(()=>t.servingDrainTimer!==undefined||!!s.channel&&s.channel.readyState==='open'&&s.channel.bufferedAmount<=LIMIT,l,t);
      if(t.servingDrainTimer!==undefined)return;
      const size=Math.min(frameLimit,Math.max(1,(l.pc.sctp?.maxMessageSize||16384)-5),copy.length-offset);
      const ch=s.channel!,data=frame(gen,0,copy.subarray(offset,offset+size)),handle=l.senders.get(ch);
      const authorized=()=>{
       if(closed||l.closed||links.get(id)!==l||s.channel!==ch||s.transfer!==t||t.failed||t.gen!==gen||t.servingDrainTimer!==undefined)return false;
       if((!serving||servingAllowed(hash,id))&&permit())return true;
       // Explicit archive permits retain their separate revocation policy.
       if(serving&&!options.captureServe)drainServing(id,l,s,t,'withdrawn transfer did not finish');
       return false;
      };
      if(!authorized()){
       if(t.servingDrainTimer!==undefined)return;
       throw Error('object authorization revoked');
      }
      if(handle)await handle.send(data,authorized,priority,liveCopy);
      else ch.send(data);
      count('bytesSent',size);l.bytesSent+=size;offset+=size;
      if(liveCopy&&copy.length>=1024)t.duplicate?.progress();
     }
     if(piece!==undefined)progress!.emitted.add(piece);
    } finally { release?.(); }
   }).catch((error:Error)=>{
    // Only the arbiter's refused payload can be discarded during this drain.
    if(t.servingDrainTimer===undefined||!(error instanceof SenderWriteStale))failure(t,error);
   }).finally(()=>{t.queued-=copy.length;});
  });
  w.on('handshake',(h: string)=>{if(h!==hash){failure(t,Error('wrong handshake'));return;} t.handshake=true; if(serving)w.unchoke();});
  // Count distinct complete pieces. A cancelled or partial object cannot supply a relay measurement.
  const upload=serving&&(uploadListener||duplicate||demand)&&servingEntry?.descriptor.kind==='media'
    ?{start:performance.now(),pieces:new Set<number>(),listener:uploadListener}:undefined;
  if(progress){
   w.on('have',(index:number)=>{
    if(t.finished||t.failed||s.transfer!==t||!permit()||!servingAllowed(hash,id)||!progress.emitted.has(index))return;
    progress.explicit=true;t.demand?.piece();
   });
  }
  if(serving && servingEntry) w.on('request',(index: number,offset: number,length: number,cb: (err: Error|null,b?: Uint8Array)=>void)=>{let allowed=false;try{allowed=servingAllowed(hash,id)&&permit()}catch{}if(!allowed){cb(Error('object authorization revoked'));return;}const item=servingEntry;if(!item){cb(Error('object retired'));return;}const start=index*PIECE+offset; if(!Number.isSafeInteger(index)||!Number.isSafeInteger(offset)||!Number.isSafeInteger(length)||index<0||offset<0||length<=0||length>PIECE||offset+length>PIECE||start+length>item.bytes.length){cb(Error('invalid request'));return;}const payload=item.bytes.slice(start,start+length);
   if(upload&&t.liveStream&&offset===0&&length===Math.min(PIECE,item.bytes.length-start)){
    // Older viewers have no piece HAVEs. A distinct request past the largest supported window shows progress.
    if(progress){
     if(!progress.explicit&&!upload.pieces.has(index)&&upload.pieces.size>=MAX_PIECE_WINDOW&&
         progress.emitted.size>upload.pieces.size-MAX_PIECE_WINDOW)t.demand?.piece();
     progress.payload.set(payload,index);
    }
    upload.pieces.add(index);
    if(upload.pieces.size===Math.ceil(item.bytes.length/PIECE))t.completeUpload=()=>{
      if(upload.listener&&uploadListener===upload.listener)upload.listener(id,hash,Math.max(1,Math.ceil(performance.now()-upload.start)));
    };
   }
   cb(null,payload);});
  return t; };
 const startHandshake = (t: Transfer) => t.wire.handshake(t.hash,crypto.getRandomValues(new Uint8Array(20)));
 // Acknowledging FIN proves all earlier ordered data arrived, even if bufferedAmount
 // accounting has not yet updated. Retire serving slots synchronously on ACK so an
 // immediately following OPEN cannot race the asynchronous finish poll.
 const retire = (s: Slot, t: Transfer) => {if(t.finished)return;if(t.serving&&t.servingDrainTimer===undefined){count('objectsServed');report();
    if(t.liveStream&&!t.failed&&t.ownFin&&t.remoteFin&&t.closeAck){try{t.completeUpload?.();}catch{/* Optional observation. */}}
   t.duplicate?.release(!t.failed&&t.ownFin&&t.remoteFin&&t.closeAck&&!!t.completeUpload);
   }disposeTransfer(t);if(s.transfer===t)s.transfer=undefined;};
 const finish = async (l: Link, s: Slot, t: Transfer, signal?: AbortSignal) => {
  // Seal new wire output before draining already-accepted writes. Inbound
  // handshake replies can make the wire emit more data during cancellation.
  // All finish callers share one FIN write for this generation.
  t.finishWrite??=(async()=>{
   await t.pending;
   if(t.failed)throw t.failed;
   if(l.closed)throw l.closeCause ?? Error('peer closed');
   if(s.transfer!==t)throw Error('transfer replaced');
   const ch=s.channel!,handle=l.senders.get(ch),fin=frame(t.gen,1);
   // Let even a bulk FIN release its slot for a waiting live fragment.
   if(handle)await handle.send(fin,()=>!closed&&!l.closed&&s.channel===ch&&s.transfer===t&&!t.failed,'realtime');
   else ch.send(fin);
   t.ownFin=true;
  })();
  await t.finishWrite;
  await until(()=>t.finished||t.remoteFin&&t.closeAck,l,t,signal,TIMEOUT,'finish');
  retire(s,t);
 };
 // OPEN and slot frames use different channels: wait for the acknowledgement before
 // sending FIN, then retire the generation with the same ordered FIN exchange.
 // The deadline also bounds pending wire writes; timeout closes the link below.
 const cancelTransfer = async (l: Link, s: Slot, t: Transfer) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
   await Promise.race([
    (async()=>{await until(()=>t.ack,l,t);await finish(l,s,t);})(),
    new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new PeerFetchTimeout('cancel cleanup')),CANCEL_TIMEOUT);})
   ]);
  } catch(error) {
   // A genuine OPEN refusal never acquired the remote slot, so there is no
   // ordered FIN to drain. The next generation can use this same connection.
   if(error instanceof OpenRejected&&!l.closed&&!t.ack&&t.failed===error)retire(s,t);
   else throw error;
  } finally {if(timer)clearTimeout(timer);}
 };
 const setupChat = (id:string,l:Link,ch:RTCDataChannel) => {
  const current=()=>!closed&&!l.closed&&links.get(id)===l&&l.chat===ch&&!!options.chatAllowed?.(id);
  try {
   if(!options.chatAllowed?.(id)||l.chat||!ch.ordered||ch.maxRetransmits!==null||ch.maxPacketLifeTime!==null){ch.close();return;}
   l.chat=ch;
   if(options.sharedSender)l.senders.set(ch,options.sharedSender.register(ch,id,'essential'));
   const liveHello='{"type":"edge-stream/1"}';
   let helloWrites=0,receivedHello=false,lastHello=-Infinity;
   let helloTimer:ReturnType<typeof setTimeout>|undefined;
   const probeLive=()=>{
    if(!current()||ch.readyState!=='open'||!options.liveControl?.allowed(id))return;
    if(l.liveCap||(!receivedHello&&helloWrites>=5))return;
    // A reliable channel only delivers writes it accepted. A busy sender can
    // refuse both our opening hello and our reply before it drains.
    if(api.sendChat(id,liveHello)){
     helloWrites++;lastHello=Date.now();
     if(receivedHello){l.liveCap=true;reportDataReady(id,l);return}
    }
    if(helloTimer===undefined&&(receivedHello||helloWrites<5)){
     helloTimer=setTimeout(()=>{helloTimer=undefined;probeLive()},1000);
    }
   };
   ch.onopen=()=>{
    if(!current())return;
    if(repairReady(l))repair?.ready(id,l.token);
    // Negotiate the live path before the room can queue history and clip offers.
    probeLive();
    try{options.onChatState?.(id,true)}catch{}
   };
   ch.onclose=()=>{
    clearTimeout(helloTimer);
    // A connected transport without its signed-message channel cannot deliver
    // room updates. Retire only the current repair-capable link so the existing
    // bounded link-repair protocol can replace it. Legacy links keep their
    // previous behaviour, and old callbacks cannot close a replacement.
    const owned=current();let canRepair=false;
    if(owned&&repair&&!policyHistoryFull&&!policyBlockedPeers.has(id))try{canRepair=repair.canRepair(id,l.token)&&allowRepair?.(id)===true}catch{/* Fail closed without starting repair. */}
    if(owned&&l.liveReady){l.liveReady=false;try{options.liveControl?.onReady(id,false)}catch{}}l.liveCap=false;l.liveV2=false;l.liveAnnounced=false;
    if(owned)try{options.onChatState?.(id,false)}catch{}
    queue.close();if(l.chatQueue===queue)l.chatQueue=undefined;l.senders.get(ch)?.close();l.senders.delete(ch);if(l.chat===ch)l.chat=undefined;
    if(canRepair){
     // Both endpoints retire immediately, so either can accept the other’s
     // replacement. Only the initiator’s retry timer observes the cooldown.
     let delay:number|undefined;try{delay=ratePolicy.reserve(id,performance.now())}catch{}
     if(delay===undefined){if(policyBlockedPeers.size<policyLimit)policyBlockedPeers.add(id);else policyHistoryFull=true;stop(id,'chat closed',l,new PeerFetchUnavailable('chat repair allowance exhausted'))}
     else stop(id,'chat closed',l,new PeerFetchUnavailable('chat channel closed'),delay);
    }
   };
   ch.onerror=()=>{try{ch.close()}catch{}};
   const queue=createChatReceiveQueue({current:()=>current()&&ch.readyState==='open',deliver:raw=>{
    if(raw===liveHello&&options.liveControl?.allowed(id)){
     if(!receivedHello){receivedHello=true;probeLive()}
     // A locally accepted reply does not prove the other live handler heard it.
     // Answer a later probe while the compact handshake is still one-sided.
     // Share the opening budget and never reply to an immediate echo.
     else if(l.liveCap&&!l.liveV2&&helloWrites<5&&Date.now()-lastHello>=500&&api.sendChat(id,liveHello)){
      helloWrites++;lastHello=Date.now();
     }
     return;
    }
    options.onChatMessage?.(id,raw);
   },reject:cause=>{
    if(cause!=='rate'){if(policyBlockedPeers.size<policyLimit)policyBlockedPeers.add(id);else policyHistoryFull=true;}
    try{ch.close()}catch{}
   }});l.chatQueue=queue;
   ch.onmessage=e=>queue.receive(e.data);
  } catch {l.senders.get(ch)?.close();l.senders.delete(ch);if(l.chat===ch)l.chat=undefined;try{ch.close()}catch{}}
 };
 // Give the compact capability marker one round trip before asking an upgraded
 // neighbour for a legacy window. A legacy source can start immediately on its first head.
 const announceLiveReady=(id:string,l:Link)=>{
  if(l.liveAnnounced||!l.liveReady||closed||l.closed||links.get(id)!==l||!options.liveControl?.allowed(id))return;
  l.liveAnnounced=true;
  try{options.liveControl.onReady(id,true)}catch{}
 };
 const reportDataReady = (id:string,l:Link) => { if(closed||l.closed||links.get(id)!==l)return; const ready=dataChannelsOpen(l); if(ready&&l.liveCap&&!l.liveReady&&options.liveControl?.allowed(id)){l.liveReady=true;try{sendControl(l,{op:'LIVE_HEAD',head:{capability:'edge-stream/2'}})}catch{}if(l.liveV2)announceLiveReady(id,l);else setTimeout(()=>announceLiveReady(id,l),500)} if(ready && repairReady(l))repair?.ready(id,l.token); try{options.onDataReady?.(id,!!ready,l.token)}catch{} };
 const setupChannel = (id: string,l: Link,ch: RTCDataChannel) => { if(ch.label===namespace+'room-chat-1'){setupChat(id,l,ch);return;} if(closed||l.closed){ch.close();return;} if(!ch.label.startsWith(namespace)){ch.close();stop(id,'invalid channel namespace',l);return;} const label=ch.label.slice(namespace.length); if(label==='control'){if(l.control){stop(id,'duplicate control',l);return;} l.control=ch;try{if(options.sharedSender)l.senders.set(ch,options.sharedSender.register(ch,id,'essential'))}catch{ch.close();stop(id,'sender registration failed',l);return} ch.onmessage=e=>{if(!options.loadObject&&!options.authorizeObject&&!options.captureServe){void controlMessage(id,l,e.data);return}
   // Capture the local capability on arrival, before an earlier disk job can
   // delay this message and a replacement grant can take its place.
   let captured:ReturnType<NonNullable<typeof options.captureServe>>|undefined;
   if(options.captureServe && typeof e.data==='string' && e.data.length<=Math.ceil(maxObject/PIECE)*30+1024){
    try{const m=JSON.parse(e.data);if((m.op==='META_REQ'||m.op==='OPEN')&&validHash(m.hash,40))captured=options.captureServe(m.hash,id,m.op==='OPEN'?'open':'metadata')}catch{captured=null}
   }
   if(++l.controlQueued>16){stop(id,'control queue exceeded',l);return}l.controlChain=l.controlChain.then(()=>controlMessage(id,l,e.data,captured)).finally(()=>{l.controlQueued--})}; ch.onopen=()=>{if(closed||l.closed||links.get(id)!==l)return;options.onState(id,'connected');reportDataReady(id,l);report();}; ch.onclose=()=>stop(id,'control closed',l,new PeerFetchUnavailable('control closed')); ch.onerror=()=>stop(id,'control error',l,new PeerFetchUnavailable('control error')); }
  else { const match=/^slot-([01])$/.exec(label); if(!match){ch.close();stop(id,'invalid channel',l);return;} const index=Number(match[1]),s=l.slots[index]; if(s.channel){ch.close();stop(id,'duplicate slot',l);return;} s.channel=ch;try{if(options.sharedSender)l.senders.set(ch,options.sharedSender.register(ch,id,options.dataSendClass ?? (track==='audio'?'essential':'optional')))}catch{ch.close();stop(id,'sender registration failed',l);return}ch.binaryType='arraybuffer';ch.onopen=()=>reportDataReady(id,l);ch.onclose=()=>stop(id,'slot closed',l,new PeerFetchUnavailable('slot closed'));ch.onerror=()=>stop(id,'slot error',l,new PeerFetchUnavailable('slot error'));ch.onmessage=e=>{if(closed||l.closed||links.get(id)!==l)return;try {if(!(e.data instanceof ArrayBuffer)||e.data.byteLength<5||e.data.byteLength>16384)throw Error('bad frame');const a=new Uint8Array(e.data),g=new DataView(a.buffer).getUint32(0),t=s.transfer;if(g<s.gen){count('staleFrames');return;}if(g!==s.gen||!t||t.gen!==g)throw Error('unexpected generation');if(a[4]===0&&a.length>5&&!t.remoteFin){count('bytesReceived',a.length-5);l.bytesReceived+=a.length-5;t.receivedAt=Date.now();
    // Only a substantial data frame after the piece request. Exclude OPEN, handshake,
    // HAVE and short control messages. An unverified frame can buy time only.
    if(t.pendingPiece&&a.length>=1024)t.pendingPiece.lastFrame=performance.now();
    t.wire.write(a.subarray(5));}else if(a[4]===1&&a.length===5&&!t.remoteFin){t.remoteFin=true;sendControl(l,{op:'CLOSE_ACK',slot:index,g}); if(t.serving)void finish(l,s,t).catch(err=>stop(id,err.message,l,err instanceof Error?err:Error(String(err))));}else throw Error('bad frame');}catch(err){const cause=err instanceof Error?err:Error(String(err));stop(id,cause.message,l,cause);}}; }
 };
 const within=async<T>(work:Promise<T>,ms=5000):Promise<T>=>{let timer:ReturnType<typeof setTimeout>|undefined;try{return await Promise.race([work,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Object storage timed out')),ms)})])}finally{if(timer)clearTimeout(timer)}};
 function loadVerified(hash:string,id:string,permit:()=>boolean=()=>true):Promise<void>{
  const loadKey=JSON.stringify([hash,id]);const existing=pendingLoads.get(loadKey);if(existing)return existing;if(pendingLoads.size>=16)return Promise.reject(Error('Object storage queue full'));
  const task=loadTail.catch(()=>{}).then(async()=>{
   const current=()=>!closed&&servingAllowed(hash,id)&&permit();
   if(!current()||!options.loadObject)return;
   const loaded=await options.loadObject(hash,id);if(!loaded)return;
   try {
    if(!current())return;
    const d=loaded.descriptor;validateDescriptor(d);if(d.infoHash!==hash||loaded.bytes.length!==d.lengthBytes)return;
    const {info,hashes}=await getInfo(loaded.bytes);if(!current())return;
    const infoHash=hex(await digest('SHA-1',info));if(!current()||infoHash!==hash)return;
    const sha=hex(await digest('SHA-256',loaded.bytes));if(!current()||sha!==d.sha256)return;
    store({bytes:loaded.bytes,info,hashes,descriptor:Object.freeze({...d}),touched:Date.now()});
   } finally { try{loaded.release?.()}catch{} }
  });
  pendingLoads.set(loadKey,task);loadTail=task.catch(()=>{});void task.finally(()=>{if(pendingLoads.get(loadKey)===task)pendingLoads.delete(loadKey)}).catch(()=>{});return task;
 }
 async function getForServe(hash:string,id:string,l:Link,permit:()=>boolean=()=>true){
  const current=()=>!closed&&!l.closed&&links.get(id)===l&&servingAllowed(hash,id)&&permit();
  if(!current())return undefined;
  try{if(options.authorizeObject&&!await within(options.authorizeObject(hash,id)))return undefined}catch{return undefined}
  if(!current())return undefined;
  let entry=get(hash);
  if(!entry&&options.loadObject){try{await within(loadVerified(hash,id,permit))}catch{return undefined}if(!current())return undefined;entry=get(hash)}
  if(!current())return undefined;try{if(options.authorizeObject&&!await within(options.authorizeObject(hash,id)))return undefined}catch{return undefined}if(!current())return undefined;
  return entry;
 }
 function observeLiveControl(l:Link,bytes:number){
  if(!options.keepLiveRelayRequest)return;
  const at=Date.now();
  const previous=l.liveControlWindow;
  if(!previous||at<previous.since||at-previous.since>=LIVE_CONTROL_WINDOW_MS)l.liveControlWindow={since:at,bytes};
  else previous.bytes+=bytes;
  if(l.liveControlWindow!.bytes>=LIVE_CONTROL_RESUMED_BYTES)l.liveControlResumedAt=at;
 }
 async function controlMessage(id: string,l: Link,raw: unknown,captured?:ReturnType<NonNullable<typeof options.captureServe>>) { if(closed||l.closed||links.get(id)!==l)return; try { if(typeof raw!=='string'||raw.length>Math.max(LIVE_CONTROL_LIMIT,Math.ceil(maxObject/PIECE)*30+1024))throw Error('invalid control'); const m=JSON.parse(raw); if(!m||typeof m!=='object'||typeof m.op!=='string')throw Error('invalid control');
   if(m.op==='HAVE'||m.op==='DROPPED'||m.op==='LIVE_HEAD'||m.op==='LIVE_WITHDRAW'||m.op==='LIVE_URGENT'){
    if(track!=='muxed'||!options.liveControl?.allowed(id))return;
    if(m.op==='LIVE_HEAD'){if(m.head?.capability==='edge-stream/2'&&Object.keys(m.head).length===1&&Object.keys(m).length===2){if(!l.liveV2){l.liveV2=true;l.liveAnnounced=false;announceLiveReady(id,l)}return}if(raw.length>LIVE_CONTROL_LIMIT||Object.keys(m).length!==2||!m.head||typeof m.head!=='object'||Array.isArray(m.head))return;if(!m.head.capability){observeLiveControl(l,raw.length);announceLiveReady(id,l);}try{options.liveControl.onMessage(id,{op:'LIVE_HEAD',head:m.head})}catch{}return;}
    if(m.op==='LIVE_WITHDRAW'||m.op==='LIVE_URGENT'){if(!l.liveV2||Object.keys(m).length!==4||typeof m.epochId!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(m.epochId)||!Number.isSafeInteger(m.sequence)||m.sequence<0||!validHash(m.infoHash,40))return;try{options.liveControl.onMessage(id,{op:m.op,epochId:m.epochId,sequence:m.sequence,infoHash:m.infoHash})}catch{}return;}
    if(m.op==='HAVE'){
     if(Object.keys(m).length!==5||m.track!=='muxed'||!Number.isSafeInteger(m.from)||m.from<0||m.to!==m.from||!validHash(m.infoHash,40))return;
     try{options.liveControl.onMessage(id,{op:'HAVE',track:'muxed',from:m.from,to:m.to,infoHash:m.infoHash})}catch{}return;
    }
    const have=readHaveMessage(m);if(!have||have.op!=='DROPPED'||have.track!=='muxed')return;
    try{options.liveControl.onMessage(id,{...have,track:'muxed'})}catch{}return;
   }
   if(raw.length>Math.ceil(maxObject/PIECE)*30+1024)throw Error('invalid control');
   if(m.op==='META_REQ'){if(!validHash(m.hash,40)||typeof m.req!=='string'||m.req.length>80)throw Error('invalid metadata request');const grant=captured;const permit=()=>!options.captureServe||!!grant&&grant.current();const e=options.loadObject||options.authorizeObject||options.captureServe?await getForServe(m.hash,id,l,permit):(servingAllowed(m.hash,id)?get(m.hash):undefined);if(closed||l.closed||links.get(id)!==l)return;if(options.captureServe&&(!permit()||e&&!grant!.accepts(e.descriptor)))return;sendControl(l,{op:'META',req:m.req,hash:m.hash,info:e?b64(e.info):null},permit);}
   else if(m.op==='META'){if(typeof m.req!=='string'||!validHash(m.hash,40)||!(m.info===null||typeof m.info==='string'))throw Error('invalid metadata response');const pending=l.metas.get(m.req);if(pending){l.metas.delete(m.req);if(m.info===null)pending.reject(new PeerFetchUnavailable('object unavailable'));else pending.resolve(unb64(m.info));}}
   else if(m.op==='OPEN'){
    if(!Number.isInteger(m.slot)||m.slot<0||m.slot>1||!Number.isInteger(m.g)||m.g<1||!validHash(m.hash,40))throw Error('invalid open');
    const slot=l.slots[m.slot],expectedRemoteSlot=options.selfId<id?1:0;
    const ownsLink=()=>!closed&&!l.closed&&links.get(id)===l;
    const ownsOpen=()=>!slot.transfer&&m.g===slot.gen+1&&slot.channel?.readyState==='open';
    if(m.slot!==expectedRemoteSlot||!ownsOpen())throw Error('slot unavailable');
    const grant=captured;
    const grantCurrent=()=>!options.captureServe||!!grant&&grant.current();
    const entry=options.loadObject||options.authorizeObject||options.captureServe
      ?await getForServe(m.hash,id,l,grantCurrent):(servingAllowed(m.hash,id)?get(m.hash):undefined);
    if(!ownsLink())return;
    if(options.captureServe&&(!grantCurrent()||entry&&!grant!.accepts(entry.descriptor)))return;
    if(!ownsOpen())throw Error('slot unavailable');
    const refuse=()=>{
     slot.gen=m.g;
     sendControl(l,{op:'OPEN_FAIL',slot:m.slot,g:m.g});
    };
    if(!entry){refuse();return;}

    let releaseServing:(()=>void)|undefined,duplicate:Transfer['duplicate'],demand:LiveUploadDemand|undefined,liveStream=false;
    const control=options.liveControl;
    const liveCurrent=()=>!!control?.allowed(id)&&control.isStreamHash?.(m.hash)===true;
    if(serveGate&&control?.isStreamHash?.(m.hash)){
     const canServe=()=>ownsLink()&&liveCurrent()&&servingAllowed(m.hash,id)&&grantCurrent();
     const preferred=control?.preferredReceiver?.(id)===true,media=entry.descriptor.kind==='media';
     if(media)demand=demandListener?.(id,m.hash);
     const acquired=await serveGate.acquire(id,()=>ownsOpen()&&canServe(),preferred,
       ()=>control?.urgent?.(m.hash,id)===true,
       ()=>media&&duplicateYield?.defer(m.hash,id)?'forwarding':control?.defer?.(m.hash,id)===true,
       media&&preferred&&duplicateYield?()=>{duplicate=duplicateYield.admit(m.hash,id,()=>canServe()&&control?.preferredReceiver?.(id)===true);}:undefined,
       media?entry.descriptor.sequence:undefined);
     const stillOwnsOpen=ownsLink()&&ownsOpen();
     // A waiting OPEN cannot keep an evicted, expired or revoked object servable.
     if(!acquired||!stillOwnsOpen||!canServe()||get(m.hash)!==entry){
      demand?.end(!ownsLink()&&!closed);
      duplicate?.release(false);acquired?.();
      if(stillOwnsOpen)refuse();
      return;
     }
     releaseServing=()=>{duplicate?.release(false);acquired();};
     liveStream=true;
    }
    if(grant?.acquire){
     const acquired=grant.acquire();
     if(!acquired){demand?.end(false);releaseServing?.();refuse();return;}
     const streamRelease=releaseServing;
     releaseServing=()=>{streamRelease?.();acquired();};
    }
    const permit=()=>grantCurrent()&&(!liveStream||liveCurrent());
    slot.gen=m.g;
    let t:Transfer;
    try{t=attach(id,l,m.slot,m.g,m.hash,true,entry,permit,releaseServing,duplicate,demand);}
    catch(error){demand?.end(false);releaseServing?.();throw error;}
    t.liveStream=liveStream;sendControl(l,{op:'OPEN_ACK',slot:m.slot,g:m.g,hash:m.hash},permit);startHandshake(t);
   }
   else if(m.op==='OPEN_ACK'||m.op==='OPEN_FAIL'||m.op==='CLOSE_ACK'){if(!Number.isInteger(m.slot)||m.slot<0||m.slot>1||!Number.isInteger(m.g))throw Error('invalid ack');const s=l.slots[m.slot],t=s.transfer;if(m.g<s.gen){count('staleFrames');return;}if(!t&&m.op==='CLOSE_ACK'&&s.retiredAck===m.g){s.retiredAck=undefined;return;}if(!t||t.gen!==m.g)throw Error('unexpected ack');if(m.op==='OPEN_ACK'){if(m.hash!==t.hash||t.serving||t.ack)throw Error('invalid open ack');t.ack=true;}else if(m.op==='OPEN_FAIL')failure(t,new OpenRejected());else {if(t.closeAck||!t.ownFin)throw Error('unexpected close ack');t.closeAck=true;if(t.serving&&t.remoteFin)retire(s,t);}}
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
  l.iceSuperseded=true;l.iceUfrag=undefined;l.pathEpoch++;supplierSelection.reset(l);delivery.resetPath();return true;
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
 const create = (id: string, initiator: boolean) => {if(closed)throw Error('engine closed');if(!id||id===options.selfId||id.length>256)throw Error('invalid peer');let l=links.get(id);if(l)return l; const pc=new RTCPeerConnection({iceServers:currentIceServers(options.iceServers)});registerIcePeer(options.iceServers,pc);l={token:{},bytesSent:0,bytesReceived:0,pathEpoch:0,pc,senders:new Map(),slots:[{gen:0,active:false,queue:[]},{gen:0,active:false,queue:[]}],candidates:[],makingOffer:false,signalGeneration:0,oldIceUfrags:new Set(),iceSuperseded:false,closed:false,metas:new Map(),signalChain:Promise.resolve(),controlChain:Promise.resolve(),controlQueued:0};links.set(id,l);repair?.created(id,l.token);try{options.onLinkCreated?.(id,l.token)}catch{}delivery.resetPath();count('pcCreated');count('activePC'); const link=l;pc.onicecandidate=e=>{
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
   const data=repair ? repair.outbound(id,{candidate},link.token) : {candidate};
   if(data)options.sendSignal(id,data,current);
  }catch{failIceOwnership(id,link);}
 };pc.ondatachannel=e=>setupChannel(id,link,e.channel);pc.onconnectionstatechange=()=>{if(closed||link.closed)return;options.onState(id,pc.connectionState);if(pc.connectionState==='disconnected'){link.pathEpoch++;supplierSelection.reset(link);delivery.resetPath();}if(['failed','closed'].includes(pc.connectionState))stop(id,pc.connectionState,link,new PeerFetchUnavailable('peer connection unavailable'));if(pc.connectionState==='connected'&&options.verifiedPathProvenance){try{const ice=pc.sctp?.transport?.iceTransport;if(ice&&ice!==link.pathMonitor&&typeof ice.getSelectedCandidatePair==='function'&&'onselectedcandidatepairchange' in ice&&selectedPairKey(ice)){ice.addEventListener('selectedcandidatepairchange',()=>{if(!link.closed&&links.get(id)===link&&link.pathMonitor===ice){link.pathEpoch++;supplierSelection.reset(link)}});link.pathEpoch++;link.pathMonitor=ice}}catch{link.pathMonitor=undefined}}if(pc.connectionState==='connected')void pc.getStats().then(stats=>{if(closed||link.closed)return;stats.forEach(x=>{if(x.type==='transport'&&x.selectedCandidatePairId){const pair=stats.get(x.selectedCandidatePairId),local=pair&&stats.get(pair.localCandidateId),remote=pair&&stats.get(pair.remoteCandidateId);counters.route=[local?.candidateType,remote?.candidateType].filter(Boolean).join('/')||'unknown';report();}})}).catch(()=>{});};if(initiator){for(const name of ['control','slot-0','slot-1']){setupChannel(id,link,pc.createDataChannel(namespace+name,{ordered:true}));count('channels');}if(options.chatAllowed?.(id))try{setupChat(id,link,pc.createDataChannel(namespace+'room-chat-1',{ordered:true}));}catch{}}return l; };
 // Gather candidates into replacement SDP so ICE from an old connection
 // cannot arrive on its own and reopen a retired link. Initial calls use trickle ICE.
 async function sendDescription(id:string,link:Link,current:()=>boolean){
  if(repair?.isRepair(id,link.token)){
   const deadline=performance.now()+4000;
   while(current() && link.pc.iceGatheringState!=='complete' && performance.now()<deadline)await wait(25);
  }
  if(!current() || !link.pc.localDescription)return;
  const description=link.pc.localDescription.toJSON();
  const signal=repair ? repair.outbound(id,{description},link.token) : {description};
  if(signal)options.sendSignal(id,signal,current);
 }
 const api: ObjectPeerEngine<T> = {
  leadingLiveRelay(hash){return duplicateYield?.leading(hash);},
  partialLivePieceAge(peer,hash,signal){
   const link=links.get(peer);
   if(closed||signal.aborted||!link||link.closed)return;
   for(const slot of link.slots){
    const t=slot.transfer;
    if(!t||t.gen!==slot.gen||t.hash!==hash||t.failed||t.finished||t.remoteFin||t.serving)continue;
    const pending=t.pendingPiece;
    if(pending?.signal===signal&&pending.lastFrame!==undefined)return performance.now()-pending.lastFrame;
   }
  },
  observeLiveUploads(listener){uploadListener=listener;return ()=>{if(uploadListener===listener)uploadListener=undefined;};},
  observeLiveUploadDemand(listener){demandListener=listener;return ()=>{if(demandListener===listener)demandListener=undefined;};},
  async connect(id,initiator){
   const preparation=prepareIceServers(options.iceServers);
   if(preparation){const token=preparingPeers.get(id)??{};preparingPeers.set(id,token);await preparation;if(closed||preparingPeers.get(id)!==token)return;queueMicrotask(()=>{if(preparingPeers.get(id)===token)preparingPeers.delete(id)});}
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
    count('offers');await sendDescription(id,l,current);report();
   }catch(e){if(current())stop(id,'offer failed',l);throw e;}
   finally{l.makingOffer=false;}
  },
  async handleSignal(id,data){
   const preparation=prepareIceServers(options.iceServers);
   if(preparation){const token=preparingPeers.get(id)??{};preparingPeers.set(id,token);await preparation;if(closed||preparingPeers.get(id)!==token)return;queueMicrotask(()=>{if(preparingPeers.get(id)===token)preparingPeers.delete(id)});}
   if(repair){data=repair.inbound(id,data);if(!data)return;}
   const l=create(id,false);
   let owned=signalOwner(id,l);
   l.signalChain=l.signalChain.then(async()=>{
    owned=signalOwner(id,l);
    ensureOpen();if(l.closed)throw l.closeCause ?? Error('peer closed');
    if(!data||typeof data!=='object')throw Error('invalid signal');
    const msg=data as {description?: RTCSessionDescriptionInit;candidate?: RTCIceCandidateInit};
    if(msg.description){
     currentIceServers(options.iceServers);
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
      await sendDescription(id,l,current);
     }
    }else if(msg.candidate){
     if(typeof msg.candidate.candidate!=='string'||msg.candidate.candidate.length>4096)throw Error('invalid candidate');
     if(l.pc.remoteDescription)await l.pc.addIceCandidate(msg.candidate);
     else {if(l.candidates.length>=128)throw Error('too many candidates');l.candidates.push(msg.candidate);}
    }else throw Error('invalid signal');
   }).catch(e=>{if(owned())stop(id,'signalling failed',l);throw e;});
   return l.signalChain;
  },
  liveCompact(id){return !!links.get(id)?.liveV2;},
  livePeers(){return [...links].filter(([id,l])=>l.liveReady&&!l.closed&&options.liveControl?.allowed(id)).map(([id])=>id);},
  announceLiveHave(id,d){
   if(track!=='muxed'||closed||!options.liveControl?.allowed(id))return false;
   const l=links.get(id),entry=get(d.infoHash);
   if(!l?.liveReady||!entry||!servingAllowed(d.infoHash,id)||entry.descriptor.sequence!==d.sequence||entry.descriptor.sha256!==d.sha256||entry.descriptor.lengthBytes!==d.lengthBytes)return false;
   const current=()=>!closed&&links.get(id)===l&&!!l.liveCap&&!!options.liveControl?.allowed(id)&&servingAllowed(d.infoHash,id)&&!!cache.get(d.infoHash);
   try{sendControl(l,{op:'HAVE',track:'muxed',from:d.sequence,to:d.sequence,infoHash:d.infoHash},current);return true}catch{return false}
  },
  sendLiveDropped(id,below){
   if(track!=='muxed'||closed||!Number.isSafeInteger(below)||below<0||!options.liveControl?.allowed(id))return false;
   const l=links.get(id);if(!l?.liveReady)return false;
   try{sendControl(l,{op:'DROPPED',track:'muxed',below},()=>!closed&&links.get(id)===l&&!!l.liveCap&&!!options.liveControl?.allowed(id));return true}catch{return false}
  },
  sendLiveWithdraw(id,epochId,d){
   if(track!=='muxed'||closed||!options.liveControl?.allowed(id)||!/^[A-Za-z0-9_-]{43}$/.test(epochId)||!Number.isSafeInteger(d.sequence)||d.sequence<0||!validHash(d.infoHash,40))return false;
   const l=links.get(id);if(!l?.liveReady||!l.liveV2)return false;
   try{sendControl(l,{op:'LIVE_WITHDRAW',epochId,sequence:d.sequence,infoHash:d.infoHash},()=>!closed&&links.get(id)===l&&!!l.liveV2&&!!options.liveControl?.allowed(id));return true}catch{return false}
  },
  sendLiveUrgent(id,epochId,d){
   if(track!=='muxed'||closed||!options.liveControl?.allowed(id)||!/^[A-Za-z0-9_-]{43}$/.test(epochId)||!Number.isSafeInteger(d.sequence)||d.sequence<0||!validHash(d.infoHash,40))return false;
   const l=links.get(id);if(!l?.liveReady||!l.liveV2)return false;
   try{sendControl(l,{op:'LIVE_URGENT',epochId,sequence:d.sequence,infoHash:d.infoHash},()=>!closed&&links.get(id)===l&&!!l.liveV2&&!!options.liveControl?.allowed(id));return true}catch{return false}
  },
  sendLiveHead(id,head){
   if(track!=='muxed'||closed||!options.liveControl?.allowed(id))return false;
   const l=links.get(id);if(!l?.liveReady)return false;
   try{
    const message={op:'LIVE_HEAD',head};
    if(new TextEncoder().encode(JSON.stringify(message)).length>Math.min(LIVE_CONTROL_LIMIT,l.pc.sctp?.maxMessageSize||16384))return false;
    const purpose=Array.isArray((head as Partial<LiveHead>|null)?.objects)?'live-head':undefined;
    sendControl(l,message,()=>!closed&&links.get(id)===l&&!!l.liveCap&&!!options.liveControl?.allowed(id),purpose);
    return true;
   }catch{return false}
  },
  async put(input,expected){
    trace('put-start',{seq:input.sequence,bytes:input.bytes.length});ensureOpen();
    const bytes=new Uint8Array(input.bytes);
    if(!bytes.length||bytes.length>maxObject)throw Error('object too large or empty');
    const {info,hashes}=await getInfo(bytes);ensureOpen();
    const descriptor: WireDescriptor<T>={kind:input.kind,track:input.track,sequence:input.sequence,mediaStartMs:input.mediaStartMs,
      durationMs:input.durationMs,mime:input.mime,codecConfigId:input.codecConfigId,lengthBytes:bytes.length,
      infoHash:hex(await digest('SHA-1',info)),sha256:hex(await digest('SHA-256',bytes))};
    ensureOpen();validateDescriptor(descriptor);
    if(expected){
      if(!expected.current())throw engineAbort();
      if(descriptor.infoHash!==expected.infoHash||descriptor.sha256!==expected.sha256)throw Error('Web source fragment does not match its signed descriptor');
    }
    store({bytes,info,hashes,descriptor:Object.freeze({...descriptor}),touched:Date.now()});
    ensureOpen();trace('put-end',{seq:input.sequence,bytes:bytes.length});return Object.freeze(descriptor);
  },
  bulkClock:receiveBandwidth?.clock,
  setLiveObjectCapacity:capacity=>receiveBandwidth?.setCapacity(capacity),
  async fetch(d,suppliers,signal,onProgress,resume,onVerifiedRemote,keptPage){trace('fetch-start',{seq:d.sequence,bytes:d.lengthBytes});const reconnecting=()=>reconnectClosing&&!!signal?.aborted&&isClipReconnect(signal);const ensureFetchOpen=()=>{if(closed&&reconnecting())throw engineAbort();ensureOpen()};const checkResume=()=>{if(resume&&!signal?.aborted&&!resume.alive())throw Error('clip resume invalidated')};ensureFetchOpen();checkResume();validateDescriptor(d);if(signal?.aborted)throw engineAbort();const observation=delivery.start(d.lengthBytes);
   const live=!!receiveBandwidth&&options.isLiveReceiveHash?.(d.infoHash)===true;
   // The caller has already confirmed the expected signed room head. A
   // one-piece index can use an idle receive path without borrowing a live
   // job's slot on that peer or raising its own sender priority.
   const smallManifest=keptPage?.expectedManifest===true&&track==='muxed'&&suppliers.length===1&&d.kind==='init'&&d.sequence===0&&
    d.mime==='application/octet-stream'&&d.codecConfigId==='kept/1'&&d.lengthBytes<=4096;
   const waitingForOtherLive=()=>!smallManifest&&receiveBandwidth?.needed();
   let checkpoint:BulkCheckpoint|undefined;
   const shouldYieldBulk=(slot:Slot,onePieceTurn:boolean)=>!live&&(waitingForOtherLive()||
    slot.queue.some(job=>job.live&&(!onePieceTurn||job.urgent?.())));
   const yieldBulk=(slot:Slot,preserve?:PreservePieces,onePieceTurn=false)=>{
    if(!receiveBandwidth||!shouldYieldBulk(slot,onePieceTurn))return;
    if(preserve&&!resume){checkpoint??=receiveBandwidth.checkpoint();preserve(checkpoint.put);}
    throw bulkYield;
   };
   let releaseLive:(()=>void)|undefined,pausedOnce=false,needsRenewal=false;
   const parked=()=>{
    if(!pausedOnce)observation.cancel();
    pausedOnce=true;needsRenewal=true;
   };
   let fatalFetchError:unknown,independentFailure=false;const poison=()=>{independentFailure=true;try{resume?.invalidate?.()}catch{}};try{if(signal?.aborted)throw engineAbort();const own=resume?undefined:get(d.infoHash);if(own){try{await verify(own.bytes,d,own.hashes);ensureFetchOpen();checkResume();if(signal?.aborted)throw engineAbort();trace('fetch-end',{seq:d.sequence,bytes:own.bytes.length});observation.complete();return own.bytes.slice();}catch(e){if(!isEngineAbort(e))independentFailure=true;ensureFetchOpen();checkResume();if(signal?.aborted)throw engineAbort();fatalFetchError=e;count('integrityRejected');}}
   // Prefer links already ready at selection time; later readiness is not raced.
   const ordered=[...new Set(suppliers)],ready:string[]=[],waiting:string[]=[];
   const reportedPieces = new Set<number>(); let verifiedBytes=0,remoteVerifiedBytes=0;
   for(const id of ordered){const l=links.get(id),slot=l?.slots[options.selfId<id?0:1];(l&&!l.closed&&l.control?.readyState==='open'&&slot?.channel?.readyState==='open'?ready:waiting).push(id);}
   if(live&&ready.length)releaseLive=receiveBandwidth?.beginLive();
   const ranked=rankSuppliers?supplierSelection.order(ready.map(id=>{const link=links.get(id)!;const slot=link.slots[options.selfId<id?0:1];return {link,queued:slot.queue.length+(slot.active?1:0)}}),d.lengthBytes).map(link=>ready.find(id=>links.get(id)===link)!):ready;
   let remoteAttempts=0;let last: Error=new PeerFetchUnavailable('no supplier available');for(const id of [...ranked,...waiting]){ensureFetchOpen();checkResume();if(signal?.aborted)throw engineAbort();const l=links.get(id);if(!l||l.closed)continue;const pathEpoch=l.pathEpoch,pathPair=selectedPairKey(l.pathMonitor);remoteAttempts++;const slotIndex=options.selfId<id?0:1,s=l.slots[slotIndex],measurement=supplierSelection.begin(l);let measureStart=0,firstPiece=NaN,measuredBytes=0;
   let validatedMeta:{info:Uint8Array;hashes:Uint8Array}|undefined;
   const task=async(onePieceTurn:boolean)=>{
    const turnAvailable=()=>onePieceTurn&&receiveBandwidth?.canShareBusyLink()===true;
    const yieldToPicture=()=>yieldBulk(s,undefined,turnAvailable());
    yieldToPicture();const receivePermit=options.captureReceive?.(d.infoHash,id);const permitted=()=>!options.captureReceive||!!receivePermit&&receivePermit();const checkReceive=()=>{if(!permitted())throw Error('object authorization revoked')};checkReceive();await until(()=>l.control?.readyState==='open'&&s.channel?.readyState==='open',l,undefined,signal,TIMEOUT,'channels');checkReceive();checkResume();
    const keepRelayUntil=Date.now()+TIMEOUT+LIVE_RELAY_GRACE_MS;
    const keepLiveRelayRequest=options.keepLiveRelayRequest;
    let graceStarted:number|undefined,controlReturned:number|undefined;
    const keepLiveRelay=live&&d.kind==='media'&&keepLiveRelayRequest
     ?()=>{
       const at=Date.now();
       if(at>=keepRelayUntil||!permitted()||!keepLiveRelayRequest(d.infoHash,id))return false;
       graceStarted??=at-LIVE_CONTROL_WINDOW_MS;
       if(controlReturned===undefined&&(l.liveControlResumedAt??-Infinity)>=graceStarted)controlReturned=l.liveControlResumedAt;
       if(controlReturned===undefined)return true;
       // Returning heads show that the connection is receiving again. Keep
       // waiting only while this exact wire is also starting to respond.
       const wireProgress=s.transfer?.hash===d.infoHash?s.transfer.receivedAt??-Infinity:-Infinity;
       return at-Math.max(controlReturned,wireProgress)<LIVE_RELAY_RESPONSE_MS;
     }
     :undefined;
    if(live&&!releaseLive)releaseLive=receiveBandwidth?.beginLive();
    yieldToPicture();
    measureStart=performance.now();
    const readMeta=async()=>{
     const req=crypto.randomUUID();let info:Uint8Array|undefined,metaError:Error|undefined;
     l.metas.set(req,{resolve:v=>{info=v},reject:e=>{metaError=e}});
     try{
      sendControl(l,{op:'META_REQ',hash:d.infoHash,req},permitted);if(rankSuppliers)measurement.attempt();observation.remote();
      ensureFetchOpen();checkResume();if(signal?.aborted)throw engineAbort();
      await until(()=>{
       if(info||metaError)return true;
       // There is no OPEN generation to retire while waiting for metadata.
       // Release a borrowed busy slot promptly when picture needs it again.
       if(onePieceTurn)yieldToPicture();
       return false;
      },l,undefined,signal,TIMEOUT,'metadata',keepLiveRelay);
      checkReceive();checkResume();if(metaError)throw metaError;
     }finally{l.metas.delete(req);}
     return {info:info!,hashes:await parseInfo(info!,d)};
    };
    const meta=validatedMeta??await readMeta();
    checkReceive();ensureFetchOpen();checkResume();if(signal?.aborted)throw engineAbort();
    // The descriptor and supplier stay fixed for this attempt. Keeping small,
    // digest-checked metadata avoids another round trip when live takes over.
    // Each subsequent OPEN and piece still needs the current grant.
    if(!live&&receiveBandwidth&&meta.info.length<=4096)validatedMeta=meta;
    const {info,hashes}=meta;
    yieldToPicture();
    const initial = new Map<number, Uint8Array>();
    const beforeSeeds = verifiedBytes;
    if (resume||checkpoint?.length) {
     const checkCandidate = () => {
      if (signal?.aborted || (resume&&!resume.alive())) throw engineAbort();
      ensureFetchOpen();
      if (l.closed) throw l.closeCause ?? new PeerFetchUnavailable('peer closed');
      checkReceive();
      yieldToPicture();
     };
     for (let index = 0; index < Math.ceil(d.lengthBytes / PIECE); index++) {
      checkCandidate();
      const piece = resume?.get(index)??checkpoint?.get(index);
      if (!piece || piece.length !== Math.min(PIECE, d.lengthBytes - index * PIECE)) continue;
      let hash: Uint8Array;
      try { hash = await hashPiece(piece, l, undefined, signal, checkCandidate); }
      finally { checkCandidate(); }
      // Disk is a candidate source. Missing or damaged pieces follow the normal
      // peer request path, where verified bytes replace that individual piece.
      if (hex(hash) !== hex(hashes.subarray(index * 20, (index + 1) * 20))) continue;
      initial.set(index, piece);
      if (!reportedPieces.has(index)) {
       reportedPieces.add(index);
       verifiedBytes += piece.length;
      }
     }
    }
    if (verifiedBytes > beforeSeeds) {
     try { onProgress?.({verifiedBytes, totalBytes: d.lengthBytes, remoteVerifiedBytes}); } catch {}
    }
    yieldToPicture();
    let requestedFirstPiece=false;
    if(s.gen>=0xfffffffe)throw Error('generation exhausted');
    const gen=++s.gen,t=attach(id,l,slotIndex,gen,d.infoHash,false,undefined,permitted);
    try{
    sendControl(l,{op:'OPEN',slot:slotIndex,g:gen,hash:d.infoHash},permitted);
    await until(()=>t.ack,l,t,signal,TIMEOUT,'open-ack',keepLiveRelay);checkReceive();checkResume();
    startHandshake(t);
    await until(()=>t.handshake,l,t,signal,TIMEOUT,'handshake',keepLiveRelay);checkResume();
    t.wire.interested();
    await until(()=>!t.wire.peerChoking,l,t,signal,TIMEOUT,'unchoke',keepLiveRelay);checkResume();
    // With a healthy moving picture, let an admitted transfer request at most
    // one piece before reconsidering a live request that arrived during OPEN.
    const window=onePieceTurn||!live&&receiveBandwidth?.hasHeadroom()?1:pieceWindow;
    const bytes=await fetchPieceWindow(d.lengthBytes,PIECE,window,(index,length,callback)=>{
     if(!requestedFirstPiece&&live&&signal&&d.kind==='media')t.pendingPiece={signal};
     requestedFirstPiece=true;
     if(!live&&!onePieceTurn&&!onProgress && !options.onDelivery && !resume){
      if(!rankSuppliers){t.wire.request(index,0,length,callback);return;}
      t.wire.request(index,0,length,(error:Error|null,block?:Uint8Array)=>{
       if(!error&&block instanceof Uint8Array&&block.length===length&&!reportedPieces.has(index)&&!closed&&!signal?.aborted&&!l.closed&&links.get(id)===l&&s.transfer===t&&s.gen===gen&&!t.failed){reportedPieces.add(index);measuredBytes+=block.length;if(!Number.isFinite(firstPiece))firstPiece=performance.now()}
       callback(error,block);
      });return;
     }
     let received=false;
     t.wire.request(index,0,length,(error:Error|null,block?:Uint8Array)=>{
      if(received)return;received=true;
      if(closed||signal?.aborted||l.closed||links.get(id)!==l||s.transfer!==t||s.gen!==gen||t.failed)return;
      if(error){if(!reconnecting()&&!(l.closed&&l.closeCause instanceof PeerFetchUnavailable&&t.failed===l.closeCause))poison();callback(error,block);return;}
      if(!(block instanceof Uint8Array)||block.length!==length){poison();callback(null,block);return;}
      // Retain a global permit until WebCrypto settles, even after cancellation.
      // This bounds work across peers and repeated aborted generations.
      const owned=block.slice();
      const digestTask = hashPiece(owned, l, t, signal, () => {
       if (closed || signal?.aborted || l.closed || links.get(id)!==l || s.transfer!==t || s.gen!==gen || t.failed) throw Error('stale piece');
      }, poison);
      void digestTask.then(hash=>{
       const current=!closed&&!signal?.aborted&&!l.closed&&links.get(id)===l&&s.transfer===t&&s.gen===gen&&!t.failed;
       // A digest already in flight can expose corruption after cancellation.
       // Poison its original lease, but never call back into a stale generation.
       if(hex(hash)!==hex(hashes.subarray(index*20,index*20+20))){count('integrityRejected');poison();if(current)callback(Error('piece hash mismatch'));return;}
       if(!current)return;
       if(resume&&!resume.put(index,owned)){callback(Error('clip resume invalidated'));return;}
       // The ordinary wire HAVE acknowledges a verified live piece on this exact transfer generation.
       t.pendingPiece=undefined;
       if(live&&d.kind==='media'&&!reportedPieces.has(index))t.wire.have(index);
       callback(null,owned);
       if(!reportedPieces.has(index)){reportedPieces.add(index);verifiedBytes+=owned.length;remoteVerifiedBytes+=owned.length;if(rankSuppliers){measuredBytes+=owned.length;if(!Number.isFinite(firstPiece))firstPiece=performance.now()} observation.piece(index,owned.length);try{onProgress?.({verifiedBytes,totalBytes:d.lengthBytes,remoteVerifiedBytes});}catch{}}
      }).catch(error=>{if(!closed && !signal?.aborted && !l.closed && links.get(id)===l && s.transfer===t && s.gen===gen && !t.failed)callback(error instanceof Error?error:Error('piece digest failed'));});
     });
    },predicate=>until(predicate,l,t,signal,TIMEOUT,'piece',keepLiveRelay),()=>{ensureFetchOpen();checkResume();if(signal?.aborted)throw engineAbort();if(t.failed)throw t.failed;if(l.closed)throw l.closeCause ?? Error('peer closed');},initial,receiveBandwidth&&!live?(preserve,inflight)=>{
      // A confirmed index has exactly one piece. Once OPEN has succeeded it
      // can finish on the ordinary sender lane, even if live arrived meanwhile.
      if(smallManifest||!onePieceTurn&&!requestedFirstPiece&&window===1&&receiveBandwidth.hasHeadroom()&&
         !s.queue.some(job=>job.urgent?.()))return;
      const allowed=turnAvailable()&&!requestedFirstPiece;
      if(inflight)return shouldYieldBulk(s,allowed);
      yieldBulk(s,preserve,allowed);
    }:undefined);try{await verify(bytes,d,hashes);checkReceive();}catch(e){count('integrityRejected');throw e;}checkResume();await finish(l,s,t,signal);checkReceive();checkResume();ensureFetchOpen();checkResume();if(signal?.aborted)throw engineAbort();store({bytes:bytes.slice(),info:info!,hashes,descriptor:Object.freeze({...d}),touched:Date.now()});count('objectsVerified');report();ensureFetchOpen();checkResume();trace('fetch-end',{seq:d.sequence,bytes:bytes.length});if(rankSuppliers&&!pausedOnce&&measuredBytes&&Number.isFinite(firstPiece))measurement.success(measuredBytes,performance.now()-measureStart,firstPiece-measureStart);observation.complete();if(onVerifiedRemote&&remoteAttempts===1&&!resume&&!pausedOnce&&pathPair&&l.pathMonitor&&selectedPairKey(l.pathMonitor)===pathPair&&links.get(id)===l&&!l.closed&&l.pathEpoch===pathEpoch){const pathCurrent=()=>!closed&&!l.closed&&links.get(id)===l&&l.pathEpoch===pathEpoch&&!!l.pathMonitor&&l.pc.sctp?.transport?.iceTransport===l.pathMonitor&&selectedPairKey(l.pathMonitor)===pathPair;try{onVerifiedRemote(pathCurrent)}catch{}}return bytes;}catch(e){
    if(e===bulkYield){
      // Finish the previous ordered generation before another object uses it.
      try{await cancelTransfer(l,s,t);}
      catch(error){
        const cause=error instanceof Error?error:Error(String(error));
        const unavailable=new PeerFetchUnavailable(cause.message);
        stop(id,'bulk pause cleanup failed',l,unavailable);
        throw unavailable;
      }
      throw e;
    }
    const canceled=(e as Error)?.name==='AbortError'&&signal?.aborted;
    const refused=canceled&&!l.closed&&!t.ack&&t.failed instanceof OpenRejected;
    if(!isEngineAbort(e)||(t.failed&&!refused&&!(reconnecting()&&t.failed===reconnectShutdown))||(l.closed&&!(reconnecting()&&l.closeCause===reconnectShutdown)))independentFailure=true;
    if(refused){retire(s,t);}
    else if(canceled&&!t.failed){
     try{await cancelTransfer(l,s,t);}catch(error){
      const safePartial=isPartialSupplierDeadline(signal)&&!independentFailure&&!fatalFetchError&&!digestTasks.size&&!t.failed&&!l.closed;
      // A current availability failure can close the stale link while
      // retaining its negotiated repair anchor. Other failures remain terminal.
      const repairCause=transferUnavailable(error)&&(!t.failed||t.failed===error)&&!l.closed&&repair?.canRepair(id,l.token);
      stop(id,'cancel cleanup failed',l,repairCause?error:undefined);
      if(safePartial)throw new PartialSupplierUnresponsive();
      independentFailure=true;
     }
    }else if(canceled&&transferUnavailable(t.failed)&&!l.closed&&repair?.canRepair(id,l.token)){
     stop(id,'cancel cleanup failed',l,t.failed);
    }else if(e instanceof PeerFetchUnavailable&&!t.ack&&t.failed===e){retire(s,t);}else{const cause=e instanceof Error?e:Error(String(e));failure(t,cause);stop(id,'transfer failed',l,cause);}throw e;}};
    for(;;){
     if(!live&&receiveBandwidth&&waitingForOtherLive()){
      parked();await receiveBandwidth.waitForHeadroom(signal);
     }
     ensureFetchOpen();checkResume();if(signal?.aborted)throw engineAbort();
     if(l.closed){last=l.closeCause??new PeerFetchUnavailable('peer closed');break;}
     try{
      if(needsRenewal&&keptPage?.renewAfterWait){
       await keptPage.renewAfterWait();
       needsRenewal=false;
       if(waitingForOtherLive())continue;
      }
      const urgent=live?()=>d.kind==='init'||options.isUrgentLiveReceiveHash?.(d.infoHash)===true:undefined;
      return await enqueue(s,task,signal,live,urgent);
     }catch(e){if(e===bulkYield){parked();continue;}if(e instanceof PartialSupplierUnresponsive)throw e;if(rankSuppliers&&!signal?.aborted&&!l.closed&&links.get(id)===l&&e instanceof PeerFetchUnavailable)measurement.failure();if(resume&&!isEngineAbort(e)&&!(e instanceof PeerFetchUnavailable))resume.invalidate?.();if(!isEngineAbort(e)||(l.closed&&!(reconnecting()&&l.closeCause===reconnectShutdown))||(s.transfer?.failed&&!(reconnecting()&&s.transfer.failed===reconnectShutdown)))independentFailure=true;ensureFetchOpen();checkResume();if(signal?.aborted)throw engineAbort();last=e as Error;if(!(e instanceof PeerFetchUnavailable)&&fatalFetchError===undefined)fatalFetchError=e;break;}
    }
   }
   throw fatalFetchError ?? last;}catch(error){if(isEngineAbort(error)&&signal?.aborted&&!independentFailure&&!fatalFetchError&&!digestTasks.size)markCleanPeerFetchAbort(error as object);if(isEngineAbort(error)&&signal?.aborted&&!independentFailure&&!fatalFetchError&&(isAudioSafetyHold(signal)||isClipReconnect(signal)||isAutomaticClipTimeout(signal)||isManualClipStall(signal)))markClipResumableError(error as object);if(isEngineAbort(error)&&signal?.aborted&&isAudioSafetyHold(signal)&&!independentFailure&&!fatalFetchError){if(digestTasks.size)void drainDigests().then(()=>{if(independentFailure||fatalFetchError)observation.fail();else observation.cancel()});else observation.cancel()}else observation.fail();throw error;}finally{releaseLive?.();checkpoint?.release();}},
  pageChannelOpen(id){
   const link=links.get(id);
   return !!link&&!closed&&!link.closed&&link.pc.connectionState==='connected'&&repairReady(link);
  },
  sendChat(id,raw,current){
   const l=links.get(id),ch=l?.chat;
   if(!l||!ch||typeof raw!=='string'||raw.length>4096)return false;
   const active=()=>!closed&&!l.closed&&links.get(id)===l&&l.chat===ch&&ch.readyState==='open';
   const authorized=()=>{
    if(!active()||options.chatAllowed?.(id)!==true||!active())return false;
    if(current&&current()!==true)return false;
    return active()&&options.chatAllowed?.(id)===true&&active();
   };
   try{
    if(!authorized())return false;
    const bytes=new TextEncoder().encode(raw).length;
    if(bytes>4096||!Number.isFinite(ch.bufferedAmount)||ch.bufferedAmount<0||ch.bufferedAmount+bytes>16384)return false;
    const handle=l.senders.get(ch);
    if(handle)return handle.trySend(raw,authorized);
    if(!authorized())return false;
    ch.send(raw);return true;
   }catch{return false}
  },
  whenDigestsSettled:drainDigests,
  endLiveServing(){
   for(const [id,link] of links)for(const slot of link.slots){
    const t=slot.transfer;
    if(!t?.serving||!t.liveStream||t.finished||t.ownFin&&t.remoteFin||t.servingDrainTimer!==undefined)continue;
    drainServing(id,link,slot,t,'live transfer did not finish');
   }
  },
  readCached(d){
    // An editorial read must not keep a fragment alive or reorder live delivery's cache.
    const entry=!closed&&cache.get(d.infoHash);
    if(entry&&(options.expireInit||entry.descriptor.kind!=='init')&&Date.now()-entry.touched>(options.cacheTtlMs??TTL))return;
    if(entry&&entry.descriptor.sha256===d.sha256&&entry.bytes.length===d.lengthBytes)return entry.bytes.slice();
  },
  has(hash){return !closed && !!get(hash);},peek(hash){if(closed)return false;purge();return cache.has(hash);},inspectCache(hash){if(closed)return false;const entry=cache.get(hash);return !!entry&&(!(options.expireInit||entry.descriptor.kind!=='init')||Date.now()-entry.touched<=(options.cacheTtlMs??TTL));},
  // Saving a clip can release a second reference to the same header.
  drop(hash){if(cache.has(hash)&&hash!==options.liveInitHash?.()){removeCached(hash);report()}},
  closePeer(id){preparingPeers.delete(id);repair?.forget(id);stop(id,'closed',undefined,new PeerFetchUnavailable('peer closed'));},revokeServe(id,hash){const l=links.get(id);if(!l)return;const s=l.slots.find(slot=>slot.transfer?.serving&&slot.transfer.hash===hash),t=s?.transfer;if(!s||!t)return;
   // Both ordered FINs prove the object exchange is complete. A final ACK may
   // still be in flight; retire locally without renegotiating this healthy link.
   if(t.ownFin&&t.remoteFin){if(!t.closeAck)s.retiredAck=t.gen;retire(s,t);return;}
   stop(id,'archive permission revoked',l,new PeerFetchUnavailable('archive permission revoked'));},stats(){purge();return {...counters,cacheBytes};},peekStats(){return {...counters,cacheBytes};},peekPeers(){return [...links].slice(0,8).map(([id,l])=>({id,identity:l.token,channel:track,state:l.pc.connectionState||'unknown',bytesSent:l.bytesSent,bytesReceived:l.bytesReceived}));},close(reason){if(closed)return;reconnectClosing=reason==='reconnect';closed=true;serveGate?.close();receiveBandwidth?.close();preparingPeers.clear();repair?.close();for(const id of [...links.keys()])stop(id,'closed',undefined,reconnectClosing?reconnectShutdown:undefined);cache.clear();cacheBytes=0;report();}
 };return api;
}

/** Legacy rooms retain the same channels, cache, signaling and failure behavior. */
export function createPeerEngine(options: PeerOptions & {measuredSupplierSelection?:boolean;allowLinkRepair?:(id:string)=>boolean}): PeerEngine {
 return createObjectPeerEngine(options, 'muxed');
}
