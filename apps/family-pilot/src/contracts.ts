import type {SharedSendArbiter} from './shared-send-arbiter';
import type {ExperimentalAudioRemux} from './experimental-audio';
import type {AudioTimebase} from './audio-mp4-timing';
import type {VideoFragmentTime} from './video-mp4-timing';
import type {AudioSample,VideoSample} from 'mediabunny';
export type Track = 'muxed';
export interface MediaInput {
  kind: 'init' | 'media'; track: Track; sequence: number;
  mediaStartMs: number; durationMs: number; mime: string;
  codecConfigId: string; bytes: Uint8Array;
}
export interface ObjectDescriptor {
  kind: 'init' | 'media'; track: Track; sequence: number;
  mediaStartMs: number; durationMs: number; mime: string;
  codecConfigId: string; lengthBytes: number; infoHash: string; sha256: string;
}
// Conditional insertion for a copy received from an external helper, after its hashes are computed.
export interface VerifiedObjectWrite {
  infoHash:string;
  sha256:string;
  current():boolean;
}
export interface LiveHead {
  version: 'semk2-pilot/1'; roomId: string; epochId: string; sequence: number;
  issuedAtMs: number; expiresAtMs: number; ended: boolean;
  objects: ObjectDescriptor[]; signature: string;
}
export interface SignalMessage {type: 'signal'; to: string; data: unknown}
export interface PeerInfo {id: string; role: 'host' | 'viewer'; forwarding: boolean; roomChatVersion?: 1}
/** Local-only observations of application delivery; never a network capacity estimate.
 * remote-start means a request left a peer link, with no delivered-byte claim. */
export interface PeerDeliveryObservation {
  kind: 'start' | 'remote-start' | 'progress' | 'complete' | 'failed' | 'cancelled' | 'path-reset';
  id: number; atMs: number; startedAtMs: number; expectedBytes: number;
  remoteVerifiedBytes: number; pathEpoch: number;
}
export type LiveControlMessage = {op:'HAVE';track:'muxed';from:number;to:number;infoHash:string}|{op:'DROPPED';track:'muxed';below:number}|{op:'LIVE_HEAD';head:unknown}|{op:'LIVE_WITHDRAW';epochId:string;sequence:number;infoHash:string}|{op:'LIVE_URGENT';epochId:string;sequence:number;infoHash:string};
export type LiveUploadDemand = {piece():void;end(interrupted:boolean):void};
export interface PeerOptions {
  selfId: string; roomId: string; iceServers: RTCIceServer[];
  liveControl?: {maxServing?:number;yieldDuplicateSourceCopies?:boolean;
  /** While the source is short of upload, admit one live transfer at a time. */
  serialServing?:()=>boolean;preferredReceiver?:(peerId:string)=>boolean;urgent?:(hash:string,peerId:string)=>boolean;defer?:(hash:string,peerId:string)=>boolean;isStreamHash?:(hash:string)=>boolean;allowed:(peerId:string)=>boolean;onReady:(peerId:string,ready:boolean)=>void;onMessage:(peerId:string,message:LiveControlMessage)=>void};
  sharedSender?: SharedSendArbiter;
  /** One current decoder header may outlive ordinary LRU entries. It still counts against the cache limit. */
  liveInitHash?:()=>string|undefined;
  /** Locally authenticated live picture identity, independent of this device holding its bytes. */
  isLiveReceiveHash?: (hash:string)=>boolean;
  /** A signed fragment that the local live player needs immediately. */
  isUrgentLiveReceiveHash?: (hash:string)=>boolean;
  /** Give an existing source-to-relay request for the first playable gap a bounded extra wait. */
  keepLiveRelayRequest?: (hash:string,peerId:string)=>boolean;
  /** Local-only advisory classification, captured once per accepted serving transfer. */
  preferUploadObject?: (hash:string,peerId:string)=>boolean;
  chatAllowed?: (peerId:string)=>boolean;
  onChatState?: (peerId:string,ready:boolean)=>void;
  onChatMessage?: (peerId:string,raw:string)=>void;
  canServe?: boolean | (() => boolean);
  // Local-only ownership check; never part of the signaling wire payload.
  sendSignal: (peerId: string, data: unknown, current?: () => boolean) => void;
  onSignalError?: () => void;
  onState: (peerId: string, state: string, detail?: string) => void;
  onStats?: (stats: Record<string, number | string>) => void;
  onDelivery?: (event: PeerDeliveryObservation) => void;
  cacheEviction?: 'lru' | 'media-first';
  maxObjectBytes?: number; maxCacheBytes?: number; cacheTtlMs?: number; expireInit?: boolean; canServeHash?: (hash:string,peerId:string)=>boolean; authorizeObject?: (hash:string,peerId:string)=>Promise<boolean>; loadObject?: (hash:string,peerId:string)=>Promise<{descriptor:ObjectDescriptor;bytes:Uint8Array}|undefined>;
}
/** Internal clip staging lease. Cached bytes are untrusted until reverified by the engine. */
export interface ObjectResumeLease {
  get(index:number):Uint8Array|undefined;
  put(index:number,bytes:Uint8Array):boolean;
  alive():boolean;
  invalidate?():void;
}
/** Piece hashes are verified; the complete object is not verified until fetch resolves. */
export type ObjectFetchProgress = {verifiedBytes:number; totalBytes:number; remoteVerifiedBytes?:number};
/** Verified remote pieces of one ongoing live picture transfer, on the receiver's monotonic clock. */
export type PictureRefillProgress = {requestedAt:number; firstPieceAt:number; observedAt:number; bytes:number};
/** Receiver policy supplied by the current authenticated kept-page request. */
export interface KeptPageFetchPolicy {
  expectedManifest?: boolean;
  renewAfterWait?(): Promise<void>;
}
export type LiveObjectCapacity='idle'|'reserved'|'spare'|'deep';
export interface PeerEngine {
  connect(peerId: string, initiator: boolean): Promise<void>;
  sendChat(peerId:string,raw:string,current?:()=>boolean): boolean;
  pageChannelOpen?(peerId:string):boolean;
  announceLiveHave?(peerId:string,descriptor:ObjectDescriptor):boolean;
  sendLiveDropped?(peerId:string,below:number):boolean;
  sendLiveHead?(peerId:string,head:unknown):boolean;
  sendLiveWithdraw?(peerId:string,epochId:string,descriptor:ObjectDescriptor):boolean;
  sendLiveUrgent?(peerId:string,epochId:string,descriptor:ObjectDescriptor):boolean;
  /** A current grant, recent payload or just-completed upload to a willing relay. */
  leadingLiveRelay?(hash:string):string|undefined;
  /** Age in ms of substantial incoming data on this live attempt before its first verified piece.
   * This timing hint never grants credit, proves integrity or makes anything playable. */
  partialLivePieceAge?(peer:string,hash:string,signal:AbortSignal):number|undefined;
  /** Reports a complete live upload after the ordered transfer closes. */
  observeLiveUploads?(listener:(peer:string,hash:string,elapsedMs:number)=>void):()=>void;
  /** Tracks a live media request while queued or serving and its verified piece acknowledgements. */
  observeLiveUploadDemand?(listener:(peer:string,hash:string)=>LiveUploadDemand|undefined):()=>void;
  livePeers?():string[];
  liveCompact?(peerId:string):boolean;
  handleSignal(peerId: string, data: unknown): Promise<void>;
  put(input: MediaInput, expected?:VerifiedObjectWrite): Promise<ObjectDescriptor>;
  fetch(descriptor: ObjectDescriptor, suppliers: string[], signal?: AbortSignal, onProgress?: (progress:ObjectFetchProgress)=>void, resume?:ObjectResumeLease,
    onVerifiedRemote?: (current:()=>boolean)=>void, keptPage?:KeptPageFetchPolicy): Promise<Uint8Array>;
  /** Monotonic link time excluding deliberate live priority waits. */
  bulkClock?:()=>number;
  setLiveObjectCapacity?(capacity:LiveObjectCapacity):void;
  /** Resolves when already-started piece digest work has actually settled. */
  whenDigestsSettled?():Promise<void>;
  /** Reads a verified local object without starting a transfer or crediting a peer. */
  readCached?(descriptor:ObjectDescriptor):Uint8Array|undefined;
  has(infoHash: string): boolean;
  /** Inspect cache without extending an entry lifetime or changing LRU order. */
  peek?(infoHash: string): boolean;
  /** Inspect a non-expired cache entry without purging or updating it. */
  inspectCache?(infoHash:string): boolean;
  drop(infoHash: string): void;
  closePeer(peerId: string): void;
  revokeServe?(peerId:string,hash:string):void;
  endLiveServing?():void;
  stats(): Record<string, number | string>;
  /** Read counters without purging, fetching or touching the cache. */
  peekStats?(): Record<string, number | string>;
  peekPeers?(): {id:string;identity:object;channel:string;state:string;bytesSent:number;bytesReceived:number}[];
  close(reason?:'reconnect'): void;
}
export interface MuxedTimingObject {sequence:number; mapping:AudioTimebase; fragment:VideoFragmentTime}
export interface PublisherOptions {
  onObject: (object: MediaInput) => Promise<void>;
  onState: (state: string, detail?: string) => void;
  signal: AbortSignal; width?: number; height?: number; frameRate?: number;
  /** Use native track timestamps instead of the fixed-rate sampling timer. */
  videoFrameTiming?: 'native';
  /** Keep the fixed sampling timer but store sub-frame offsets in the local recording. */
  preciseClipTiming?: boolean;
  videoBitrate?: number; audioBitrate?: number; fragmentSeconds?: number;
  /** Presentation time of encoded AAC packets for local clip capture diagnostics. */
  onAudioPacket?: (mediaSeconds: number) => void;
  /** Local opt-in experiment; auxiliary objects are never delivered through onObject. */
  experimentalAudio?: ExperimentalAudioRemux;
  /** Borrowed timestamped PCM before the primary encoder; observer must clone synchronously to retain it. */
  onAudioSample?: (sample: AudioSample) => void;
  /** Borrowed input to the clip encoder. A synchronous observer must not retain or close it. */
  onVideoSample?: (sample: VideoSample) => void;
  /** Optional C3 metadata side path; never blocks ordinary publisher delivery. */
  onMuxedTimingObject?: (object:MuxedTimingObject)=>Promise<void>;
  onMuxedTerminalAudioOnly?: (sequence:number)=>Promise<void>;
  onMuxedTimingError?: (error:Error)=>void;
  /** Bounds on when media time zero was captured. 'earliest' is called immediately before the encoder pipeline starts
   * reading the tracks (encoder preparation is already over); 'latest' when the first encoded audio or video packet is seen.
   * Observation only: a throwing observer is ignored. */
  onMediaOrigin?: (bound:'earliest'|'latest')=>void;
}
export interface MuxedTimingStatus {state:'inactive'|'finished'|'failed'|'cancelled';detail?:string}
export interface Publisher {stop(): Promise<void>; muxedTimingSettled?():Promise<MuxedTimingStatus>; setVideoBitrate?(bitsPerSecond:number):boolean}
export interface PlayoutOptions {
  element: HTMLVideoElement; onState: (state: string, detail?: string) => void;
  onStats?: (stats: Record<string, number | string | boolean>) => void;
  maxForwardSeconds?: number;
}
export interface Playout {
  append(descriptor: ObjectDescriptor, bytes: Uint8Array): Promise<void>;
  play(): Promise<void>; pause(): void; end(): void; close(): Promise<void>;
  stats(): Record<string, number | string | boolean>;
}
