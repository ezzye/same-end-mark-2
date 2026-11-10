import {createRetainedAudioReceiver} from './retained-audio-receiver';
import {createRetainedAudioPlayback} from './retained-audio-playback';
import {RetainedAudioReservationExhausted, type RetainedAudioSourceEnvelope} from './retained-programme-audio';
import {liveAudioReserveSeconds} from './live-audio-viewer';
import type {ObjectDescriptorV2} from './contracts-v2';
import type {PreservedEnvelope} from './programme-playback';

type Profile = 'legacy' | 'aac96' | 'aac48mono';
type Options = {
    roomId: string; sourceKey: string; profile: Profile; element: HTMLAudioElement;
    fetch: (descriptor: ObjectDescriptorV2, signal: AbortSignal) => Promise<Uint8Array>;
    current: () => boolean; canConsume: () => boolean; changed?: () => void;
    maxBytes: number; maxEntries: number; maxDurationSeconds: number;
    /** Caller must independently establish this ceiling for this source. */
    sourceEnvelope?: RetainedAudioSourceEnvelope | null;
    now?: () => number; monotonicNow?: () => number;
    setHeartbeat?: (fn: () => void, ms: number) => ReturnType<typeof setInterval>;
    clearHeartbeat?: (id: ReturnType<typeof setInterval>) => void;
    /** Intermediate opt-in: owner must synchronously release its exact lease. */
    allowReservations?: boolean; onReservationExhausted?: () => void;
};

/** Owns one authenticated room/profile; never silently rejoins or seeks ahead. */
export function createRetainedProgrammeAudioBridge(options: Options) {
    if (!['legacy', 'aac96', 'aac48mono'].includes(options.profile)) throw Error('Invalid retained audio profile');
    const {element} = options, startReserve = liveAudioReserveSeconds(options.profile);
    const setHeartbeat = options.setHeartbeat ?? setInterval, clearHeartbeat = options.clearHeartbeat ?? clearInterval;
    const fetchAbort = new AbortController();
    let closed = false, failing = false, failed: string | undefined, cleanupError: string | undefined, queued = false;
    let heartbeat: ReturnType<typeof setInterval> | undefined, closing: Promise<void> | undefined, playerClosing: Promise<void> | undefined;
    let identity: {recordingId: string; epochId: string; profile: Profile} | undefined;
    let begun = false, pressureBlocked = false, handlingPressure = false, clockHigh = -1;
    let held: {id: number; deadline: number} | undefined;
    const clock = () => {
        const value = (options.monotonicNow ?? (() => performance.now()))();
        if (!Number.isFinite(value) || value < 0 || value < clockHigh) throw Error('Invalid retained audio monotonic clock');
        clockHigh = value; return value;
    };
    const notify = () => { if (!queued) { queued = true; queueMicrotask(() => { queued = false; try { options.changed?.(); } catch { } }); } };
    const receiver = createRetainedAudioReceiver({ledger: {roomId: options.roomId, sourceKey: options.sourceKey, expectedProfile: options.profile,
        maxBytes: options.maxBytes, maxEntries: options.maxEntries, maxDurationSeconds: options.maxDurationSeconds,
        sourceEnvelope: options.sourceEnvelope, now: options.now},
        fetch: async (descriptor, signal) => {
            const controller = new AbortController();
            const abort = () => controller.abort();
            if (signal.aborted || fetchAbort.signal.aborted) abort();
            else { signal.addEventListener('abort', abort, {once: true}); fetchAbort.signal.addEventListener('abort', abort, {once: true}); }
            try { return await options.fetch(descriptor, controller.signal); }
            finally { signal.removeEventListener('abort', abort); fetchAbort.signal.removeEventListener('abort', abort); }
        }, beforeReceive: () => usable() && deadlineAllowsReceive(), changed: notify});
    const playback = createRetainedAudioPlayback({receiver, element, canConsume: () => !closed && !failed && options.current() && options.canConsume(), now: clock, changed: notify});
    const current = () => { try { return !closed && options.current(); } catch { return false; } };
    function clearTimer() { if (heartbeat !== undefined) { try { clearHeartbeat(heartbeat); } catch (error) { cleanupError ??= String(error); } heartbeat = undefined; } }
    function closePlayer() {
        if (!playerClosing) playerClosing = Promise.resolve().then(() => playback.close()).catch(error => { cleanupError ??= String(error); });
        return playerClosing;
    }
    // An operational error must stop reception/output, but leave verified bytes
    // owned by this session until the caller explicitly closes it.
    function fail(error: unknown) {
        if (closed || failed || failing) return;
        failing = true;
        clearTimer(); fetchAbort.abort();
        // Keep the actual owner grant until the final audible position commits.
        try { playback.pause(); } catch (e) { cleanupError ??= String(e); }
        failed = error instanceof Error ? error.message : String(error);
        failing = false;
        void closePlayer(); notify();
    }
    function close() {
        if (closing) return closing;
        closed = true; clearTimer(); fetchAbort.abort();
        try { receiver.close(); } catch (error) { cleanupError ??= String(error); }
        closing = closePlayer(); notify(); return closing;
    }
    function usable() { return current() && !failed && !failing; }
    function relievePressure() {
        if (!held) { pressureBlocked = false; return true; }
        if (handlingPressure) return false;
        handlingPressure = true;
        try { options.onReservationExhausted?.(); } catch { /* The owner still holds the lease. */ }
        finally { handlingPressure = false; }
        pressureBlocked = !!held;
        if (pressureBlocked) notify();
        return !pressureBlocked;
    }
    function deadlineAllowsReceive() {
        const at = clock();
        if (held && at >= held.deadline) pressureBlocked = true;
        return !pressureBlocked || relievePressure();
    }
    function tick() {
        if (closed || failed || failing) return;
        if (!current()) { void close(); return; }
        try {
            let r = receiver.status();
            if (r.detail === 'Retained audio reservation exhausted' || r.phase === 'capacity-wait' && held) pressureBlocked = true;
            if (deadlineAllowsReceive()) receiver.tick();
            r = receiver.status();
            if (r.phase === 'error') { fail(r.detail || 'Retained reception failed'); return; }
            const ledger = r.ledger;
            if (!begun) {
                const join = receiver.availableJoinPoint();
                const ahead = join === undefined || ledger.receivedEdge === null ? 0 : ledger.receivedEdge - join;
                if (join !== undefined && (ahead >= startReserve || r.phase === 'ended' && ahead > 0)) { receiver.begin(join); begun = true; }
            }
            if (begun) playback.tick();
            const p = playback.status();
            if (p.phase === 'error') fail(p.detail || 'Retained playback failed');
        } catch (error) { fail(error); }
    }
    function updateHead(raw: unknown) {
        if (!current()) { void close(); throw Error('Retained audio bridge closed'); }
        if (failed || failing) throw Error('Retained audio bridge failed');
        try { if (!deadlineAllowsReceive()) throw Error('Retained audio reservation pressure unresolved'); }
        catch (error) { if (!(error instanceof Error && error.message === 'Retained audio reservation pressure unresolved')) fail(error); throw error; }
        let result: ReturnType<typeof receiver.updateHead>;
        try { result = receiver.updateHead(raw); }
        catch (error) {
            if (!(error instanceof RetainedAudioReservationExhausted)) {
                const state = receiver.status();
                if (state.phase === 'error') fail(state.detail || String(error));
                throw error;
            }
            pressureBlocked = true;
            if (!relievePressure()) throw error;
            result = receiver.updateHead(raw); // One retry, only after owner release.
        }
        identity ??= {recordingId: result.recordingId, epochId: result.epochId, profile: result.profile};
        notify(); return result;
    }
    function pause() { if (usable()) playback.pause(); }
    function pauseCommitted() {
        if (!usable() || !identity || !begun || !element.paused) return false;
        const r = receiver.status(), p = playback.status(), ledger = r.ledger;
        return r.phase !== 'error' && !ledger.closed && ledger.recordingId === identity.recordingId && ledger.epochId === identity.epochId && ledger.profile === identity.profile &&
            p.phase === 'paused' && !!p.native && p.positioned && p.sourceCurrentTime !== null && ledger.cursor !== null && p.sourceCurrentTime === ledger.cursor;
    }
    function setMuted(muted: boolean) {
        if (!usable()) throw Error('Retained audio bridge unavailable');
        if (muted && !element.muted) {
            playback.pause();
            if (!element.paused || begun && !pauseCommitted()) { fail('Retained audio pause could not be committed'); throw Error('Retained audio pause could not be committed'); }
        }
        if (!muted && !options.canConsume()) throw Error('Retained audio owner grant unavailable');
        element.muted = muted;
    }
    function play() {
        const phase = playback.status().phase;
        if (!usable() || element.muted || !options.canConsume() || !begun || phase !== 'ready' && phase !== 'paused')
            return Promise.reject(Error('Retained audio is not ready or has no owner grant'));
        return playback.play();
    }
    function previewReservation(value: PreservedEnvelope) {
        if (!usable() || !options.allowReservations || !options.onReservationExhausted) return {ok: false as const, reason: 'unavailable' as const};
        return receiver.previewReservation(value);
    }
    function reserve(value: PreservedEnvelope) {
        if (!usable() || !options.allowReservations || !options.onReservationExhausted || !pauseCommitted()) return {ok: false as const, reason: 'unavailable' as const};
        let deadline: number;
        try {
            const duration = value.clipSeconds + value.recoverySeconds;
            if (!Number.isFinite(duration) || duration <= 0) throw Error('Invalid retained audio reservation duration');
            deadline = clock() + duration * 1000;
            if (!Number.isFinite(deadline) || deadline <= clockHigh) throw Error('Invalid retained audio reservation deadline');
        } catch (error) { fail(error); return {ok: false as const, reason: 'unavailable' as const}; }
        const result = receiver.reserve(value);
        if (!result.ok) return result;
        const token = {id: result.lease, deadline}; held = token;
        let released = false;
        return {ok: true as const, lease: {release: () => {
            if (released || closed || held !== token) return false;
            const ok = receiver.release(token.id);
            if (ok) { released = true; held = undefined; pressureBlocked = false; }
            return ok;
        }}};
    }
    heartbeat = setHeartbeat(tick, 200);
    return {updateHead, tick, play, pause, setMuted, pauseCommitted, previewReservation, reserve, close,
        status: () => ({closed, failed: failed ?? null, pressureBlocked, identity: identity ? {...identity} : null, begun,
            startReserveSeconds: startReserve, receiver: receiver.status(), playback: playback.status()}),
        async whenSettled() {
            if (closing) await closing; else if (playerClosing) await playerClosing;
            const [r, p] = await Promise.all([receiver.whenSettled(), playback.whenSettled()]);
            return {verified: !cleanupError && r.verified && p.verified, receiver: r, playback: p, cleanupError: cleanupError ?? null, operationalError: failed ?? null};
        }};
}
