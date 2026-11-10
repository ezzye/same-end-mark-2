import {createRetainedProgrammeAudio} from './retained-programme-audio';
import {PeerFetchUnavailable} from './peer-fetch-errors';
import type {ObjectDescriptorV2} from './contracts-v2';

type LedgerOptions = Parameters<typeof createRetainedProgrammeAudio>[0];
type ReceivePhase = 'awaiting-head' | 'awaiting-media' | 'fetching' | 'retry-wait' | 'ended' | 'error' | 'closed';
type Options = {
    ledger: LedgerOptions;
    /** Must independently enforce the room's current exact-descriptor permission. */
    fetch: (descriptor: ObjectDescriptorV2, signal: AbortSignal) => Promise<Uint8Array>;
    changed?: () => void;
};
const sameDescriptor = (a: ObjectDescriptorV2, b: ObjectDescriptorV2) =>
    a.kind === b.kind && a.track === b.track && a.sequence === b.sequence &&
    a.startTicks === b.startTicks && a.durationTicks === b.durationTicks &&
    a.mediaStartMs === b.mediaStartMs && a.durationMs === b.durationMs &&
    a.mime === b.mime && a.codecConfigId === b.codecConfigId &&
    a.lengthBytes === b.lengthBytes && a.infoHash === b.infoHash && a.sha256 === b.sha256;

/**
 * Receives one authenticated object at a time, independently of playback.
 * Verified replay remains local to the finite ledger; this grants no remote
 * permission for historical descriptors and does not attest source capacity.
 */
export function createRetainedAudioReceiver(options: Options) {
    const now = options.ledger.now ?? Date.now;
    let clockHighWater = -1;
    let phase: ReceivePhase = 'awaiting-head';
    let detail = '';
    let retryAt = 0;
    let failures = 0;
    let closed = false;
    let flight: Promise<void> | undefined;
    let abort: AbortController | undefined;
    let generation = 0;

    function notify() {
        try { options.changed?.(); } catch { /* Observers do not own reception. */ }
    }
    function fail(message: string) {
        phase = 'error';
        detail = message;
        notify();
    }
    // Callbacks and awaits can change phase outside TypeScript's local narrowing.
    function failed() {
        return phase === 'error';
    }
    function clock() {
        const value = now();
        if (!Number.isSafeInteger(value) || value < 0) throw Error('Invalid receiver clock');
        if (value < clockHighWater) throw Error('Receiver clock regressed');
        clockHighWater = value;
        return value;
    }
    // Ledger and receiver share the same time fence, including checks made
    // while hashing; a head observed expired cannot later become fresh.
    const ledger = createRetainedProgrammeAudio({...options.ledger, now: clock});
    function authorized(descriptor: ObjectDescriptorV2) {
        const time = clock();
        const head = ledger.currentHead();
        if (!head || head.expiresAtMs <= time || head.state === 'error') return false;
        const current = descriptor.kind === 'init' ? head.init : head.media.find(item => item.sequence === descriptor.sequence);
        return !!current && sameDescriptor(current, descriptor);
    }
    function updateHead(raw: unknown) {
        if (closed) throw Error('Receiver closed');
        try {
            const accepted = ledger.acceptHead(raw);
            if (phase !== 'error' && !flight) phase = 'awaiting-media';
            notify();
            return accepted;
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            if (/Audio (identity changed|head gap|head regressed|terminal state changed|issued time regressed|source envelope|index capacity)|Retained audio capacity/.test(message)) fail(message);
            throw error;
        }
    }
    function chooseNext(): ObjectDescriptorV2 | undefined {
        const time = clock();
        const head = ledger.currentHead();
        if (!head || head.expiresAtMs <= time) {
            phase = 'awaiting-head';
            return undefined;
        }
        if (!ledger.status().initRetained) return head.init;
        const sequence = head.nextSequence;
        const descriptor = sequence === null ? undefined : head.media.find(item => item.sequence === sequence);
        if (!descriptor) {
            if (sequence !== null && head.media.length && sequence < head.media[0].sequence)
                fail('Authenticated audio gap');
            else phase = head.state === 'ended' ? 'ended' : 'awaiting-media';
        }
        return descriptor;
    }
    function tick() {
        if (closed || flight || failed() || phase === 'ended') return;
        try {
            if (clock() < retryAt) { phase = 'retry-wait'; return; }
        } catch (error) { fail(String(error)); return; }
        const fence = generation;
        const controller = new AbortController();
        abort = controller;
        phase = 'fetching';
        // Claim the only flight before notifying, including synchronous reentry.
        let finish!: () => void;
        const claimed = new Promise<void>(resolve => { finish = resolve; });
        flight = claimed;
        notify();
        void (async () => {
            try {
                // A bounded serial batch drains an immediately available head;
                // each network/digest await yields without creating a work queue.
                for (let count = 0; count < 16; count++) {
                    if (closed || generation !== fence || failed()) return;
                    const descriptor = chooseNext();
                    if (!descriptor) return;
                    const selected = {...descriptor};
                    if (!authorized(selected)) { phase = 'awaiting-head'; return; }
                    const bytes = await options.fetch({...selected}, controller.signal);
                    if (closed || generation !== fence || controller.signal.aborted || failed()) return;
                    if (!authorized(selected)) {
                        phase = 'awaiting-head';
                        detail = 'Fetched object no longer in the current signed head';
                        return;
                    }
                    try {
                        await ledger.append(selected.sequence, bytes, () => !closed && generation === fence && authorized(selected));
                    } catch (error) {
                        if (!closed && generation === fence && !authorized(selected)) {
                            phase = 'awaiting-head';
                            detail = 'Fetched object no longer in the current signed head';
                            return;
                        }
                        throw error;
                    }
                    if (closed || generation !== fence || failed()) return;
                    failures = 0;
                    retryAt = 0;
                    detail = '';
                    phase = 'awaiting-media';
                }
            } catch (error) {
                if (closed || generation !== fence) return;
                if (error instanceof PeerFetchUnavailable) {
                    failures++;
                    detail = 'Peer audio temporarily unavailable';
                    if (failures >= 3) phase = 'error';
                    else {
                        try { retryAt = clock() + 1000 * 2 ** failures; phase = 'retry-wait'; }
                        catch (clockError) { phase = 'error'; detail = String(clockError); }
                    }
                } else {
                    phase = 'error';
                    detail = error instanceof Error ? error.message : String(error);
                }
            } finally {
                if (flight === claimed) flight = undefined;
                if (abort === controller) abort = undefined;
                finish();
                if (!closed && generation === fence) notify();
            }
        })();
    }
    function close() {
        if (closed) return;
        closed = true;
        generation++;
        phase = 'closed';
        abort?.abort();
        ledger.close();
        notify();
    }
    return {
        updateHead, tick,
        begin: ledger.begin, advance: ledger.advance, previewReservation: ledger.previewReservation, reserve: ledger.reserve,
        release: ledger.release, read: ledger.read, replayPlan: ledger.replayPlan, availableJoinPoint: ledger.availableJoinPoint,
        status: () => ({phase, detail, failures, retryAt, inFlight: !!flight, ledger: ledger.status()}),
        close,
        async whenSettled() { while (flight) await flight; return {verified: !flight, pendingOperations: flight ? 1 : 0}; },
    };
}
