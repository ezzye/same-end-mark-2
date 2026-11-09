import type {SharedSendArbiter} from './shared-send-arbiter';
import {PeerFetchUnavailable} from './peer-fetch-errors';
import { createObjectPeerEngine, isCleanPeerFetchAbort } from './peer-engine';
import { LIVE_AUDIO_CONFIG, LIVE_AUDIO_MIME, LIVE_AUDIO_WINDOW, signAudioHead, verifyAudioHead, type LiveAudioHead } from './live-audio-contract';
import type { StreamingAudioObject } from './experimental-audio';
import type { AudioTimebase } from './audio-mp4-timing';
import type { ObjectDescriptorV2 } from './contracts-v2';
import type { PeerDeliveryObservation } from './contracts';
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
    now?: () => number;
    setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
    clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
};
type Peer = {
    hello: boolean;
    connected: boolean;
    generation: number;
    round: number;
    attempts: number;
    nextRetry: number;
    lastPathReset: number;
};
const enc = new TextEncoder();
// Bounds apply only to already-authorized receiver fetches. They do not extend
// the sender's retained window or permit a new request for an old descriptor.
const MAX_FETCH_LEASES = 2, MAX_FETCH_LEASE_BYTES = 1024 * 1024, FETCH_LEASE_MS = 12000;
// Keep issue times ordered during small corrections; expiry uses the current wall clock.
const MAX_SOURCE_CLOCK_LEAD_MS = 1000;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const exact = (v: any, keys: string[]) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
/** Audio-only peer lane; wire metadata travels through authenticated room chat. */
export function createLiveAudioRoom(o: Options) {
    const now = o.now ?? Date.now, peers = new Map<string, Peer>(), retained = new Set<string>(), retired = new Set<string>();
    let closed = false, generation = 0, head: LiveAudioHead | undefined, epoch = '', headSeq = 0, map: AudioTimebase | undefined, init: ObjectDescriptorV2 | undefined, media: ObjectDescriptorV2[] = [], pending = 0, pendingBytes = 0, lastEpochTime = 0, finishing = false, expired = false;
    let publishingDone: Promise<void> = Promise.resolve();
    let lastSourceIssuedAtMs = -1;
    let fetchLeases = 0, fetchLeaseBytes = 0;
    type FetchCancellation = {reason?: 'deadline' | 'cancel'};
    const fetchControllers = new Map<AbortController, FetchCancellation>();
    const abortFetches = (reason: 'deadline' | 'cancel' = 'cancel') => { for (const [controller, state] of fetchControllers) { if (reason === 'cancel' || !state.reason) state.reason = reason; controller.abort(); } };
    const setTimer = o.setTimer ?? setTimeout, clearTimer = o.clearTimer ?? clearTimeout;
    const send = (id: string, value: unknown) => { const raw = JSON.stringify(value); return enc.encode(raw).length <= 4096 && o.send(id, raw); };
    const notify = () => { try {
        o.onChange?.();
    }
    catch { } };
    const active = () => !closed && o.current();
    const engine = createObjectPeerEngine({ sharedSender: o.sharedSender, selfId: o.selfId, roomId: o.roomId, iceServers: o.iceServers, maxObjectBytes: 2 * 1024 * 1024, maxCacheBytes: 8 * 1024 * 1024, cacheTtlMs: 30000, expireInit: false, cacheEviction: 'media-first', pieceWindow: 4,
        canServe: () => active() && (!!o.privateKey || o.canForward()), canServeHash: hash => !!head && head.expiresAtMs > now() && retained.has(hash), onDelivery: o.onDelivery,
        sendSignal: (id, signal, current) => { if (!active() || !peers.get(id)?.hello || current && !current() || !send(id, { type: 'live-audio-signal', version: 1, round: peers.get(id)!.round, signal }))
            throw Error('Audio signal could not be queued'); },
        onState: (id, state) => { const p = peers.get(id); if (!p)
            return; p.connected = state === 'connected'; if (p.connected) {
            p.attempts = 0;
            p.nextRetry = 0;
        }
        else if (['failed', 'closed', 'disconnected'].includes(state) && p.hello) {
            p.nextRetry = now() + 3000;
        } notify(); }, onStats: notify
    }, 'audio', 'live-audio-1-');
    const refreshRetained = () => { const wanted = new Set<string>(); if (head) {
        wanted.add(head.init.infoHash);
        for (const d of head.media)
            wanted.add(d.infoHash);
    } for (const hash of retained)
        if (!wanted.has(hash)) {
            retained.delete(hash);
            engine.drop(hash);
        } for (const hash of wanted)
        retained.add(hash); };
    const broadcast = () => { if (!head || head.expiresAtMs <= now())
        return; for (const [id, p] of peers)
        if (p.hello)
            send(id, head); };
    const accept = (candidate: LiveAudioHead) => {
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
                if (!same(candidate.map, head.map))
                    throw Error('Audio head rejected: mapping');
                if (!same(candidate.init, head.init))
                    throw Error('Audio head rejected: initialization');
                const prior = new Map(head.media.map(d => [d.sequence, d]));
                for (const d of candidate.media) {
                    const old = prior.get(d.sequence);
                    if (old && !same(old, d))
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
                abortFetches();
            }
            lastEpochTime = candidate.issuedAtMs;
        }
        head = JSON.parse(JSON.stringify(candidate));
        if (o.privateKey) lastSourceIssuedAtMs = candidate.issuedAtMs;
        expired = false;
        refreshRetained();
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
    const attach = (id: string) => { if (!active() || !id || id === o.selfId || id.length > 256 || peers.size >= 7 && !peers.has(id))
        return false; if (!peers.has(id))
        peers.set(id, { hello: false, connected: false, generation: 0, round: 0, attempts: 0, nextRetry: 0, lastPathReset: -Infinity }); return send(id, { type: 'live-audio-hello', version: 1 }); };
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
        engine.closePeer(id);
        if (!send(id, { type: 'live-audio-reset', version: 1, round: p.round }))
            return false;
        void engine.connect(id, true).catch(() => { p.connected = false; notify(); });
        return true;
    };
    return {
        attach, ready: attach, recover: reconnect, newPath(id: string) { const p = peers.get(id); if (!p || now() - p.lastPathReset < 3000)
            return false; p.lastPathReset = now(); p.attempts = 0; p.nextRetry = 0; return reconnect(id); },
        canSend(id: string, raw: string) { try {
            if (!active() || !peers.has(id) || enc.encode(raw).length > 4096)
                return false;
            const m = JSON.parse(raw);
            if (m.type === 'live-audio-hello')
                return exact(m, ['type', 'version']) && m.version === 1;
            if (m.type === 'live-audio-signal')
                return !!peers.get(id)?.hello && exact(m, ['type', 'version', 'round', 'signal']) && m.version === 1 && m.round === peers.get(id)?.round;
            if (m.type === 'live-audio-reset' || m.type === 'live-audio-reset-request')
                return !!peers.get(id)?.hello && (m.type !== 'live-audio-reset-request' || !peers.get(id)?.connected) && exact(m, ['type', 'version', 'round']) && m.version === 1 && m.round === peers.get(id)?.round;
            if (m.type === 'live-audio-head')
                return !!peers.get(id)?.hello && !!head && head.expiresAtMs > now() && same(m, head);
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
            try {
                if (m.type === 'live-audio-hello' && exact(m, ['type', 'version']) && m.version === 1) {
                    if (!p.hello) {
                        p.hello = true;
                        send(id, { type: 'live-audio-hello', version: 1 });
                        const token = ++p.generation;
                        void engine.connect(id, o.selfId < id).then(() => { if (active() && peers.get(id) === p && p.generation === token && head)
                            send(id, head); }).catch(() => { if (peers.get(id) === p) {
                            p.connected = false;
                            p.nextRetry = now() + 3000;
                            notify();
                        } });
                    }
                    else if (head)
                        send(id, head);
                    return true;
                }
                if (m.type === 'live-audio-reset-request' && p.hello && o.selfId < id && exact(m, ['type', 'version', 'round']) && m.version === 1 && m.round === p.round) {
                    reconnect(id);
                    return true;
                }
                if (m.type === 'live-audio-reset' && p.hello && o.selfId > id && exact(m, ['type', 'version', 'round']) && m.version === 1 && Number.isSafeInteger(m.round) && m.round > p.round && m.round <= 1000000) {
                    p.round = m.round;
                    p.generation++;
                    engine.closePeer(id);
                    p.connected = false;
                    p.nextRetry = now() + 3000;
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
                    const candidate = verifyAudioHead(m, o.roomId, o.sourceKey, now());
                    accept(candidate);
                    return true;
                }
            }
            catch { }
            return true;
        },
        beginCapture(id: string) { if (!o.privateKey || !active() || !/^[A-Za-z0-9_-]{43}$/.test(id) || retired.has(id) || head?.epochId === id)
            throw Error('Invalid audio capture'); generation++; abortFetches(); if (epoch)
            retired.add(epoch); if (head)
            retired.add(head.epochId); head = undefined; refreshRetained(); epoch = id; finishing = false; headSeq = 0; map = undefined; init = undefined; media = []; return epoch; },
        async publish(object: StreamingAudioObject) {
            if (!active() || !o.privateKey || !epoch || finishing || head?.epochId === epoch && head.state !== 'running')
                throw Error('No active audio capture');
            if (!(object.bytes instanceof Uint8Array) || object.bytes.length > (object.kind === 'init' ? 256 * 1024 : 512 * 1024) || pending >= 1 || pendingBytes + object.bytes.length > 4 * 1024 * 1024)
                throw Error('Audio publishing queue full');
            const fence = generation, owned = { ...object, bytes: object.bytes.slice(), mapping: { ...object.mapping }, fragment: object.fragment ? { ...object.fragment } : undefined };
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
                return d;
            }
            finally {
                pending--;
                pendingBytes -= owned.bytes.length;
                complete();
            }
        },
        async finish(state: 'ended' | 'error' = 'ended') { if (!active() || !epoch)
            return; if (finishing)
            throw Error('Audio source is busy'); finishing = true; const fence = generation; await publishingDone; if (active() && fence === generation)
            await announce(state); },
        async fetch(d: ObjectDescriptorV2, signal?: AbortSignal) {
            const fence = generation, h = head, started = now();
            if (!active() || !h || h.expiresAtMs <= started || !retained.has(d.infoHash) || ![h.init, ...h.media].some(x => same(x, d)))
                throw new PeerFetchUnavailable('Audio object no longer available');
            if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
            if (!Number.isSafeInteger(d.lengthBytes) || d.lengthBytes <= 0 || fetchLeases >= MAX_FETCH_LEASES || fetchLeaseBytes + d.lengthBytes > MAX_FETCH_LEASE_BYTES)
                throw new PeerFetchUnavailable('Audio fetch capacity reached');
            // Copy the exact signed descriptor before awaiting; callers cannot
            // change the authorization or size while the engine verifies bytes.
            const descriptor = JSON.parse(JSON.stringify(d)) as ObjectDescriptorV2;
            const deadline = Math.min(h.expiresAtMs, started + FETCH_LEASE_MS), authorizedEpoch = h.epochId;
            const suppliers = [...peers].filter(([, p]) => p.hello && p.connected).map(([id]) => id);
            // The signed descriptor grants authority; suppliers provide
            // availability. A completed verified object stays valid if a peer
            // subsequently leaves, while engine.closePeer still cancels work.
            const controller = new AbortController();
            const cancellation: FetchCancellation = {};
            const cancel = () => { cancellation.reason = 'cancel'; controller.abort(); };
            const expire = () => { if (!cancellation.reason) cancellation.reason = 'deadline'; controller.abort(); };
            fetchLeases++; fetchLeaseBytes += descriptor.lengthBytes;
            fetchControllers.set(controller, cancellation);
            let timer: ReturnType<typeof setTimeout> | undefined;
            try {
                signal?.addEventListener('abort', cancel, { once: true });
                if (signal?.aborted) cancel();
                timer = setTimer(expire, Math.max(0, deadline - now()));
                const result = await engine.fetch({ ...descriptor, track: 'audio' }, suppliers, controller.signal);
                if (controller.signal.aborted) {
                    if (cancellation.reason === 'deadline') throw new PeerFetchUnavailable('Audio fetch timed out');
                    throw new DOMException('Aborted', 'AbortError');
                }
                if (!active() || fence !== generation || now() >= deadline || !head || head.expiresAtMs <= now() || head.epochId !== authorizedEpoch)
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
        },
        tick() { if (head && head.expiresAtMs <= now() && !expired) {
            expired = true;
            generation++;
            abortFetches('deadline');
            notify();
        } for (const [id, p] of peers)
            if (p.hello && !p.connected && p.nextRetry > 0 && p.nextRetry <= now())
                reconnect(id); },
        currentHead() { return head && head.expiresAtMs > now() ? JSON.parse(JSON.stringify(head)) as LiveAudioHead : undefined; },
        stats() { const last = head?.media.at(-1), m = head?.map; return { ...engine.stats(), peers: peers.size, pending, pendingBytes, headAgeMs: head ? Math.max(0, now() - head.issuedAtMs) : -1, commonEdgeMs: last && m ? 1000 * (m.firstCommonTicks / m.commonTimescale + (last.startTicks + last.durationTicks - m.firstPtsTicks) / m.timescale) : null }; },
        forgetPeer(id: string) { const p = peers.get(id); if (p)
            p.generation++; peers.delete(id); engine.closePeer(id); notify(); },
        close() { if (closed)
            return; closed = true; generation++; abortFetches(); head = undefined; retained.clear(); peers.clear(); engine.close(); notify(); }
    };
}
