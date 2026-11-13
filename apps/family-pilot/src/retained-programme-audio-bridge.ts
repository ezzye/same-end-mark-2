import type {SharedRetainedBudget} from './shared-retained-budget';
import {createRetainedAudioReceiver} from './retained-audio-receiver';
import {createRetainedAudioPlayback} from './retained-audio-playback';
import {RetainedAudioReservationExhausted, type RetainedAudioSourceEnvelope} from './retained-programme-audio';
import {liveAudioReserveSeconds} from './live-audio-viewer';
import type {ObjectDescriptorV2} from './contracts-v2';
import type {PreservedEnvelope} from './programme-playback';
import type {HistoryGrant,HistoryQuery} from './live-audio-history-contract';
import type {AudibleAudioPosition} from './retained-audio-playback';
import type {VerifiedRetainedAudioObject,LocalArchiveRead} from './retained-audio-receiver';

type Profile = 'legacy' | 'aac96' | 'aac48mono';
type Options = {
    roomId: string; sourceKey: string; profile: Profile; element: HTMLAudioElement;
    fetch: (descriptor: ObjectDescriptorV2, signal: AbortSignal, onVerifiedRemote?: (current:()=>boolean)=>void) => Promise<Uint8Array>;
    current: () => boolean;
    /** Stable owner lifetime across transport changes. Omit for legacy one-lifetime behavior. */
    ownerCurrent?: () => boolean; canReceive?: () => boolean; canConsume: () => boolean; changed?: () => void;
    maxBytes: number; maxEntries: number; maxDurationSeconds: number; sharedBudget?: SharedRetainedBudget;
    /** Caller must independently establish this ceiling for this source. */
    sourceEnvelope?: RetainedAudioSourceEnvelope | null;
    now?: () => number; monotonicNow?: () => number;
    startAtSourceSeconds?: number;
    history?: {requester:string;request:(query:HistoryQuery,signal:AbortSignal)=>Promise<HistoryGrant>;fetch:(grant:HistoryGrant,descriptor:ObjectDescriptorV2,signal:AbortSignal)=>Promise<Uint8Array>};
    setHeartbeat?: (fn: () => void, ms: number) => ReturnType<typeof setInterval>;
    clearHeartbeat?: (id: ReturnType<typeof setInterval>) => void;
    /** Intermediate opt-in: owner must synchronously release its exact lease. */
    allowReservations?: boolean; onReservationExhausted?: () => void;
    onVerifiedObject?: (object: VerifiedRetainedAudioObject, signal: AbortSignal, remainingMediaMs: number | undefined) => void | Promise<void>;
    loadVerifiedArchive?: LocalArchiveRead;
    onAudiblePositionCommitted?: (position: AudibleAudioPosition) => void;
    /** Requires a stable, independently deadline-bound room owner. */
    allowLocalReplayWhileDisconnected?: boolean;
    /** Expose only fixed, privacy-safe failure categories to test-mode diagnostics. */
    diagnostics?: boolean;
};

type FailureOrigin = 'receiver'|'playback'|'tick'|'transport'|'head'|'pause-commit'|'archive'|'reservation'|'restart';
type FailureDiagnostic = {origin:FailureOrigin; code:string; exceptionName:string; prematureEnd?: NonNullable<ReturnType<ReturnType<typeof createRetainedAudioPlayback>['status']>['prematureEndDiagnostic']>};
const failureCodes:Readonly<Record<string,string>> = Object.freeze({
    'Unconfirmed audio advancement':'unconfirmed-advancement',
    'Unapproved audio position jump':'unapproved-position-jump',
    'Retained playback continuity unavailable':'playback-continuity',
    'Retained playback position unavailable':'playback-position',
    'Retained playback ownership changed':'playback-ownership',
    'Verified audio init unavailable':'verified-init-unavailable',
    'Native retained audio failed':'native-audio-failed',
    'Native audio ended before verified source completion':'premature-native-end',
    'Native audio ended with unconfirmed source progress':'unconfirmed-native-end',
    'Retained audio pause could not be committed':'pause-commit',
    'Retained cursor could not be committed':'cursor-commit',
    'Retained audio reservation exhausted':'reservation-exhausted',
    'Retained audio capacity exceeded':'retained-capacity',
    'Audio retention range exceeded':'retention-range',
    'Audio fragment exceeds supported retained duration':'fragment-duration',
    'Audio source envelope rate or duration exceeded':'source-envelope',
    'Audio identity changed':'identity-changed',
    'Audio head regressed':'head-regressed',
    'Audio issued time regressed':'issued-time-regressed',
    'Audio terminal state changed':'terminal-changed',
    'Audio head gap':'head-gap',
    'Authenticated audio gap':'authenticated-gap',
    'Invalid retained audio monotonic clock':'monotonic-clock',
    'Receiver clock regressed':'receiver-clock-regressed',
});

/** Owns one authenticated room/profile; never silently rejoins or seeks ahead. */
export function createRetainedProgrammeAudioBridge(options: Options) {
    if (!['legacy', 'aac96', 'aac48mono'].includes(options.profile)) throw Error('Invalid retained audio profile');
    const {element} = options, startReserve = liveAudioReserveSeconds(options.profile);
    const setHeartbeat = options.setHeartbeat ?? setInterval, clearHeartbeat = options.clearHeartbeat ?? clearInterval;
    const fetchAbort = new AbortController();
    let closed = false, failing = false, failed: string | undefined, cleanupError: string | undefined, queued = false, suspended = false;
    let failureDiagnostic:FailureDiagnostic|null = null;
    let transport={current:options.current,fetch:options.fetch,history:options.history};
    let heartbeat: ReturnType<typeof setInterval> | undefined, closing: Promise<void> | undefined, playerClosing: Promise<void> | undefined;
    let identity: {recordingId: string; epochId: string; profile: Profile} | undefined;
    let begun = false, pressureBlocked = false, handlingPressure = false, clockHigh = -1;
    let archiveImporting = false, restoredTerminal = false, restoreReservePending = false;
    let receiveFenced = false, receiveFenceGeneration = 0;
    let restarting = false, restartGeneration = 0;
    let restartCursor: number | undefined;
    let restartOperation: Promise<void> | undefined;
    let fencedTail: NonNullable<ReturnType<typeof receiver.verifiedTail>> | undefined;
    let held: {id: number; deadline: number} | undefined;
    const clock = () => {
        const value = (options.monotonicNow ?? (() => performance.now()))();
        if (!Number.isFinite(value) || value < 0 || value < clockHigh) throw Error('Invalid retained audio monotonic clock');
        clockHigh = value; return value;
    };
    const notify = () => { if (!queued) { queued = true; queueMicrotask(() => { queued = false; try { options.changed?.(); } catch { } }); } };
    const fetchWithBridgeAbort: Options['fetch'] = async (descriptor, signal, onVerifiedRemote) => {
        const controller = new AbortController();
        const abort = () => controller.abort();
        if (signal.aborted || fetchAbort.signal.aborted) abort();
        else {
            signal.addEventListener('abort', abort, {once: true});
            fetchAbort.signal.addEventListener('abort', abort, {once: true});
        }
        try { return await transport.fetch(descriptor, controller.signal, onVerifiedRemote); }
        finally {
            signal.removeEventListener('abort', abort);
            fetchAbort.signal.removeEventListener('abort', abort);
        }
    };
    const receiver = createRetainedAudioReceiver({ledger: {roomId: options.roomId, sourceKey: options.sourceKey, expectedProfile: options.profile,
        maxBytes: options.maxBytes, maxEntries: options.maxEntries, maxDurationSeconds: options.maxDurationSeconds,
        sourceEnvelope: options.sourceEnvelope, now: options.now, sharedBudget: options.sharedBudget},
        history:transport.history,startAtSourceSeconds:options.startAtSourceSeconds,monotonicNow:options.monotonicNow,diagnostics:options.diagnostics,
        fetch: fetchWithBridgeAbort, beforeReceive: () => usable() && deadlineAllowsReceive() && (options.canReceive?.() ?? true),
        onVerifiedObject: options.onVerifiedObject, loadVerifiedArchive:options.loadVerifiedArchive, changed: notify});
    const ownerCurrent = () => { try { return !closed && (options.ownerCurrent??options.current)(); } catch { return false; } };
    const current = () => { try { return ownerCurrent() && transport.current(); } catch { return false; } };
    const createPlayback = () => createRetainedAudioPlayback({receiver, element, diagnostics:options.diagnostics, ownerCurrent, canConsume: () => ownerCurrent() && !failed && options.canConsume(),
        onAudiblePositionCommitted: options.onAudiblePositionCommitted, now: clock, changed: notify});
    let playback = createPlayback();
    function clearTimer() { if (heartbeat !== undefined) { try { clearHeartbeat(heartbeat); } catch (error) { cleanupError ??= String(error); } heartbeat = undefined; } }
    function closePlayer() {
        if (!playerClosing) playerClosing = Promise.resolve().then(() => playback.close()).catch(error => { cleanupError ??= String(error); });
        return playerClosing;
    }
    // An operational error must stop reception/output, but leave verified bytes
    // owned by this session until the caller explicitly closes it.
    function fail(error: unknown, origin:FailureOrigin, prematureEnd?:NonNullable<FailureDiagnostic['prematureEnd']>) {
        if (closed || failed || failing) return;
        failing = true;
        fetchAbort.abort();
        // Keep the actual owner grant until the final audible position commits.
        try { playback.pause(); } catch (e) { cleanupError ??= String(e); }
        failed = error instanceof Error ? error.message : String(error);
        if (options.diagnostics) {
            let exceptionName='unknown';
            try { if (error instanceof Error && ['Error','TypeError','RangeError','AbortError','InvalidStateError','QuotaExceededError','NotSupportedError'].includes(error.name)) exceptionName=error.name; } catch { /* Diagnostic must not alter recovery. */ }
            const exact=failed.startsWith('Error: ')?failed.slice(7):failed;
            failureDiagnostic={origin,code:Object.hasOwn(failureCodes,exact)?failureCodes[exact]:'unknown',exceptionName,...(prematureEnd?{prematureEnd:{...prematureEnd}}:{})};
        }
        failing = false;
        // A sounding clip owns this exact lease. Ask its owner to release it
        // immediately; otherwise keep the deadline alive without receiving.
        if (held && ownerCurrent()) { pressureBlocked = true; relievePressure(); }
        if (!held) clearTimer();
        void closePlayer(); notify();
    }
    function close() {
        if (closing) return closing;
        closed = true; restartGeneration++; receiveFenceGeneration++; clearTimer(); fetchAbort.abort();
        try { receiver.close(); } catch (error) { cleanupError ??= String(error); }
        closing = closePlayer(); notify(); return closing;
    }
    function usable() { return !suspended && current() && !failed && !failing; }
    function outputUsable(){return ownerCurrent()&&!failed&&!failing;}
    const localOutputAllowed = () => options.allowLocalReplayWhileDisconnected === true && outputUsable();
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
    function refreshRestoreReserve() {
        const r = receiver.status(), {cursor, receivedEdge} = r.ledger;
        if (restoreReservePending && r.phase !== 'error' && cursor !== null && receivedEdge !== null &&
            (receivedEdge - cursor >= startReserve || r.phase === 'ended' && receivedEdge > cursor))
            restoreReservePending = false;
    }
    function tick() {
        if (closed || failing) return;
        if (!ownerCurrent()) { void close(); return; }
        if (restarting || archiveImporting) return;
        if (restoredTerminal) return;
        refreshRestoreReserve();
        if (failed) {
            if (!held) { clearTimer(); return; }
            let due = false;
            try { due = clock() >= held.deadline; } catch { due = true; }
            // The supplied clock can synchronously retire this owner or close.
            if (due && !closed && ownerCurrent() && held) relievePressure();
            if (!closed && !ownerCurrent()) { void close(); return; }
            if (!held) clearTimer();
            return;
        }
        if (suspended) {
            try { deadlineAllowsReceive(); if (localOutputAllowed() && begun) playback.tick(); } catch(error) { fail(error,'tick'); }
            return;
        }
        if (!current()) {
            if (localOutputAllowed()) {
                suspended = true;
                // Local drain/clip fences belong to playback, not the lost socket.
                // Keep them while fencing only new network reception.
                void receiver.suspend().catch(error => fail(error,'transport'));
                if (begun) playback.tick();
            } else void suspendTransport().catch(error=>fail(error,'transport'));
            return;
        }
        try {
            let r = receiver.status();
            if (r.detail === 'Retained audio reservation exhausted' || r.phase === 'capacity-wait' && held) pressureBlocked = true;
            if (deadlineAllowsReceive() && !receiveFenced) receiver.tick();
            r = receiver.status();
            if (r.phase === 'error') { fail(r.detail || 'Retained reception failed','receiver'); return; }
            const ledger = r.ledger;
            if (!begun) {
                const join = options.startAtSourceSeconds ?? receiver.availableJoinPoint();
                const ahead = join === undefined || ledger.receivedEdge === null ? 0 : ledger.receivedEdge - join;
                if (join !== undefined && receiver.availableJoinPoint() !== undefined && (ahead >= startReserve || r.phase === 'ended' && ahead > 0)) { try { receiver.begin(join); begun = true; } catch(error) { if(options.startAtSourceSeconds===undefined)throw error; /* Wait for verified coverage and pre-roll. */ } }
            }
            refreshRestoreReserve();
            if (begun) playback.tick();
            const p = playback.status();
            if (p.phase === 'error') fail(p.detail || 'Retained playback failed','playback',p.prematureEndDiagnostic??undefined);
        } catch (error) { fail(error,'tick'); }
    }
    function updateHead(raw: unknown) {
        if (archiveImporting || restoredTerminal) throw Error('Saved audio restore owns this source');
        if (suspended || restarting) throw Error('Retained audio transport suspended');
        if (receiveFenced) throw Error('Retained audio reception suspended');
        if (!ownerCurrent()) { void close(); throw Error('Retained audio bridge closed'); }
        if (!current()) { void suspendTransport().catch(error=>fail(error,'transport')); throw Error('Retained audio transport unavailable'); }
        if (failed || failing) throw Error('Retained audio bridge failed');
        try { if (!deadlineAllowsReceive()) throw Error('Retained audio reservation pressure unresolved'); }
        catch (error) { if (!(error instanceof Error && error.message === 'Retained audio reservation pressure unresolved')) fail(error,'head'); throw error; }
        let result: ReturnType<typeof receiver.updateHead>;
        try { result = receiver.updateHead(raw); }
        catch (error) {
            if (!(error instanceof RetainedAudioReservationExhausted)) {
                const state = receiver.status();
                if (state.phase === 'error') fail(state.detail || String(error),'head');
                throw error;
            }
            pressureBlocked = true;
            if (!relievePressure()) throw error;
            result = receiver.updateHead(raw); // One retry, only after owner release.
        }
        identity ??= {recordingId: result.recordingId, epochId: result.epochId, profile: result.profile};
        notify(); return result;
    }
    function pause() { if (outputUsable()) playback.pause(); }
    function pauseCommitted() {
        if (!outputUsable() || !identity || !begun || !element.paused) return false;
        const r = receiver.status(), ledger = r.ledger;
        const matchingLedger = r.phase !== 'error' && !ledger.closed && ledger.recordingId === identity.recordingId &&
            ledger.epochId === identity.epochId && ledger.profile === identity.profile;
        // Restart has already confirmed this exact cursor and silenced the old
        // output. Preserve that proof while its native player is being replaced.
        const fence = restartGeneration, cursor = restartCursor;
        if (restarting && cursor !== undefined && matchingLedger && ledger.cursor === cursor &&
            element.paused && element.muted && !element.seeking && !held && outputUsable()) {
            const freshStatus = receiver.status(), fresh = freshStatus.ledger;
            const ownerStillCurrent = outputUsable();
            if (ownerStillCurrent && !closed && !failed && !failing && freshStatus.phase !== 'error' && restarting && restartGeneration === fence && restartCursor === cursor && !held &&
                element.paused && element.muted && !element.seeking && !fresh.closed && fresh.cursor === cursor &&
                fresh.recordingId === identity.recordingId && fresh.epochId === identity.epochId && fresh.profile === identity.profile) return true;
        }
        const p = playback.status();
        return matchingLedger &&
            (p.phase === 'paused' || p.phase === 'ended' && p.completion === 'local-drain' && element.ended && p.native?.state === 'ended') &&
            !!p.native && p.positioned && p.sourceCurrentTime !== null && ledger.cursor !== null && p.sourceCurrentTime === ledger.cursor;
    }
    function setMuted(muted: boolean) {
        if (!(muted ? outputUsable() : usable() || localOutputAllowed()) || !muted && restarting) throw Error('Retained audio bridge unavailable');
        if (muted && !element.muted) {
            playback.pause();
            if (!element.paused || begun && !pauseCommitted()) { fail('Retained audio pause could not be committed','pause-commit'); throw Error('Retained audio pause could not be committed'); }
        }
        if (!muted && !options.canConsume()) throw Error('Retained audio owner grant unavailable');
        element.muted = muted;
    }
    function play() {
        const phase = playback.status().phase;
        if (!(usable() || localOutputAllowed()) || restarting || restoredTerminal || element.muted || !options.canConsume() || !begun || restoreReservePending || receiver.status().phase === 'error' || phase !== 'ready' && phase !== 'paused')
            return Promise.reject(Error('Retained audio is not ready or has no owner grant'));
        return playback.play();
    }
    /** Local publication evidence never creates a head or remote fetch grant. */
    async function importArchiveWindow(input: Parameters<typeof receiver.importArchiveWindow>[0]) {
        if (!outputUsable() || archiveImporting || restarting || held || restoredTerminal) throw Error('Saved audio restore unavailable');
        const owner = input.localOwnerCurrent;
        if (typeof owner !== 'function') throw Error('Saved audio owner unavailable');
        const fence = restartGeneration;
        const cold = !identity;
        archiveImporting = true;
        try {
            const result = await receiver.importArchiveWindow({...input, localOwnerCurrent: () =>
                outputUsable() && restartGeneration === fence && owner()});
            if (!outputUsable() || restartGeneration !== fence) throw Error('Saved audio restore superseded');
            identity ??= {recordingId: result.recordingId, epochId: result.epochId, profile: result.profile};
            if (cold) {
                restoredTerminal = result.ended;
                begun = result.cursor !== null && !result.ended;
                restoreReservePending = begun;
            }
            if (result.terminalError) fail(receiver.status().detail || 'Saved source audio ended with an error','archive');
            return result;
        } finally { archiveImporting = false; notify(); }
    }
    function previewReservation(value: PreservedEnvelope) {
        if (!usable() || !options.allowReservations || !options.onReservationExhausted) return {ok: false as const, reason: 'unavailable' as const};
        return receiver.previewReservation(value);
    }
    function reserve(value: PreservedEnvelope) {
        if (!usable() || restarting || !options.allowReservations || !options.onReservationExhausted || !pauseCommitted()) return {ok: false as const, reason: 'unavailable' as const};
        let deadline: number;
        try {
            const duration = value.clipSeconds + value.recoverySeconds;
            if (!Number.isFinite(duration) || duration <= 0) throw Error('Invalid retained audio reservation duration');
            deadline = clock() + duration * 1000;
            if (!Number.isFinite(deadline) || deadline <= clockHigh) throw Error('Invalid retained audio reservation deadline');
        } catch (error) { fail(error,'reservation'); return {ok: false as const, reason: 'unavailable' as const}; }
        const result = receiver.reserve(value);
        if (!result.ok) return result;
        const token = {id: result.lease, deadline}; held = token;
        let released = false;
        return {ok: true as const, lease: {release: () => {
            if (released || closed || held !== token) return false;
            const ok = receiver.release(token.id);
            if (ok) { released = true; held = undefined; pressureBlocked = false; if (failed) clearTimer(); }
            return ok;
        }}};
    }
    /** Freeze reception only; playback and any existing clip lease remain owned. */
    async function fenceReception() {
        if (!usable() || receiveFenced) throw Error('Retained audio reception unavailable');
        receiveFenced = true;
        const fence = ++receiveFenceGeneration;
        await receiver.suspend();
        if (fence !== receiveFenceGeneration || !usable() || !receiveFenced)
            throw Error('Retained audio reception fence superseded');
        const tail = receiver.verifiedTail();
        if (!tail) throw Error('Verified contiguous audio tail unavailable');
        fencedTail = tail;
        return tail;
    }
    /** Stop and settle network work even after an operational failure.
     *  The returned tail is historical evidence, not fetch or playback authority. */
    async function quiesceReception() {
        if (!ownerCurrent() || restarting) throw Error('Retained audio bridge unavailable');
        receiveFenced = true;
        const fence = ++receiveFenceGeneration;
        await receiver.suspend();
        if (!ownerCurrent() || fence !== receiveFenceGeneration || !receiveFenced)
            throw Error('Retained audio quiesce superseded');
        const settled = await receiver.whenSettled();
        if (!ownerCurrent() || fence !== receiveFenceGeneration || !receiveFenced)
            throw Error('Retained audio quiesce superseded');
        return {verified: settled.verified, tail: receiver.verifiedTail() ?? null,
            operationalError: failed ?? null};
    }
    /** Drain this exact receive fence without changing signed source state. */
    function beginLocalDrain() {
        if (!usable() || !receiveFenced || !fencedTail || !begun)
            throw Error('Local audio drain unavailable');
        const fence = receiveFenceGeneration;
        const tail = fencedTail;
        playback.beginLocalDrain(tail, () => outputUsable() && receiveFenced &&
            receiveFenceGeneration === fence && fencedTail === tail);
    }
    /** Resume the same authenticated transport after a cancelled handover. */
    function resumeReception() {
        if (!usable() || restarting || !receiveFenced) throw Error('Retained audio reception is not fenced');
        if (!playback.cancelLocalDrain()) throw Error('Local drain requires a new native player');
        receiver.rebind({fetch: fetchWithBridgeAbort, history: transport.history});
        fencedTail = undefined;
        receiveFenced = false;
        receiveFenceGeneration++;
        notify();
    }
    /** Rebuild native playback after a local EOS without replacing the retained ledger. */
    async function performRestartAfterDrain(next?: {roomId:string;sourceKey:string;current:Options['current'];fetch:Options['fetch'];history?:Options['history']}) {
        if (!ownerCurrent() || failed || failing || restarting || held || !begun ||
            !playback.status().localDrain?.endSignalled || (!receiveFenced && !suspended))
            throw Error('Retained audio restart unavailable');
        if (suspended) {
            if (!next || next.roomId !== options.roomId || next.sourceKey !== options.sourceKey ||
                typeof next.current !== 'function' || typeof next.fetch !== 'function' || !next.current())
                throw Error('Invalid retained transport rebind');
        } else if (next || !current()) throw Error('Invalid retained transport rebind');
        const old = playback;
        let cursor = receiver.status().ledger.cursor;
        if (old.status().phase !== 'closed') {
            // Commit while the old owner's grant still applies, then silence.
            old.pause();
            if (!element.paused || !pauseCommitted()) throw Error('Retained audio pause could not be committed');
            element.muted = true;
            cursor = receiver.status().ledger.cursor;
            if (cursor === null) throw Error('Retained audio cursor unavailable');
            restartCursor = cursor;
        } else if (restartCursor === undefined || cursor !== restartCursor || !element.paused || !element.muted) {
            throw Error('Retained audio restart cursor unavailable');
        }
        if (cursor === null) throw Error('Retained audio cursor unavailable');
        restarting = true;
        const fence = ++restartGeneration;
        try {
            await old.close();
            const settled = await old.whenSettled();
            if (!settled.verified) throw Error('Retained audio native cleanup unverified');
            if (closed || failed || !ownerCurrent() || fence !== restartGeneration || playback !== old)
                throw new DOMException('Retained audio restart superseded', 'AbortError');
            if (receiver.status().ledger.cursor !== cursor || held)
                throw Error('Retained audio restart cursor changed');
            if (next ? !next.current() : !current()) {
                // Keep the settled old cursor available for an explicit rebind.
                suspended = true;
                fencedTail = undefined;
                receiveFenced = false;
                receiveFenceGeneration++;
                throw new DOMException('Retained audio restart superseded', 'AbortError');
            }
            // current() is caller code and can retire the owner synchronously.
            if (closed || failed || !ownerCurrent() || fence !== restartGeneration || playback !== old)
                throw new DOMException('Retained audio restart superseded', 'AbortError');
            if (receiver.status().ledger.cursor !== cursor || held)
                throw Error('Retained audio restart cursor changed');
            if (next) transport = {current:next.current,fetch:next.fetch,history:next.history};
            receiver.rebind({fetch:fetchWithBridgeAbort,history:transport.history});
            fencedTail = undefined;
            receiveFenced = false;
            suspended = false;
            receiveFenceGeneration++;
            // prepare() waits for replayPlan at the same cursor, including preroll.
            playback = createPlayback();
            notify();
            restartCursor = undefined;
        } catch (error) {
            if (!closed && ownerCurrent() && fence === restartGeneration &&
                !(error instanceof DOMException && error.name === 'AbortError')) {
                fail(error,'restart');
            }
            throw error;
        } finally {
            restarting = false;
        }
    }
    function restartReceptionAfterDrain(next?: {roomId:string;sourceKey:string;current:Options['current'];fetch:Options['fetch'];history?:Options['history']}) {
        if (restartOperation) return Promise.reject(Error('Retained audio restart unavailable'));
        const work = Promise.resolve().then(() => performRestartAfterDrain(next));
        restartOperation = work;
        void work.then(() => { if (restartOperation === work) restartOperation = undefined; },
            () => { if (restartOperation === work) restartOperation = undefined; });
        return work;
    }
    /** Pause and commit while the old grant is live; then fence all old network awaits. */
    async function suspendTransport(){
        if(!ownerCurrent()||failed||failing)throw Error('Retained audio bridge unavailable');
        if (restarting) {
            // The old player was already committed and silenced by restart.
            // Retire that asynchronous attempt; a new transport may retry only
            // after its close has settled, at the saved cursor.
            restartGeneration++;
            suspended = true;
            fencedTail = undefined;
            receiveFenceGeneration++;
            receiveFenced = false;
            await receiver.suspend();
            return;
        }
        if(!suspended){
            // Transport availability is not ownership: commit the final audible interval
            // while the Programme grant and stable room owner remain valid.
            const hadGrant=options.canConsume();playback.pause();
            if(playback.status().phase==='error'||!element.paused||hadGrant&&begun&&!pauseCommitted()){fail('Retained cursor could not be committed','pause-commit');throw Error('Retained cursor could not be committed');}
            suspended=true;
        }
        playback.cancelLocalDrain();
        fencedTail = undefined;
        receiveFenceGeneration++;
        receiveFenced = false;
        await receiver.suspend();
        if(closed||failed)throw Error('Retained audio bridge unavailable');
    }
    /** Recovery may fence the network while independently owned local sound continues. */
    async function suspendNetwork() {
        if (!options.allowLocalReplayWhileDisconnected || restarting) return suspendTransport();
        if (!ownerCurrent() || failed || failing) throw Error('Retained audio bridge unavailable');
        suspended = true;
        await receiver.suspend();
        if (!ownerCurrent() || failed || failing) throw Error('Retained audio bridge unavailable');
        notify();
    }
    function rebindTransport(next:{roomId:string;sourceKey:string;current:Options['current'];fetch:Options['fetch'];history?:Options['history']}){
        if(restarting||!ownerCurrent()||failed||!suspended||next.roomId!==options.roomId||next.sourceKey!==options.sourceKey||typeof next.current!=='function'||typeof next.fetch!=='function'||!next.current())throw Error('Invalid retained transport rebind');
        if (!playback.cancelLocalDrain()) throw Error('Local drain requires a new native player');
        transport={current:next.current,fetch:next.fetch,history:next.history};
        receiver.rebind({fetch: fetchWithBridgeAbort, history: transport.history});
        receiveFenceGeneration++;
        receiveFenced = false;
        suspended=false;notify();
    }
    heartbeat = setHeartbeat(tick, 200);
    return {updateHead, importArchiveWindow, tick, play, pause, setMuted, fenceReception, quiesceReception, beginLocalDrain, resumeReception, restartReceptionAfterDrain, suspendTransport, suspendNetwork, rebindTransport, pauseCommitted, previewReservation, reserve, close,
        status: () => {
            const receiveStatus = receiver.status(), timing = receiveStatus.serviceTiming;
            if (timing) receiveStatus.serviceTiming = {...timing, current: () => current() && timing.current()};
            return {closed, suspended, receiveFenced, restarting, restoredTerminal, failed: failed ?? null, failureDiagnostic:options.diagnostics&&failureDiagnostic?{...failureDiagnostic,...(failureDiagnostic.prematureEnd?{prematureEnd:{...failureDiagnostic.prematureEnd}}:{})}:null, pressureBlocked, identity: identity ? {...identity} : null, begun,
                startReserveSeconds: startReserve, restoreReservePending, receiver: receiveStatus, playback: playback.status()};
        },
        async whenSettled() {
            if (closing) await closing; else if (playerClosing) await playerClosing;
            let selected: typeof playback, r: Awaited<ReturnType<typeof receiver.whenSettled>>,
                p: Awaited<ReturnType<typeof playback.whenSettled>>;
            do {
                const restart = restartOperation;
                if (restart) await Promise.allSettled([restart]);
                selected = playback;
                [r, p] = await Promise.all([receiver.whenSettled(), selected.whenSettled()]);
            } while (restartOperation || selected !== playback);
            return {verified: !cleanupError && r.verified && p.verified, receiver: r, playback: p, cleanupError: cleanupError ?? null, operationalError: failed ?? null};
        }};
}
