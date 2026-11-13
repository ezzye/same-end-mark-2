import canonicalize from 'canonicalize';
import { archiveRecordDescriptors, archiveRecordDigest, verifyArchiveRecord } from './audio-archive-contract';
import type { ArchiveRecord, ArchiveScope } from './audio-archive-contract';
import type { AudioArchiveStore } from './audio-archive-store';
import type { AudioArchiveSession } from './audio-archive-session';
import type { ObjectDescriptorV2 } from './contracts-v2';

/** Logical archive working budget: 2 MiB reserved for cache/wire plus 6 MiB for object work.
 * This is not a cap on the browser process, MSE, native media or other ledgers. */
export function createArchiveWorkBudget() {
  const objectLimit = 6 * 1024 * 1024;
  let used = 0;
  function reserve(length: number) {
    if (!Number.isSafeInteger(length) || length < 1 || length > 512 * 1024) return null;
    const charge = 3 * length;
    if (used + charge > objectLimit) return null;
    used += charge;
    let held = 1, freed = false;
    const drop = () => { if (!freed && --held === 0) { freed = true; used -= charge; } };
    let owner = true;
    return Object.freeze({
      retain() { if (freed || !owner) return null; held++; let live = true; return () => { if (live) { live = false; drop(); } }; },
      release() { if (owner) { owner = false; drop(); } },
    });
  }
  return Object.freeze({ reserve, usage: () => ({ objectBytes: used, objectLimit, overheadReserved: 2 * 1024 * 1024, totalLimit: 8 * 1024 * 1024 }) });
}
type WorkBudget = ReturnType<typeof createArchiveWorkBudget>;
type Options = {
  session: AudioArchiveSession;
  store: Pick<AudioArchiveStore, 'getVerifiedRecord' | 'loadVerified'>;
  deletionGeneration: number;
  sendChat: (peer: string, raw: string, current: () => boolean) => boolean;
  onMutualCapability: (peer: string) => void;
  workBudget?: WorkBudget;
  onPermitRetired?: (peer:string,hash:string)=>void;
};
type Permit = {
  current: () => boolean;
  accepts: (descriptor: ObjectDescriptorV2) => boolean;
  descriptor: ObjectDescriptorV2;
  record: ArchiveRecord;
  nonce: string;
  expiresAtMs: number;
};
const id = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{43}$/.test(v);
const digestId = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const same = (a: unknown, b: unknown) => canonicalize(a) === canonicalize(b);
/** Settle the caller at cancellation; the original promise remains charged until it settles. */
function settleOnAbort<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) { void work.catch(() => {}); return Promise.reject(Error('Archive operation aborted')); }
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error?: unknown, value?: T) => {
      if (settled) return;
      settled = true; signal.removeEventListener('abort', cancelled);
      if (error !== undefined) reject(error); else resolve(value as T);
    };
    const cancelled = () => finish(Error('Archive operation aborted'));
    signal.addEventListener('abort', cancelled, { once: true });
    work.then(value => finish(undefined, value), error => finish(error));
    if (signal.aborted) cancelled();
  });
}
const CAP = JSON.stringify({ type: 'live-audio-archive-cap', version: 1, supported: true });

/**
 * Staged authority and capability foundation. This is not the archive RPC or RTC
 * implementation: callers must not expose it until those paths are implemented.
 */
export function createAudioArchiveRoom(options: Options) {
  const { session, store } = options;
  const scope: ArchiveScope = { roomId: session.roomId, sourceKey: session.sourceKey };
  const capabilities = new Map<string, { peer: NonNullable<ReturnType<AudioArchiveSession['peer']>>; sent: boolean; received: boolean }>();
  const permits = new Map<string, Permit>();
  const budget = options.workBudget ?? createArchiveWorkBudget();
  const reservations = new WeakMap<Permit, NonNullable<ReturnType<WorkBudget['reserve']>>>();
  const loading = new Set<string>();
  const activeOperations = new Set<AbortController>();
  const usedNonces = new Map<string, number>();
  const openedNonces = new Set<string>();
  const expiryTimers = new Map<Permit, ReturnType<typeof setInterval>>();
  let activeServing = 0;
  let closed = false, pending = 0;
  const chatCurrent = (peer: string, captured: NonNullable<ReturnType<AudioArchiveSession['peer']>>) => {
    const p = session.peer(peer);
    return !closed && session.currentForNetwork() && !!p && p.incarnation === captured.incarnation &&
      p.chatGeneration === captured.chatGeneration && p.chatReady && p.roomChatVersion === 1;
  };
  function announce(peer: string): boolean {
    const p = session.peer(peer);
    if (!p || !chatCurrent(peer, p)) return false;
    const old = capabilities.get(peer);
    const c = old && chatCurrent(peer, old.peer) ? old : { peer: p, sent: false, received: false };
    capabilities.set(peer, c);
    if (!options.sendChat(peer, CAP, () => chatCurrent(peer, c.peer))) return false;
    c.sent = true;
    if (c.received) options.onMutualCapability(peer);
    return true;
  }
  function acceptCapability(peer: string, raw: string): boolean {
    if (typeof raw !== 'string' || new TextEncoder().encode(raw).length > 4096) return false;
    let msg: any;
    try { msg = JSON.parse(raw); } catch { return false; }
    if (!msg || Array.isArray(msg) || Object.keys(msg).sort().join(',') !== 'supported,type,version' ||
        msg.type !== 'live-audio-archive-cap' || msg.version !== 1 || msg.supported !== true) return false;
    const p = session.peer(peer);
    if (!p || !chatCurrent(peer, p)) return false;
    const old = capabilities.get(peer);
    const c = old && chatCurrent(peer, old.peer) ? old : { peer: p, sent: false, received: false };
    capabilities.set(peer, c);
    const wasReceived = c.received;
    c.received = true;
    if (!wasReceived && c.sent) options.onMutualCapability(peer);
    return true;
  }
  function mutual(peer: string) {
    const c = capabilities.get(peer);
    return !!c && c.sent && c.received && chatCurrent(peer, c.peer);
  }
  /** Prepare only a source-authenticated, locally reverified exact object. */
  async function prepareServe(peer: string, nonce: string, proofDigest: string, kind: 'init' | 'media'): Promise<Permit | null> {
    for (const [id, value] of permits) if (!value.current()) release(id, value);
    const now = Date.now();
    for (const [key, until] of usedNonces) if (until <= now) usedNonces.delete(key);
    const nonceKey = JSON.stringify([peer, nonce]);
    if (!mutual(peer) || !id(nonce) || !digestId(proofDigest) || !['init', 'media'].includes(kind) ||
        permits.has(peer) || loading.has(peer) || pending + permits.size >= 2 ||
        usedNonces.has(nonceKey) || usedNonces.size >= 128) return null;
    const lease = session.lease(peer, 'serve', 12000);
    if (!lease) return null;
    usedNonces.set(nonceKey, now + 30000);
    const current = () => mutual(peer) && lease.current();
    const abort = new AbortController(); activeOperations.add(abort);
    const timeout = setTimeout(() => abort.abort(), 5000);
    const check = setInterval(() => { if (!current()) abort.abort(); }, 50);
    abort.signal.addEventListener('abort', () => clearInterval(check), { once: true });
    pending++; loading.add(peer);
    let reservation: ReturnType<WorkBudget['reserve']> = null, adopted = false;
    const work = (async (): Promise<Permit | null> => {
    try {
      if (!current() || abort.signal.aborted) return null;
      const raw = await store.getVerifiedRecord(scope, proofDigest, options.deletionGeneration, abort.signal);
      if (!current() || abort.signal.aborted || !raw) return null;
      const record = verifyArchiveRecord(raw, scope);
      if (record.policy.roomExpiresAtMs !== session.expiresAtMs || record.policy.forward !== 'members-until-expiry') return null;
      if (await archiveRecordDigest(record) !== proofDigest || !current() || abort.signal.aborted) return null;
      const descriptors = archiveRecordDescriptors(record), descriptor = kind === 'init' ? descriptors.init : descriptors.media;
      if (!descriptor || kind === 'media' && record.type !== 'same-end-audio-archive') return null;
      // Reserve before the store copies bytes; transfer this reservation to the permit.
      reservation = budget.reserve(descriptor.lengthBytes);
      if (!reservation) return null;
      const loaded = await store.loadVerified(scope, record.group, kind === 'init' ? 0 : descriptor.sequence, options.deletionGeneration, abort.signal);
      if (!current() || abort.signal.aborted || !loaded || !same(loaded.object.descriptor, descriptor)) return null;
      if (kind === 'media' && await archiveRecordDigest(loaded.record) !== proofDigest || !current() || abort.signal.aborted) return null;
      Object.freeze(descriptor);
      const permit: Permit = Object.freeze({ current: () => current() && permits.get(peer) === permit,
        accepts: (candidate: ObjectDescriptorV2) => same(candidate, descriptor), descriptor, record, nonce, expiresAtMs: lease.expiresAtMs });
      reservations.set(permit, reservation); adopted = true;
      permits.set(peer, permit);
      if (options.onPermitRetired) {
        const timer = setInterval(() => { if (!permit.current()) release(peer, permit); }, 100);
        expiryTimers.set(permit, timer);
      }
      return permit;
    } catch { return null; }
    finally { clearTimeout(timeout); clearInterval(check); activeOperations.delete(abort); pending--; loading.delete(peer); if (reservation && !adopted) reservation.release(); }
    })();
    try { return await settleOnAbort(work, abort.signal); } catch { return null; }
  }
  function captureServe(peer: string, hash: string, phase?: 'metadata' | 'open'): Permit | null {
    const permit = permits.get(peer);
    if (!permit || permit.descriptor.infoHash !== hash || !permit.current()) return null;
    const key = JSON.stringify([peer, permit.nonce]);
    if (phase === 'open') { if (openedNonces.has(key)) return null; openedNonces.add(key); }
    return permit;
  }
  function release(peer: string, permit: Permit) {
    if (permits.get(peer) === permit) {
      permits.delete(peer);
      const timer = expiryTimers.get(permit); if (timer) clearInterval(timer); expiryTimers.delete(permit);
      try { options.onPermitRetired?.(peer, permit.descriptor.infoHash); } catch { /* Permission remains revoked. */ }
      reservations.get(permit)?.release();
    }
    openedNonces.delete(JSON.stringify([peer, permit.nonce]));
  }
  function retain(permit: Permit) { return reservations.get(permit)?.retain() ?? null; }
  function acquireServing(permit: Permit): (()=>void) | null {
    if (!permit.current() || activeServing >= 2) return null;
    const held = retain(permit); if (!held) return null;
    activeServing++;
    let live = true;
    return () => { if (!live) return; live = false; activeServing--; held(); };
  }
  function releaseNonce(peer: string, nonce: string) { const permit = permits.get(peer); if (permit?.nonce === nonce) release(peer, permit); }
  function forgetPeer(peer: string) { const permit = permits.get(peer); if (permit) release(peer, permit); capabilities.delete(peer); }
  function close() { closed = true; for (const op of activeOperations) op.abort(); for (const [peer, permit] of permits) release(peer, permit); permits.clear(); capabilities.clear(); usedNonces.clear(); openedNonces.clear(); }
  return { announce, acceptCapability, mutual, prepareServe, captureServe, retain, acquireServing, release, releaseNonce, forgetPeer, close, workingUsage: () => ({...budget.usage(), activeServing}) };
}

import { createObjectPeerEngine } from './peer-engine';
import type { ObjectPeerEngine, ObjectPeerOptions, WireDescriptor } from './peer-engine';
import type { SharedSendArbiter } from './shared-send-arbiter';
import type { ArchiveGroup, ArchiveObject } from './audio-archive-contract';

const PREFIX = 'live-audio-archive-';
const randomId = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let value = '';
  for (const byte of bytes) value += String.fromCharCode(byte);
  return btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const exact = (v: any, fields: string[]) => !!v && typeof v === 'object' && !Array.isArray(v) &&
  Object.keys(v).length === fields.length && fields.every(k => Object.hasOwn(v, k));
const validGroup = (v: any): v is ArchiveGroup => exact(v, ['recordingId', 'profile', 'epochId']) &&
  id(v.recordingId) && id(v.epochId) && ['legacy', 'aac96', 'aac48mono'].includes(v.profile);
const integer = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;

type TransportOptions = {
  session: AudioArchiveSession;
  store: AudioArchiveStore;
  deletionGeneration: number;
  sharedSender: SharedSendArbiter;
  iceServers: RTCIceServer[];
  sendChat: (peer: string, raw: string, current: () => boolean) => boolean;
  onProofHint?: (peer: string, hint: {group: ArchiveGroup; sequence: number; proofDigest: string}) => void;
  onProofPush?: (peer: string, proof: ArchiveRecord) => void;
  engineFactory?: (options: ObjectPeerOptions<'audio'>, namespace: string) => ObjectPeerEngine<'audio'>;
};
type PendingRpc = {
  nonce: string; expected: string; current: () => boolean;
  resolve: (value: any) => void; reject: (error: Error) => void;
};
type SignalAssembly = { id: string; next: number; total: number; text: string; deadline: number; current: () => boolean };

/** Archive-only control, permission and object lane. Existing programme engines are untouched. */
export function createAudioArchiveTransport(options: TransportOptions) {
  const { session, store } = options;
  const scope: ArchiveScope = { roomId: session.roomId, sourceKey: session.sourceKey };
  const budget = createArchiveWorkBudget();
  const pending = new Map<string, PendingRpc>();
  const incoming = new Set<string>();
  const seen = new Map<string, number>();
  const cursors = new Map<string, { peer: string; group: ArchiveGroup; revision: number; until: number; current: () => boolean }>();
  const bindings = new Map<string, NonNullable<ReturnType<AudioArchiveSession['bindArchive']>>>();
  const laneReadiness = new Map<string, boolean>();
  const linkTokens = new Map<string, object>();
  const assemblies = new Map<string, SignalAssembly>();
  const pushPeers = new Map<string, () => boolean>();
  const peerInterests = new Map<string, {current:()=>boolean;groups:ArchiveGroup[]}>();
  let localInterests: ArchiveGroup[] = [];
  const proofVersions = new Map<string, number>();
  let proofChecks = 0, proofSerial = 0, pushChecks = 0;
  const hints = new Map<string, { current: () => boolean; pending: Map<string, object>; lastSent: number; lastReceived: number; pushTokens:number; pushUpdatedAt:number; timer?: ReturnType<typeof setTimeout> }>();
  const signalOut = new Map<string, { frames: { message: object; current: () => boolean }[]; deadline: number; timer?: ReturnType<typeof setTimeout> }>();
  let closed = false, receiving = false;
  let engine: ObjectPeerEngine<'audio'>;
  const engineLoads = new Set<string>();
  const operations = new Set<AbortController>();
  const receivePermits = new Map<string, { hash: string; current: () => boolean }>();
  const currentChat = (peer: string, incarnation: number, chatGeneration: number) => {
    const p = session.peer(peer);
    return !closed && session.currentForNetwork() && !!p && p.chatReady &&
      p.incarnation === incarnation && p.chatGeneration === chatGeneration;
  };
  function chatFence(peer: string) {
    const p = session.peer(peer);
    if (!p?.chatReady) return () => false;
    return () => currentChat(peer, p.incarnation, p.chatGeneration);
  }
  function send(peer: string, message: unknown, current: () => boolean): boolean {
    try {
      const raw = JSON.stringify(message);
      return current() && new TextEncoder().encode(raw).length <= 4096 && options.sendChat(peer, raw, current);
    } catch { return false; }
  }
  function encodeSignal(peer: string, data: unknown, engineCurrent?: () => boolean) {
    const binding = bindings.get(peer), chat = chatFence(peer);
    const current = () => chat() && !!binding && binding.current() && (!engineCurrent || engineCurrent());
    const raw = new TextEncoder().encode(JSON.stringify(data));
    if (raw.length > 48000 || !current()) return;
    let binary = '';
    for (const byte of raw) binary += String.fromCharCode(byte);
    const text = btoa(binary), total = Math.ceil(text.length / 2000), signalId = randomId();
    if (!total || total > 32) return;
    let queue = signalOut.get(peer);
    if (!queue) { queue = { frames: [], deadline: Date.now() + 5000 }; signalOut.set(peer, queue); }
    if (queue.frames.length + total > 64) { engine.closePeer(peer); return; }
    for (let part = 0; part < total; part++) queue.frames.push({ current, message: {
      type: PREFIX + 'signal', version: 1, id: signalId, part, total,
      data: text.slice(part * 2000, (part + 1) * 2000) } });
    const owned = queue;
    const pump = () => {
      owned.timer = undefined;
      if (closed || signalOut.get(peer) !== owned) return;
      while (owned.frames.length) {
        const next = owned.frames[0];
        if (!next.current()) { owned.frames.shift(); continue; }
        if (Date.now() >= owned.deadline) { signalOut.delete(peer); engine.closePeer(peer); return; }
        if (!send(peer, next.message, next.current)) { owned.timer = setTimeout(pump, 20); return; }
        owned.frames.shift();
      }
      signalOut.delete(peer);
    };
    if (owned.timer === undefined) owned.timer = setTimeout(pump, 0);
  }
  let room: ReturnType<typeof createAudioArchiveRoom>;
  function ensureLane(peer: string) {
    if (!room.mutual(peer)) return false;
    let binding = bindings.get(peer);
    if (binding && binding.current()) return true;
    if (binding) { bindings.delete(peer); laneReadiness.delete(peer); linkTokens.delete(peer); engine.closePeer(peer); }
    binding = session.bindArchive(peer) ?? undefined;
    if (!binding) return false;
    bindings.set(peer, binding); laneReadiness.delete(peer);
    void engine.connect(peer, session.selfId < peer).catch(() => { if (binding!.current()) binding!.ready(false); });
    return true;
  }
  room = createAudioArchiveRoom({ session, store, deletionGeneration: options.deletionGeneration,
    sendChat: options.sendChat, workBudget: budget, onMutualCapability: peer => { ensureLane(peer); },
    onPermitRetired: (peer, hash) => { engine?.revokeServe(peer, hash); } });
  const engineOptions: ObjectPeerOptions<'audio'> = {
    selfId: session.selfId, roomId: session.roomId, iceServers: options.iceServers,
    sharedSender: options.sharedSender, dataSendClass: 'essential', maxObjectBytes: 512 * 1024,
    maxCacheBytes: 1024 * 1024, cacheTtlMs: 12000, expireInit: true,
    sendSignal: (peer, data, current) => encodeSignal(peer, data, current),
    onState: () => {},
    onLinkCreated: (peer, token) => { if (bindings.get(peer)?.current()) linkTokens.set(peer, token); },
    onLinkClosed: (peer, token) => { if (linkTokens.get(peer) !== token) return; linkTokens.delete(peer); bindings.get(peer)?.ready(false); bindings.delete(peer); laneReadiness.delete(peer); },
    onDataReady: (peer, ready, token) => { if (linkTokens.get(peer) !== token || !bindings.get(peer)?.current() || !ready && !laneReadiness.get(peer) || laneReadiness.get(peer) === ready) return; if (bindings.get(peer)?.ready(ready)) laneReadiness.set(peer, ready); },
    canServeHash: (hash, peer) => !!room.captureServe(peer, hash),
    captureReceive: (hash, peer) => { const permit = receivePermits.get(peer); return permit?.hash === hash ? permit.current : null; },
    captureServe: (hash, peer, phase) => {
      const permit = room.captureServe(peer, hash, phase);
      if (!permit) return null;
      return { current: permit.current, accepts: d => permit.accepts(d as ObjectDescriptorV2), acquire: () => room.acquireServing(permit) };
    },
    loadObject: async (hash, peer) => {
      const permit = room.captureServe(peer, hash);
      if (!permit?.current() || engineLoads.has(peer) || engineLoads.size >= 2) return undefined;
      const releaseHold = room.retain(permit);
      if (!releaseHold) return undefined;
      engineLoads.add(peer);
      const controller = new AbortController(); operations.add(controller);
      const timeout = setTimeout(() => controller.abort(), 5000);
      const check = setInterval(() => { if (!permit.current()) controller.abort(); }, 50);
      controller.signal.addEventListener('abort', () => clearInterval(check), { once: true });
      let handed = false;
      const work = (async () => {
        try {
          const sequence = permit.descriptor.kind === 'init' ? 0 : permit.descriptor.sequence;
          const value = await store.loadVerified(scope, permit.record.group, sequence, options.deletionGeneration, controller.signal);
          if (controller.signal.aborted || !permit.current() || !value || !permit.accepts(value.object.descriptor)) return undefined;
          handed = true;
          return { ...value.object, release: releaseHold } as { descriptor: WireDescriptor<'audio'>; bytes: Uint8Array; release: () => void };
        } finally { clearTimeout(timeout); clearInterval(check); operations.delete(controller); engineLoads.delete(peer); if (!handed) releaseHold(); }
      })();
      try { return await settleOnAbort(work, controller.signal); } catch { void work.then(value => value?.release(), () => {}); return undefined; }
    },
  };
  engine = options.engineFactory ? options.engineFactory(engineOptions, PREFIX + '1-') :
    createObjectPeerEngine(engineOptions, 'audio', PREFIX + '1-');

  function forgetHints(peer: string) {
    pushPeers.delete(peer);peerInterests.delete(peer);
    const state = hints.get(peer);
    if (state?.timer) clearTimeout(state.timer);
    hints.delete(peer);
  }
  function rememberHints(peer: string) {
    for (const [id, value] of hints) if (!value.current()) forgetHints(id);
    const old = hints.get(peer);
    if (old?.current()) return old;
    if (old) forgetHints(peer);
    const current = chatFence(peer);
    if (!current() || hints.size >= 7) return undefined;
    const state = { current, pending: new Map<string, object>(), lastSent: 0, lastReceived: 0, pushTokens:6, pushUpdatedAt:Date.now(),
      timer: undefined as ReturnType<typeof setTimeout> | undefined };
    hints.set(peer, state);
    return state;
  }
  function queueHint(peer: string, hint: {type: string; version: 1; group: ArchiveGroup; sequence: number; proofDigest: string; record?: ArchiveRecord}) {
    const state = rememberHints(peer);
    if (!state || !room.mutual(peer)) return;
    const key = JSON.stringify([hint.group.recordingId, hint.group.profile, hint.group.epochId, ...(hint.record ? [hint.sequence] : [])]);
    if (!state.pending.has(key) && state.pending.size >= 6) return;
    state.pending.set(key, hint);
    const pump = () => {
      state.timer = undefined;
      if (closed || hints.get(peer) !== state || !state.current() || !room.mutual(peer)) { forgetHints(peer); return; }
      const first = state.pending.entries().next().value as [string, object] | undefined;
      if (!first) return;
      const delay = Math.max(0, state.lastSent + 250 - Date.now());
      if (delay) { state.timer = setTimeout(pump, delay); return; }
      const current = () => !closed && hints.get(peer) === state && state.current() && room.mutual(peer);
      if (!send(peer, first[1], current)) { state.timer = setTimeout(pump, 250); return; }
      state.pending.delete(first[0]); state.lastSent = Date.now();
      if (state.pending.size) state.timer = setTimeout(pump, 250);
    };
    if (!state.timer) state.timer = setTimeout(pump, Math.max(0, state.lastSent + 250 - Date.now()));
  }
  async function announceProof(raw: ArchiveRecord, proofDigest: string): Promise<boolean> {
    if (closed) return false;
    const controller = new AbortController(); operations.add(controller);
    const timer = setTimeout(() => controller.abort(), 5000);
    const work = (async (): Promise<boolean> => {
      let reserved = false;
      try {
        if (closed || !session.currentForNetwork() || !digestId(proofDigest)) return false;
        const record = verifyArchiveRecord(raw, scope);
        if (record.policy.roomExpiresAtMs !== session.expiresAtMs || record.policy.forward !== 'members-until-expiry') return false;
        const media = record.type === 'same-end-audio-archive' ? record.media[0] : record.final;
        if (!media || proofChecks >= 6) return false;
        const groupId = JSON.stringify([record.group.recordingId, record.group.profile, record.group.epochId]);
        if (!proofVersions.has(groupId) && proofVersions.size >= 6) return false;
        proofVersions.set(groupId, ++proofSerial);
        proofChecks++; reserved = true;
        if (await archiveRecordDigest(record) !== proofDigest || controller.signal.aborted || closed || !session.currentForNetwork()) return false;
        const saved = await store.getVerifiedRecord(scope, proofDigest, options.deletionGeneration, controller.signal);
        if (controller.signal.aborted || closed || !session.currentForNetwork() ||
            !saved || !same(saved, record)) return false;
        const hint = { type: 'audio-archive-proof-available', version: 1 as const,
          group: record.group, sequence: media[0], proofDigest };
        for (const peer of [...hints.keys()]) {
          const push = pushPeers.get(peer),interest=peerInterests.get(peer);
          if(interest?.current() && !interest.groups.some(group=>same(group,record.group)))continue;
          const candidate = {...hint, type: PREFIX + 'proof-push', record};
          if (push?.() && new TextEncoder().encode(JSON.stringify(candidate)).length <= 4096)
            queueHint(peer, candidate);
          else queueHint(peer, hint);
        }
        return true;
      } catch { return false; }
      finally { if (reserved) proofChecks--; clearTimeout(timer); operations.delete(controller); }
    })();
    try { return await settleOnAbort(work, controller.signal); } catch { return false; }
  }
  function sendInterest(peer:string){
    if(!options.onProofPush||!localInterests.length)return;
    const current=chatFence(peer);send(peer,{type:PREFIX+'proof-interest',version:1,groups:localInterests},current);
  }
  function setProofInterest(group:ArchiveGroup){
    if(!options.onProofPush||!validGroup(group))return;
    if(localInterests.length&&localInterests[0].recordingId!==group.recordingId)localInterests=[];
    if(localInterests.some(existing=>same(existing,group)))return;
    if(localInterests.length>=2)localInterests.shift();
    localInterests.push({...group});for(const peer of hints.keys())sendInterest(peer);
  }
  function announcePush(peer:string) { if(options.onProofPush){const current=chatFence(peer);send(peer,{type:PREFIX+'proof-push-cap',version:1,supported:true},current);sendInterest(peer)} }
  function announce(peer: string) { const sent = room.announce(peer); if (sent) {rememberHints(peer);announcePush(peer)} return sent; }
  function response(peer: string, request: any, type: string, body: object, current: () => boolean) {
    return send(peer, { type: PREFIX + type, version: 1, nonce: request.nonce,
      requester: peer, supplier: session.selfId, ...body }, current);
  }
  function request(peer: string, type: string, expected: string, body: object): Promise<any> {
    if (pending.has(peer) || !room.mutual(peer)) return Promise.reject(Error('Archive request busy'));
    const lease = session.lease(peer, 'receive', 5000);
    if (!lease) return Promise.reject(Error('Archive lane unavailable'));
    const nonce = randomId(), current = () => !closed && lease.current();
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (error?: Error, value?: any) => {
        if (done) return; done = true; clearTimeout(timer); clearInterval(check);
        if (pending.get(peer)?.nonce === nonce) pending.delete(peer);
        error ? reject(error) : resolve(value);
      };
      const timer = setTimeout(() => finish(Error('Archive request timed out')), 5000);
      const check = setInterval(() => { if (!current()) finish(Error('Archive request stale')); }, 50);
      pending.set(peer, { nonce, expected: PREFIX + expected, current,
        resolve: value => finish(undefined, { message: value, current }), reject: error => finish(error) });
      if (!send(peer, { type: PREFIX + type, version: 1, nonce, requester: session.selfId, supplier: peer, ...body }, current))
        finish(Error('Archive request unavailable'));
    });
  }
  async function discover(peer: string, cursor: string | null = null) {
    if (!(cursor === null || id(cursor))) throw Error('Invalid archive cursor');
    const reply = await request(peer, 'discover', 'groups', { cursor }), result = reply.message;
    if (!reply.current()) throw Error('Archive request stale');
    if (!exact(result, ['type','version','nonce','requester','supplier','items','next']) ||
        !Array.isArray(result.items) || result.items.length > 4 || !(result.next === null || id(result.next)) ||
        result.items.some((x: any) => !exact(x, ['group','firstSequence','lastSequence']) || !validGroup(x.group) ||
          !integer(x.firstSequence) || !integer(x.lastSequence) || x.lastSequence < x.firstSequence)) throw Error('Invalid archive groups');
    return { items: result.items as {group:ArchiveGroup; firstSequence:number; lastSequence:number}[], next: result.next as string | null };
  }
  async function coverage(peer: string, group: ArchiveGroup, fromSequence: number) {
    if (!validGroup(group) || !integer(fromSequence)) throw Error('Invalid archive coverage query');
    const reply = await request(peer, 'coverage', 'coverage-page', { group, fromSequence }), result = reply.message;
    if (!reply.current()) throw Error('Archive request stale');
    if (!exact(result, ['type','version','nonce','requester','supplier','group','items','nextSequence']) || !same(result.group, group) ||
        !Array.isArray(result.items) || result.items.length > 8 || !(result.nextSequence === null || integer(result.nextSequence)) ||
        result.items.some((x: any) => x.kind === 'media' ? !exact(x,['kind','sequence','proofDigest']) || !integer(x.sequence) || !digestId(x.proofDigest) :
          x.kind === 'terminal' ? !exact(x,['kind','proofDigest']) || !digestId(x.proofDigest) : true)) throw Error('Invalid archive coverage');
    let previous = fromSequence - 1, terminal = false;
    for (const item of result.items) {
      if (item.kind === 'terminal') { if (terminal) throw Error('Invalid archive coverage order'); terminal = true; }
      else { if (terminal || item.sequence <= previous) throw Error('Invalid archive coverage order'); previous = item.sequence; }
    }
    if (result.nextSequence !== null && result.nextSequence <= previous) throw Error('Invalid archive continuation');
    return { items: result.items, nextSequence: result.nextSequence as number | null };
  }
  async function getProof(peer: string, proofDigest: string) {
    if (!digestId(proofDigest)) throw Error('Invalid archive proof digest');
    const reply = await request(peer, 'proof-request', 'proof', { proofDigest }), result = reply.message;
    if (!reply.current()) throw Error('Archive request stale');
    if (!exact(result, ['type','version','nonce','requester','supplier','record'])) throw Error('Invalid archive proof');
    const record = verifyArchiveRecord(result.record, scope);
    if (record.policy.roomExpiresAtMs !== session.expiresAtMs || record.policy.forward !== 'members-until-expiry' ||
        await archiveRecordDigest(record) !== proofDigest || !reply.current()) throw Error('Archive proof rejected');
    return record;
  }
  async function fetchObject(peer: string, proofDigest: string, kind: 'init' | 'media') {
    if (receiving) throw Error('Archive receiver busy');
    if (kind !== 'init' && kind !== 'media') throw Error('Invalid archive object kind');
    receiving = true;
    let offer: any, quarantine: Promise<unknown> | undefined, reservation: ReturnType<WorkBudget['reserve']> = null;
    try {
      const record = await getProof(peer, proofDigest);
      const descriptor = kind === 'init' ? archiveRecordDescriptors(record).init : archiveRecordDescriptors(record).media;
      if (!descriptor || kind === 'media' && record.type !== 'same-end-audio-archive')
        throw Error('Archive object unavailable');
      reservation = budget.reserve(descriptor.lengthBytes);
      if (!reservation) throw Error('Archive working budget exceeded');
      const reply = await request(peer, 'object-request', 'object-offer', { proofDigest, kind });
      if (!reply.current()) throw Error('Archive request stale');
      offer = reply.message;
      if (!exact(offer, ['type','version','nonce','requester','supplier','proofDigest','kind','expiresAtMs']) ||
          offer.proofDigest !== proofDigest || offer.kind !== kind || !Number.isSafeInteger(offer.expiresAtMs) ||
          offer.expiresAtMs <= Date.now() || offer.expiresAtMs > session.expiresAtMs || offer.expiresAtMs > Date.now() + 12000)
        throw Error('Invalid archive offer');
      const lease = session.lease(peer, 'receive', Math.min(12000, offer.expiresAtMs - Date.now()));
      if (!lease) throw Error('Archive permission expired');
      const controller = new AbortController(); operations.add(controller);
      const receivePermit = { hash: descriptor.infoHash, current: () => !controller.signal.aborted && lease.current() && Date.now() < offer.expiresAtMs };
      receivePermits.set(peer, receivePermit);
      const check = setInterval(() => { if (!lease.current() || Date.now() >= offer.expiresAtMs) controller.abort(); }, 25);
      const timeout = setTimeout(() => controller.abort(), Math.max(1, offer.expiresAtMs - Date.now()));
      try {
        const fetching = engine.fetch(descriptor as WireDescriptor<'audio'>, [peer], controller.signal);
        let bytes: Uint8Array;
        try { bytes = await settleOnAbort(fetching, controller.signal); } catch (error) { if (controller.signal.aborted) quarantine = fetching; throw error; }
        if (!lease.current() || Date.now() >= offer.expiresAtMs || controller.signal.aborted) throw Error('Archive transfer stale');
        const object: ArchiveObject = { descriptor, bytes };
        const committing = store.commitVerifiedRecordAndRefs(scope, record, [object], options.deletionGeneration);
        let committed;
        try { committed = await settleOnAbort(committing, controller.signal); } catch (error) { if (controller.signal.aborted) quarantine = committing; throw error; }
        if (!lease.current() || Date.now() >= offer.expiresAtMs || controller.signal.aborted) throw Error('Archive transfer stale');
        if (committed !== 'committed' && committed !== 'idempotent') throw Error('Archive commit ' + committed);
        return { record, object, result: committed };
      } finally { operations.delete(controller); if (receivePermits.get(peer) === receivePermit) receivePermits.delete(peer); clearInterval(check); clearTimeout(timeout); }
    } finally {
      if (offer?.nonce) {
        const current = chatFence(peer);
        send(peer, { type: PREFIX + 'release', version: 1, nonce: offer.nonce,
          requester: session.selfId, supplier: peer }, current);
      }
      if (quarantine) void quarantine.then(() => { reservation?.release(); receiving = false; }, () => { reservation?.release(); receiving = false; });
      else { reservation?.release(); receiving = false; }
    }
  }
  async function handleRequest(peer: string, msg: any) {
    const lease = session.lease(peer, 'serve', 5000);
    if (!lease || !room.mutual(peer)) return;
    const current = () => !closed && lease.current();
    if (incoming.has(peer)) { response(peer, msg, 'unavailable', { reason: 'busy' }, current); return; }
    const now = Date.now();
    for (const [key, until] of seen) if (until <= now) seen.delete(key);
    for (const [key, cursor] of cursors) if (cursor.until <= now) cursors.delete(key);
    const nonceKey = JSON.stringify([peer, msg.nonce]);
    if (seen.has(nonceKey) || seen.size >= 128) return;
    seen.set(nonceKey, now + 30000);
    incoming.add(peer);
    const controller = new AbortController(); operations.add(controller);
    const timeout = setTimeout(() => controller.abort(), 5000);
    const still = () => current() && !controller.signal.aborted;
    const work = (async () => {
    try {
      if (msg.type === PREFIX + 'discover' && exact(msg,['type','version','nonce','requester','supplier','cursor']) && (msg.cursor === null || id(msg.cursor))) {
        let after: ArchiveGroup | null = null, revision: number | undefined;
        if (msg.cursor !== null) {
          const cursor = cursors.get(msg.cursor);
          cursors.delete(msg.cursor);
          if (!cursor || cursor.peer !== peer || cursor.until <= now || !cursor.current()) throw Error('Stale cursor');
          after = cursor.group; revision = cursor.revision;
        }
        const page = await store.discoverPage(scope, after, 4);
        if (!still() || revision !== undefined && page.inventoryRevision !== revision) return;
        let next: string | null = null;
        if (page.next) {
          if ([...cursors.values()].filter(x => x.peer === peer).length >= 8) throw Error('Cursor capacity');
          next = randomId(); cursors.set(next, { peer, group: page.next, revision: page.inventoryRevision, until: Date.now() + 12000, current });
        }
        response(peer, msg, 'groups', { items: page.groups, next }, still);
      } else if (msg.type === PREFIX + 'coverage' && exact(msg,['type','version','nonce','requester','supplier','group','fromSequence']) && validGroup(msg.group) && integer(msg.fromSequence)) {
        const page = await store.coverage(scope, msg.group, msg.fromSequence, 8);
        if (still()) response(peer, msg, 'coverage-page', { group: msg.group, items: page.items, nextSequence: page.nextSequence }, still);
      } else if (msg.type === PREFIX + 'proof-request' && exact(msg,['type','version','nonce','requester','supplier','proofDigest']) && digestId(msg.proofDigest)) {
        const record = await store.getVerifiedRecord(scope, msg.proofDigest, options.deletionGeneration, controller.signal);
        if (still() && record && record.policy.roomExpiresAtMs === session.expiresAtMs && await archiveRecordDigest(record) === msg.proofDigest && still())
          response(peer, msg, 'proof', { record }, still);
        else if (still()) response(peer, msg, 'unavailable', { reason: 'missing' }, still);
      } else if (msg.type === PREFIX + 'object-request' && exact(msg,['type','version','nonce','requester','supplier','proofDigest','kind']) && digestId(msg.proofDigest) && ['init','media'].includes(msg.kind)) {
        const permit = await room.prepareServe(peer, msg.nonce, msg.proofDigest, msg.kind);
        if (!still()) { if (permit) room.release(peer, permit); return; }
        if (!permit) {
          if (permit) room.release(peer, permit);
          response(peer, msg, 'unavailable', { reason: 'missing' }, still); return;
        }
        if (!response(peer, msg, 'object-offer', { proofDigest: msg.proofDigest, kind: msg.kind, expiresAtMs: permit.expiresAtMs }, () => still() && permit.current()))
          room.release(peer, permit);
      }
    } catch { if (still()) response(peer, msg, 'unavailable', { reason: 'missing' }, still); }
    finally { clearTimeout(timeout); operations.delete(controller); incoming.delete(peer); }
    })();
    try { await settleOnAbort(work, controller.signal); } catch { /* Underlying storage remains charged until it settles. */ }
  }
  function receiveSignal(peer: string, msg: any) {
    if (!exact(msg,['type','version','id','part','total','data']) || !id(msg.id) || !Number.isInteger(msg.part) ||
        !Number.isInteger(msg.total) || msg.total < 1 || msg.total > 32 || msg.part < 0 || msg.part >= msg.total ||
        typeof msg.data !== 'string' || msg.data.length > 2000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(msg.data) || !ensureLane(peer)) return;
    let state = assemblies.get(peer);
    if (msg.part === 0) { const binding = bindings.get(peer), chat = chatFence(peer); state = { id: msg.id, next: 0, total: msg.total, text: '', deadline: Date.now() + 5000, current: () => chat() && !!binding && binding.current() }; }
    if (!state || state.id !== msg.id || state.total !== msg.total || state.next !== msg.part || state.deadline <= Date.now() || !state.current()) { assemblies.delete(peer); return; }
    state.text += msg.data; state.next++; assemblies.set(peer, state);
    if (state.next !== state.total) return;
    assemblies.delete(peer);
    try {
      const binary = atob(state.text), bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
      if (bytes.byteLength > 48000) return;
      const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      const binding = bindings.get(peer), current = chatFence(peer);
      if (binding?.current() && current()) void engine.handleSignal(peer, data).catch(() => { if (binding.current()) engine.closePeer(peer); });
    } catch { /* Invalid signal is ignored. */ }
  }
  function receiveChat(peer: string, raw: string): boolean {
    if (closed || typeof raw !== 'string' || new TextEncoder().encode(raw).length > 4096 || !chatFence(peer)()) return false;
    let msg: any;
    try { msg = JSON.parse(raw); } catch { return false; }
    if (!msg || typeof msg.type !== 'string' || msg.version !== 1) return false;
    if (msg.type === PREFIX + 'proof-push-cap') {
      if (!exact(msg,['type','version','supported']) || msg.supported !== true) return false;
      const state=rememberHints(peer);if(!state)return false;pushPeers.set(peer,state.current);return true;
    }
    if (msg.type === PREFIX + 'proof-interest') {
      if(!exact(msg,['type','version','groups'])||!Array.isArray(msg.groups)||msg.groups.length<1||msg.groups.length>2||msg.groups.some((group:unknown)=>!validGroup(group))||msg.groups.some((group:ArchiveGroup)=>group.recordingId!==msg.groups[0].recordingId)||(msg.groups.length===2&&same(msg.groups[0],msg.groups[1])))return false;
      const state=rememberHints(peer);if(!state)return false;
      const groups=msg.groups.map((group:ArchiveGroup)=>({...group}));peerInterests.set(peer,{current:state.current,groups});
      for(const [key,value] of state.pending){const queued=value as {group?:ArchiveGroup};if(queued.group&&!groups.some((group:ArchiveGroup)=>same(group,queued.group)))state.pending.delete(key)}
      return true;
    }
    if (msg.type === PREFIX + 'proof-push') {
      if (!options.onProofPush || !exact(msg,['type','version','group','sequence','proofDigest','record']) || !validGroup(msg.group) || !integer(msg.sequence) || !digestId(msg.proofDigest) || !room.mutual(peer)) return false;
      const state=rememberHints(peer),now=Date.now();if(!state || !state.current())return false;
      state.pushTokens=Math.min(6,state.pushTokens+Math.max(0,now-state.pushUpdatedAt)/250);state.pushUpdatedAt=now;
      if(state.pushTokens<1)return true;
      if(pushChecks>=6)return false;
      // Permit a small jitter burst while limiting sustained verification to four per second.
      state.pushTokens--;pushChecks++;
      try {
        const record=verifyArchiveRecord(msg.record,scope);
        const media=record.type==='same-end-audio-archive'?record.media[0]:record.final;
        if(record.policy.roomExpiresAtMs!==session.expiresAtMs || record.policy.forward!=='members-until-expiry' || !media || media[0]!==msg.sequence || !same(record.group,msg.group)){pushChecks--;return false}
        const current=state.current;
        void archiveRecordDigest(record).then(digest=>{
          if(digest===msg.proofDigest && !closed && hints.get(peer)===state && current() && room.mutual(peer))
            try { options.onProofPush?.(peer,record) } catch { /* Observer cannot grant authority. */ }
        }).catch(()=>{}).finally(()=>{pushChecks--});
        return true;
      } catch { pushChecks--;return false; }
    }
    if (msg.type === 'audio-archive-proof-available') {
      if (!exact(msg, ['type','version','group','sequence','proofDigest']) || !validGroup(msg.group) ||
          !integer(msg.sequence) || !digestId(msg.proofDigest) || !room.mutual(peer)) return false;
      const state = rememberHints(peer), now = Date.now();
      if (!state || !state.current()) return false;
      if (now - state.lastReceived < 250) return true;
      state.lastReceived = now;
      try { options.onProofHint?.(peer, { group: msg.group, sequence: msg.sequence, proofDigest: msg.proofDigest }); } catch { /* Observer cannot grant authority. */ }
      return true;
    }
    if (!msg.type.startsWith(PREFIX)) return false;
    if (msg.type === PREFIX + 'cap') { const accepted = room.acceptCapability(peer, raw); if (accepted) {rememberHints(peer);announcePush(peer)} return accepted; }
    if (!room.mutual(peer)) return false;
    if (msg.type === PREFIX + 'signal') { receiveSignal(peer, msg); return true; }
    if (msg.type === PREFIX + 'release' && exact(msg,['type','version','nonce','requester','supplier']) &&
        msg.requester === peer && msg.supplier === session.selfId && id(msg.nonce)) {
      // Release is nonce-scoped; a missing or already retired offer is harmless.
      room.releaseNonce(peer, msg.nonce);
      return true;
    }
    if (!id(msg.nonce)) return false;
    if (msg.requester === session.selfId && msg.supplier === peer) {
      const entry = pending.get(peer);
      if (!entry || entry.nonce !== msg.nonce || !entry.current()) return true;
      if (msg.type === PREFIX + 'unavailable' && exact(msg,['type','version','nonce','requester','supplier','reason']) && ['missing','busy','stale'].includes(msg.reason)) entry.reject(Error('Archive supplier unavailable'));
      else if (msg.type === entry.expected) entry.resolve(msg);
      return true;
    }
    if (msg.requester === peer && msg.supplier === session.selfId) { void handleRequest(peer, msg); return true; }
    return false;
  }
  function forgetPeer(peer: string) {
    pushPeers.delete(peer);peerInterests.delete(peer);forgetHints(peer);
    pending.get(peer)?.reject(Error('Archive peer departed'));
    const queued = signalOut.get(peer);
    if (queued?.timer) clearTimeout(queued.timer);
    signalOut.delete(peer); assemblies.delete(peer); receivePermits.delete(peer);
    for (const [key, cursor] of cursors) if (cursor.peer === peer) cursors.delete(key);
    room.forgetPeer(peer);
    bindings.get(peer)?.ready(false); bindings.delete(peer); laneReadiness.delete(peer); linkTokens.delete(peer);
    engine.closePeer(peer); session.forgetPeer(peer);
  }
  function close() {
    if (closed) return;
    closed = true;
    for (const op of operations) op.abort();
    for (const entry of pending.values()) entry.reject(Error('Archive transport closed'));
    pending.clear(); for (const peer of [...hints.keys()]) forgetHints(peer); room.close(); engine.close(); for (const q of signalOut.values()) if (q.timer) clearTimeout(q.timer); signalOut.clear(); pushPeers.clear(); peerInterests.clear();localInterests=[]; proofVersions.clear(); bindings.clear(); laneReadiness.clear(); linkTokens.clear(); receivePermits.clear(); assemblies.clear(); cursors.clear(); seen.clear();
  }
  return { announce, announceProof, setProofInterest, receiveChat, discover, coverage, getProof, fetchObject, forgetPeer, close, workingUsage: room.workingUsage };
}
