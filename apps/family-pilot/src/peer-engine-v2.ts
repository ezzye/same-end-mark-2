import {createObjectPeerEngine} from './peer-engine';
import type {ObjectPeerEngine, ObjectPeerOptions} from './peer-engine';
import type {PeerOptions} from './contracts';
import type {ObjectDescriptorV2, TrackV2} from './contracts-v2';

export type MediaInputV2 = Omit<ObjectDescriptorV2, 'lengthBytes'|'infoHash'|'sha256'> & {bytes: Uint8Array};
export type SignalV2 = {track: TrackV2; signal: unknown};
export interface PeerOptionsV2 extends PeerOptions {
  onLaneState?: (peerId: string, track: TrackV2, state: string, detail?: string) => void;
}
export interface PeerEngineV2 {
  connect(peerId: string, initiator: boolean): Promise<void>;
  sendChat(peerId:string,raw:string,current?:()=>boolean): boolean;
  handleSignal(peerId: string, data: unknown): Promise<void>;
  put(input: MediaInputV2): Promise<ObjectDescriptorV2>;
  fetch(descriptor: ObjectDescriptorV2, suppliers: string[], signal?: AbortSignal): Promise<Uint8Array>;
  has(infoHash: string, track: TrackV2): boolean;
  closePeer(peerId: string): void;
  stats(): Record<string, number|string>;
  peekStats(): Record<string, number|string>;
  peekPeers(): {id:string;identity:object;channel:string;state:string;bytesSent:number;bytesReceived:number}[];
  close(): void;
}

const tracks: TrackV2[] = ['muxed', 'audio'];
const isTrack = (value: unknown): value is TrackV2 => value === 'muxed' || value === 'audio';

/**
 * One independently owned object transport per track. This reuses the tested wire
 * protocol while isolating video timeouts, queues, caches and SCTP backpressure.
 * Both connections still share the participant's physical uplink.
 */
export function createPeerEngineV2(options: PeerOptionsV2): PeerEngineV2 {
  const totalCache = options.maxCacheBytes ?? 64 * 1024 * 1024;
  const objectLimit = options.maxObjectBytes ?? 8 * 1024 * 1024;
  if (!Number.isSafeInteger(totalCache) || totalCache < 8192 || totalCache > 64 * 1024 * 1024 ||
      !Number.isSafeInteger(objectLimit) || objectLimit < 1 || objectLimit > 8 * 1024 * 1024) {
    throw Error('Invalid v2 transport resource limits');
  }
  const audioCache = Math.floor(totalCache / 8), muxedCache = totalCache - audioCache;
  const limits = {
    muxed: Math.min(objectLimit, Math.floor(muxedCache / 2)),
    audio: Math.min(objectLimit, 2 * 1024 * 1024, Math.floor(audioCache / 2)),
  };
  const peers = new Set<string>();
  const states = new Map<string, Partial<Record<TrackV2, string>>>();
  const observerErrors: string[] = [];
  let closed = false;
  let muxed: ObjectPeerEngine<'muxed'>, audio: ObjectPeerEngine<'audio'>;
  const pendingPutBytes = {audio: 0, muxed: 0};
  const pendingPutCount = {audio: 0, muxed: 0};
  const pendingInit = {audio: 0, muxed: 0};
  const stats = (peek = false) => {
    const result: Record<string, number|string> = {peerCount: peers.size, maxConnectionsPerPeer: 2, observerErrors: observerErrors.length};
    const values = {muxed: peek?muxed.peekStats():muxed.stats(), audio: peek?audio.peekStats():audio.stats()};
    for (const track of tracks) {
      for (const [key, value] of Object.entries(values[track])) {
        result[`${track}.${key}`] = value;
        if (typeof value === 'number') result[key] = Number(result[key] ?? 0) + value;
      }
    }
    result.route = tracks.map(track => `${track}:${values[track].route}`).join(';');
    for (const track of tracks) {
      result[`${track}.pendingPutBytes`] = pendingPutBytes[track];
      result[`${track}.pendingPutCount`] = pendingPutCount[track];
      result[`${track}.pendingInit`] = pendingInit[track];
    }
    return result;
  };
  const notify = (callback: () => void) => {
    try { callback(); } catch (error) {
      if (observerErrors.length < 8) observerErrors.push(error instanceof Error ? error.message : String(error));
    }
  };
  const emitStats = () => { if (!closed && muxed && audio) notify(() => options.onStats?.(stats())); };
  function laneOptions(track:'muxed'):ObjectPeerOptions<'muxed'>;
  function laneOptions(track:'audio'):ObjectPeerOptions<'audio'>;
  function laneOptions(track:TrackV2):ObjectPeerOptions<TrackV2> {
    const {loadObject,...sharedOptions}=options;
    return {
    ...sharedOptions,
    ...(track==='muxed'&&loadObject?{loadObject}:{}),
    ...(track==='muxed'?{chatAllowed:undefined,onChatState:undefined,onChatMessage:undefined}:{}),
    pieceWindow: 4,
    maxObjectBytes: limits[track],
    maxCacheBytes: track === 'audio' ? audioCache : muxedCache,
    sendSignal: (id, signal, current) => options.sendSignal(id, {track, signal}, current),
    onStats: emitStats,
    onState: (id, state, detail) => {
      if (closed || !peers.has(id)) return;
      const current = states.get(id) ?? {};
      current[track] = state;
      states.set(id, current);
      notify(() => options.onLaneState?.(id, track, state, detail));
      if (closed || !peers.has(id)) return;
      if (current.audio === 'connected' && current.muxed === 'connected') notify(() => options.onState(id, 'connected'));
      else notify(() => options.onState(id, state === 'closed' ? 'lane-closed' : state, `${track}${detail ? ': ' + detail : ''}`));
    },
  };
  }
  muxed = createObjectPeerEngine(laneOptions('muxed'), 'muxed', 'v2-muxed-');
  audio = createObjectPeerEngine(laneOptions('audio'), 'audio', 'v2-audio-');
  const ensureOpen = () => { if (closed) throw Error('Engine closed'); };
  const remember = (id: string) => {
    ensureOpen();
    if (!id || id === options.selfId || id.length > 256) throw Error('Invalid peer');
    if (!peers.has(id) && peers.size >= 7) throw Error('V2 peer capacity reached');
    peers.add(id);
  };
  const validateTiming = (value: Pick<ObjectDescriptorV2, 'track'|'kind'|'sequence'|'startTicks'|'durationTicks'>) => {
    if (!isTrack(value.track) || !['init', 'media'].includes(value.kind) ||
        !Number.isSafeInteger(value.sequence) || value.sequence < 0 ||
        !Number.isSafeInteger(value.startTicks) || !Number.isSafeInteger(value.durationTicks) ||
        (value.kind === 'init' ? value.startTicks !== 0 || value.durationTicks !== 0 : value.durationTicks <= 0)) {
      throw Error('Invalid v2 object timing');
    }
  };
  const initHashes: Partial<Record<TrackV2, string>> = {};
  const putChains = {audio: Promise.resolve(), muxed: Promise.resolve()};
  const initChains = {audio: Promise.resolve(), muxed: Promise.resolve()};
  const withInitLock = async <T>(track: TrackV2, run: () => Promise<T>): Promise<T> => {
    if (pendingInit[track] >= 8) throw Error('V2 initialization queue is full');
    pendingInit[track]++;
    const operation = initChains[track].then(run);
    initChains[track] = operation.then(() => {}, () => {});
    try { return await operation; } finally { pendingInit[track]--; }
  };
  const keepInit = (descriptor: ObjectDescriptorV2) => {
    if (descriptor.kind !== 'init') return;
    const prior = initHashes[descriptor.track];
    if (prior && prior !== descriptor.sha256) throw Error('V2 init requires a new transport session');
  };
  return {
    async connect(id, initiator) {
      remember(id);
      // Audio setup is attempted first; neither transport waits for media on the other.
      await Promise.all([audio.connect(id, initiator), muxed.connect(id, initiator)]);
    },
    sendChat(id,raw,current) { return !closed && audio.sendChat(id,raw,current ? () => !closed && current() === true && !closed : undefined); },
    async handleSignal(id, data) {
      ensureOpen();
      if (!data || typeof data !== 'object' || Array.isArray(data) ||
          Object.keys(data).length !== 2 || !Object.hasOwn(data, 'track') || !Object.hasOwn(data, 'signal')) throw Error('Invalid v2 signal');
      const message = data as SignalV2;
      if (!isTrack(message.track)) throw Error('Unknown v2 signal track');
      remember(id);
      return message.track === 'audio' ? audio.handleSignal(id, message.signal) : muxed.handleSignal(id, message.signal);
    },
    async put(input) {
      ensureOpen(); validateTiming(input);
      const track = input.track;
      if (!(input.bytes instanceof Uint8Array) || !input.bytes.length || input.bytes.length > limits[track] ||
          pendingPutCount[track] >= 32 || pendingPutBytes[track] + input.bytes.length > 2 * limits[track]) throw Error('V2 object queue is full or oversized');
      // Copy metadata and bytes before the first await. Caller mutation cannot change
      // a descriptor after its content hashes or timing were selected.
      const owned = {...input, bytes: input.bytes.slice()};
      pendingPutBytes[track] += owned.bytes.length;
      pendingPutCount[track]++;
      const publish = async () => {
        ensureOpen();
        const sha = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', owned.bytes as BufferSource)), b => b.toString(16).padStart(2, '0')).join('');
        ensureOpen();
        if (owned.kind === 'init' && initHashes[track] && initHashes[track] !== sha) throw Error('V2 init requires a new transport session');
        const wire = track === 'audio' ? await audio.put({...owned, track: 'audio'}) : await muxed.put({...owned, track: 'muxed'});
        ensureOpen();
        const descriptor = Object.freeze({...wire, startTicks: owned.startTicks, durationTicks: owned.durationTicks}) as ObjectDescriptorV2;
        if (descriptor.kind === 'init') initHashes[track] = descriptor.sha256;
        return descriptor;
      };
      const operation = putChains[track].then(() => owned.kind === 'init' ? withInitLock(track, publish) : publish());
      putChains[track] = operation.then(() => {}, () => {});
      try { return await operation; } finally { pendingPutBytes[track] -= owned.bytes.length; pendingPutCount[track]--; }
    },
    async fetch(descriptor, suppliers, signal) {
      ensureOpen(); validateTiming(descriptor);
      if (suppliers.length > 7) throw Error('Too many v2 suppliers');
      const owned = Object.freeze({...descriptor});
      const peersSnapshot = [...suppliers];
      const run = async () => {
        ensureOpen(); keepInit(owned);
        const bytes = owned.track === 'audio' ? await audio.fetch({...owned, track: 'audio'}, peersSnapshot, signal) : await muxed.fetch({...owned, track: 'muxed'}, peersSnapshot, signal);
        ensureOpen();
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        // An unavailable or corrupt first fetch must not pin an unverified init.
        if (owned.kind === 'init') initHashes[owned.track] = owned.sha256;
        return bytes;
      };
      if (owned.kind !== 'init') return run();
      return withInitLock(owned.track, run);
    },
    has(hash, track) { return !closed && (track === 'audio' ? audio.has(hash) : muxed.has(hash)); },
    closePeer(id) { peers.delete(id); states.delete(id); try { muxed.closePeer(id); } finally { audio.closePeer(id); } },
    stats:()=>stats(),peekStats:()=>stats(true),peekPeers:()=>[...muxed.peekPeers(),...audio.peekPeers()],
    close() {
      if (closed) return;
      closed = true;
      peers.clear(); states.clear();
      try { muxed.close(); } finally { audio.close(); }
    },
  };
}
