import { packAudioHead, verifyCompactAudioHead } from './compact-live-audio-head';
import {randomKey} from './authority';
import {createAudioHistoryArchive} from './live-audio-history-archive';
import {AudioHistoryGone,historyDescriptors,signHistoryGrant,signHistoryUnavailable,validateHistoryQuery,validateHistoryRequest,verifyHistoryGrant,verifyHistoryUnavailable,type HistoryGrant,type HistoryProfile,type HistoryQuery,type HistoryRequest} from './live-audio-history-contract';
import {assertProgrammeAudioMediaEnvelope} from './programme-audio-envelope';
import type {SharedSendArbiter} from './shared-send-arbiter';
import {PeerFetchUnavailable} from './peer-fetch-errors';
import { createObjectPeerEngine, isCleanPeerFetchAbort } from './peer-engine';
import { LIVE_AUDIO_CONFIG, LIVE_AUDIO_MIME, LIVE_AUDIO_WINDOW, signAudioHead, verifyAudioHead, type LiveAudioHead } from './live-audio-contract';
import type { StreamingAudioObject } from './experimental-audio';
import type { AudioTimebase } from './audio-mp4-timing';
import type { ObjectDescriptorV2 } from './contracts-v2';
import type { ArchiveGroup } from './audio-archive-contract';
import type { PeerDeliveryObservation } from './contracts';
import {createRenditionSubscriptions} from './live-audio-rendition-room';
import {createLiveAudioRenditionHeads} from './live-audio-rendition-heads';
import {expandAudioRenditionDescriptor, LIVE_AUDIO_MONO_CONFIG, type AudioRenditionHead, type AudioRenditionProfile} from './live-audio-rendition-contract';
import {createLiveAudioRenditionPublisher} from './live-audio-rendition-publisher';
// Read caller-controlled fields once, then use only the bounded owned snapshot.
const audioByteLength = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), 'byteLength')!.get!;
function snapshotSourceAudio(object: StreamingAudioObject): StreamingAudioObject {
    const kind = object.kind, sequence = object.sequence, input = object.bytes;
    if ((kind !== 'init' && kind !== 'media') || !(input instanceof Uint8Array)) throw Error('Invalid audio object');
    const length = audioByteLength.call(input) as number;
    if (length > (kind === 'init' ? 256 * 1024 : 512 * 1024)) throw Error('Audio publishing queue full');
    const bytes = new Uint8Array(length);
    Uint8Array.prototype.set.call(bytes, input);
    const sourceMap = object.mapping, sourceFragment = object.fragment;
    const mapping = {...sourceMap}, fragment = sourceFragment ? {...sourceFragment} : undefined;
    return {kind, sequence, bytes, mapping, fragment};
}
type Options = {
    sharedSender?: SharedSendArbiter;
    selfId: string;
    roomId: string;
    sourceKey: string;
    iceServers: RTCIceServer[];
    privateKey?: CryptoKey;
    send: (id: string, raw: string) => boolean;
    current: () => boolean;
    canForward: () => boolean;
    onHead?: (head: LiveAudioHead) => void;
    onChange?: () => void;
    onDelivery?: (event: PeerDeliveryObservation) => void;
    /** Opt in only when the caller can consume rendition heads. Legacy wire is otherwise unchanged. */
    enableRenditions?: boolean;
    /** Negotiate an independent transport projection of signed v1 legacy heads. */
    compactAudioHeads?: boolean;
    /** Pace repeated legacy heads while another live delivery needs the uplink. */
    legacyHeadIntervalMs?: () => number;
    onRenditionHead?: (head: AudioRenditionHead) => void;
    onRenditionError?: (profile: AudioRenditionProfile, error: unknown) => void;
    /** Bytes are borrowed only during this synchronous callback; copy under the archive budget. */
    onPublishedArchiveObject?: (object: {group: ArchiveGroup; map: AudioTimebase; descriptor: ObjectDescriptorV2; bytes: Uint8Array}, producerCurrent: () => boolean) => void;
    onArchiveTerminal?: (group: ArchiveGroup, map: AudioTimebase, initDescriptor: ObjectDescriptorV2, finalDescriptor: ObjectDescriptorV2 | null, state: 'ended' | 'error', producerCurrent: () => boolean) => void;
    /** Received authenticated-chat audio payload bytes, including duplicate heads; excludes IP/RTC overhead. */
    onControlReceived?: (bytes: number) => void;
    now?: () => number;
    clock?: () => number;
    setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
    clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
};
type AdvertisedLegacyWindow = {epoch:string; sequence:number; expiresAtMs:number; until:number; hashes:string[]};
type Peer = {
    hello: boolean;
    compactHeads?: boolean;
    compactEpoch?: string;
    compactFallbackAt?: number;
    compactReceiveDisabled?: boolean;
    headRetries: Map<string, {raw:string; nextAt:number|null}>;
    helloAttempt: number;
    helloRetry?: {nextAt: number | null; generation: number};
    compactHelloRetry?: Peer['helloRetry'];
    compactHelloRetries?: number;
    connected: boolean;
    generation: number;
    round: number;
    attempts: number;
    nextRetry: number;
    localRecoveries: number;
    localRecovery?: {nextAt:number|null; generation:number; round:number};
    lastPathReset: number;
    headReplyAt: number;
    legacyReply?: {lastAt:number; epoch:string; sequence:number; demandUntil:number; startUntil:number; windows:AdvertisedLegacyWindow[]; timer?:ReturnType<typeof setTimeout>};
    headReplyTimer?: ReturnType<typeof setTimeout>;
    renditionReplies: Partial<Record<AudioRenditionProfile, {lastAt:number; lastKey:string; lastTerminalKey?:string; timer?:ReturnType<typeof setTimeout>}>>;
};
const enc = new TextEncoder();
// Bounds apply only to already-authorized receiver fetches.
const MAX_FETCH_LEASES = 2, MAX_FETCH_LEASE_BYTES = 1024 * 1024, FETCH_LEASE_MS = 12000;
// Keep issue times ordered during small corrections; expiry uses the current wall clock.
const MAX_SOURCE_CLOCK_LEAD_MS = 1000;
// Retry rejected admissions and still-current expired metadata via the existing tick.
const HELLO_RETRY_MS = 3000;
// Six half-second fragments provide at least a three-second running window.
const MAX_LEGACY_HEAD_INTERVAL_MS = 2000;
const ADVERTISED_LEGACY_WINDOW_MS = 2 * MAX_LEGACY_HEAD_INTERVAL_MS;
const LEGACY_AUDIO_DEMAND_MS = 8000;
const LEGACY_AUDIO_START_MS = 6000;
const ACTIVE_LEGACY_HEAD_INTERVAL_MS = 1000;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
// Both signed wire versions describe the same flat object with a different key order.
// Compare exact own data fields without evaluating accessors or accepting extra fields.
const sameDescriptor = (a: ObjectDescriptorV2, b: ObjectDescriptorV2) => {
    if (!a || !b || ![Object.prototype, null].includes(Object.getPrototypeOf(b))) return false;
    const left = Object.getOwnPropertyDescriptors(a), right = Object.getOwnPropertyDescriptors(b);
    const keys = Reflect.ownKeys(left);
    return keys.length === Reflect.ownKeys(right).length && keys.every(key => {
        if (typeof key !== 'string') return false;
        const x = left[key], y = right[key];
        return !!y && 'value' in x && 'value' in y && x.enumerable === y.enumerable && x.value === y.value;
    });
};
const exact = (v: any, keys: string[]) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
/** Audio-only peer lane; wire metadata travels through authenticated room chat. */
export function createLiveAudioRoom(o: Options) {
    const now = o.now ?? Date.now, clock = o.clock ?? (() => performance.now()), peers = new Map<string, Peer>(), retained = new Set<string>(), retired = new Set<string>();
    let closed = false, generation = 0, head: LiveAudioHead | undefined, epoch = '', headSeq = 0, map: AudioTimebase | undefined, init: ObjectDescriptorV2 | undefined, media: ObjectDescriptorV2[] = [], pending = 0, pendingBytes = 0, lastEpochTime = 0, finishing = false, expired = false;
    let publishingDone: Promise<void> = Promise.resolve();
    let lastSourceIssuedAtMs = -1;
    const subscriptions = createRenditionSubscriptions();
    const renditionHeads = o.enableRenditions ? createLiveAudioRenditionHeads({roomId: o.roomId, sourceKey: o.sourceKey, now}) : undefined;
    let wantedProfiles: AudioRenditionProfile[] = ['aac96'], priorityProfiles: AudioRenditionProfile[] = ['aac96'];
    let recording: {id: string; issuedAtMs: number} | undefined;
    const retiredRecordings = new Set<string>();
    let lowPending = 0;
    let lowEpoch = '', lowFinishing = false, lowGeneration = 0;
    let lowMap: AudioTimebase | undefined, lowInit: ObjectDescriptorV2 | undefined, lowLast: ObjectDescriptorV2 | undefined;
    const lowOperations = new Set<Promise<unknown>>();
    let fetchLeases = 0, fetchLeaseBytes = 0;
    type FetchCancellation = {reason?: 'deadline' | 'cancel'; valid: () => boolean};
    const fetchControllers = new Map<AbortController, FetchCancellation>();
    const abortFetches = (reason: 'deadline' | 'cancel' = 'cancel') => { for (const [controller, state] of fetchControllers) { if (reason === 'cancel' || !state.reason) state.reason = reason; controller.abort(); } };
    const abortInvalidFetches = (reason: 'deadline' | 'cancel') => { for (const [controller, state] of fetchControllers) if (!state.valid()) { if (reason === 'cancel' || !state.reason) state.reason = reason; controller.abort(); } };
    const setTimer = o.setTimer ?? setTimeout, clearTimer = o.clearTimer ?? clearTimeout;
    const send = (id: string, value: unknown) => { const raw = JSON.stringify(value); return enc.encode(raw).length <= 4096 && o.send(id, raw); };
    const notify = () => { try {
        o.onChange?.();
    }
    catch { } };
    const active = () => !closed && o.current();
    // Archive observers cannot own live publication or mutable source metadata.
    const sourceCurrent = (fence: number, capture: string, rendition?: string, lowFence?: number) => () => {
        try { return active() && generation === fence && epoch === capture && (!rendition || lowEpoch === rendition && lowGeneration === lowFence); } catch { return false; }
    };
    const archiveGroup = (profile: ArchiveGroup['profile'], capture: string, rendition = capture): ArchiveGroup =>
        Object.freeze({recordingId: capture, profile, epochId: rendition});
    const archiveObject = (group: ArchiveGroup, mapping: AudioTimebase, descriptor: ObjectDescriptorV2, bytes: Uint8Array, current: () => boolean) => {
        if (!o.onPublishedArchiveObject || !current()) return;
        const data = {group, map: Object.freeze({...mapping}), descriptor: Object.freeze({...descriptor}), bytes};
        try { o.onPublishedArchiveObject(data, current); } catch { /* Live publication already succeeded. */ }
    };
    const archiveTerminal = (group: ArchiveGroup, mapping: AudioTimebase | undefined, first: ObjectDescriptorV2 | undefined,
        last: ObjectDescriptorV2 | undefined, state: 'ended' | 'error', current: () => boolean) => {
        if (!o.onArchiveTerminal || !mapping || !first || !current()) return;
        try { o.onArchiveTerminal(group, Object.freeze({...mapping}), Object.freeze({...first}),
            last ? Object.freeze({...last}) : null, state, current); } catch { /* Archive is best effort. */ }
    };
    const currentRendition = (profile: AudioRenditionProfile) => {
        const h = renditionHeads?.current(profile);
        return h && (!recording || recording.id === h.recordingId) ? h : undefined;
    };
    const usableLegacy = () => head && !expired && head.expiresAtMs > now() && (!recording || recording.id === head.epochId) ? head : undefined;
    // One recording authority spans both wire versions. Late relays cannot revive the previous programme.
    const checkRecording = (id: string, issuedAtMs: number) => {
        if (recording && recording.id !== id && (retiredRecordings.has(id) || issuedAtMs <= recording.issuedAtMs || retiredRecordings.size >= 128))
            throw Error('Old audio recording');
    };
    const acceptRecording = (id: string, issuedAtMs: number) => {
        if (recording?.id !== id) {
            if (recording) retiredRecordings.add(recording.id);
            recording = {id, issuedAtMs};
        } else recording.issuedAtMs = Math.max(recording.issuedAtMs, issuedAtMs);
    };
    let historyClockHigh=-1;
    const historyNow=()=>{const t=now();if(!Number.isSafeInteger(t)||t<0)throw Error('Invalid history clock');historyClockHigh=Math.max(historyClockHigh,t);return historyClockHigh};
    type Issued={peer:string;grant:HistoryGrant;hashes:Set<string>};
    const issued=new Map<string,Issued>(),outbound=new Map<string,number>(),seenRequests=new Map<string,number>(),historyRate=new Map<string,number>();
    const receivedGrants=new Map<string,{grant:HistoryGrant;sourcePeer:string}>();
    let signing=0,historyPending:{request:HistoryRequest;resolve:(value:HistoryGrant)=>void;reject:(reason:Error)=>void;timer:ReturnType<typeof setTimeout>;sendTimer?:ReturnType<typeof setTimeout>;abort:()=>void;signal:AbortSignal}|undefined;
    const expireHistory=()=>{const t=historyNow();for(const [k,v] of issued)if(v.grant.expiresAtMs<=t)issued.delete(k);for(const [k,v] of outbound)if(v<=t)outbound.delete(k);for(const [k,v] of seenRequests)if(v<=t)seenRequests.delete(k);for(const [k,v] of receivedGrants)if(v.grant.expiresAtMs<=t)receivedGrants.delete(k)};
    const historyAllowed=(hash:string,id:string)=>{expireHistory();return [...issued.values()].some(v=>v.peer===id&&v.hashes.has(hash)&&v.grant.expiresAtMs>historyNow())};
    const historyPinned=(hash:string)=>{expireHistory();return [...issued.values()].some(v=>v.hashes.has(hash))};
    const historyArchive=createAudioHistoryArchive(historyPinned);
    const historyOut=(id:string,value:unknown,expires:number)=>{const raw=JSON.stringify(value);if(enc.encode(raw).length>4096||outbound.size>=32)return false;const key=JSON.stringify([id,raw]);outbound.set(key,expires);if(!o.send(id,raw)){outbound.delete(key);return false}return true};
    const cancelHistory=(reason:string)=>{const p=historyPending;if(!p)return;historyPending=undefined;for(const key of outbound.keys()){try{const [,raw]=JSON.parse(key);if(JSON.parse(raw).nonce===p.request.nonce)outbound.delete(key)}catch{}}clearTimer(p.timer);if(p.sendTimer!==undefined)clearTimer(p.sendTimer);p.signal.removeEventListener('abort',p.abort);p.reject(new Error(reason))};
    const receiveHistoryRequest=(id:string,raw:unknown)=>{
        const request=validateHistoryRequest(raw),p=peers.get(id);if(!o.privateKey||!p?.hello||request.requester!==id||!active())return;
        expireHistory();const replay=JSON.stringify([id,request.nonce]);if(seenRequests.has(replay)||seenRequests.size>=128||signing>=2||issued.size>=8)return;
        const at=historyNow();if((historyRate.get(id)??0)>at)return;historyRate.set(id,at+250);seenRequests.set(replay,at+30000);
        const range=historyArchive.range(request.query),fence=generation,issuedAtMs=at,expiresAtMs=at+15000;
        if(!range){
            const h=request.query.profile==='legacy'?usableLegacy():currentRendition(request.query.profile);
            if(!h||h.epochId!==request.query.epochId||(request.query.profile==='legacy'?h.epochId:(h as AudioRenditionHead).recordingId)!==request.query.recordingId)return;
            const descriptors=request.query.profile==='legacy'?(h as LiveAudioHead).media:(h as AudioRenditionHead).media.map(d=>expandAudioRenditionDescriptor(d,'media',request.query.profile as AudioRenditionProfile,h.map));
            const last=descriptors.at(-1);if(!last)return;const edge=h.map.firstCommonTicks/h.map.commonTimescale+(last.startTicks+last.durationTicks-h.map.firstPtsTicks)/h.map.timescale;
            if(request.query.fromSequence!==undefined&&request.query.fromSequence>last.sequence||request.query.sourceTimeSeconds!==undefined&&request.query.sourceTimeSeconds>=edge)return;
            signing++;void signHistoryUnavailable({type:'live-audio-history-unavailable',version:1,roomId:o.roomId,sourceKey:o.sourceKey,requester:id,nonce:request.nonce,query:request.query,issuedAtMs,expiresAtMs},o.privateKey).then(statement=>{if(active()&&generation===fence&&peers.get(id)===p&&p.hello&&historyNow()<expiresAtMs)historyOut(id,statement,expiresAtMs)}).catch(()=>{}).finally(()=>{signing--});return;
        }
        signing++;
        void signHistoryGrant({type:'live-audio-history-grant',version:1,roomId:o.roomId,sourceKey:o.sourceKey,requester:id,nonce:request.nonce,query:request.query,issuedAtMs,expiresAtMs,map:range.map,init:range.init,media:range.media},o.privateKey).then(grant=>{
            if(!active()||generation!==fence||peers.get(id)!==p||!p.hello||historyNow()>=expiresAtMs)return;
            const fresh=historyArchive.range(request.query);if(!fresh||!same(fresh.hashes,range.hashes))return;
            for(const [oldKey,old] of issued)if(old.peer===id)issued.delete(oldKey);const key=JSON.stringify([id,grant.nonce]);issued.set(key,{peer:id,grant,hashes:new Set(range.hashes)});
            if(!historyOut(id,grant,expiresAtMs))issued.delete(key);
        }).catch(()=>{}).finally(()=>{signing--});
    };
    const receiveHistoryGrant=(id:string,raw:unknown)=>{
        const p=historyPending;if(!p||p.signal.aborted||!peers.get(id)?.hello)return;
        const grant=verifyHistoryGrant(raw,o.roomId,o.sourceKey,historyNow(),p.request);
        if(!active()||historyPending!==p)return;
        while(receivedGrants.size>=8){const oldest=receivedGrants.keys().next().value;if(oldest===undefined)break;receivedGrants.delete(oldest)}
        historyPending=undefined;clearTimer(p.timer);if(p.sendTimer!==undefined)clearTimer(p.sendTimer);p.signal.removeEventListener('abort',p.abort);
        receivedGrants.set(grant.nonce,{grant,sourcePeer:id});p.resolve(grant);
    };
    const receiveHistoryUnavailable=(id:string,raw:unknown)=>{const p=historyPending;if(!p||p.signal.aborted||!peers.get(id)?.hello)return;verifyHistoryUnavailable(raw,o.roomId,o.sourceKey,historyNow(),p.request);if(!active()||historyPending!==p)return;historyPending=undefined;clearTimer(p.timer);if(p.sendTimer!==undefined)clearTimer(p.sendTimer);p.signal.removeEventListener('abort',p.abort);p.reject(new AudioHistoryGone())};
    const requestAudioHistory=(raw:HistoryQuery,signal:AbortSignal)=>{
        if(!active()||historyPending||signal.aborted)return Promise.reject(new PeerFetchUnavailable('History request unavailable'));
        expireHistory();const query=validateHistoryQuery(raw),request:HistoryRequest={type:'live-audio-history-request',version:1,requester:o.selfId,nonce:randomKey(),query};
        return new Promise<HistoryGrant>((resolve,reject)=>{
            const abort=()=>cancelHistory('History request cancelled');const timer=setTimer(()=>cancelHistory('History request timed out'),5000);
            historyPending={request,resolve,reject,timer,abort,signal};signal.addEventListener('abort',abort,{once:true});
            if(signal.aborted){abort();return}
            // Profiles in this room share one history request slot. A
            // full interval before dispatch also covers a recently rebound room.
            // The existing request deadline still starts at invocation.
            const pending=historyPending;
            pending.sendTimer=setTimer(()=>{
                if(historyPending!==pending)return;
                pending.sendTimer=undefined;
                if(!active()||signal.aborted){cancelHistory('History request cancelled');return}
                try {
                    let sent=false;for(const [id,p] of peers)if(p.hello&&p.connected)sent=historyOut(id,request,historyNow()+5000)||sent;
                    if(!sent&&historyPending===pending)cancelHistory('History source unavailable');
                } catch { if(historyPending===pending)cancelHistory('History request unavailable'); }
            },250);
        });
    };
    const fetchAudioHistory=async(raw:HistoryGrant,descriptor:ObjectDescriptorV2,signal:AbortSignal)=>{
        expireHistory();const grant=verifyHistoryGrant(raw,o.roomId,o.sourceKey,historyNow()),permission=receivedGrants.get(grant.nonce);
        if(!permission||!same(permission.grant,grant)||grant.requester!==o.selfId||!active()||signal.aborted)throw new PeerFetchUnavailable('History permission unavailable');
        const list=historyDescriptors(grant),d=[list.init,...list.media].find(x=>sameDescriptor(x,descriptor));
        if(!d||fetchLeases>=MAX_FETCH_LEASES||fetchLeaseBytes+d.lengthBytes>MAX_FETCH_LEASE_BYTES)throw new PeerFetchUnavailable('History object unavailable');
        const controller=new AbortController(),deadline=Math.min(grant.expiresAtMs,historyNow()+FETCH_LEASE_MS),p=peers.get(permission.sourcePeer);
        const valid=()=>active()&&receivedGrants.get(grant.nonce)===permission&&historyNow()<deadline&&peers.get(permission.sourcePeer)===p&&!!p?.hello;
        const cancellation:FetchCancellation={valid};const cancel=()=>{cancellation.reason='cancel';controller.abort()},expire=()=>{cancellation.reason='deadline';controller.abort()};
        fetchLeases++;fetchLeaseBytes+=d.lengthBytes;fetchControllers.set(controller,cancellation);signal.addEventListener('abort',cancel,{once:true});const timer=setTimer(expire,Math.max(0,deadline-historyNow()));
        try{if(signal.aborted)cancel();const bytes=await engine.fetch({...d,track:'audio'},[permission.sourcePeer],controller.signal);if(!valid()||controller.signal.aborted)throw new PeerFetchUnavailable('History permission expired');return bytes}
        catch(error){if(cancellation.reason==='deadline'&&isCleanPeerFetchAbort(error))throw new PeerFetchUnavailable('History fetch timed out');throw error}
        finally{clearTimer(timer);signal.removeEventListener('abort',cancel);fetchControllers.delete(controller);fetchLeases--;fetchLeaseBytes-=d.lengthBytes}
    };
    const offeredLegacyWindows = (peer: Peer|undefined, legacy: LiveAudioHead|undefined, at: number|undefined, wall: number) => {
        if (!o.privateKey || legacy?.state !== 'running' || !peer?.hello || at === undefined) return [];
        return peer.legacyReply?.windows.filter(w => w.epoch === legacy.epochId && at < w.until && wall < w.expiresAtMs) ?? [];
    };
    const authorizedLegacy = (hash: string, id: string, legacy: LiveAudioHead) =>
        legacy.init.infoHash === hash || legacy.media.some(d => d.infoHash === hash) ||
        active() && offeredLegacyWindows(peers.get(id), legacy, helloClock(), now()).some(w => w.hashes.includes(hash));
    const authorizedRendition = (hash: string) =>
        (['aac96', 'aac48mono'] as const).some(p => { const h = currentRendition(p); return !!h && (h.init[1] === hash || h.media.some(d => d[4] === hash)); });
    const authorizedHash = (hash: string, id: string) => {
        const legacy = usableLegacy();
        return !!legacy && authorizedLegacy(hash, id, legacy) || authorizedRendition(hash) || historyAllowed(hash, id);
    };
    const authorizeObject = async (hash: string, id: string) => {
        const legacy = usableLegacy();
        if (legacy && authorizedLegacy(hash, id, legacy)) {
            try { noteLegacyDemand(id, legacy); } catch { /* Metadata delivery cannot revoke an authorized transfer. */ }
            return true;
        }
        return authorizedRendition(hash) || historyAllowed(hash, id);
    };
    const engine = createObjectPeerEngine({ verifiedPathProvenance:true, sharedSender: o.sharedSender, selfId: o.selfId, roomId: o.roomId, iceServers: o.iceServers, maxObjectBytes: 2 * 1024 * 1024, maxCacheBytes: 8 * 1024 * 1024, cacheTtlMs: 30000, expireInit: false, cacheEviction: 'media-first', pieceWindow: 4,
        canServe: () => active() && (!!o.privateKey || o.canForward()), canServeHash: authorizedHash, authorizeObject, loadObject: async (hash,id)=>historyAllowed(hash,id)?historyArchive.load(hash):undefined, onDelivery: o.onDelivery,
        sendSignal: (id, signal, current) => { if (!active() || !peers.get(id)?.hello || current && !current() || !send(id, { type: 'live-audio-signal', version: 1, round: peers.get(id)!.round, signal }))
            throw Error('Audio signal could not be queued'); },
        onState: (id, state) => { const p = peers.get(id); if (!p)
            return; p.connected = state === 'connected'; if (p.connected) {
            p.attempts = 0;
            p.nextRetry = 0;
            p.localRecoveries = 0; p.localRecovery = undefined;
        }
        else if (['failed', 'closed', 'disconnected'].includes(state) && p.hello) {
            p.nextRetry = now() + 3000;
        } notify(); }, onStats: notify
    }, 'audio', 'live-audio-1-');
    const refreshRetained = () => { const wanted = new Set<string>(); const legacy = usableLegacy(); if (legacy) {
        wanted.add(legacy.init.infoHash);
        for (const d of legacy.media)
            wanted.add(d.infoHash);
        if (o.privateKey && legacy.state === 'running') {
            const at = helloClock(), wall = now();
            for (const peer of peers.values()) for (const window of offeredLegacyWindows(peer, legacy, at, wall))
                for (const hash of window.hashes) wanted.add(hash);
        }
    } for (const p of ['aac96', 'aac48mono'] as const) { const h = currentRendition(p); if (h) { wanted.add(h.init[1]); for (const d of h.media) wanted.add(d[4]); } }
    for (const hash of retained)
        if (!wanted.has(hash)) {
            retained.delete(hash);
            engine.drop(hash);
        } for (const hash of wanted)
        retained.add(hash); };
    const subscriptionMessage = () => ({type: 'live-audio-rendition-subscribe', version: 2, profiles: [...wantedProfiles], ...(!same(wantedProfiles, priorityProfiles) ? {priorityProfiles:[...priorityProfiles]} : {})});
    const needsLegacyMain = (id: string) => o.enableRenditions && subscriptions.wants(id, 'aac96') && !currentRendition('aac96');
    const clearRenditionReplies = (peer: Peer) => { for (const state of Object.values(peer.renditionReplies)) if (state?.timer !== undefined) clearTimer(state.timer); peer.renditionReplies = {}; };
    // Each peer and profile owns one coalescing timer. A priority promotion can
    // pull the next head forward only as far as the one-second fast limit.
    const sendRendition = (id: string, profile: AudioRenditionProfile) => {
        const peer = peers.get(id), h = currentRendition(profile);
        if (!active() || !peer?.hello || !subscriptions.wants(id, profile) || !h) return;
        const state = peer.renditionReplies[profile] ??= {lastAt: -Infinity, lastKey: ''};
        const key = `${h.recordingId}:${h.epochId}:${h.sequence}:${h.state}`;
        if (state.lastKey === key) return;
        const at = clock(), interval = subscriptions.priority(id).includes(profile) ? 1000 : 3000;
        if (!Number.isFinite(at)) return;
        const due = state.lastAt + interval;
        if (h.state !== 'running' && state.lastTerminalKey !== key || at >= due) {
            if (state.timer !== undefined) { clearTimer(state.timer); state.timer = undefined; }
            // Reserve before the callback so synchronous reentry cannot resend.
            const previousAt = state.lastAt, previousKey = state.lastKey, previousTerminalKey = state.lastTerminalKey;
            state.lastAt = Math.max(state.lastAt, at); state.lastKey = key; if (h.state !== 'running') state.lastTerminalKey = key;
            let sent = false;
            try { sent = send(id, h); if (!sent) deferHead(id, JSON.stringify(h)); } finally { if (!sent && peers.get(id) === peer && peer.renditionReplies[profile] === state && state.lastKey === key) { state.lastAt = previousAt; state.lastKey = previousKey; state.lastTerminalKey = previousTerminalKey; } }
            return;
        }
        if (state.timer !== undefined) clearTimer(state.timer);
        state.timer = setTimer(() => { state.timer = undefined; if (peers.get(id) === peer) sendRendition(id, profile); }, Math.max(0, due - at));
    };
    let packedHead: LiveAudioHead | undefined, packedRaw = '';
    const legacyWire = (h: LiveAudioHead, compact: boolean) => {
        if (!compact) return JSON.stringify(h);
        if (packedHead !== h) {
            const packed = packAudioHead(h);
            packedHead = h;
            packedRaw = packed ? JSON.stringify(packed) : '';
        }
        return packedRaw || JSON.stringify(h);
    };
    const matchesLegacy = (id: string, m: any, raw: string) => {
        const h = usableLegacy();
        return !!h && (m.version === 2
            ? !!o.compactAudioHeads && peers.get(id)?.compactHeads === true && h.state === 'running' && raw === legacyWire(h, true)
            : same(m, h));
    };
    // Queue admission is not delivery. Remember only rejected or subsequently expired
    // current heads, and retry via tick without changing the signed payload or source.
    const deferHead = (id: string, raw: string) => {
        const p = peers.get(id); if (!active() || !p?.hello) return;
        let m: any; try { m = JSON.parse(raw); } catch { return; }
        const key = m.type === 'live-audio-rendition-subscribe' ? 'subscribe' : m.type === 'live-audio-head' ? 'legacy' : m.type === 'live-audio-rendition-head' && (m.profile === 'aac96' || m.profile === 'aac48mono') ? m.profile : undefined;
        if (!key) return;
        const valid = key === 'subscribe' ? !!o.enableRenditions && same(m, subscriptionMessage()) : key === 'legacy' ? matchesLegacy(id, m, raw) && (needsLegacyMain(id) || !(o.enableRenditions && subscriptions.requested(id).some(profile => currentRendition(profile)))) : !!currentRendition(key as AudioRenditionProfile) && subscriptions.wants(id, key as AudioRenditionProfile) && same(m, currentRendition(key as AudioRenditionProfile));
        if (!valid) return;
        const at = helloClock();
        // A failed compact admission is retried at the existing deadline in v1.
        const retryRaw = key === 'legacy' && m.version === 2 && head ? legacyWire(head, false) : raw;
        p.headRetries.set(key, {raw:retryRaw, nextAt: at === undefined ? null : at + HELLO_RETRY_MS});
    };
    const sendSubscription = (id: string) => { const raw = JSON.stringify(subscriptionMessage()); if (!o.send(id, raw)) deferHead(id, raw); };
    const legacyInterval = () => {
        const interval = o.legacyHeadIntervalMs?.() ?? 0;
        return Number.isFinite(interval) ? Math.max(0, Math.min(interval, MAX_LEGACY_HEAD_INTERVAL_MS)) : 0;
    };
    const legacyReply = (peer: Peer) => peer.legacyReply ??= {lastAt: -Infinity, epoch: '', sequence: -1, demandUntil: 0, startUntil: 0, windows: []};
    const clearLegacyReply = (peer: Peer) => {
        if (peer.legacyReply?.timer !== undefined) clearTimer(peer.legacyReply.timer);
        peer.legacyReply = undefined;
    };
    const recordLegacyOffer = (id: string, peer: Peer, h: LiveAudioHead, at: number) => {
        const reply = peer.legacyReply;
        if (!o.privateKey || !reply || h.state !== 'running' || !active() || peers.get(id) !== peer || usableLegacy() !== h ||
            reply.windows.some(w => w.epoch === h.epochId && w.sequence === h.sequence)) return;
        // An admitted head can lag the source's latest window by one or two
        // updates. Keep its signed media briefly for only that same peer.
        reply.windows = [{
            epoch: h.epochId, sequence: h.sequence, expiresAtMs: h.expiresAtMs,
            until: at + ADVERTISED_LEGACY_WINDOW_MS, hashes: h.media.map(d => d.infoHash),
        }, ...reply.windows.slice(0, 1)];
    };
    const sendLegacy = (id: string, h: LiveAudioHead, immediate = false, forceFull = false) => {
        const peer = peers.get(id);
        if (!active() || !peer?.hello) return;
        const interval = legacyInterval(), at = interval > 0 ? helloClock() : undefined;
        if (interval > 0) {
            if (at === undefined) return;
            const reply = legacyReply(peer);
            if (!forceFull && reply.epoch === h.epochId && reply.sequence === h.sequence) return;
            const cadence = at < reply.startUntil && at < reply.demandUntil ? 0
                : at < reply.demandUntil ? Math.min(interval, ACTIVE_LEGACY_HEAD_INTERVAL_MS) : interval;
            const due = reply.lastAt + cadence;
            if (!immediate && reply.epoch === h.epochId && h.state === 'running' && at < due) {
                // Keep one timer and read the current head when it fires.
                if (reply.timer === undefined) reply.timer = setTimer(() => {
                    reply.timer = undefined;
                    if (peers.get(id) !== peer || peer.legacyReply !== reply) return;
                    const latest = usableLegacy();
                    if (latest && (needsLegacyMain(id) || !(o.enableRenditions && subscriptions.requested(id).some(profile => currentRendition(profile))))) sendLegacy(id, latest);
                }, due - at);
                return;
            }
            if (reply.timer !== undefined) { clearTimer(reply.timer); reply.timer = undefined; }
            reply.lastAt = Math.max(reply.lastAt, at);
            reply.epoch = h.epochId;
            reply.sequence = h.sequence;
        } else clearLegacyReply(peer);
        const compact = !!o.compactAudioHeads && peer.compactHeads === true && peer.compactEpoch === h.epochId && h.state === 'running' && !forceFull;
        const raw = legacyWire(h, compact), retry = peer.headRetries.get('legacy');
        if (!o.send(id, raw)) deferHead(id, raw);
        else {
            if (o.compactAudioHeads) peer.compactEpoch = h.epochId;
            if (at !== undefined) recordLegacyOffer(id, peer, h, at);
            if (peer.headRetries.get('legacy') === retry) peer.headRetries.delete('legacy');
        }
    };
    const noteLegacyDemand = (id: string, h: LiveAudioHead) => {
        const peer = peers.get(id);
        if (!o.privateKey || !active() || !peer?.hello || h.state !== 'running' || !legacyInterval() ||
            !needsLegacyMain(id) && o.enableRenditions && subscriptions.requested(id).some(profile => currentRendition(profile))) return;
        const at = helloClock();
        if (at === undefined) return;
        const reply = legacyReply(peer), starting = at >= reply.demandUntil;
        // An actual object request promotes only this listener. The first
        // response is prompt and subsequent heads still leave picture capacity.
        reply.demandUntil = Math.max(reply.demandUntil, at + LEGACY_AUDIO_DEMAND_MS);
        if (starting) {
            reply.startUntil = at + LEGACY_AUDIO_START_MS;
            sendLegacy(id, h, true);
        }
    };
    const sendHeads = (id: string, forceLegacyFull = false) => {
        const peer = peers.get(id);
        if (!active() || !peer?.hello) return;
        if (o.enableRenditions) {
            const elapsed = clock() - peer.headReplyAt;
            if (elapsed < 1000) {
                if (peer.headReplyTimer === undefined) peer.headReplyTimer = setTimer(() => {
                    peer.headReplyTimer = undefined;
                    if (peers.get(id) === peer) sendHeads(id);
                }, Math.max(0, 1000 - elapsed));
                return;
            }
            peer.headReplyAt = clock();
            sendSubscription(id);
        }
        let modernSent = false;
        if (o.enableRenditions && subscriptions.negotiated(id)) for (const profile of subscriptions.requested(id)) {
            const h = currentRendition(profile); if (h) { modernSent = true; sendRendition(id, profile); }
        }
        const legacy = usableLegacy();
        if (legacy && (!modernSent || needsLegacyMain(id))) sendLegacy(id, legacy, forceLegacyFull, forceLegacyFull);
    };
    const broadcast = () => { const legacy = usableLegacy(); if (!legacy) return;
        for (const [id, p] of peers) if (p.hello && (needsLegacyMain(id) || !(o.enableRenditions && subscriptions.requested(id).some(profile => currentRendition(profile))))) sendLegacy(id, legacy);
    };
    const acceptRendition = (candidate: AudioRenditionHead) => {
        checkRecording(candidate.recordingId, candidate.issuedAtMs);
        const result = renditionHeads!.accept(candidate);
        if (result.result === 'ignored') return false;
        acceptRecording(candidate.recordingId, candidate.issuedAtMs);
        if (o.privateKey) lastSourceIssuedAtMs = Math.max(lastSourceIssuedAtMs, candidate.issuedAtMs);
        refreshRetained(); abortInvalidFetches('cancel');
        try { o.onRenditionHead?.(currentRendition(candidate.profile)!); } catch { }
        notify();
        return true;
    };
    const publisher = o.enableRenditions && o.privateKey ? createLiveAudioRenditionPublisher({
        roomId: o.roomId, sourceKey: o.sourceKey, privateKey: o.privateKey, current: active, now, clock, setTimer, clearTimer,
        onHead: (h: AudioRenditionHead) => { const fence = generation; if (!acceptRendition(h)) throw Error('Rendition publication was not accepted'); if (!active() || fence !== generation || !same(currentRendition(h.profile), h)) return; for (const [id, p] of peers) if (p.hello && subscriptions.wants(id, h.profile)) sendRendition(id, h.profile); },
        onError: (profile: AudioRenditionProfile, error: unknown) => { try { o.onRenditionError?.(profile, error); } catch { } }
    }) : undefined;
    const accept = (candidate: LiveAudioHead) => {
        if (o.enableRenditions) checkRecording(candidate.epochId, candidate.issuedAtMs);
        if (retired.has(candidate.epochId) || !head && lastEpochTime && candidate.issuedAtMs <= lastEpochTime)
            throw Error('Old audio epoch');
        if (head) {
            if (candidate.epochId === head.epochId) {
                // Keep the rejection order and rules explicit without disclosing head contents.
                if (candidate.sequence <= head.sequence)
                    throw Error('Audio head rejected: sequence');
                if (candidate.issuedAtMs < head.issuedAtMs)
                    throw Error('Audio head rejected: clock');
                if (head.state !== 'running')
                    throw Error('Audio head rejected: state');
                const oldMap = head.map;
                const sameMap = o.compactAudioHeads
                    ? (Object.keys(oldMap) as (keyof AudioTimebase)[]).every(key => candidate.map[key] === oldMap[key])
                    : same(candidate.map, oldMap);
                const sameObject = o.compactAudioHeads ? sameDescriptor : same;
                if (!sameMap)
                    throw Error('Audio head rejected: mapping');
                if (!sameObject(candidate.init, head.init))
                    throw Error('Audio head rejected: initialization');
                const prior = new Map(head.media.map(d => [d.sequence, d]));
                for (const d of candidate.media) {
                    const old = prior.get(d.sequence);
                    if (old && !sameObject(old, d))
                        throw Error('Conflicting audio descriptor');
                }
                const last = head.media.at(-1)!, next = candidate.media.at(-1)!;
                if (next.sequence < last.sequence || next.startTicks + next.durationTicks < last.startTicks + last.durationTicks)
                    throw Error('Audio timeline moved backwards');
            }
            else {
                if (retired.has(candidate.epochId) || candidate.issuedAtMs <= Math.max(lastEpochTime, head.issuedAtMs))
                    throw Error('Old audio epoch');
                retired.add(head.epochId);
                if (retired.size > 128)
                    throw Error('Too many audio epochs');
            }
        }
        if (!head || candidate.epochId !== head.epochId) {
            if (head) {
                generation++;
            }
            lastEpochTime = candidate.issuedAtMs;
        }
        head = JSON.parse(JSON.stringify(candidate));
        if (o.enableRenditions) acceptRecording(candidate.epochId, candidate.issuedAtMs);
        if (o.privateKey) {
            lastSourceIssuedAtMs = Math.max(lastSourceIssuedAtMs, candidate.issuedAtMs);
            if (candidate.state !== 'running') for (const peer of peers.values())
                if (peer.legacyReply) peer.legacyReply.demandUntil = 0;
        }
        expired = false;
        refreshRetained();
        abortInvalidFetches('cancel');
        try {
            o.onHead?.(JSON.parse(JSON.stringify(head)));
        }
        catch { }
        notify();
    };
    const announce = async (state: LiveAudioHead['state']) => {
        if (!o.privateKey || !init || !map || !media.length || !active()) return;
        const fence = generation, wallTime = now();
        const issuedAtMs = Math.max(wallTime, lastSourceIssuedAtMs + (head?.epochId === epoch ? 0 : 1));
        const expiresAtMs = wallTime + 15000;
        if (!Number.isSafeInteger(wallTime) || wallTime < 0 || !Number.isSafeInteger(issuedAtMs) ||
            !Number.isSafeInteger(expiresAtMs) || expiresAtMs <= issuedAtMs || issuedAtMs - wallTime > MAX_SOURCE_CLOCK_LEAD_MS)
            throw Error('Audio source clock is outside its supported range');
        const candidate = await signAudioHead({
            type: 'live-audio-head', version: 1, roomId: o.roomId, sourceKey: o.sourceKey,
            epochId: epoch, sequence: ++headSeq, issuedAtMs, expiresAtMs, state, map, init, media: [...media]
        }, o.privateKey);
        if (!active() || fence !== generation) return;
        accept(candidate);
        broadcast();
    };
    const helloClock = () => { try { const time = clock(); return Number.isFinite(time) && time >= 0 ? time : undefined; } catch { return undefined; } };
    const deferCompactHello = (id: string, p: Peer) => {
        if (!active() || peers.get(id) !== p || !o.compactAudioHeads || p.compactReceiveDisabled ||
            p.compactHelloRetry || (p.compactHelloRetries ?? 0) >= 3) return;
        const time = helloClock();
        p.compactHelloRetries = (p.compactHelloRetries ?? 0) + 1;
        p.compactHelloRetry = {nextAt: time === undefined ? null : time + HELLO_RETRY_MS, generation: p.generation};
    };
    const sendCompactHello = (id: string, p: Peer) => {
        if (!active() || peers.get(id) !== p || !o.compactAudioHeads || p.compactReceiveDisabled) return;
        p.compactHelloRetry = undefined;
        const generation = p.generation;
        if (!send(id, { type: 'live-audio-hello', version: 2 }) && p.generation === generation)
            deferCompactHello(id, p);
    };
    const sendHello = (id: string, p: Peer) => {
        if (!active() || peers.get(id) !== p) return false;
        const attempt = ++p.helloAttempt, peerGeneration = p.generation;
        p.helloRetry = undefined;
        const accepted = send(id, { type: 'live-audio-hello', version: 1 });
        if (!active() || peers.get(id) !== p || p.helloAttempt !== attempt || p.generation !== peerGeneration) return accepted;
        if (accepted) sendCompactHello(id, p);
        if (!accepted) {
            const time = helloClock();
            if (!active() || peers.get(id) !== p || p.helloAttempt !== attempt || p.generation !== peerGeneration) return accepted;
            p.helloRetry = {nextAt: time === undefined ? null : time + HELLO_RETRY_MS, generation: peerGeneration};
        }
        return accepted;
    };
    // A current queue expiry proves local non-delivery, unlike an ordinary RTC
    // failure. At most three proven local losses or re-ready events can each
    // fund one replacement attempt, paced and coalesced per peer.
    const deferLocalRecovery = (id:string, p:Peer) => {
        if (!active() || peers.get(id) !== p || !p.hello || p.connected || p.localRecovery || p.localRecoveries >= 3) return;
        const at = helloClock();
        if (!active() || peers.get(id) !== p || p.connected) return;
        p.localRecoveries++;
        p.localRecovery = {nextAt: at === undefined ? null : at + HELLO_RETRY_MS, generation:p.generation, round:p.round};
    };
    const attach = (id: string) => { if (!active() || !id || id === o.selfId || id.length > 256)
        return false; if (!peers.has(id))
        { peers.set(id, { hello: false, headRetries: new Map(), helloAttempt: 0, connected: false, generation: 0, round: 0, attempts: 0, nextRetry: 0, localRecoveries: 0, lastPathReset: -Infinity, headReplyAt: -Infinity, renditionReplies: {} }); subscriptions.add(id); } return sendHello(id, peers.get(id)!); };
    const reconnect = (id: string) => {
        const p = peers.get(id);
        if (!active() || !p?.hello || p.attempts >= 3 || p.nextRetry > now())
            return false;
        p.attempts++;
        p.nextRetry = now() + 3000;
        if (o.selfId > id)
            return send(id, { type: 'live-audio-reset-request', version: 1, round: p.round });
        if (p.round >= 1000000)
            return false;
        p.round++;
        p.generation++;
        p.compactEpoch = undefined;
        subscriptions.reset(id); subscriptions.hello(id); for (const r of Object.values(p.renditionReplies)) if (r) { if (r.timer !== undefined) { clearTimer(r.timer); r.timer = undefined; } r.lastKey = ''; }
        engine.closePeer(id);
        if (!send(id, { type: 'live-audio-reset', version: 1, round: p.round }))
            return false;
        if (o.enableRenditions) sendSubscription(id);
        void engine.connect(id, true).catch(() => { p.connected = false; notify(); });
        return true;
    };
    const fetchObject = async (d: ObjectDescriptorV2, signal?: AbortSignal, profile?: AudioRenditionProfile, onVerifiedRemote?: (current:()=>boolean)=>void) => {
            const fence = generation, h = profile ? currentRendition(profile) : usableLegacy(), started = now();
            const descriptors = h ? profile ? [expandAudioRenditionDescriptor((h as AudioRenditionHead).init, 'init', profile, h.map), ...(h as AudioRenditionHead).media.map(t => expandAudioRenditionDescriptor(t, 'media', profile, h.map))] : [(h as LiveAudioHead).init, ...(h as LiveAudioHead).media] : [];
            if (!active() || !h || !descriptors.some(x => sameDescriptor(x, d)))
                throw new PeerFetchUnavailable('Audio object no longer available');
            if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
            if (!Number.isSafeInteger(d.lengthBytes) || d.lengthBytes <= 0 || fetchLeases >= MAX_FETCH_LEASES || fetchLeaseBytes + d.lengthBytes > MAX_FETCH_LEASE_BYTES)
                throw new PeerFetchUnavailable('Audio fetch capacity reached');
            // Copy the exact signed descriptor before awaiting; callers cannot
            // change the authorization or size while the engine verifies bytes.
            const descriptor = JSON.parse(JSON.stringify(d)) as ObjectDescriptorV2;
            const deadline = Math.min(h.expiresAtMs, started + FETCH_LEASE_MS), authorizedEpoch = h.epochId;
            const authorizedRecording = profile ? (h as AudioRenditionHead).recordingId : h.epochId;
            const valid = () => { const current = profile ? currentRendition(profile) : usableLegacy(); return active() && !!current && current.epochId === authorizedEpoch && (!profile ? fence === generation : (current as AudioRenditionHead).recordingId === authorizedRecording); };
            const suppliers = [...peers].filter(([, p]) => p.hello && p.connected).map(([id]) => id);
            // The signed descriptor grants authority; suppliers provide
            // availability. A completed verified object stays valid if a peer
            // subsequently leaves, while engine.closePeer still cancels work.
            const controller = new AbortController();
            const cancellation: FetchCancellation = {valid};
            const cancel = () => { cancellation.reason = 'cancel'; controller.abort(); };
            const expire = () => { if (!cancellation.reason) cancellation.reason = 'deadline'; controller.abort(); };
            fetchLeases++; fetchLeaseBytes += descriptor.lengthBytes;
            fetchControllers.set(controller, cancellation);
            let timer: ReturnType<typeof setTimeout> | undefined;
            try {
                signal?.addEventListener('abort', cancel, { once: true });
                if (signal?.aborted) cancel();
                timer = setTimer(expire, Math.max(0, deadline - now()));
                const result = await engine.fetch({ ...descriptor, track: 'audio' }, suppliers, controller.signal, undefined, undefined, onVerifiedRemote);
                if (controller.signal.aborted) {
                    if (cancellation.reason === 'deadline') throw new PeerFetchUnavailable('Audio fetch timed out');
                    throw new DOMException('Aborted', 'AbortError');
                }
                if (!valid() || now() >= deadline)
                    throw new PeerFetchUnavailable('Audio object expired');
                return result;
            } catch (error) {
                if (cancellation.reason === 'deadline' && isCleanPeerFetchAbort(error)) throw new PeerFetchUnavailable('Audio fetch timed out');
                throw error;
            } finally {
                if (timer !== undefined) clearTimer(timer);
                signal?.removeEventListener('abort', cancel);
                fetchControllers.delete(controller);
                fetchLeases--; fetchLeaseBytes -= descriptor.lengthBytes;
            }
    };
    return {
        attach, ready(id: string) {
            // Chat loss can discard a locally admitted head before its queue deadline.
            // Permit the current head to be offered again, retaining per-profile pacing.
            const p = peers.get(id);
            if (p?.hello) {
                p.compactEpoch = undefined;
                p.compactReceiveDisabled = false;
                p.compactHelloRetries = 0;
                p.compactHelloRetry = undefined;
                for (const state of Object.values(p.renditionReplies)) if (state) state.lastKey = '';
                if (p.legacyReply) p.legacyReply.sequence = -1;
            }
            if (p?.hello && !p.connected) deferLocalRecovery(id, p);
            const accepted = attach(id);
            if (p?.hello && peers.get(id) === p) sendHeads(id);
            return accepted;
        }, recover: reconnect, newPath(id: string) { const p = peers.get(id); if (!p || now() - p.lastPathReset < 3000)
            return false; p.lastPathReset = now(); p.attempts = 0; p.nextRetry = 0; return reconnect(id); },
        queueExpired(id: string, raw: string) {
            const p = peers.get(id); if (!active() || !p) return;
            try { const m = JSON.parse(raw); if (m.type === 'live-audio-hello' && exact(m, ['type', 'version'])) {
                if (m.version === 2) { deferCompactHello(id, p); return; }
                if (m.version === 1) {
                    const at = helloClock(); p.helloRetry = {nextAt: at === undefined ? null : at + HELLO_RETRY_MS, generation: p.generation}; return;
                }
            }
            if (p.hello && m.version === 1 && m.round === p.round && ((m.type === 'live-audio-signal' && exact(m, ['type','version','round','signal'])) || ((m.type === 'live-audio-reset' || m.type === 'live-audio-reset-request') && exact(m, ['type','version','round'])))) { deferLocalRecovery(id, p); return; }
            } catch { return; }
            deferHead(id, raw);
        },
        canSend(id: string, raw: string) { try {
            if (!active() || !peers.has(id) || enc.encode(raw).length > 4096)
                return false;
            const m = JSON.parse(raw);
            if (m.type === 'live-audio-history-request' || m.type === 'live-audio-history-grant' || m.type === 'live-audio-history-unavailable') { expireHistory(); return !!peers.get(id)?.hello && (outbound.get(JSON.stringify([id,raw]))??0)>historyNow(); }
            if (m.type === 'live-audio-hello')
                return exact(m, ['type', 'version']) && (m.version === 1 ||
                    m.version === 2 && !!o.compactAudioHeads && peers.get(id)?.compactReceiveDisabled !== true);
            if (m.type === 'live-audio-signal')
                return !!peers.get(id)?.hello && exact(m, ['type', 'version', 'round', 'signal']) && m.version === 1 && m.round === peers.get(id)?.round;
            if (m.type === 'live-audio-reset' || m.type === 'live-audio-reset-request')
                return !!peers.get(id)?.hello && (m.type !== 'live-audio-reset-request' || !peers.get(id)?.connected) && exact(m, ['type', 'version', 'round']) && m.version === 1 && m.round === peers.get(id)?.round;
            if (m.type === 'live-audio-head')
                return !!peers.get(id)?.hello && matchesLegacy(id, m, raw) && (needsLegacyMain(id) || !(o.enableRenditions && subscriptions.requested(id).some(profile => currentRendition(profile))));
            if (m.type === 'live-audio-rendition-subscribe')
                return !!o.enableRenditions && !!peers.get(id)?.hello && same(m, subscriptionMessage());
            if (m.type === 'live-audio-rendition-head') {
                const h = o.enableRenditions && subscriptions.wants(id, m.profile) ? currentRendition(m.profile) : undefined;
                return !!peers.get(id)?.hello && !!h && same(m, h);
            }
            return false;
        }
        catch {
            return false;
        } },
        receive(id: string, raw: string) {
            let m: any;
            try {
                if (typeof raw !== 'string' || enc.encode(raw).length > 4096)
                    return false;
                m = JSON.parse(raw);
            }
            catch {
                return false;
            }
            if (!m || typeof m.type !== 'string' || !m.type.startsWith('live-audio-'))
                return false;
            const p = peers.get(id);
            if (!active() || !p)
                return true;
            try { o.onControlReceived?.(enc.encode(raw).length); } catch { }
            try {
                if (m.type === 'live-audio-history-request' && p.hello) { receiveHistoryRequest(id,m); return true; }
                if (m.type === 'live-audio-history-grant' && p.hello) { receiveHistoryGrant(id,m); return true; }
                if (m.type === 'live-audio-history-unavailable' && p.hello) { receiveHistoryUnavailable(id,m); return true; }
                if (m.type === 'live-audio-hello' && exact(m, ['type', 'version']) && m.version === 2) {
                    if (o.compactAudioHeads) p.compactHeads = true;
                    return true;
                }
                if (m.type === 'live-audio-hello' && exact(m, ['type', 'version']) && m.version === 1) {
                    if (!p.hello) {
                        p.hello = true;
                        subscriptions.hello(id);
                        sendHello(id, p);
                        if (o.enableRenditions) sendSubscription(id);
                        const token = ++p.generation;
                        if (p.helloRetry) p.helloRetry.generation = token;
                        if (p.compactHelloRetry) p.compactHelloRetry.generation = token;
                        void engine.connect(id, o.selfId < id).then(() => { if (active() && peers.get(id) === p && p.generation === token)
                            sendHeads(id); }).catch(() => { if (peers.get(id) === p) {
                            p.connected = false;
                            p.nextRetry = now() + 3000;
                            notify();
                        } });
                    }
                    else {
                        const downgrade = !!o.compactAudioHeads && p.compactHeads === true;
                        const at = downgrade && p.compactEpoch && usableLegacy() ? helloClock() : undefined;
                        const full = at !== undefined && at - (p.compactFallbackAt ?? -Infinity) >= HELLO_RETRY_MS;
                        if (downgrade) {
                            p.compactEpoch = undefined;
                            p.compactHeads = false;
                            if (p.legacyReply) p.legacyReply.sequence = -1;
                        }
                        if (full) p.compactFallbackAt = at;
                        sendHeads(id, full);
                    }
                    return true;
                }
                if (m.type === 'live-audio-reset-request' && p.hello && o.selfId < id && exact(m, ['type', 'version', 'round']) && m.version === 1 && m.round === p.round) {
                    reconnect(id);
                    return true;
                }
                if (m.type === 'live-audio-reset' && p.hello && o.selfId > id && exact(m, ['type', 'version', 'round']) && m.version === 1 && Number.isSafeInteger(m.round) && m.round > p.round && m.round <= 1000000) {
                    p.round = m.round;
                    p.generation++;
                    p.compactEpoch = undefined;
                    subscriptions.reset(id); subscriptions.hello(id); for (const r of Object.values(p.renditionReplies)) if (r) { if (r.timer !== undefined) { clearTimer(r.timer); r.timer = undefined; } r.lastKey = ''; }
                    engine.closePeer(id);
                    p.connected = false;
                    p.nextRetry = now() + 3000;
                    if (o.enableRenditions) sendSubscription(id);
                    void engine.connect(id, false).catch(() => notify());
                    return true;
                }
                if (m.type === 'live-audio-signal' && p.hello && exact(m, ['type', 'version', 'round', 'signal']) && m.version === 1 && m.round === p.round) {
                    void engine.handleSignal(id, m.signal).catch(() => { p.connected = false; p.nextRetry = now() + 3000; notify(); });
                    return true;
                }
                if (m.type === 'live-audio-head' && p.hello) {
                    // The publisher owns its recording. A peer may echo a still-valid
                    // older head after reconnecting; it must not replace local capture
                    // state or invalidate an in-flight publication's generation.
                    if (o.privateKey) return true;
                    let candidate: LiveAudioHead;
                    if (m.version === 2) {
                        if (!o.compactAudioHeads || p.compactReceiveDisabled) return true;
                        const wallTime = now();
                        // Ordinary delay can expire either encoding. It is not
                        // evidence that the negotiated format needs downgrading.
                        if (Number.isSafeInteger(m.expires) && m.expires <= wallTime) return true;
                        try { candidate = verifyCompactAudioHead(m, o.roomId, o.sourceKey, wallTime); }
                        catch {
                            const at = helloClock();
                            if (at !== undefined && at - (p.compactFallbackAt ?? -Infinity) >= HELLO_RETRY_MS) {
                                p.compactFallbackAt = at;
                                p.compactReceiveDisabled = true;
                                sendHello(id, p);
                            }
                            return true;
                        }
                    } else candidate = verifyAudioHead(m, o.roomId, o.sourceKey, now());
                    accept(candidate);
                    return true;
                }
                if (m.type === 'live-audio-rendition-subscribe' && p.hello && o.enableRenditions) {
                    const before = subscriptions.requested(id), oldPriority = subscriptions.priority(id);
                    if (subscriptions.receive(id, m) && (!same(before, subscriptions.requested(id)) || !same(oldPriority, subscriptions.priority(id)))) {
                        for (const profile of ['aac96', 'aac48mono'] as const) { const r = p.renditionReplies[profile]; if (!subscriptions.wants(id, profile) && r?.timer !== undefined) { clearTimer(r.timer); r.timer = undefined; } }
                        sendHeads(id);
                        for (const profile of subscriptions.requested(id)) sendRendition(id, profile);
                    }
                    return true;
                }
                if (m.type === 'live-audio-rendition-head' && p.hello && o.enableRenditions && !o.privateKey && wantedProfiles.includes(m.profile)) {
                    acceptRendition(m);
                    return true;
                }
            }
            catch { }
            return true;
        },
        beginCapture(id: string) { if (!o.privateKey || !active() || !/^[A-Za-z0-9_-]{43}$/.test(id) || retired.has(id) || head?.epochId === id)
            throw Error('Invalid audio capture'); generation++; abortFetches(); if (epoch)
            retired.add(epoch); if (head)
            retired.add(head.epochId); head = undefined;
            for (const p of peers.values()) clearLegacyReply(p);
            if (o.enableRenditions) {
                if (recording?.id !== id && recording) retiredRecordings.add(recording.id);
                recording = {id, issuedAtMs: lastSourceIssuedAtMs};
                try { publisher?.beginCapture(id); } catch (error) { try { o.onRenditionError?.('aac96', error); } catch { } }
            }
            refreshRetained(); epoch = id; lowEpoch = ''; lowMap = undefined; lowInit = undefined; lowLast = undefined; lowFinishing = false; finishing = false; headSeq = 0; map = undefined; init = undefined; media = []; return epoch; },
        beginRendition(profile: AudioRenditionProfile, id: string) {
            if (!active() || !publisher || finishing || profile !== 'aac48mono' || lowPending) throw Error('Optional audio rendition unavailable');
            publisher.beginRendition(profile, id);
            lowGeneration++; lowEpoch = id; lowMap = undefined; lowInit = undefined; lowLast = undefined; lowFinishing = false;
        },
        async publish(object: StreamingAudioObject) {
            if (!active() || !o.privateKey || !epoch || finishing || head?.epochId === epoch && head.state !== 'running')
                throw Error('No active audio capture');
            const owned = snapshotSourceAudio(object);
            if (pending >= 1 || pendingBytes + owned.bytes.length > 4 * 1024 * 1024)
                throw Error('Audio publishing queue full');
            if (owned.kind === 'media') assertProgrammeAudioMediaEnvelope({profile: 'legacy', durationTicks: owned.fragment?.durationTicks ?? 0, timescale: owned.mapping?.timescale, lengthBytes: owned.bytes.length, previous: media.length && map ? {durationTicks: media[media.length - 1].durationTicks, timescale: map.timescale} : undefined});
            const fence = generation, capture = epoch;
            pending++;
            pendingBytes += owned.bytes.length;
            let complete!: () => void;
            publishingDone = new Promise<void>(resolve => { complete = resolve; });
            try {
                if (owned.kind === 'init') {
                    if (init || owned.sequence !== 0 || owned.fragment)
                        throw Error('Invalid audio init');
                    map = owned.mapping;
                }
                else if (!init || !map || !same(map, owned.mapping) || !owned.fragment || owned.sequence !== (media.at(-1)?.sequence ?? 0) + 1 || media.length && owned.fragment.startTicks !== media.at(-1)!.startTicks + media.at(-1)!.durationTicks)
                    throw Error('Invalid audio fragment sequence');
                const timing = owned.fragment ?? { startTicks: 0, durationTicks: 0 };
                const wire = await engine.put({ kind: owned.kind, track: 'audio', sequence: owned.sequence, mediaStartMs: timing.startTicks * 1000 / owned.mapping.timescale, durationMs: timing.durationTicks * 1000 / owned.mapping.timescale, mime: LIVE_AUDIO_MIME, codecConfigId: LIVE_AUDIO_CONFIG, bytes: owned.bytes });
                if (!active() || fence !== generation)
                    throw Error('Audio capture replaced');
                const d: ObjectDescriptorV2 = { ...wire, ...timing };
                try { historyArchive.add('legacy',epoch,epoch,owned.mapping,d,owned.bytes); if(o.enableRenditions)historyArchive.add('aac96',epoch,epoch,owned.mapping,d,owned.bytes); } catch {/* Archive pressure must not stop live publication. */}
                if (owned.kind === 'init')
                    init = d;
                else {
                    media.push(d);
                    if (media.length > LIVE_AUDIO_WINDOW)
                        media.shift();
                    await announce('running');
                    if (!active() || fence !== generation)
                        throw Error('Audio capture replaced');
                }
                // Optional metadata must never reject an otherwise working primary publication.
                try { publisher?.add('aac96', d, owned.mapping); } catch (error) { try { o.onRenditionError?.('aac96', error); } catch { } }
                const current = sourceCurrent(fence, capture);
                archiveObject(archiveGroup('legacy', capture), owned.mapping, d, owned.bytes, current);
                if (o.enableRenditions) archiveObject(archiveGroup('aac96', capture), owned.mapping, d, owned.bytes, current);
                return d;
            }
            finally {
                pending--;
                pendingBytes -= owned.bytes.length;
                complete();
            }
        },
        async publishRendition(profile: AudioRenditionProfile, object: StreamingAudioObject) {
            if (!active() || !publisher || !epoch || !lowEpoch || profile !== 'aac48mono' || lowFinishing || lowPending)
                throw Error('Optional audio publishing queue unavailable');
            const owned = snapshotSourceAudio(object);
            if (!owned.bytes.length || pendingBytes + owned.bytes.length > 4 * 1024 * 1024)
                throw Error('Optional audio publishing queue unavailable');
            const timing = owned.fragment ?? {startTicks: 0, durationTicks: 0};
            // Hashes are generated by the object engine; all other descriptor fields
            // are already known and can be checked against publisher state first.
            const candidate: ObjectDescriptorV2 = {kind: owned.kind, track: 'audio', sequence: owned.sequence,
                mediaStartMs: timing.startTicks * 1000 / owned.mapping.timescale, durationMs: timing.durationTicks * 1000 / owned.mapping.timescale,
                ...timing, mime: LIVE_AUDIO_MIME, codecConfigId: LIVE_AUDIO_MONO_CONFIG, lengthBytes: owned.bytes.length,
                infoHash: '0'.repeat(40), sha256: '0'.repeat(64)};
            publisher.validate(profile, candidate, owned.mapping);
            const fence = generation, capture = epoch, rendition = lowEpoch, lowFence = lowGeneration;
            lowPending++; pendingBytes += owned.bytes.length;
            const operation = (async () => {
                const wire = await engine.put({kind: owned.kind, track: 'audio', sequence: owned.sequence, mediaStartMs: timing.startTicks * 1000 / owned.mapping.timescale, durationMs: timing.durationTicks * 1000 / owned.mapping.timescale, mime: LIVE_AUDIO_MIME, codecConfigId: LIVE_AUDIO_MONO_CONFIG, bytes: owned.bytes});
                if (!active() || fence !== generation) throw Error('Audio capture replaced');
                const d: ObjectDescriptorV2 = {...wire, ...timing};
                publisher.add(profile, d, owned.mapping);
                try { historyArchive.add(profile,epoch,lowEpoch,owned.mapping,d,owned.bytes); } catch {/* Optional history never owns live capture. */}
                if (owned.kind === 'init') { lowMap = {...owned.mapping}; lowInit = {...d}; }
                else lowLast = {...d};
                archiveObject(archiveGroup(profile, capture, rendition), owned.mapping, d, owned.bytes, sourceCurrent(fence, capture, rendition, lowFence));
                return d;
            })();
            lowOperations.add(operation);
            try { return await operation; } finally { lowOperations.delete(operation); lowPending--; pendingBytes -= owned.bytes.length; }
        },
        async finishRendition(profile: AudioRenditionProfile, state: 'ended' | 'error' = 'ended') {
            if (!publisher || !lowEpoch || lowFinishing || profile !== 'aac48mono') throw Error('Optional audio rendition unavailable');
            lowFinishing = true;
            const fence = generation, capture = epoch, rendition = lowEpoch, lowFence = lowGeneration;
            await Promise.allSettled([...lowOperations]);
            if (!active() || fence !== generation || capture !== epoch || !rendition || rendition !== lowEpoch || lowFence !== lowGeneration) return;
            try { publisher.finish(profile, state); await publisher.whenSettled(); }
            finally { archiveTerminal(archiveGroup(profile, capture, rendition), lowMap, lowInit, lowLast, state, sourceCurrent(fence, capture, rendition, lowFence)); }
        },
        async finish(state: 'ended' | 'error' = 'ended') {
            if (!active() || !epoch) return;
            if (finishing) throw Error('Audio source is busy');
            finishing = true;
            const fence = generation, capture = epoch;
            await publishingDone;
            if (!active() || fence !== generation || epoch !== capture) return;
            await announce(state);
            if (!active() || fence !== generation || epoch !== capture) return;
            try { publisher?.finish('aac96', state); } catch (error) { try { o.onRenditionError?.('aac96', error); } catch { } }
            const current = sourceCurrent(fence, capture), last = media.at(-1);
            archiveTerminal(archiveGroup('legacy', capture), map, init, last, state, current);
            if (o.enableRenditions) archiveTerminal(archiveGroup('aac96', capture), map, init, last, state, current);
        },
        requestAudioHistory, fetchAudioHistory,
        fetch(d: ObjectDescriptorV2, signal?: AbortSignal, onVerifiedRemote?: (current:()=>boolean)=>void) { return fetchObject(d, signal, undefined, onVerifiedRemote); },
        fetchRendition(profile: AudioRenditionProfile, d: ObjectDescriptorV2, signal?: AbortSignal, onVerifiedRemote?: (current:()=>boolean)=>void) { return fetchObject(d, signal, profile, onVerifiedRemote); },
        tick() { expireHistory(); if (head && head.expiresAtMs <= now() && !expired) {
            expired = true;
            generation++;
            abortInvalidFetches('deadline');
            notify();
        } refreshRetained(); abortInvalidFetches('deadline'); for (const [id, p] of peers) {
            const retry = p.helloRetry, time = retry ? helloClock() : undefined;
            if (retry && active() && peers.get(id) === p && p.helloRetry === retry && retry.generation !== p.generation) p.helloRetry = undefined;
            else if (retry && active() && peers.get(id) === p && p.helloRetry === retry && time !== undefined) {
                if (retry.nextAt === null) retry.nextAt = time + HELLO_RETRY_MS;
                else if (time >= retry.nextAt) sendHello(id, p);
            }
            const compactRetry = p.compactHelloRetry, compactTime = compactRetry ? helloClock() : undefined;
            if (compactRetry && active() && peers.get(id) === p && p.compactHelloRetry === compactRetry) {
                if (compactRetry.generation !== p.generation || p.compactReceiveDisabled) p.compactHelloRetry = undefined;
                else if (compactTime !== undefined) {
                    if (compactRetry.nextAt === null) compactRetry.nextAt = compactTime + HELLO_RETRY_MS;
                    else if (compactTime >= compactRetry.nextAt) sendCompactHello(id, p);
                }
            }
            const retryTime = p.headRetries.size ? helloClock() : undefined;
            if (retryTime !== undefined && active() && peers.get(id) === p) for (const [key, retry] of p.headRetries) {
                if (retry.nextAt === null) { retry.nextAt = retryTime + HELLO_RETRY_MS; continue; }
                if (retryTime < retry.nextAt) continue;
                let m: any; try { m = JSON.parse(retry.raw); } catch { p.headRetries.delete(key); continue; }
                const valid = key === 'subscribe' ? !!o.enableRenditions && same(m, subscriptionMessage()) : key === 'legacy' ? matchesLegacy(id, m, retry.raw) && (needsLegacyMain(id) || !(o.enableRenditions && subscriptions.requested(id).some(profile => currentRendition(profile)))) : !!currentRendition(key as AudioRenditionProfile) && subscriptions.wants(id, key as AudioRenditionProfile) && same(m, currentRendition(key as AudioRenditionProfile));
                if (!p.hello || !valid) { p.headRetries.delete(key); continue; }
                // Reserve pacing before calling the queue, which can invoke observers.
                retry.nextAt = retryTime + HELLO_RETRY_MS;
                const legacyReply = key === 'legacy' ? p.legacyReply : undefined;
                if (legacyReply) legacyReply.lastAt = Math.max(legacyReply.lastAt, retryTime);
                const offered = legacyReply ? usableLegacy() : undefined;
                if (o.send(id, retry.raw)) {
                    if (offered) recordLegacyOffer(id, p, offered, retryTime);
                    if (p.headRetries.get(key) === retry) p.headRetries.delete(key);
                }
            }
            const local = p.localRecovery, localTime = local ? helloClock() : undefined;
            if (local && (local.generation !== p.generation || local.round !== p.round || p.connected || !p.hello)) p.localRecovery = undefined;
            else if (local && localTime !== undefined && active() && peers.get(id) === p) {
                if (local.nextAt === null) local.nextAt = localTime + HELLO_RETRY_MS;
                else if (localTime >= local.nextAt) {
                    const wall = now();
                    if (Number.isFinite(wall) && wall >= 0) {
                        p.localRecovery = undefined;
                        if (p.attempts >= 3) p.attempts = 2;
                        p.nextRetry = 0;
                        reconnect(id);
                    }
                }
            }
            if (active() && peers.get(id) === p && p.hello && !p.connected && p.nextRetry > 0 && p.nextRetry <= now()) reconnect(id);
        } },
        currentHead() { const h = usableLegacy(); return h ? JSON.parse(JSON.stringify(h)) as LiveAudioHead : undefined; },
        currentRenditionHead: currentRendition,
        /** Counts cached objects without touching their retention age; no fetch or peer data is exposed. */
        renditionCacheStatus(profile: AudioRenditionProfile) {
            const h = currentRendition(profile);
            return h ? {mediaObjects:h.media.length,cachedMediaObjects:h.media.filter(item=>engine.peek(item[4])).length,initCached:engine.peek(h.init[1])} : undefined;
        },
        /** The owned parent remains identifiable through primary finalization until replacement or close. */
        sourceCaptureId() { return active() && o.privateKey ? epoch || undefined : undefined; },
        isActive() { return active(); },
        subscribe(profiles: AudioRenditionProfile[], priority: AudioRenditionProfile[] = profiles) {
            if (!active() || !o.enableRenditions || !Array.isArray(profiles) || profiles.length < 1 || profiles.length > 2 || Object.keys(profiles).length !== profiles.length || new Set(profiles).size !== profiles.length || profiles.some(p => p !== 'aac96' && p !== 'aac48mono') || !Array.isArray(priority) || priority.length < 1 || priority.length > 2 || Object.keys(priority).length !== priority.length || new Set(priority).size !== priority.length || priority.some(p => !profiles.includes(p))) throw Error('Invalid audio subscription');
            if (same(wantedProfiles, profiles) && same(priorityProfiles, priority)) return;
            wantedProfiles = [...profiles]; priorityProfiles = [...priority]; for (const [id, p] of peers) if (p.hello) sendSubscription(id);
        },
        async whenRenditionsSettled() { await Promise.allSettled([...lowOperations]); return publisher ? publisher.whenSettled() : {pendingOperations: 0, pendingTimers: 0}; },
        inspectTransfer() { const h=usableLegacy(), last=h?.media.at(-1),m=h?.map,observed=now();return {counters:engine.peekStats?.(), peers:engine.peekPeers?.()??[], pending, pendingBytes, headAgeMs:h&&Number.isFinite(h.issuedAtMs)&&Number.isFinite(observed)&&observed>=h.issuedAtMs?observed-h.issuedAtMs:null, edgeMs:last&&m?1000*(m.firstCommonTicks/m.commonTimescale+(last.startTicks+last.durationTicks-m.firstPtsTicks)/m.timescale):null, state:h?.state??null}; },
        stats() { const last = head?.media.at(-1), m = head?.map; return { ...engine.stats(), peers: peers.size, pending, pendingBytes, headAgeMs: head ? Math.max(0, now() - head.issuedAtMs) : -1, commonEdgeMs: last && m ? 1000 * (m.firstCommonTicks / m.commonTimescale + (last.startTicks + last.durationTicks - m.firstPtsTicks) / m.timescale) : null }; },
        forgetPeer(id: string) { const p = peers.get(id), prune = !!p?.legacyReply?.windows.length; if (p)
            { historyRate.delete(id);for(const [key,v] of issued)if(v.peer===id)issued.delete(key);for(const [key,v] of receivedGrants)if(v.sourcePeer===id)receivedGrants.delete(key); p.generation++; if (p.headReplyTimer !== undefined) clearTimer(p.headReplyTimer); clearRenditionReplies(p); clearLegacyReply(p); } peers.delete(id); subscriptions.remove(id); engine.closePeer(id); if (prune) refreshRetained(); notify(); },
        close() { if (closed)
            return; closed = true; generation++; abortFetches(); cancelHistory('Audio room closed');issued.clear();outbound.clear();seenRequests.clear();historyRate.clear();receivedGrants.clear();historyArchive.close(); publisher?.close(); renditionHeads?.close(); subscriptions.close(); head = undefined; packedHead = undefined; packedRaw = ''; recording = undefined; retiredRecordings.clear(); retained.clear(); for (const p of peers.values()) { if (p.headReplyTimer !== undefined) clearTimer(p.headReplyTimer); clearRenditionReplies(p); clearLegacyReply(p); } peers.clear(); engine.close(); notify(); }
    };
}
