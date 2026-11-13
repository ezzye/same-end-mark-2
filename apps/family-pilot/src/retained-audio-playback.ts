import {SharedRetainedCapacityWait} from './shared-retained-budget';
import {AudioMp4Timing} from './audio-mp4-timing';
import {createExperimentalNativeAudio} from './experimental-native-audio';
import {presentationTimeFromSource, sourceTimeFromPresentation} from './live-audio-view';
import {LIVE_AUDIO_MIME} from './live-audio-contract';
import type {createRetainedAudioReceiver} from './retained-audio-receiver';

type Receiver = ReturnType<typeof createRetainedAudioReceiver>;
type Native = ReturnType<typeof createExperimentalNativeAudio>;
type VerifiedTail = NonNullable<ReturnType<Receiver['verifiedTail']>>;
type Phase = 'waiting' | 'preparing' | 'ready' | 'playing' | 'paused' | 'ended' | 'error' | 'closed';
export type AudibleAudioPosition = Readonly<{
    recordingId: string;
    epochId: string;
    profile: 'legacy' | 'aac96' | 'aac48mono';
    sourceSeconds: number;
}>;
type Options = {
    receiver: Receiver;
    element: HTMLAudioElement;
    changed?: () => void;
    /** Trusted owner attests continuous audible ownership since the last sample. */
    canConsume?: () => boolean;
    /** Stable local room ownership, independent of the provisional sound grant. */
    ownerCurrent?: () => boolean;
    now?: () => number;
    diagnostics?: boolean;
    /** Called only after an owned, audible normal-speed advance commits. Never awaited. */
    onAudiblePositionCommitted?: (position: AudibleAudioPosition) => void;
};

/** Local-only bounded decoder. Network reception and its lifetime are caller-owned. */
export function createRetainedAudioPlayback(options: Options) {
    const {receiver, element} = options;
    let phase: Phase = 'waiting';
    let detail = '';
    let closed = false;
    let generation = 0;
    let playEpoch = 0;
    let explicitlyPaused = false;
    let pending: Promise<void> | undefined;
    let closing: Promise<void> | undefined;
    let cleanupError: string | undefined;
    let player: Native | undefined;
    let inspector: AudioMp4Timing | undefined;
    let initClaim: object | undefined;
    let plan: NonNullable<ReturnType<Receiver['replayPlan']>> | undefined;
    let next = 0;
    let positioned = false;
    let observedSeeking = false;
    let seekPosition: { native: number; source: number } | undefined;
    let lastHeard: number | undefined;
    let lastHeardAt: number | undefined;
    let unconfirmed = false;
    let endSignalled = false;
    let endEventWait: ReturnType<typeof setTimeout> | undefined;
    let endEventExpired = false;
    let awaitedEndEvent = false;
    let localDrain: {tail: VerifiedTail; current: () => boolean; edge: number} | undefined;
    let completion: 'source-ended' | 'local-drain' | null = null;
    let prematureEndDiagnostic: Readonly<{
        reason:'end-not-signalled'|'source-not-ended-or-drain'|'element-not-ended'|'source-position-mismatch';
        endSignalled:boolean; localDrainPresent:boolean; localDrainCurrent:boolean|null; localDrainEdgeMatches:boolean|null;
        receiverPhase:string; playbackPhase:string; elementEnded:boolean; guardElementEnded:boolean|null; elementPaused:boolean; elementMuted:boolean;
        nativeState:string|null; nativeTime:number|null; nativeDuration:number|null; nativeBufferedEnd:number|null; playbackRate:number|null;
        mappedSourceTime:number|null; checkedSourceTime:number|null; sourcePositionChecked:boolean;
        cursor:number|null; receivedEdge:number|null; localDrainEdge:number|null;
    }> | null = null;
    const operations = new Set<Promise<unknown>>();

    function track<T>(promise: Promise<T>) {
        operations.add(promise);
        void promise.then(() => operations.delete(promise), () => operations.delete(promise));
        return promise;
    }
    function notify() { try { options.changed?.(); } catch { /* Playback observers do not own native cleanup. */ } }
    function fail(error: unknown) {
        if (closed) return;
        clearTimeout(endEventWait); endEventWait = undefined;
        detail = error instanceof Error ? error.message : String(error);
        phase = 'error';
        try { player?.pause(); } catch { /* Native cleanup remains owned by close(). */ }
        notify();
    }
    function sameSource() {
        const state = receiver.status().ledger;
        return !!plan && !state.closed && state.recordingId === plan.recordingId &&
            state.epochId === plan.epochId && state.profile === plan.profile;
    }
    function ownsElement() { return player?.ownsElement() === true; }
    function current(fence: number, selected: Native) {
        return !closed && generation === fence && player === selected && sameSource() && ownsElement();
    }
    // Native seek completion can arrive after positioning and without another
    // append. Notify only a transition owned by this exact renderer. The
    // heartbeat provides the same edge if the event is missed.
    function observeSeekState() {
        const selected = player;
        if (!selected || !positioned || !current(generation, selected)) return;
        try { if (options.ownerCurrent && options.ownerCurrent() !== true) return; } catch { return; }
        if (!current(generation, selected)) return;
        const seeking = element.seeking === true;
        if (seeking === observedSeeking) return;
        observedSeeking = seeking;
        notify();
    }
    element.addEventListener?.('seeked', observeSeekState);
    element.addEventListener?.('seeking', observeSeekState);
    function snapshot() {
        if (!player || !ownsElement()) return undefined;
        return player.snapshot();
    }
    function sourcePosition() {
        if (!plan || !ownsElement() || !Number.isFinite(element.currentTime) || element.currentTime < 0) return null;
        const presentation = element.currentTime;
        const source = sourceTimeFromPresentation(presentation, plan.map);
        const state = receiver.status(), ledger = state.ledger;
        // Only the readback of our own verified seek can represent its exact
        // source cursor. Once the native clock moves, never restore this alias.
        if (seekPosition) {
            if (presentation !== seekPosition.native || ledger.cursor !== seekPosition.source || !sameSource()) seekPosition = undefined;
            else return seekPosition.source;
        }
        const tick = Math.min(1 / Math.max(plan.map.timescale, plan.map.commonTimescale), 1 / 8000);
        const roundoff = (other: number) => Math.min(tick / 1024,
            16 * Number.EPSILON * Math.max(1, Math.abs(source), Math.abs(other), Math.abs(presentation),
                Math.abs(plan!.map.firstCommonTicks / plan!.map.commonTimescale)));
        const native = snapshot(), end = native?.buffered.at(-1)?.[1];
        // Native EOS confirms that every verified queued packet was exhausted.
        // Canonicalise only its final coordinate, within one authenticated tick
        // (capped at 125 us); this does not seek or advance the native clock.
        if (endSignalled && element.ended && native?.state === 'ended' &&
            (state.phase === 'ended' || !!localDrain && localDrain.current()) &&
            ledger.receivedEdge !== null && end !== undefined && Math.abs(presentation - end) <= roundoff(end) &&
            Math.abs(source - ledger.receivedEdge) <= tick)
            return ledger.receivedEdge;
        // Reverse timebase arithmetic may differ by an IEEE-754 rounding unit.
        if (ledger.cursor !== null && Math.abs(source - ledger.cursor) <= roundoff(ledger.cursor)) return ledger.cursor;
        return source;
    }
    // A coherent native snapshot estimates exhaustion without advancing the
    // committed cursor. Native buffering is not proof of decoder readiness.
    function deadlineEvidence() {
        type UnknownReason = 'source' | 'clock' | 'cursor' | 'native-state' | 'position' | 'buffer' | 'grant' | 'fence' | 'error';
        const unknown = (reason: UnknownReason) => ({state: 'unknown' as const, deadlineAtMs: null, preparationMs: null, reason});
        try {
            const selected = player, selectedPlan = plan, fence = generation, attempt = playEpoch;
            if (closed || !selected || !selectedPlan || !positioned) return unknown('source');
            if (!current(fence, selected)) return unknown('fence');
            if (element.seeking || element.playbackRate !== 1) return unknown('position');
            const at = (options.now ?? (() => performance.now()))();
            const native = selected.snapshot(), ledger = receiver.status().ledger;
            if (!Number.isFinite(at) || at < 0 || (lastHeardAt !== undefined && at < lastHeardAt)) return unknown('clock');
            if (lastHeard === undefined || lastHeardAt === undefined || ledger.cursor !== lastHeard) return unknown('cursor');
            if (!Number.isFinite(native.currentTime)) return unknown('position');
            const source = seekPosition && native.currentTime === seekPosition.native && ledger.cursor === seekPosition.source
                ? seekPosition.source : sourceTimeFromPresentation(native.currentTime, selectedPlan.map);
            const range = native.buffered.find(([start, end]) => Number.isFinite(start) && Number.isFinite(end) &&
                start <= native.currentTime && native.currentTime < end);
            if (!range) return unknown('buffer');
            if (!Number.isFinite(source) || source < lastHeard || ledger.receivedEdge === null || source > ledger.receivedEdge)
                return unknown('position');
            if (element.paused) {
                const owner = options.ownerCurrent?.() !== false;
                if (!owner || !current(fence, selected) || attempt !== playEpoch) return unknown('fence');
                if (phase !== 'paused' || source !== lastHeard) return unknown('position');
                return {state: 'held' as const, deadlineAtMs: null, preparationMs: null};
            }
            const granted = options.canConsume?.() === true;
            const after = (options.now ?? (() => performance.now()))(), latestNativeTime = element.currentTime;
            if (!granted || unconfirmed || element.muted || !Number.isFinite(element.volume) || element.volume <= 0) return unknown('grant');
            if (phase !== 'playing' || (native.state !== 'playing' && native.state !== 'ending')) return unknown('native-state');
            if (!Number.isFinite(after) || after < at) return unknown('clock');
            if (source - lastHeard > (at - lastHeardAt) / 1000 + .05 || !Number.isFinite(latestNativeTime) ||
                latestNativeTime < native.currentTime || latestNativeTime - native.currentTime > (after - at) / 1000 + .05)
                return unknown('position');
            if (!current(fence, selected) || attempt !== playEpoch || element.paused || element.seeking ||
                element.playbackRate !== 1 || receiver.status().ledger.cursor !== lastHeard) return unknown('fence');
            const deadlineAtMs = at + Math.max(0, range[1] - latestNativeTime) * 1000;
            return Number.isFinite(deadlineAtMs)
                ? {state: 'playing' as const, deadlineAtMs, preparationMs: null} : unknown('clock');
        } catch { return unknown('error'); }
    }

    function presentationForSource(source:number) {
        if(!plan)throw Error('Retained audio plan unavailable');
        // Canonicalise the exact signed edit origin only. This is an equality
        // against the forward timebase calculation, not a tolerance or seek.
        if(source===sourceTimeFromPresentation(0,plan.map))return 0;
        return presentationTimeFromSource(source,plan.map);
    }
    function withinRange(source: number, allowTail = false, observedPresentation?: number) {
        if (!plan) return false;
        const target = observedPresentation !== undefined && seekPosition &&
            observedPresentation === seekPosition.native && source === seekPosition.source
            ? presentationForSource(source) : observedPresentation ?? presentationForSource(source);
        const ranges = snapshot()?.buffered;
        return ranges?.some(([start, end], index) => Number.isFinite(start) && Number.isFinite(end) && target >= start &&
            (target < end || allowTail && index === ranges.length - 1 && target === end)) ?? false;
    }
    function updateHeard(frozen = false) {
        if (!plan || phase !== 'playing' || (!frozen && element.paused)) return;
        if (!player || !ownsElement() || element.playbackRate !== 1 || element.seeking)
            throw Error('Retained playback continuity unavailable');
        const selected = player, fence = generation, attempt = playEpoch;
        const source = sourcePosition();
        const at = (options.now ?? (() => performance.now()))();
        const edge = receiver.status().ledger.receivedEdge;
        if (source === null || edge === null || !Number.isFinite(source) || source > edge || !withinRange(source, true, element.currentTime) ||
            lastHeard === undefined || lastHeardAt === undefined || !Number.isFinite(at) || at < lastHeardAt || source < lastHeard)
            throw Error('Retained playback position unavailable');
        const granted = options.canConsume?.() === true;
        if (!current(fence, selected) || attempt !== playEpoch || phase !== 'playing' || element.paused !== frozen || element.seeking ||
            element.playbackRate !== 1 || sourcePosition() !== source || receiver.status().ledger.cursor !== lastHeard)
            throw Error('Retained playback ownership changed');
        const audible = granted && !element.muted && Number.isFinite(element.volume) && element.volume > 0;
        if (!audible) {
            receiver.setServiceTimingEnabled(false);
            unconfirmed = true;
            if (source > lastHeard) throw Error('Unconfirmed audio advancement');
            return;
        }
        if (unconfirmed) {
            if (source > lastHeard) throw Error('Unconfirmed audio advancement');
            unconfirmed = false;
            lastHeardAt = at;
        }
        if (source - lastHeard > (at - lastHeardAt) / 1000 + .05)
            throw Error('Unapproved audio position jump');
        if (!frozen) receiver.setServiceTimingEnabled(true);
        const advanced = source > lastHeard;
        if (advanced) {
            receiver.advance(source);
            lastHeard = source;
        }
        lastHeardAt = at;
        if (advanced) {
            const position = Object.freeze({recordingId: plan.recordingId, epochId: plan.epochId,
                profile: plan.profile, sourceSeconds: source});
            try { options.onAudiblePositionCommitted?.(position); } catch { /* Saving cannot invalidate already-heard sound. */ }
        }
    }
    async function prepare(fence: number) {
        if (closed || generation !== fence) return;
        const selectedPlan = receiver.replayPlan();
        if (!selectedPlan) return;
        const claim=receiver.sharedBudget?receiver.claimRead(0):undefined;
        if (claim) initClaim=claim;
        const init = receiver.read(0,claim);
        if (!init) throw Error('Verified audio init unavailable');
        if (closed || generation !== fence) return;
        plan = selectedPlan;
        inspector = new AudioMp4Timing(init.bytes, plan.map.firstCommonTicks / plan.map.commonTimescale, plan.map.commonTimescale);
        const selected = createExperimentalNativeAudio(element, LIVE_AUDIO_MIME, () => {
            if (!closed && generation === fence && player === selected) notify();
        }, {retainSeconds: 20, maxForwardSeconds: 30, firstMediaSequence: plan.firstSequence});
        player = selected;
        await selected.append('init', 0, init.bytes);
        if (closed || generation !== fence || player !== selected || !sameSource() || !selected.ownsElement()) return;
        next = plan.firstSequence;
    }
    async function fill(fence: number) {
        if (closed || generation !== fence) return;
        if (!player) await prepare(fence);
        const selected = player;
        if (!selected || !plan || !inspector || !current(fence, selected)) return;
        if (snapshot()?.state === 'error') throw Error(snapshot()?.detail || 'Native retained audio failed');
        const observedElementEnded=element.ended;
        if (observedElementEnded || snapshot()?.state === 'ended') {
            const state = receiver.status();
            let localDrainCurrent:boolean|null=null;
            const local = !!localDrain && (localDrainCurrent=localDrain.current()) &&
                state.ledger.receivedEdge === localDrain.edge;
            // The element's ended flag can precede delivery of its native ended
            // event. Wait briefly for that event, without committing progress.
            // All final position, buffer and continuity checks still run below.
            if (observedElementEnded && snapshot()?.state === 'ending' && endSignalled &&
                (local || state.phase === 'ended') && phase === 'playing' && !explicitlyPaused &&
                current(fence, selected) && options.ownerCurrent?.() !== false && options.canConsume?.() === true &&
                !element.muted && Number.isFinite(element.volume) && element.volume > 0 &&
                !element.seeking && element.playbackRate === 1 && !endEventExpired) {
                awaitedEndEvent = true;
                if (!endEventWait) endEventWait = setTimeout(() => {
                    endEventWait = undefined;
                    endEventExpired = true;
                    tick();
                }, 1000);
                return;
            }
            clearTimeout(endEventWait); endEventWait = undefined;
            if (awaitedEndEvent && snapshot()?.state !== 'ended')
                throw Error('Native audio ended event unavailable');
            if (awaitedEndEvent && (phase !== 'playing' || explicitlyPaused || options.ownerCurrent?.() === false ||
                options.canConsume?.() !== true || !current(fence, selected) || element.muted ||
                !Number.isFinite(element.volume) || element.volume <= 0))
                throw Error('Native audio end lost audible ownership');
            let guardElementEnded:boolean|null=null,sourcePositionChecked=false,checkedSourceTime:number|null=null;
            if (!endSignalled || (!local && state.phase !== 'ended') || !(guardElementEnded=element.ended) ||
                (sourcePositionChecked=true, (checkedSourceTime=sourcePosition()) !== state.ledger.receivedEdge)) {
                if(options.diagnostics) try {
                    const native=snapshot(),finite=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)?value:null;
                    const nativeTime=finite(element.currentTime),nativeDuration=finite(element.duration);
                    const nativeBufferedEnd=finite(native?.buffered.at(-1)?.[1]);
                    const mapped=nativeTime!==null&&plan?finite(sourceTimeFromPresentation(nativeTime,plan.map)):null;
                    const reason=!endSignalled?'end-not-signalled':!local&&state.phase!=='ended'?'source-not-ended-or-drain':guardElementEnded===false?'element-not-ended':'source-position-mismatch';
                    prematureEndDiagnostic=Object.freeze({reason,endSignalled,localDrainPresent:!!localDrain,localDrainCurrent,
                        localDrainEdgeMatches:localDrain&&localDrainCurrent?state.ledger.receivedEdge===localDrain.edge:null,
                        receiverPhase:state.phase,playbackPhase:phase,elementEnded:observedElementEnded,guardElementEnded,elementPaused:element.paused,
                        elementMuted:element.muted,nativeState:native?.state??null,nativeTime,nativeDuration,nativeBufferedEnd,playbackRate:finite(element.playbackRate),
                        mappedSourceTime:mapped,checkedSourceTime:finite(checkedSourceTime),sourcePositionChecked,
                        cursor:finite(state.ledger.cursor),receivedEdge:finite(state.ledger.receivedEdge),localDrainEdge:finite(localDrain?.edge)});
                } catch { /* Diagnostics never affect the failure. */ }
                throw Error('Native audio ended before verified source completion');
            }
            if (local && (phase !== 'playing' || options.canConsume?.() !== true || element.muted ||
                !Number.isFinite(element.volume) || element.volume <= 0))
                throw Error('Local audio drain lacks an audible grant');
            // Native ended may set paused before its event reaches the caller.
            // The preceding audible grant still owns the final clock interval.
            updateHeard(element.paused);
            if (!current(fence, selected)) return;
            if (receiver.status().ledger.cursor !== state.ledger.receivedEdge)
                throw Error('Native audio ended with unconfirmed source progress');
            completion = local ? 'local-drain' : 'source-ended';
            phase = 'ended';
            notify();
            return;
        }
        updateHeard();
        // One finite batch; a later tick fills more without a queued poll loop.
        for (let count = 0; count < 8 && current(fence, selected); count++) {
            if (localDrain && (!localDrain.current() || next > localDrain.tail.sequence)) break;
            if (!receiver.hasRetained(next)) break;
            const readClaim=receiver.sharedBudget?receiver.claimRead(next):undefined;
            try {
            let prepareStart = NaN;
            try { prepareStart = (options.now ?? (() => performance.now()))(); } catch { /* Evidence only. */ }
            const item = receiver.read(next,readClaim);
            if (!item) break;
            const status = selected.snapshot();
            const last = status.buffered.at(-1);
            const duration = item.descriptor.durationTicks / plan.map.timescale;
            if (last && last[1] - element.currentTime + duration > 29.5) break;
            const checked = inspector.inspect(item.bytes);
            const m = checked.mapping, expected = plan.map, d = item.descriptor;
            if (m.timescale !== expected.timescale || m.movieTimescale !== expected.movieTimescale ||
                m.editMediaTimeTicks !== expected.editMediaTimeTicks || m.firstCommonTicks !== expected.firstCommonTicks ||
                m.commonTimescale !== expected.commonTimescale || d.sequence === 1 && m.firstPtsTicks !== expected.firstPtsTicks ||
                checked.fragment.startTicks !== d.startTicks || checked.fragment.durationTicks !== d.durationTicks || d.startTicks < expected.firstPtsTicks)
                throw Error('Retained audio fragment timing rejected');
            await selected.append('media', d.sequence, item.bytes);
            if (!current(fence, selected)) return;
            let prepareEnd = NaN;
            try { prepareEnd = (options.now ?? (() => performance.now()))(); } catch { /* Evidence only. */ }
            try {
                if (phase === 'playing' && !element.paused && !element.muted && element.volume > 0 &&
                    options.canConsume?.() === true && current(fence, selected) &&
                    Number.isFinite(prepareStart) && Number.isFinite(prepareEnd) && prepareEnd >= prepareStart)
                    receiver.completePreparation(d.sequence, d.infoHash, prepareEnd - prepareStart);
            } catch { /* Timing evidence cannot interrupt playback. */ }
            if (!current(fence, selected)) return;
            next++;
            if (!positioned && withinRange(plan.cursor)) {
                const target = presentationForSource(plan.cursor);
                element.currentTime = target;
                observedSeeking = element.seeking === true;
                if (!current(fence, selected)) return;
                const readback = element.currentTime;
                const tolerance = Math.min(1 / plan.map.timescale, 1 / plan.map.commonTimescale, 1 / 8000);
                if (element.paused && Number.isFinite(readback) && readback >= 0 &&
                    Math.abs(readback - target) <= tolerance && withinRange(plan.cursor))
                    seekPosition = {native: readback, source: plan.cursor};
                positioned = true;
                lastHeard = plan.cursor;
                phase = explicitlyPaused ? 'paused' : 'ready';
                notify();
                if (!current(fence, selected)) return;
            }
            } finally {if(readClaim)receiver.finishRead(readClaim)}
        }
        if (localDrain && !localDrain.current()) throw Error('Local drain fence superseded');
        const finalRange = snapshot()?.buffered.at(-1);
        const tolerance = Math.min(1 / plan.map.timescale, 1 / plan.map.commonTimescale, 1 / 8000);
        const localEnd = !!localDrain && next === localDrain.tail.sequence + 1 && !!finalRange &&
            Math.abs(finalRange[1] - presentationForSource(localDrain.edge)) <= tolerance;
        if (current(fence, selected) && !endSignalled &&
            (localEnd || receiver.status().phase === 'ended' && !receiver.hasRetained(next))) {
            endSignalled = true;
            selected.end();
        }
    }
    /** A local drain is not a signed end-of-source statement. */
    function beginLocalDrain(tail: VerifiedTail, currentFence: () => boolean) {
        if (closed || localDrain || endSignalled || !plan || !positioned || !sameSource() || !currentFence())
            throw Error('Local audio drain unavailable');
        const state = receiver.status().ledger;
        const map = plan.map;
        if (tail.recordingId !== plan.recordingId || tail.epochId !== plan.epochId ||
            tail.profile !== plan.profile || JSON.stringify(tail.map) !== JSON.stringify(map) ||
            state.receivedEdge === null || next > tail.sequence + 1)
            throw Error('Local audio drain boundary changed');
        const edge = map.firstCommonTicks / map.commonTimescale +
            (tail.endTicks - map.firstPtsTicks) / map.timescale;
        if (edge !== state.receivedEdge) throw Error('Local audio drain edge changed');
        localDrain = {tail, current: currentFence, edge};
        notify();
    }
    function cancelLocalDrain() {
        if (!localDrain) return true;
        if (endSignalled) return false;
        localDrain = undefined;
        notify();
        return true;
    }
    function tick() {
        if (!closed) observeSeekState();
        if (closed || pending || phase === 'error' || phase === 'ended') return;
        const fence = generation;
        phase = player ? phase : 'preparing';
        const work = track(Promise.resolve().then(() => fill(fence)).catch(error => { if (!closed && generation === fence && !(error instanceof SharedRetainedCapacityWait)) fail(error); }));
        pending = work;
        void work.then(() => { if (pending === work) pending = undefined; });
    }
    function play() {
        if (closed || !player || !plan || !positioned || !ownsElement() || !sameSource() || phase === 'error' || phase === 'ended')
            return Promise.reject(Error('Retained audio is not ready'));
        const selected = player;
        const fence = generation;
        const previousEpoch = playEpoch;
        const work = (async () => {
            const position = sourcePosition();
            if (position === null || position !== lastHeard || !withinRange(position))
                throw Error('Retained playback position changed while paused');
            const granted = options.canConsume?.() === true;
            if (!current(fence, selected) || sourcePosition() !== position || previousEpoch !== playEpoch)
                throw Error('Retained audio play superseded');
            if (!granted || element.muted || !Number.isFinite(element.volume) || element.volume <= 0 || element.seeking)
                throw Error('Retained audio owner grant unavailable');
            element.playbackRate = 1;
            // Native playback can advance before its acknowledgement reaches JS.
            // The continuity allowance starts at the request, not its resolution.
            const requestedAt = (options.now ?? (() => performance.now()))();
            if (!Number.isFinite(requestedAt) || requestedAt < 0) throw Error('Invalid retained playback clock');
            const beforePlay = options.canConsume?.() === true;
            if (!current(fence, selected) || sourcePosition() !== position || previousEpoch !== playEpoch)
                throw Error('Retained audio play superseded');
            if (!beforePlay || element.muted || !Number.isFinite(element.volume) || element.volume <= 0 || element.seeking)
                throw Error('Retained audio owner grant unavailable');
            // Failed preflight must not cancel an already pending native play.
            if (previousEpoch !== playEpoch) throw Error('Retained audio play superseded');
            const attempt = ++playEpoch;
            explicitlyPaused = false;
            await selected.play();
            if (!current(fence, selected)) return;
            // The native helper owns cancellation of an older play. Do not
            // pause a newer attempt on the same element here.
            if (attempt !== playEpoch) return;
            let at: number, stillGranted: boolean;
            try {
                at = (options.now ?? (() => performance.now()))();
                if (!Number.isFinite(at) || at < requestedAt) throw Error('Invalid retained playback clock');
                if (!current(fence, selected) || attempt !== playEpoch) return;
                stillGranted = options.canConsume?.() === true;
            } catch (error) {
                if (current(fence, selected) && attempt === playEpoch) {
                    try { selected.pause(); } catch { /* close() retains cleanup ownership */ }
                    phase = 'error';
                    detail = error instanceof Error ? error.message : String(error);
                    notify();
                }
                throw error;
            }
            if (!current(fence, selected) || attempt !== playEpoch) return;
            if (!stillGranted || element.muted || !Number.isFinite(element.volume) || element.volume <= 0 || element.seeking) {
                selected.pause();
                if (!current(fence, selected) || attempt !== playEpoch) return;
                unconfirmed = true;
                phase = sourcePosition() === lastHeard ? 'paused' : 'error';
                if (phase === 'error') detail = 'Unconfirmed audio advancement';
                notify();
                return;
            }
            lastHeardAt = requestedAt;
            phase = 'playing';
            receiver.setServiceTimingEnabled(true);
            notify();
        })();
        return track(work);
    }
    function pause() {
        if (closed) return;
        receiver.setServiceTimingEnabled(false);
        const selected = player, fence = generation;
        const wasPlaying = phase === 'playing' && (!element.paused || endSignalled && element.ended && snapshot()?.state === 'ended');
        playEpoch++;
        explicitlyPaused = true;
        try {
            if (selected && ownsElement()) selected.pause();
            if (wasPlaying && selected && current(fence, selected)) updateHeard(true);
        } catch (error) { fail(error); }
        if (closed || generation !== fence || player !== selected) return;
        if (phase !== 'error' && phase !== 'ended') phase = 'paused';
        notify();
    }
    function close() {
        if (closing) return closing;
        receiver.setServiceTimingEnabled(false);
        closed = true;
        clearTimeout(endEventWait); endEventWait = undefined;
        generation++;
        playEpoch++;
        phase = 'closed';
        element.removeEventListener?.('seeked', observeSeekState);
        element.removeEventListener?.('seeking', observeSeekState);
        const selected = player;
        closing = (async () => {
            if (!selected) {while(operations.size)await Promise.allSettled([...operations]);if(initClaim){receiver.finishRead(initClaim);initClaim=undefined}return}
            try { await selected.close(); } catch (error) { cleanupError ??= String(error); }
            try { const result = await selected.whenSettled(); if (!result.verified) throw Error('Native audio cleanup unverified'); }
            catch (error) { cleanupError ??= String(error); }
            while(operations.size)await Promise.allSettled([...operations]);
            if(!cleanupError&&initClaim){receiver.finishRead(initClaim);initClaim=undefined}
        })();
        return closing;
    }
    async function whenSettled() {
        while (operations.size) await Promise.allSettled([...operations]);
        if (closing) await closing;
        if (player) try { const result = await player.whenSettled(); if (!result.verified) throw Error('Native audio cleanup unverified'); }
        catch (error) { cleanupError ??= String(error); }
        return {verified: !cleanupError && operations.size === 0, pendingOperations: operations.size, detail: cleanupError};
    }
    return {tick, play, pause, close, whenSettled, deadlineEvidence, beginLocalDrain, cancelLocalDrain, status: () => ({phase, detail, completion, localDrain: localDrain ? {endSignalled, sequence: localDrain.tail.sequence} : null,
        sourceCurrentTime: positioned ? sourcePosition() : null, positioned, native: snapshot() ?? null, deadline:deadlineEvidence(),
        ...(options.diagnostics?{prematureEndDiagnostic}:{}),
        // Evidence only; never changes the saved cursor or selects another range.
        positioning: plan ? {map:{...plan.map},cursor:plan.cursor,firstSequence:plan.firstSequence,
            targetPresentation:presentationForSource(plan.cursor),nextSequence:next} : null})};
}
