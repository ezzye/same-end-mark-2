import { createLiveAudioViewer, liveAudioTailStart } from './live-audio-viewer';
import { LIVE_AUDIO_RENDITION_WINDOW } from './live-audio-rendition-contract';
import { PeerFetchUnavailable } from './peer-fetch-errors';
import { verifiedLegacyAudioView, verifiedRenditionAudioView, presentationTimeFromSource } from './live-audio-view';
import type { VerifiedAudioView } from './live-audio-view';
import { createPreparedAudioOutput } from './prepared-audio-output';
import type { PreparedSlot } from './prepared-audio-output';
import type { LiveAudioHead } from './live-audio-contract';
import type { AudioRenditionHead, AudioRenditionProfile } from './live-audio-rendition-contract';
import type { ObjectDescriptorV2 } from './contracts-v2';
type Lane = ReturnType<typeof createLiveAudioViewer>;
type Graph = ReturnType<typeof createPreparedAudioOutput>;
type Opt = {
    initialProfile?: AudioRenditionProfile;
    diagnostics?: boolean;
    context: AudioContext;
    elements: [
        HTMLAudioElement,
        HTMLAudioElement
    ];
    fetch: (view: VerifiedAudioView, d: ObjectDescriptorV2, signal?: AbortSignal) => Promise<Uint8Array>;
    subscribe: (profiles: AudioRenditionProfile[], preferredProfile: AudioRenditionProfile) => void;
    onChange?: () => void;
    now?: () => number;
    wallNow?: () => number;
    setInterval?: (f: () => void, ms: number) => ReturnType<typeof setInterval>;
    clearInterval?: (t: ReturnType<typeof setInterval>) => void;
    ports?: {
        graph?: typeof createPreparedAudioOutput;
        lane?: typeof createLiveAudioViewer;
    };
};
type Phase = 'idle' | 'initial-wait' | 'waiting-head' | 'preparing' | 'recovering' | 'fading' | 'grace' | 'rollback' | 'unknown';
type Slot = {
    lane: Lane;
    view: VerifiedAudioView;
    closing?: Promise<void>;
};
/** The caller owns context/elements and must create them empty before constructing this graph. */
export function createLiveProgrammeAudio(o: Opt) {
    const graph: Graph = (o.ports?.graph ?? createPreparedAudioOutput)(o.context, o.elements), makeLane = o.ports?.lane ?? createLiveAudioViewer, now = o.now ?? (() => performance.now()), wallNow = o.wallNow ?? Date.now, setIntervalFn = o.setInterval ?? setInterval, clearIntervalFn = o.clearInterval ?? clearInterval;
    const slots: [
        Slot | undefined,
        Slot | undefined
    ] = [undefined, undefined], latest: Partial<Record<'legacy' | AudioRenditionProfile, VerifiedAudioView>> = {};
    const readSlot = (index: PreparedSlot): Slot | undefined => slots[index];
    let active: PreparedSlot = 0, phase: Phase = 'idle', recordingId = '', wanted: AudioRenditionProfile | undefined, explicitPause = false, borrowed = false, closed = false, generation = 0, stageSlot: PreparedSlot | undefined, deadline = 0, stageDeadline = 0, graceTime = 0, gracePos: [
        number,
        number
    ] = [0, 0], token = 0, seekCount = 0, starting = false, lastError = '', timer: ReturnType<typeof setInterval> | undefined;
    let downward = false;
    let programmeIntent: 'live'|'borrowed'|'paused'|undefined;
    let recoveryAttempts = 0, recoveryNextAt = 0, recoveryEdge = -Infinity, recoveryMaintenance = false, recoveryFailureRecorded = false;
    let audibleStart: {at:number;position:number}|undefined, hasVerifiedPlayback = false;
    const mediaEdge = (profile: AudioRenditionProfile) => { const views = profile === 'aac96' ? [freshView('aac96'), freshView('legacy')] : [freshView(profile)]; return Math.max(-Infinity, ...views.filter((v): v is VerifiedAudioView => !!v && v.recordingId === recordingId && v.state === 'running' && v.media.length > 0).map(v => { const d = v.media.at(-1)!; return v.map.firstCommonTicks / v.map.commonTimescale + (d.startTicks + d.durationTicks - v.map.firstPtsTicks) / v.map.timescale; })); };
    const clearRecoveryBudget = () => { recoveryAttempts = 0; recoveryNextAt = 0; recoveryEdge = -Infinity; recoveryMaintenance = false; recoveryFailureRecorded = false; audibleStart = undefined; };

    let samples: {
        at: number;
        a: number;
        b: number;
    }[] = [], replacing = false, controlEpoch = 0, recovery = false, wantsLive = false, desiredMuted = true, initialDone = false;
    const initialProfile = o.initialProfile ?? 'aac48mono';
    const pending = new Set<Promise<unknown>>();
    let cleanupError: string | undefined, ticking = false;
    const notify = () => { try {
        o.onChange?.();
    }
    catch { } };
    const track = <T>(p: Promise<T>, cleanup = false) => { pending.add(p); void p.then(() => pending.delete(p), e => { pending.delete(p); if (cleanup)
        cleanupError ??= String(e); }); return p; };
    const freshView = (profile: 'legacy' | AudioRenditionProfile) => {
        const view = latest[profile], wall = wallNow();
        return Number.isSafeInteger(wall) && wall >= 0 && view && view.expiresAtMs > wall ? view : undefined;
    };
    const currentProfile = (): AudioRenditionProfile => slots[active]?.view.profile === 'aac48mono' ? 'aac48mono' : 'aac96';
    const subscribe = (p: AudioRenditionProfile[], preferred: AudioRenditionProfile = currentProfile()) => { try {
        o.subscribe(p, preferred);
        return true;
    }
    catch (e) {
        lastError = String(e);
        return false;
    } };
    const clearTimer = () => { if (timer !== undefined) {
        clearIntervalFn(timer);
        timer = undefined;
    } };
    const arm = () => { if (timer === undefined && !closed)
        timer = setIntervalFn(tick, 50); };
    type DiagnosticRow = Record<string, string | number | boolean | null>;
    const diagnostic = o.diagnostics === true ? {rows: [] as DiagnosticRow[], sequence: 0, dropped: 0, lastSample: -Infinity, stageStart: null as number | null, targetPoint: null as number | null} : undefined;
    const finite = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) ? value : null;
    const dataNumber = (value: object, name: string): number | null => { try { const d = Object.getOwnPropertyDescriptor(value, name); return d && 'value' in d ? finite(d.value) : null; } catch { return null; } };
    const diagnosticRecord = (kind: string, values: DiagnosticRow = {}) => {
        if (!diagnostic || closed) return;
        try {
            const row: DiagnosticRow = {sequence: ++diagnostic.sequence, kind, atMs: finite(now()), phase, ...values};
            if (diagnostic.rows.length === 128) { diagnostic.rows.shift(); diagnostic.dropped++; }
            diagnostic.rows.push(row);
        } catch { /* An observer clock cannot affect playback. */ }
    };
    const diagnosticSnapshot = () => diagnostic ? {enabled: true, sequence: diagnostic.sequence, dropped: diagnostic.dropped, rows: diagnostic.rows.map(row => ({...row}))} : {enabled: false, sequence: 0, dropped: 0, rows: [] as DiagnosticRow[]};
    const sampleDiagnostic = (kind: 'sample' | 'abandon' | 'complete', t: number) => {
        if (!diagnostic || closed) return;
        try {
            const old = slots[active]?.lane.status(), target = stageSlot === undefined ? undefined : slots[stageSlot], targetStatus = target?.lane.status(), element = stageSlot === undefined ? undefined : o.elements[stageSlot];
            const view = target?.view ?? (wanted ? freshView(wanted) : undefined), media = view?.media, ranges = targetStatus?.native?.buffered ?? [], first = ranges[0], last = ranges.at(-1), wall = wallNow();
            const until = phase === 'waiting-head' ? deadline : stageDeadline;
            diagnosticRecord(kind, {stageStartMs: diagnostic.stageStart, stageDeadlineMs: finite(until), stageRemainingMs: Number.isFinite(until) && Number.isFinite(t) ? until - t : null, targetSourcePoint: diagnostic.targetPoint,
                oldBufferSeconds: finite(old?.bufferSeconds), oldSourceTime: finite(old?.sourceCurrentTime), targetForwardAtOldSourceSeconds: target && old?.sourceCurrentTime != null ? sourceForwardReserve(target, old.sourceCurrentTime) : null, oldReceivingHeld: old?.receivingHeld ?? null, targetProfile: view?.profile ?? null,
                headFirstSequence: finite(media?.[0]?.sequence), headLastSequence: finite(media?.at(-1)?.sequence), headExpiresInMs: view && Number.isFinite(wall) ? finite(view.expiresAtMs - wall) : null,
                targetBufferSeconds: finite(targetStatus?.bufferSeconds), targetSourceTime: finite(targetStatus?.sourceCurrentTime), targetVerifiedObjects: finite(targetStatus?.verifiedMediaObjects),
                targetFailureClass: targetStatus?.failureClass ?? null, targetRetryAttempts: finite(targetStatus?.retryAttempts), targetRequestedSourcePending: targetStatus?.requestedSourcePending ?? null,
                targetNativeState: targetStatus?.native?.state ?? null, targetNativeRangeCount: finite(ranges.length), targetNativeFirstStart: finite(first?.[0]), targetNativeFirstEnd: finite(first?.[1]), targetNativeLastStart: finite(last?.[0]), targetNativeLastEnd: finite(last?.[1]),
                targetElementReadyState: finite(element?.readyState), targetElementPaused: element?.paused ?? null, targetElementSeeking: element?.seeking ?? null, targetElementCurrentTime: finite(element?.currentTime)});
        } catch { /* Diagnostics never alter controller behavior. */ }
    };
    const startSlot = (index: PreparedSlot, view: VerifiedAudioView, source?: () => number | undefined) => {
        let slot: Slot;
        const lane = makeLane({ element: o.elements[index], fetch: (d, signal) => {
            if (!diagnostic || stageSlot !== index) return o.fetch(slot.view, d, signal);
            const fence = generation, control = controlEpoch, selected = slot, profile = slot.view.profile;
            const current = () => !closed && generation === fence && controlEpoch === control && stageSlot === index && slots[index] === selected && !selected.closing;
            const base = {profile, mediaSequence: dataNumber(d, 'sequence'), expectedBytes: dataNumber(d, 'lengthBytes')};
            diagnosticRecord('fetch-start', {...base, receivedBytes: null, outcome: null});
            try { return Promise.resolve(o.fetch(slot.view, d, signal)).then(bytes => { try { if (current()) diagnosticRecord('fetch-end', {...base, receivedBytes: finite(bytes?.byteLength), outcome: 'ok'}); } catch { /* Preserve the fetch result. */ } return bytes; }, error => { try { if (current()) diagnosticRecord('fetch-failed', {...base, receivedBytes: null, outcome: signal?.aborted ? 'abort' : error instanceof PeerFetchUnavailable ? 'unavailable' : 'error'}); } catch { /* Preserve the fetch failure. */ } throw error; }); }
            catch (error) { if (current()) diagnosticRecord('fetch-failed', {...base, receivedBytes: null, outcome: 'error'}); throw error; }
        }, startSourceSeconds: source, onChange: notify });
        slot = { lane, view };
        slots[index] = slot;
        lane.updateView(view);
        return slot;
    };
    const updateSlot = (slot: Slot, view: VerifiedAudioView) => { slot.view = view; slot.lane.updateView(view); };
    // Alias adoption may synchronously request media, so route it through the
    // proposed verified view. Restore the previous view if adoption fails.
    const adoptAlias = (slot: Slot, view: VerifiedAudioView) => {
        const previous = slot.view;
        slot.view = view;
        try {
            const adopted = slot.lane.adoptViewAlias(view);
            if (!adopted && slot.view === view)
                slot.view = previous;
            return adopted;
        }
        catch (e) {
            if (slot.view === view)
                slot.view = previous;
            throw e;
        }
    };
    const drop = (index: PreparedSlot) => { const s = slots[index]; if (!s)
        return Promise.resolve(); if (s.closing)
        return s.closing; const p = (async () => { let error: unknown; try {
        s.lane.close();
    }
    catch (e) {
        error = e;
    } try {
        const outcome = await s.lane.whenSettled();
        if (!outcome.verified)
            throw Error(outcome.detail ?? 'Lane cleanup unverified');
    }
    catch (e) {
        error ??= e;
    } if (error)
        throw error; if (slots[index] === s)
        slots[index] = undefined; })(); s.closing = track(p, true); return s.closing; };
    const idle = () => { phase = 'idle'; wanted = undefined; recovery = false; stageSlot = undefined; samples = []; starting = false; clearTimer(); const fence = generation, control = controlEpoch, slot = slots[active]; slot?.lane.setReceiving(true); if (closed || generation !== fence || controlEpoch !== control || slots[active] !== slot || phase !== 'idle')
        return; subscribe([currentProfile()]); if (!closed && generation === fence && controlEpoch === control)
        notify(); };
    const recordRecoveryFailure = () => {
        if (!recovery || programmeIntent === undefined || recoveryAttempts === 0 || recoveryFailureRecorded) return;
        recoveryFailureRecorded = true;
        const at = now();
        recoveryNextAt = Number.isFinite(at) && at >= 0 ? at + (recoveryAttempts >= 3 ? 30000 : 1000 * 2 ** recoveryAttempts) : Infinity;
    };
    const abandon = () => { try { if (diagnostic) sampleDiagnostic('abandon', now()); } catch { /* Diagnostics are best effort. */ } const target = stageSlot;
        // Head updates, refused requests and rollback completion cannot extend it.
        recordRecoveryFailure();
        generation++; const fence = generation, control = controlEpoch; if (target !== undefined && target !== active)
        void drop(target).catch(() => { }); if (!closed && generation === fence && controlEpoch === control)
        idle(); };
    const unknown = (message: string) => { lastError = message; phase = 'unknown'; clearTimer(); slots[active]?.lane.setReceiving(true); notify(); };
    const rollback = () => { if (stageSlot === undefined)
        return; try {
        const s = graph.status();
        if (s.phase === 'scheduled')
            graph.cancel();
        else if (s.phase === 'settled' && s.reserved !== null && !graph.releaseReserved(token))
            throw Error('Audio grace release failed');
        token = graph.schedule(active, .04);
        phase = 'rollback';
        deadline = now() + 2000;
        const fence = generation, control = controlEpoch, index = active, slot = slots[index];
        subscribe([currentProfile()]);
        if (closed || generation !== fence || controlEpoch !== control || active !== index || slots[index] !== slot || phase !== 'rollback') return;
        arm();
    }
    catch (e) {
        unknown(String(e));
    } };
    const targetFailed = (message: string) => { lastError = message; recordRecoveryFailure(); if (phase === 'fading' || phase === 'grace') {
        if (downward && !oldUsable()) return unknown(message + '; old audio unavailable');
        rollback();
    }
    else
        abandon(); };
    const install = (view: VerifiedAudioView) => {
        const lane = slots[active];
        if (lane) {
            const fence = generation, control = controlEpoch, index = active;
            if (lane.view.profile !== view.profile && adoptAlias(lane, view))
                return;
            if (!closed && generation === fence && controlEpoch === control && active === index && slots[index] === lane)
                updateSlot(lane, view);
        }
        else
            startSlot(active, view);
    };
    const reconcileGraph = async () => {
        let s = graph.status();
        if (!s.automationKnown || s.contextState !== 'running')
            throw Error('Audio graph state unknown during source change');
        if (s.phase === 'scheduled') {
            graph.cancel();
            s = graph.status();
        }
        if (s.phase === 'settled' && s.reserved !== null) {
            if (!graph.releaseReserved(token))
                throw Error('Audio graph reservation cannot be released');
            s = graph.status();
        }
        if (s.phase === 'failed' || s.phase === 'closed' || s.phase === 'cleanup-failed' || !s.gains)
            throw Error('Audio graph unavailable during source change');
        const other = active === 0 ? 1 : 0;
        if (s.gains[active] !== 1 || s.gains[other] !== 0) {
            const restore = graph.schedule(active, .04), limit = now() + 2000;
            while (true) {
                await new Promise(resolve => setTimeout(resolve, 50));
                const g = graph.status();
                if (g.phase === 'settled') {
                    if (!graph.releaseReserved(restore))
                        throw Error('Audio graph restore release failed');
                    break;
                }
                if (g.phase === 'failed' || g.contextState !== 'running' || now() > limit)
                    throw Error('Audio graph restore unverified');
            }
        }
    };
    const replaceParent = (view: VerifiedAudioView) => {
        generation++;
        controlEpoch++;
        wanted = undefined;
        stageSlot = undefined;
        clearTimer();
        for (const k of ['legacy', 'aac96', 'aac48mono'] as const)
            delete latest[k];
        latest[view.profile] = view;
        recordingId = view.recordingId;
        hasVerifiedPlayback = false;
        clearRecoveryBudget();
        if (replacing)
            return;
        phase = 'unknown';
        const restoreGeneration = generation, restoreControl = controlEpoch, restoreIndex = active, restoreSlot = slots[active];
        if (restoreSlot) subscribe([currentProfile()]);
        if (closed || generation !== restoreGeneration || controlEpoch !== restoreControl || active !== restoreIndex || slots[active] !== restoreSlot || replacing) return;
        replacing = true;
        try {
            graph.setMuted(true);
        }
        catch (e) {
            replacing = false;
            unknown(String(e));
            return;
        }
        const work = (async () => { while (!closed) {
            const fence = generation;
            await reconcileGraph();
            await Promise.all([drop(0), drop(1)]);
            if (closed)
                return;
            if (fence !== generation)
                continue;
            const next = freshView('aac48mono') ?? freshView('aac96') ?? freshView('legacy');
            if (next && next.recordingId === recordingId) {
                phase = 'idle';
                const control = controlEpoch, index = active;
                install(next);
                if (closed) return;
                if (generation !== fence) continue;
                if (controlEpoch !== control || active !== index || phase !== 'idle') return;
                const installed = slots[active];
                subscribe([currentProfile()]);
                if (closed) return;
                if (generation !== fence) continue;
                if (controlEpoch !== control || active !== index || slots[index] !== installed || phase !== 'idle') return;
                if (wantsLive && !explicitPause && !borrowed && (programmeIntent === undefined || programmeIntent === 'live' && hasVerifiedPlayback && graphReady())) {
                    const own = generation, control = controlEpoch;
                    const resume = (async () => { const limit = performance.now() + 10000; while (!closed && own === generation && control === controlEpoch && performance.now() < limit) {
                        const s = slots[active];
                        if (s?.lane.status().startReady) {
                            await s.lane.play();
                            if (!closed && own === generation && control === controlEpoch)
                                graph.setMuted(desiredMuted);
                            return;
                        }
                        await new Promise(resolve => setTimeout(resolve, 50));
                    } })();
                    void track(resume).catch(e => { lastError = String(e); notify(); });
                }
            }
            return;
        } })().catch(e => { cleanupError ??= String(e); unknown(String(e)); }).finally(() => { replacing = false; notify(); });
        void track(work, true);
    };
    const update = (view: VerifiedAudioView) => {
        if (closed)
            return;
        if (recordingId && recordingId !== view.recordingId) {
            replaceParent(view);
            return;
        }
        recordingId = view.recordingId;
        latest[view.profile] = view;
        if (replacing)
            return;
        const existing = slots[active];
        if (!existing) {
            if (!initialDone && (view.profile !== initialProfile || view.state !== 'running')) {
                if (phase !== 'initial-wait') {
                    phase = 'initial-wait';
                    deadline = now() + 3000;
                    arm();
                }
                notify();
                return;
            }
            initialDone = true;
            phase = 'idle';
            clearTimer();
            const fence = generation, control = controlEpoch, index = active;
            install(view);
            if (closed || generation !== fence || controlEpoch !== control || active !== index || phase !== 'idle') return;
            const installed = slots[index];
            subscribe([currentProfile()]);
            if (!closed && generation === fence && controlEpoch === control && active === index && slots[index] === installed && phase === 'idle') notify();
            return;
        }
        const fence = generation, control = controlEpoch, oldIndex = active;
        if (existing.view.profile === view.profile)
            updateSlot(existing, view);
        else if (existing.view.profile === 'legacy' && view.profile === 'aac96' || existing.view.profile === 'aac96' && view.profile === 'legacy') {
            // Keep the authenticated modern main view while it remains current.
            // Legacy metadata is still retained for validated fallback after expiry.
            const modern = freshView('aac96');
            const preferModern = existing.view.profile === 'aac96' && view.profile === 'legacy' && modern?.state === 'running' && modern.recordingId === existing.view.recordingId && modern.epochId === existing.view.epochId;
            if (!preferModern) adoptAlias(existing, view);
        }
        if (closed || generation !== fence || controlEpoch !== control || active !== oldIndex || slots[oldIndex] !== existing)
            return;
        if (stageSlot !== undefined && slots[stageSlot]?.view.profile === view.profile)
            updateSlot(slots[stageSlot]!, view);
        if (!closed && generation === fence && controlEpoch === control)
            notify();
    };
    const graphReady = () => { const g = graph.status(); return g.automationKnown && g.contextState === 'running' && !['failed','closed','cleanup-failed'].includes(g.phase); };
    const depleted = () => { const slot = slots[active]; if (!slot) return false; const s = slot.lane.status(), el = o.elements[active]; return s.bufferSeconds <= .05 && (el.readyState < 3 || s.positionExpired || s.failureClass === 'unrecoverable' || s.stalled); };
    const healthyTarget = (p: AudioRenditionProfile) => { const views = p === 'aac96' ? [freshView('aac96'), freshView('legacy')] : [freshView(p)]; return views.find(v => v?.state === 'running' && v.recordingId === recordingId); };
    const canRecover = () => programmeIntent === 'live' && hasVerifiedPlayback && !closed && !explicitPause && !borrowed && graphReady();
    const recoveryEligible = (profile: AudioRenditionProfile) => { const t = now(), edge = mediaEdge(profile), other = active === 0 ? 1 : 0; return !slots[other] && Number.isFinite(t) && t >= recoveryNextAt && (recoveryAttempts < 3 || Number.isFinite(edge) && edge > recoveryEdge); };
    const takeRecoveryAttempt = (profile: AudioRenditionProfile) => { if (!recoveryEligible(profile)) return false; recoveryFailureRecorded = false; recoveryMaintenance = recoveryAttempts >= 3; if (!recoveryMaintenance) recoveryAttempts++; recoveryEdge = mediaEdge(profile); return true; };
    const requestProfile = (p: AudioRenditionProfile) => { if (closed || !['aac96', 'aac48mono'].includes(p) || phase !== 'idle' || replacing)
        return false; if (programmeIntent === 'live' && !graphReady()) return false; const isDepleted = depleted(), boundRecovery = isDepleted && canRecover(); if (p === currentProfile() && !boundRecovery)
        return true; const fence = generation, control = controlEpoch, slot = slots[active], oldStatus = slot?.lane.status(); const needsRecovery = boundRecovery || programmeIntent === undefined && !!oldStatus && oldStatus.bufferSeconds <= .05 && (oldStatus.stalled || oldStatus.failureClass === 'unrecoverable') && wantsLive && !explicitPause && !borrowed;
        if (programmeIntent !== undefined && programmeIntent !== 'live') return false;
        if (needsRecovery && programmeIntent === 'live' && (!healthyTarget(p) || !recoveryEligible(p))) return false;
        if (!subscribe(p === currentProfile() ? [p] : [currentProfile(), p], p)) return false;
        if (closed || generation !== fence || controlEpoch !== control || slots[active] !== slot || phase !== 'idle' || replacing) return false;
        if (needsRecovery && programmeIntent === 'live' && !takeRecoveryAttempt(p)) return false;
        recovery = needsRecovery; wanted = p; if (diagnostic) { diagnostic.stageStart = null; diagnostic.targetPoint = null; } phase = 'waiting-head'; deadline = now() + 3000; arm(); notify(); return true; };
    // Source times are in the shared timeline, independent of each AAC timescale.
    const coversRendezvous = (view: VerifiedAudioView, point: number) => {
        if (!Number.isFinite(point) || !view.media.length || !Number.isFinite(view.map.timescale) || view.map.timescale <= 0 || !Number.isFinite(view.map.commonTimescale) || view.map.commonTimescale <= 0) return false;
        const offset = view.map.firstCommonTicks / view.map.commonTimescale, scale = view.map.timescale;
        let start = 0, end = 0, found = false, lastSequence = -1;
        for (const d of view.media) {
            const a = offset + (d.startTicks - view.map.firstPtsTicks) / scale, b = a + d.durationTicks / scale;
            if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a || lastSequence >= 0 && (d.sequence !== lastSequence + 1 || Math.abs(a - end) > 1 / scale)) return false;
            if (!found && point >= a && point < b) { start = a; found = true; }
            end = b; lastSequence = d.sequence;
        }
        return found && start <= point && end >= point + 1.5;
    };
    // Select a signed fragment whose decoder pre-roll can be reached before
    // the preparation deadline, leaving the existing alignment observations.
    const downwardMeeting = (view: VerifiedAudioView, source: number, budgetMs: number): number | undefined => {
        const m = view.map;
        if (!Number.isFinite(source) || !Number.isFinite(budgetMs) || budgetMs <= 300 ||
            !Number.isSafeInteger(m.firstCommonTicks) || !Number.isSafeInteger(m.commonTimescale) || m.commonTimescale <= 0 ||
            !Number.isSafeInteger(m.firstPtsTicks)) return undefined;
        const latestPreroll = source + (budgetMs - 300) / 1000;
        try {
            // The viewer validates every exact tick boundary and applies the
            // same one-fragment pre-roll that it will use when fetching.
            liveAudioTailStart(view, LIVE_AUDIO_RENDITION_WINDOW);
            for (let i = view.media.length - 1; i >= 0; i--) {
                const d = view.media[i];
                const point = m.firstCommonTicks / m.commonTimescale + (d.startTicks - m.firstPtsTicks + .5) / m.timescale;
                if (!Number.isFinite(point) || point < source || !coversRendezvous(view, point)) continue;
                const preroll = liveAudioTailStart(view, LIVE_AUDIO_RENDITION_WINDOW, point);
                const start = m.firstCommonTicks / m.commonTimescale + (preroll.startTicks - m.firstPtsTicks) / m.timescale;
                if (Number.isFinite(start) && start <= latestPreroll) return point;
            }
        } catch { /* Invalid or evicted geometry cannot authorize a handover. */ }
        return undefined;
    };
    const slotFresh = (slot: Slot) => { const fresh = freshView(slot.view.profile); return !!fresh && fresh.recordingId === recordingId && fresh.epochId === slot.view.epochId; };
    const oldUsable = () => { const slot = slots[active], el = o.elements[active]; if (!slot || !slotFresh(slot) || el.paused || el.seeking || el.readyState < 3) return false; const state = slot.lane.status(); return state.bufferSeconds >= .75 && state.sourceCurrentTime !== null; };
    const sourceForwardReserve = (slot: Slot, source: number): number | null => {
        try {
            if (!Number.isFinite(source)) return null;
            const point = presentationTimeFromSource(source, slot.view.map);
            const range = (slot.lane.status().native?.buffered ?? []).find(([start, end]) => Number.isFinite(start) && Number.isFinite(end) && point >= start && point < end);
            return range ? finite(range[1] - point) : null;
        } catch { return null; }
    };
    const hasSourceReserve = (slot: Slot, source: number) => { const reserve = sourceForwardReserve(slot, source); return reserve !== null && reserve >= 1.5; };
    const targetReady = () => { if (stageSlot === undefined)
        return false; const a = slots[active], b = slots[stageSlot]; if (!a || !b)
        return false; const x = o.elements[active], y = o.elements[stageSlot], sa = a.lane.status(), sb = b.lane.status(); return !x.paused && !y.paused && !x.seeking && !y.seeking && x.readyState >= 3 && y.readyState >= 3 && sb.bufferSeconds >= 1.5 && sa.sourceCurrentTime !== null && sb.sourceCurrentTime !== null && Math.abs(sa.sourceCurrentTime - sb.sourceCurrentTime) <= .020; };
    function tick() {
        if (closed || ticking)
            return;
        ticking = true;
        try {
            const fence = generation, control = controlEpoch, index = active, stage = stageSlot, currentPhase = phase;
            const current = slots[index], staged = stage === undefined ? undefined : slots[stage];
            const unchanged = () => !closed && generation === fence && controlEpoch === control && active === index && stageSlot === stage && phase === currentPhase && slots[index] === current && (stage === undefined || slots[stage] === staged);
            if (current && !current.closing)
                current.lane.tick();
            if (!unchanged())
                return;
            if (staged && staged !== current && !staged.closing)
                staged.lane.tick();
            if (!unchanged())
                return;
            const t = now();
            if (diagnostic && ['waiting-head','preparing','recovering','fading','grace','rollback'].includes(phase) && Number.isFinite(t) && t - diagnostic.lastSample >= 200) { diagnostic.lastSample = t; sampleDiagnostic('sample', t); }
            if (!Number.isFinite(t))
                return unknown('Invalid controller clock');
            if (programmeIntent === 'live' && !graphReady()) {
                if (phase === 'waiting-head' || phase === 'preparing' || phase === 'recovering') abandon();
                return;
            }
            if (programmeIntent === 'live' && graphReady()) {
                const slot = slots[active], state = slot?.lane.status(), element = o.elements[active], g = graph.status();
                if (state && !g.muted && !element.paused && element.readyState >= 3 && state.sourceCurrentTime !== null && state.verifiedMediaObjects > 0) {
                    if (!audibleStart || state.sourceCurrentTime < audibleStart.position) audibleStart = {at:t, position:state.sourceCurrentTime};
                    else {
                        if (t > audibleStart.at && state.sourceCurrentTime - audibleStart.position >= .02) hasVerifiedPlayback = true;
                        if (t - audibleStart.at >= 2000 && state.sourceCurrentTime - audibleStart.position >= 1.5) clearRecoveryBudget();
                    }
                } else audibleStart = undefined;
                if (phase === 'idle' && slot) {
                    const main = healthyTarget('aac96');
                    if (slot.view.profile === 'aac48mono' && (slot.view.state !== 'running' || state?.failureClass === 'unrecoverable') && main) {
                        if (!hasVerifiedPlayback && (element.paused || element.readyState < 3) && (slot.view.state !== 'running' || state?.failureClass === 'unrecoverable')) { replaceParent(main); return; }
                        requestProfile('aac96');
                    }
                    else if (depleted() && hasVerifiedPlayback) { const small = healthyTarget('aac48mono'); const target = currentProfile() === 'aac96' && small ? 'aac48mono' : currentProfile(); requestProfile(target); }
                }
            }
            if (phase === 'initial-wait') {
                if (t >= deadline) {
                    const candidates = [freshView('aac96'), freshView('legacy'), freshView('aac48mono')].filter((x): x is VerifiedAudioView => !!x);
                    const v = candidates.find(x => x.state === 'running') ?? (candidates.length && candidates.every(x => x.state === 'ended') ? candidates[0] : undefined);
                    initialDone = true;
                    phase = 'idle';
                    clearTimer();
                    if (v) {
                        const fence = generation, control = controlEpoch, index = active;
                        install(v);
                        if (closed || generation !== fence || controlEpoch !== control || active !== index || phase !== 'idle') return;
                        const installed = slots[index];
                        subscribe([currentProfile()]);
                        if (closed || generation !== fence || controlEpoch !== control || active !== index || slots[index] !== installed || phase !== 'idle') return;
                    }
                    notify();
                }
                return;
            }
            if (phase === 'waiting-head') {
                if (t > deadline)
                    return abandon();
                const old = slots[active], view = wanted ? healthyTarget(wanted) : undefined;
                if (programmeIntent === 'live' && !recovery && depleted() && wanted && view && canRecover() && takeRecoveryAttempt(wanted)) recovery = true;
                if (!old || !view || view.recordingId !== recordingId || explicitPause || borrowed)
                    return;
                const isDown = !recovery && currentProfile() === 'aac96' && wanted === 'aac48mono';
                const oldState = old.lane.status();
                if (!recovery && (o.elements[active].paused || o.elements[active].readyState < 3 || oldState.bufferSeconds < (isDown ? 3.75 : 2.75))) return;
                const remaining = oldState.bufferSeconds;
                const budget = recovery ? 2000 : isDown ? Math.min(3500, (remaining - 1.5) * 1000) : Math.min(2000, (remaining - .75) * 1000);
                const future = isDown && oldState.sourceCurrentTime !== null ? downwardMeeting(view, oldState.sourceCurrentTime, budget) : undefined;
                if (isDown && (!slotFresh(old) || future === undefined || !coversRendezvous(view, future))) return;
                const index = (active === 0 ? 1 : 0) as PreparedSlot;
                if (readSlot(index))
                    return;
                const fence = generation, control = controlEpoch, oldIndex = active;
                stageSlot = index;
                if (diagnostic) { diagnostic.stageStart = finite(t); diagnostic.targetPoint = recovery ? null : finite(isDown ? future : oldState.sourceCurrentTime); }
                downward = isDown;
                old.lane.setReceiving(false);
                if (closed || generation !== fence || controlEpoch !== control || active !== oldIndex || slots[oldIndex] !== old || stageSlot !== index || phase !== 'waiting-head' || explicitPause || borrowed)
                    return;
                const candidate = startSlot(index, view, recovery ? undefined : isDown ? () => future : () => slots[active]?.lane.status().sourceCurrentTime ?? undefined);
                if (closed || generation !== fence || controlEpoch !== control || active !== oldIndex || slots[oldIndex] !== old || stageSlot !== index || slots[index] !== candidate || phase !== 'waiting-head' || explicitPause || borrowed)
                    return;
                phase = recovery ? 'recovering' : 'preparing';
                stageDeadline = t + budget;
                seekCount = 0;
                samples = [];
                starting = false;
                candidate.lane.tick();
                if (closed || generation !== fence || controlEpoch !== control || stageSlot !== index || slots[index] !== candidate)
                    return;
                notify();
                return;
            }
            if (phase === 'preparing' || phase === 'recovering') {
                if (t > stageDeadline)
                    return targetFailed('Audio preparation timed out');
                const target = stageSlot === undefined ? undefined : slots[stageSlot], old = slots[active];
                if (!target || !old)
                    return targetFailed('Audio preparation unavailable');
                if (programmeIntent === 'live' && (!slotFresh(target) || target.view.state !== 'running')) return targetFailed('Target audio is no longer healthy');
                if (downward && (!slotFresh(target) || !slotFresh(old))) return targetFailed('Audio head expired during preparation');
                if (downward && old.lane.status().bufferSeconds < .75) return targetFailed('Old audio reserve exhausted during preparation');
                const s = target.lane.status();
                if (s.failureClass === 'unrecoverable' || s.positionExpired)
                    return targetFailed('Target audio unavailable');
                const source = old.lane.status().sourceCurrentTime;
                const fence = generation, control = controlEpoch, index = stageSlot!, oldIndex = active;
                const stillPreparing = () => !closed && generation === fence && controlEpoch === control && active === oldIndex && stageSlot === index && slots[oldIndex] === old && slots[index] === target && (phase === 'preparing' || phase === 'recovering') && !explicitPause && !borrowed;
                if (!starting && o.elements[index].paused && !o.elements[index].seeking && seekCount < 3 && (recovery ? s.bufferSeconds >= 1.5 : source !== null && hasSourceReserve(target, source))) {
                    const positioned = recovery || source !== null && target.lane.seekSource(source);
                    if (!stillPreparing())
                        return;
                    const currentSource = recovery ? null : old.lane.status().sourceCurrentTime;
                    const positionedSource = recovery ? null : target.lane.status().sourceCurrentTime;
                    if (!stillPreparing()) return;
                    if (positioned) {
                        seekCount++;
                        if (recovery || currentSource !== null && positionedSource !== null && Math.abs(currentSource - positionedSource) <= .020 && hasSourceReserve(target, currentSource)) {
                            starting = true;
                            const p = track(target.lane.play());
                            void p.then(() => { if (stillPreparing())
                                starting = false; }, e => { if (stillPreparing())
                                targetFailed(String(e)); });
                            if (!stillPreparing())
                                return;
                        }
                    }
                }
                if (!stillPreparing())
                    return;
                if (recovery && !o.elements[index].paused && o.elements[index].readyState >= 3) {
                    token = graph.schedule(index, .04);
                    phase = 'fading';
                    deadline = t + 2000;
                    return;
                }
                const activeSource = old.lane.status().sourceCurrentTime, targetSource = target.lane.status().sourceCurrentTime;
                if (!stillPreparing())
                    return;
                if (!starting && !o.elements[index].paused && !o.elements[index].seeking && activeSource !== null && targetSource !== null && Math.abs(activeSource - targetSource) > .020 && seekCount < 3) {
                    const positioned = hasSourceReserve(target, activeSource) && target.lane.seekSource(activeSource);
                    if (!stillPreparing())
                        return;
                    const currentSource = old.lane.status().sourceCurrentTime;
                    if (!stillPreparing()) return;
                    if (positioned) {
                        seekCount++;
                        if (currentSource === null || !hasSourceReserve(target, currentSource)) {
                            target.lane.pause({keepLatest: true});
                            if (!stillPreparing()) return;
                        }
                    }
                    samples = [];
                }
                if (targetReady()) {
                    const a = old.lane.status().sourceCurrentTime!, b = target.lane.status().sourceCurrentTime!;
                    samples.push({ at: t, a, b });
                    if (samples.length > 12)
                        samples.shift();
                    if (samples.length >= 5 && samples.at(-1)!.at - samples[0].at >= 250 && samples.at(-1)!.a - samples[0].a >= .2 && samples.at(-1)!.b - samples[0].b >= .2 && (!downward || old.lane.status().bufferSeconds >= 1.5)) {
                        token = graph.schedule(stageSlot!, .04);
                        phase = 'fading';
                        deadline = t + 2000;
                        samples = [];
                        notify();
                    }
                }
                else
                    samples = [];
                return;
            }
            if (phase === 'fading') {
                if (downward && (!slotFresh(slots[active]!) || stageSlot === undefined || !slots[stageSlot] || !slotFresh(slots[stageSlot]!) || !oldUsable())) return targetFailed('Audio reserve or head lost during fade');
                if (t > deadline)
                    return unknown('Audio transition did not settle');
                if (!explicitPause && !borrowed && (recovery ? (o.elements[stageSlot!].paused || o.elements[stageSlot!].readyState < 3) : !targetReady()))
                    return targetFailed('Target audio lost readiness');
                const s = graph.status();
                if (s.phase === 'failed' || s.phase === 'cleanup-failed' || s.phase === 'closed')
                    return unknown('Audio graph unavailable');
                if (s.phase === 'settled') {
                    phase = 'grace';
                    graceTime = o.context.currentTime;
                    gracePos = [o.elements[active].currentTime, o.elements[stageSlot!].currentTime];
                    deadline = t + 2000;
                }
                return;
            }
            if (phase === 'grace') {
                if (downward && (!slotFresh(slots[active]!) || stageSlot === undefined || !slots[stageSlot] || !slotFresh(slots[stageSlot]!) || !oldUsable())) return targetFailed('Audio reserve or head lost during grace');
                if (t > deadline)
                    return unknown('Audio grace did not settle');
                if (!explicitPause && !borrowed && (recovery ? (o.elements[stageSlot!].paused || o.elements[stageSlot!].readyState < 3) : !targetReady()))
                    return targetFailed('Target audio lost readiness');
                const elapsed = o.context.currentTime - graceTime;
                if (elapsed < .5)
                    return;
                if (!explicitPause && !borrowed && (!recovery && o.elements[active].currentTime - gracePos[0] < .4 || o.elements[stageSlot!].currentTime - gracePos[1] < .4))
                    return targetFailed('Audio grace did not progress');
                if (!graph.releaseReserved(token))
                    return unknown('Audio old slot release failed');
                if (diagnostic) sampleDiagnostic('complete', t);
                const old = active;
                active = stageSlot!;
                stageSlot = undefined;
                const fence = generation, control = controlEpoch, selected = slots[active]!;
                selected.lane.setReceiving(true);
                if (closed || generation !== fence || controlEpoch !== control || slots[active] !== selected)
                    return;
                void drop(old).catch(() => { });
                if (closed || generation !== fence || controlEpoch !== control || slots[active] !== selected)
                    return;
                idle();
                return;
            }
            if (phase === 'rollback') {
                if (t > deadline)
                    return unknown('Audio rollback did not settle');
                const s = graph.status();
                if (s.phase === 'settled') {
                    if (!graph.releaseReserved(token))
                        return unknown('Audio rollback release failed');
                    const discard = stageSlot;
                    stageSlot = undefined;
                    if (discard !== undefined)
                        void drop(discard).catch(() => { });
                    idle();
                }
                else if (s.phase === 'failed' || s.phase === 'closed' || s.phase === 'cleanup-failed')
                    unknown('Audio rollback unavailable');
            }
        }
        catch (e) {
            if (!closed)
                unknown(String(e));
        }
        finally {
            ticking = false;
        }
    }
    const play = () => { if (closed)
        return Promise.reject(Error('Audio closed')); if (programmeIntent !== undefined && programmeIntent !== 'live') return Promise.reject(Error('Live audio is not selected')); explicitPause = false; borrowed = false; wantsLive = true; const control = ++controlEpoch, fence = generation; let resume: Promise<void>; try {
        resume = o.context.resume();
    }
    catch (e) {
        return Promise.reject(e);
    } return track((async () => { await resume; if (closed || control !== controlEpoch || fence !== generation)
        throw Error('Audio play superseded'); const until = now() + 10000; while (!slots[active] && now() < until && control === controlEpoch && !closed)
        await new Promise(resolve => setTimeout(resolve, 50)); const a = slots[active]; if (!a || control !== controlEpoch || fence !== generation)
        throw Error('Waiting for live sound'); await a.lane.play(); if (control === controlEpoch && fence === generation)
        graph.setMuted(desiredMuted); })()); };
    const pause = (options?: {
        keepLatest?: boolean;
    }) => { if (closed)
        return; if (programmeIntent === 'live' && options?.keepLatest) { slots[active]?.lane.pause(options); return; } const control = ++controlEpoch; wantsLive = false; borrowed = options?.keepLatest === true; explicitPause = !borrowed; if (phase === 'waiting-head' || phase === 'preparing' || phase === 'recovering')
        abandon(); if (closed || controlEpoch !== control)
        return; if (phase === 'fading' || phase === 'grace' || phase === 'rollback') { const fence = generation, index = active, selected = slots[index]; subscribe([currentProfile()]); if (closed || generation !== fence || controlEpoch !== control || active !== index || slots[index] !== selected) return; } for (const slot of slots) {
        slot?.lane.pause(options);
        if (closed || controlEpoch !== control)
            return;
    } notify(); };
    const setProgrammeIntent = (value: 'live'|'borrowed'|'paused') => {
        if (closed || programmeIntent === value) return;
        programmeIntent = value;
        if (value === 'live') { wantsLive = true; explicitPause = false; borrowed = false; }
        else {
            const control = ++controlEpoch; wantsLive = false; explicitPause = value === 'paused'; borrowed = value === 'borrowed';
            try { graph.setMuted(true); } catch (e) { unknown(String(e)); return; }
            if (phase === 'waiting-head' || phase === 'preparing' || phase === 'recovering') abandon();
            else if (phase === 'fading' || phase === 'grace') rollback();
            if (closed || controlEpoch !== control) return;
            for (const slot of slots) { slot?.lane.pause({keepLatest: value === 'borrowed'}); if (closed || controlEpoch !== control) return; }
        }
    };
    const close = () => { if (closed)
        return; closed = true; generation++; controlEpoch++; clearTimer(); for (const i of [0, 1] as const)
        void drop(i).catch(() => { }); try {
        graph.close();
    }
    catch (e) {
        cleanupError ??= String(e);
    } for (const p of ['legacy', 'aac96', 'aac48mono'] as const)
        delete latest[p]; };
    subscribe([initialProfile], initialProfile);
    return { diagnosticSnapshot, setProgrammeIntent, updateLegacy: (h: LiveAudioHead) => update(verifiedLegacyAudioView(h)), updateRendition: (h: AudioRenditionHead) => update(verifiedRenditionAudioView(h)), requestProfile, play, pause, seekLatest: () => slots[active]?.lane.seekLatest() ?? false, rejoin: () => { clearRecoveryBudget(); return slots[active]?.lane.rejoin() ?? false; }, backToLive: () => { clearRecoveryBudget(); return slots[active] ? track(slots[active]!.lane.backToLive()) : Promise.reject(Error('Waiting for live sound')); }, setMuted: (v: boolean) => { desiredMuted = v; graph.setMuted(v); }, setVolume: (v: number) => graph.setVolume(v), element: () => o.elements[active], tick, status: () => ({ ...slots[active]?.lane.status(), recordingId: recordingId || null, profile: currentProfile(), transition: phase, recovering: recovery, depleted: depleted(), hasVerifiedPlayback, recoveryAttempts, recoveryNextAt, recoveryMaintenance, programmeIntent: programmeIntent ?? null, detail: lastError, control: graph.status() }), close, async whenSettled() { while (pending.size)
            await Promise.allSettled([...pending]); return { verified: !cleanupError, pendingOperations: pending.size, pendingTimer: timer !== undefined, detail: cleanupError }; } };
}
