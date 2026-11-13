import { verifyAudioRenditionHead, type AudioRenditionHead } from './live-audio-rendition-contract';
import { createSharedRetainedBudget } from './shared-retained-budget';
import type { createRetainedProgrammeAudioBridge } from './retained-programme-audio-bridge';
import type { PreservedEnvelope } from './programme-playback';
type Profile = 'aac96' | 'aac48mono';
type BaseBridge = ReturnType<typeof createRetainedProgrammeAudioBridge>;
type Bridge = BaseBridge & {
    quiesceReception(): Promise<{
        verified: boolean;
        tail: {
            sequence: number;
        } | null;
        operationalError: string | null;
    }>;
};
type BridgeOptions = Parameters<typeof createRetainedProgrammeAudioBridge>[0];
type Transport = {
    current: () => boolean;
    requester: string;
    fetch: (profile: Profile, ...args: Parameters<BridgeOptions['fetch']>) => ReturnType<BridgeOptions['fetch']>;
    request: NonNullable<BridgeOptions['history']>['request'];
    fetchHistory: NonNullable<BridgeOptions['history']>['fetch'];
};
type Slot = {
    profile: Profile;
    element: HTMLAudioElement;
    bridge: Bridge;
};
type Stage = 'idle' | 'fencing' | 'preparing' | 'draining' | 'committing' | 'rolling-back' | 'rebinding' | 'suspended' | 'recovering' | 'cleanup-wait' | 'parked' | 'closed';
type Options = {
    roomId: string;
    sourceKey: string;
    initialProfile: Profile;
    primaryElement: HTMLAudioElement;
    alternateElement: () => HTMLAudioElement;
    makeBridge: (options: BridgeOptions) => Bridge;
    transport: Transport;
    ownerCurrent: () => boolean;
    canConsumeProgramme: () => boolean;
    changed?: () => void;
    onReservationExhausted: () => void;
    now?: () => number;
    monotonicNow?: () => number;
    sourceEnvelope: NonNullable<BridgeOptions['sourceEnvelope']>;
    onVerifiedObject?: BridgeOptions['onVerifiedObject'];
    loadVerifiedArchive?: BridgeOptions['loadVerifiedArchive'];
    onAudiblePositionCommitted?: BridgeOptions['onAudiblePositionCommitted'];
    allowLocalReplayWhileDisconnected?: boolean;
    diagnostics?: {elements: readonly {element: HTMLAudioElement; id: string}[]};
};
/** Private two-slot coordinator for retained programme audio. */
export function createAdaptiveRetainedAudio(options: Options) {
    const pool = createSharedRetainedBudget();
    const latest = new Map<Profile, AudioRenditionHead>();
    const pending = new Map<Profile, AudioRenditionHead>();
    const delivered = new Map<Profile, number>();
    const tasks = new Set<Promise<unknown>>();
    let transport = options.transport, stage: Stage = 'idle', closed = false, generation = 0, outputWanted = false;
    let archiveImporting = false;
    let localNetworkSuspended = false;
    let active: Slot, candidate: Slot | undefined, parked: Slot | undefined, transitionOld: Slot | undefined;
    let boundary: number | undefined, parkedEdge: number | null = null, leaseHeld = false, committing = false;
    let resumePending = false, resumePlaying = false, rebinding: Promise<void> | undefined;
    let closing: Promise<void> | undefined;
    let failedOldRecovery = false, failedOldEdge: number | null = null;
    let cleanupOld: Slot | undefined;
    let failure: string | null = null;
    let witnessSequence = 0;
    let lastHandover: Readonly<{
        sequence:number; generation:number; kind:'local-drain'|'failed-old-recovery';
        fromProfile:Profile; toProfile:Profile; fromElementId:string|null; toElementId:string|null;
        oldIdentity:Readonly<{recordingId:string;epochId:string;profile:string}>|null;
        targetIdentity:Readonly<{recordingId:string;epochId:string;profile:string}>|null;
        cursor:number|null; edge:number|null; boundary:number|null; sourceCurrentTime:number|null;
        completion:string|null; nativeState:string|null; grantCheckPassed:true; acknowledged:boolean;
    }> | undefined;
    const now = () => (options.now ?? Date.now)();
    const notify = () => { try {
        options.changed?.();
    }
    catch { /* observers do not own sound */ } };
    const owner = () => { try {
        return !closed && options.ownerCurrent();
    }
    catch {
        return false;
    } };
    const network = () => { try {
        return owner() && transport.current();
    }
    catch {
        return false;
    } };
    const grant = () => { try {
        return owner() && options.canConsumeProgramme();
    }
    catch {
        return false;
    } };
    const headroom = () => { const s = pool.status(); return s.bytes <= s.maxBytes - 14 * 1024 * 1024 && s.entries <= s.maxEntries - 512; };
    const rollbackRoom = () => { const s = pool.status(); return s.maxBytes - s.bytes >= 8 * 1024 * 1024 && s.maxEntries - s.entries >= 256; };
    function track<T>(work: Promise<T>) { tasks.add(work); void work.then(() => tasks.delete(work), () => tasks.delete(work)); return work; }
    function later(fn: () => Promise<void>) { const token = generation; return track(Promise.resolve().then(async () => { if (token === generation && owner())
        await fn(); })); }
    // The owner calls tick from its bounded heartbeat. A bridge notification
    // must not schedule another tick: tick itself can notify synchronously.
    function changed() { notify(); }
    function makeSlot(profile: Profile, element: HTMLAudioElement, startAt?: number): Slot {
        element.muted = true;
        let slot: Slot;
        const canReceive = () => owner() && slot !== parked && (slot !== candidate || headroom());
        const bridge = options.makeBridge({ roomId: options.roomId, sourceKey: options.sourceKey, profile, element,
            ownerCurrent: owner, current: network, canReceive, canConsume: () => active === slot && outputWanted && grant(),
            fetch: (d, signal, proof) => transport.fetch(profile, d, signal, proof),
            history: { requester: transport.requester, request: (q, signal) => transport.request(q, signal), fetch: (g, d, signal) => transport.fetchHistory(g, d, signal) },
            sharedBudget: pool, maxBytes: 64 * 1024 * 1024, maxEntries: 4096, maxDurationSeconds: 3600,
            sourceEnvelope: options.sourceEnvelope, startAtSourceSeconds: startAt, now: options.now, monotonicNow: options.monotonicNow,
            diagnostics: !!options.diagnostics,
            allowReservations: true, onReservationExhausted: options.onReservationExhausted, changed,
            allowLocalReplayWhileDisconnected: options.allowLocalReplayWhileDisconnected,
            onVerifiedObject: options.onVerifiedObject,
            loadVerifiedArchive:options.loadVerifiedArchive,
            onAudiblePositionCommitted: position => {
                // A muted candidate never gets to save the programme's audible cursor.
                if (!closed && active === slot) options.onAudiblePositionCommitted?.(position);
            } });
        slot = { profile, element, bridge };
        return slot;
    }
    active = makeSlot(options.initialProfile, options.primaryElement);
    function validate(profile: Profile, raw: unknown) {
        if (!owner() || !network())
            throw Error('Adaptive audio transport unavailable');
        const text = JSON.stringify(raw);
        if (text.length > 30 * 1024)
            throw Error('Audio head too large');
        const signed = verifyAudioRenditionHead(JSON.parse(text), options.roomId, options.sourceKey, now());
        if (signed.profile !== profile)
            throw Error('Audio profile mismatch');
        const known = active.bridge.status().identity;
        if (known && signed.recordingId !== known.recordingId)
            throw Error('Audio source changed');
        const prior = latest.get(profile);
        if (prior && signed.sequence <= prior.sequence)
            throw Error('Audio head replay');
        if (!owner() || !network())
            throw Error('Adaptive audio transport unavailable');
        return signed;
    }
    function deliver(slot: Slot, head: AudioRenditionHead) {
        if (slot === parked)
            return;
        if (slot === candidate && !headroom()) {
            pending.set(slot.profile, head);
            return;
        }
        slot.bridge.updateHead(head);
        delivered.set(slot.profile, head.sequence);
    }
    function updateHead(profile: Profile, raw: unknown) {
        if (archiveImporting) throw Error('Saved audio restore is in progress');
        const signed = validate(profile, raw);
        latest.set(profile, signed);
        if (active.profile === profile && stage !== 'fencing' && stage !== 'preparing' && stage !== 'draining' && stage !== 'committing')
            deliver(active, signed);
        if (candidate?.profile === profile && stage !== 'rolling-back')
            deliver(candidate, signed);
        changed();
    }
    function candidateReadyStatus() {
        if (!candidate || boundary === undefined) return undefined;
        const s = candidate.bridge.status(), p = s.playback;
        return !candidate.element.seeking && !s.failed && s.begun && p.positioned && p.sourceCurrentTime === boundary &&
            (p.phase === 'ready' || p.phase === 'paused') && !!p.native && p.native.buffered.length > 0 ? s : undefined;
    }
    function candidateReady() { return !!candidateReadyStatus(); }
    function boundaryEvidence() {
        const old = active.bridge.status();
        if (!((stage === 'draining' && old.playback.completion === 'local-drain' && old.receiver.ledger.cursor === boundary) ||
            (stage === 'recovering' && failedOldRecovery && !!old.failed && old.receiver.ledger.cursor === boundary))) return undefined;
        const target = candidateReadyStatus();
        return target && !leaseHeld ? {old, target} : undefined;
    }
    function readyAtBoundary() { return !!boundaryEvidence(); }
    function requestProfile(profile: Profile) {
        if (archiveImporting || !owner() || !network() || stage !== 'idle' || parked || profile === active.profile || !headroom())
            return false;
        const head = latest.get(profile), s = active.bridge.status();
        if (!head || head.expiresAtMs <= now() || head.state !== 'running' || !s.begun || s.receiver.ledger.cursor === null || s.receiver.ledger.hasReservation)
            return false;
        if (!s.identity || head.recordingId !== s.identity.recordingId)
            return false;
        if (!owner() || !network() || closed || stage !== 'idle') return false;
        stage = 'fencing';
        const token = ++generation;
        void later(async () => {
            try {
                let tail: {sequence:number}|null;
                failedOldRecovery = !!s.failed;
                if (failedOldRecovery) {
                    const quiesced = await active.bridge.quiesceReception();
                    const settled = await active.bridge.whenSettled();
                    if (!quiesced.verified || !settled.verified) throw Error('Failed source cleanup unverified');
                    tail = quiesced.tail;
                } else {
                    tail = await active.bridge.fenceReception();
                }
                if (token !== generation || !owner() || !network())
                    throw Error('Profile change superseded');
                const edge = active.bridge.status().receiver.ledger.receivedEdge;
                if (edge === null || !Number.isFinite(edge) || !headroom())
                    throw Error('Profile boundary unavailable');
                // The exact rational witness remains available on the fence; the
                // existing history API currently takes this ledger coordinate.
                if (!tail?.sequence)
                    throw Error('Profile boundary unavailable');
                const cursor = active.bridge.status().receiver.ledger.cursor;
                if (cursor === null || cursor > edge) throw Error('Saved source cursor unavailable');
                failedOldEdge = failedOldRecovery ? edge : null;
                boundary = failedOldRecovery ? cursor : edge;
                if (failedOldRecovery) active.element.muted = true;
                candidate = makeSlot(profile, options.alternateElement(), boundary);
                stage = 'preparing';
                deliver(candidate, head);
                changed();
            }
            catch (error) {
                if (token === generation && !closed) {
                    failure = String(error);
                    await rollback(token);
                }
            }
        });
        return true;
    }
    async function rollback(token: number) {
        if (token !== generation || closed)
            return;
        stage = 'rolling-back';
        const other = candidate;
        try {
            if (other) {
                const q = await other.bridge.quiesceReception();
                const settled = await other.bridge.whenSettled();
                if (!q.verified || !settled.verified || token !== generation || !owner())
                    return;
                const edge = other.bridge.status().receiver.ledger.receivedEdge;
                if (edge === null) {
                    // No verified media exists in this candidate; init/metadata
                    // may be released only after its own cleanup verifies.
                    await other.bridge.close();
                    const cleaned = await other.bridge.whenSettled();
                    if (!cleaned.verified || token !== generation || !owner()) return;
                    candidate = undefined;
                } else {
                    // Keep every verified future byte until independently heard by old.
                    parked = other;
                    candidate = undefined;
                    parkedEdge = edge;
                }
            }
            if (!rollbackRoom())
                throw Error('Rollback headroom unavailable');
            const old = active.bridge.status();
            if (old.failed) {
                // A candidate with verified future media remains parked. If no
                // media existed, allow a fresh attempt at the saved old cursor.
                stage = parked ? 'parked' : 'idle';
                boundary = undefined;
                failedOldRecovery = false;
                failedOldEdge = null;
                notify();
                return;
            }
            if (old.playback.localDrain?.endSignalled)
                await active.bridge.restartReceptionAfterDrain();
            else if (old.receiveFenced)
                active.bridge.resumeReception();
            if (token !== generation || !owner())
                return;
            stage = parked ? 'parked' : 'idle';
            boundary = undefined;
            resumePending = true;
            const fresh = latest.get(active.profile);
            if (fresh && fresh.sequence > (delivered.get(active.profile) ?? 0))
                deliver(active, fresh);
            changed();
        }
        catch (error) {
            failure = String(error);
            stage = parked ? 'parked' : 'rolling-back';
            notify();
        }
    }
    async function commit() {
        if (committing) throw Error('Adaptive audio handoff unavailable');
        const evidence = boundaryEvidence();
        if (!evidence || !candidate || !outputWanted || !grant())
            throw Error('Adaptive audio handoff unavailable');
        committing = true;
        stage = 'committing';
        const token = generation, old = active, next = candidate;
        if (!!options.diagnostics) {
            const previous = evidence.old, target = evidence.target;
            lastHandover = Object.freeze({
                sequence: ++witnessSequence, generation: token,
                kind: failedOldRecovery ? 'failed-old-recovery' : 'local-drain',
                fromProfile: old.profile, toProfile: next.profile,
                fromElementId: options.diagnostics.elements.find(item => item.element === old.element)?.id ?? null,
                toElementId: options.diagnostics.elements.find(item => item.element === next.element)?.id ?? null,
                oldIdentity: previous.identity ? Object.freeze({...previous.identity}) : null,
                targetIdentity: target.identity ? Object.freeze({...target.identity}) : null,
                cursor: previous.receiver.ledger.cursor, edge: previous.receiver.ledger.receivedEdge,
                boundary: boundary ?? null, sourceCurrentTime: previous.playback.sourceCurrentTime,
                completion: previous.playback.completion, nativeState: previous.playback.native?.state ?? null,
                grantCheckPassed: true, acknowledged: false,
            });
        }
        transitionOld = old;
        try {
            if (!failedOldRecovery) old.bridge.setMuted(true);
            if (token !== generation || !owner() || !outputWanted || !grant() || token !== generation || !owner())
                throw Error('Profile change superseded');
            active = next;
            next.bridge.setMuted(false);
            await next.bridge.play();
            if (token !== generation || !owner() || !outputWanted || !grant() || token !== generation || !owner())
                throw Error('Profile change superseded');
            if (!!options.diagnostics && lastHandover?.generation === token)
                lastHandover = Object.freeze({...lastHandover, acknowledged: true});
            candidate = undefined;
            boundary = undefined;
            if (failedOldRecovery) {
                // The failed source still owns its unheard C..E bytes.
                parked = old;
                parkedEdge = failedOldEdge;
                failedOldRecovery = false;
                failedOldEdge = null;
                stage = 'parked';
            } else {
                // Do not admit another switch until native cleanup verifies.
                cleanupOld = old;
                stage = 'cleanup-wait';
                try {
                    await old.bridge.close();
                    const cleanup = await old.bridge.whenSettled();
                    if (!cleanup.verified) throw Error('Old audio cleanup unverified');
                } catch (error) {
                    failure = String(error);
                    notify();
                    return;
                }
                if (token !== generation || closed || !owner()) return;
                cleanupOld = undefined;
                stage = 'idle';
            }
            notify();
        }
        catch (error) {
            if (lastHandover?.generation === token) lastHandover = undefined;
            // Restore the old slot before any recovery; the candidate ledger stays parked.
            if (token === generation && !closed) {
                try {
                    next.bridge.pause();
                    next.bridge.setMuted(true);
                }
                catch { /* quiesce below owns failure */ }
                active = old;
                failure = String(error);
                await rollback(token);
            }
            throw error;
        }
        finally {
            committing = false;
            if (transitionOld === old)
                transitionOld = undefined;
        }
    }
    function retireHeardParked() {
        if (!parked || parkedEdge === null || leaseHeld || stage !== 'parked')
            return;
        const cursor = active.bridge.status().receiver.ledger.cursor;
        // Strictly beyond F avoids releasing a fractional boundary on floating
        // point rounding. It may retain the slot longer, never less.
        if (cursor === null || !(cursor > parkedEdge))
            return;
        const oldParked = parked, token = generation;
        stage = 'rolling-back';
        void later(async () => {
            await oldParked.bridge.close();
            const settled = await oldParked.bridge.whenSettled();
            if (token !== generation || closed || parked !== oldParked)
                return;
            if (!settled.verified) {
                failure = 'Parked audio cleanup unverified';
                notify();
                return;
            }
            parked = undefined;
            parkedEdge = null;
            stage = 'idle';
            notify();
        });
    }
    function resumeOldIfReady() {
        if (!resumePending || resumePlaying || !outputWanted || !grant() || leaseHeld ||
            (stage !== 'idle' && stage !== 'parked'))
            return;
        const slot = active, p = slot.bridge.status().playback;
        if (!p.positioned || (p.phase !== 'ready' && p.phase !== 'paused'))
            return;
        const token = generation;
        resumePlaying = true;
        void later(async () => {
            try {
                if (token !== generation || active !== slot || !outputWanted || !grant())
                    return;
                slot.bridge.setMuted(false);
                await slot.bridge.play();
                if (token === generation && active === slot && outputWanted && grant())
                    resumePending = false;
            }
            catch (error) {
                if (token === generation)
                    failure = String(error);
            }
            finally {
                resumePlaying = false;
                notify();
            }
        });
    }
    /** Suspend the old room transport while retaining both local ledgers. */
    function suspendTransport() {
        if (rebinding || closed)
            return Promise.reject(Error('Adaptive transport suspension unavailable'));
        localNetworkSuspended = false;
        const oldOwner = transitionOld;
        const token = ++generation;
        stage = 'rebinding';
        const work = Promise.resolve().then(async () => {
            if (!owner() || token !== generation)
                throw Error('Adaptive suspension superseded');
            if (oldOwner && candidate && active === candidate) {
                candidate.bridge.pause();
                candidate.bridge.setMuted(true);
                active = oldOwner;
            }
            await Promise.allSettled([...tasks]);
            if (!owner() || token !== generation)
                throw Error('Adaptive suspension superseded');
            if (candidate) {
                const future = candidate;
                const result = await future.bridge.quiesceReception();
                const settled = await future.bridge.whenSettled();
                if (!result.verified || !settled.verified || token !== generation || !owner())
                    throw Error('Candidate quiescence unverified');
                parked = future;
                parkedEdge = future.bridge.status().receiver.ledger.receivedEdge;
                candidate = undefined;
            }
            if (!rollbackRoom())
                throw Error('Rollback headroom unavailable');
            await active.bridge.suspendTransport();
            if (!owner() || token !== generation)
                throw Error('Adaptive suspension superseded');
            boundary = undefined;
            stage = 'suspended';
            notify();
        }).catch(error => {
            if (token === generation && !closed) {
                failure = String(error);
                notify();
            }
            throw error;
        });
        rebinding = work;
        void work.then(() => { if (rebinding === work)
            rebinding = undefined; }, () => { if (rebinding === work)
            rebinding = undefined; });
        return work;
    }
    /** Replace the room transport without discarding either retained ledger. */
    function rebindTransport(next: Transport) {
        if (rebinding || closed || typeof next.current !== 'function')
            return Promise.reject(Error('Adaptive transport rebind unavailable'));
        localNetworkSuspended = false;
        const oldOwner = transitionOld;
        const token = ++generation;
        stage = 'rebinding';
        const work = Promise.resolve().then(async () => {
            if (!owner() || !next.current() || token !== generation || !owner())
                throw Error('Adaptive transport rebind unavailable');
            // If a candidate play is in flight, silence it while its grant still
            // belongs to that slot, then restore the old bridge as owner.
            if (oldOwner && candidate && active === candidate) {
                candidate.bridge.pause();
                candidate.bridge.setMuted(true);
                active = oldOwner;
            }
            await Promise.allSettled([...tasks]);
            if (token !== generation || !owner() || !next.current() || token !== generation || !owner())
                throw Error('Adaptive rebind superseded');
            if (candidate) {
                const future = candidate;
                const result = await future.bridge.quiesceReception();
                const settled = await future.bridge.whenSettled();
                if (!result.verified || !settled.verified || token !== generation || !owner())
                    throw Error('Candidate quiescence unverified');
                parked = future;
                parkedEdge = future.bridge.status().receiver.ledger.receivedEdge;
                candidate = undefined;
            }
            if (!rollbackRoom())
                throw Error('Rollback headroom unavailable');
            await active.bridge.suspendTransport();
            if (token !== generation || !owner() || !next.current() || token !== generation || !owner())
                throw Error('Adaptive rebind superseded');
            const old = active.bridge.status();
            const profile = active.profile;
            const bound = { roomId: options.roomId, sourceKey: options.sourceKey, current: next.current,
                fetch: (d: Parameters<BridgeOptions['fetch']>[0], signal: AbortSignal, proof?: (current:()=>boolean)=>void) => next.fetch(profile, d, signal, proof),
                history: { requester: next.requester, request: next.request, fetch: next.fetchHistory } };
            if (old.playback.localDrain?.endSignalled)
                await active.bridge.restartReceptionAfterDrain(bound);
            else
                active.bridge.rebindTransport(bound);
            if (token !== generation || !owner() || !next.current() || token !== generation || !owner())
                throw Error('Adaptive rebind superseded');
            transport = next;
            boundary = undefined;
            resumePending = true;
            stage = parked ? 'parked' : 'idle';
            const fresh = latest.get(profile);
            if (fresh && fresh.sequence > (delivered.get(profile) ?? 0) && fresh.expiresAtMs > now())
                deliver(active, fresh);
            changed();
        }).catch(error => { if (token === generation && !closed) {
            failure = String(error);
            notify();
        } throw error; });
        rebinding = work;
        void work.then(() => { if (rebinding === work)
            rebinding = undefined; }, () => { if (rebinding === work)
            rebinding = undefined; });
        return work;
    }
    function tick() {
        if (closed)
            return;
        if (!owner()) {
            void close();
            return;
        }
        if (archiveImporting) return;
        if (stage === 'suspended' && localNetworkSuspended) { active.bridge.tick(); return; }
        if (stage === 'rebinding' || stage === 'suspended')
            return;
        try {
            active.bridge.tick();
            candidate?.bridge.tick();
            // A target prepared at the old received edge cannot safely take
            // ownership if the old player failed before its cursor got there.
            // Preserve both ledgers and expose the existing recovery choice.
            if (candidate && !failedOldRecovery && active.bridge.status().failed &&
                (stage === 'preparing' || stage === 'draining')) {
                const token = generation;
                stage = 'rolling-back';
                void later(() => rollback(token));
                return;
            }
            if (candidate && headroom()) {
                const head = pending.get(candidate.profile);
                if (head) {
                    pending.delete(candidate.profile);
                    deliver(candidate, head);
                }
            }
            if (stage === 'preparing' && candidateReady() && candidate && boundary !== undefined) {
                candidate.bridge.pause();
                if (candidate.bridge.pauseCommitted()) {
                    if (failedOldRecovery) stage = 'recovering';
                    else { active.bridge.beginLocalDrain(); stage = 'draining'; }
                    notify();
                }
            }
            if (candidate?.bridge.status().failed && !committing && stage !== 'rolling-back' && stage !== 'parked') {
                const token = generation;
                stage = 'rolling-back';
                void later(() => rollback(token));
            }
            else if (readyAtBoundary() && outputWanted && grant() && !committing) {
                void track(commit()).catch(() => { });
            }
            retireHeardParked();
            resumeOldIfReady();
        }
        catch (error) {
            failure = String(error);
            const token = generation;
            if (stage !== 'idle' && stage !== 'rolling-back') {
                stage = 'rolling-back';
                void later(() => rollback(token));
            }
        }
    }
    function setMuted(value: boolean) {
        if (value) {
            // Commit the audible interval while the slot still holds its grant.
            try { active.bridge.setMuted(true); }
            finally { outputWanted = false; }
            return;
        }
        outputWanted = true;
        if (stage !== 'rebinding' && (stage !== 'suspended' || localNetworkSuspended) && !readyAtBoundary())
            active.bridge.setMuted(false);
    }
    function pause() {
        try { active.bridge.pause(); }
        finally { outputWanted = false; }
    }
    function play() { if (stage === 'rebinding' || stage === 'suspended' && !localNetworkSuspended)
        return Promise.reject(Error('Adaptive transport is rebinding')); if (readyAtBoundary())
        return track(commit()); return active.bridge.play(); }
    function pauseCommitted() { return active.bridge.pauseCommitted(); }
    function reservationTarget() { return stage === 'draining' && candidateReady() && candidate ? candidate : stage === 'idle' || stage === 'parked' ? active : undefined; }
    function previewReservation(envelope: PreservedEnvelope) {
        const slot = reservationTarget();
        if (!slot || leaseHeld) return {ok: false as const};
        // Programme previews while live sound is still playing. The committed
        // pause is required only by reserve(), immediately before ownership
        // changes; this preflight must not pause or consume anything.
        const admission = slot.bridge.previewReservation(envelope);
        if (!admission.ok) return admission;
        const budget = pool.status();
        const byteMargin = slot === candidate ? 14 * 1024 * 1024 : 0;
        const entryMargin = slot === candidate ? 512 : 0;
        if (!Number.isSafeInteger(admission.reservedBytes) || admission.reservedBytes < 0 ||
            !Number.isSafeInteger(envelope.maxFragments) || envelope.maxFragments <= 0 ||
            admission.reservedBytes > budget.maxBytes - budget.bytes - byteMargin ||
            envelope.maxFragments > budget.maxEntries - budget.entries - entryMargin)
            return {ok: false as const};
        return admission;
    }
    function reserve(envelope: PreservedEnvelope) {
        const slot = reservationTarget();
        if (!slot || !active.bridge.pauseCommitted() || leaseHeld || !previewReservation(envelope).ok)
            return { ok: false as const };
        if (slot !== reservationTarget() || !active.bridge.pauseCommitted())
            return { ok: false as const };
        const result = slot.bridge.reserve(envelope);
        if (!result.ok)
            return result;
        if (slot !== reservationTarget() || !active.bridge.pauseCommitted() ||
            slot === candidate && !headroom()) {
            result.lease.release();
            return { ok: false as const };
        }
        leaseHeld = true;
        let released = false;
        return { ok: true as const, lease: { release() { if (released)
                    return false; const ok = result.lease.release(); if (ok) {
                    released = true;
                    leaseHeld = false;
                    changed();
                } return ok; } } };
    }
    /** Verified encoded source frontier; this is not native playable reserve. */
    function programmeReceivedEdge(): number | null {
        const first = active.bridge.status();
        const recording = first.identity?.recordingId;
        let edge = first.receiver.ledger.receivedEdge;
        if (!recording || edge === null || !Number.isFinite(edge)) return null;
        for (const slot of [candidate, parked, transitionOld]) {
            if (!slot || slot === active) continue;
            const status = slot.bridge.status();
            const start = status.receiver.ledger.cursor;
            const end = status.receiver.ledger.receivedEdge;
            if (status.identity?.recordingId !== recording || !status.begun || start === null ||
                end === null || !Number.isFinite(start) || !Number.isFinite(end) || start > edge || end < start)
                continue;
            edge = Math.max(edge, end);
        }
        return edge;
    }
    function programmeAvailability() { const s = active.bridge.status(), ready = readyAtBoundary(); return { sourceId: s.identity?.recordingId ?? null, available: ready || !!s.playback.native?.buffered.length, connected: network(), decodable: ready || !s.failed, startReady: !active.element.seeking && !s.restoreReservePending && (ready || s.playback.phase === 'ready' || s.playback.phase === 'playing' || s.playback.phase === 'paused') }; }
    function close() {
        if (closing)
            return closing;
        closed = true;
        localNetworkSuspended = false;
        generation++;
        stage = 'closed';
        closing = Promise.allSettled([active.bridge.close(), candidate?.bridge.close(), parked?.bridge.close(), transitionOld?.bridge.close(), cleanupOld?.bridge.close()])
            .then(() => { notify(); });
        return closing;
    }
    async function whenSettled() {
        if (closing)
            await closing;
        while (rebinding || tasks.size)
            await Promise.allSettled([...(rebinding ? [rebinding] : []), ...tasks]);
        const slots = [active, candidate, parked, transitionOld, cleanupOld].filter((slot): slot is Slot => !!slot);
        const results = await Promise.all([...new Set(slots)].map(slot => slot.bridge.whenSettled()));
        return { verified: results.every(result => result.verified), slots: results };
    }
    function status() {
        return { ...active.bridge.status(), adaptive: { stage, profile: active.profile, boundary, failure } };
    }
    async function suspendNetwork() {
        if (!options.allowLocalReplayWhileDisconnected || !['idle', 'parked'].includes(stage) || candidate || rebinding || tasks.size || committing)
            return suspendTransport();
        if (!owner()) throw Error('Adaptive local owner unavailable');
        const token = ++generation;
        stage = 'suspended'; localNetworkSuspended = true;
        await active.bridge.suspendNetwork();
        if (!owner() || generation !== token) throw Error('Adaptive network suspension superseded');
        notify();
    }
    function importArchiveWindow(input: Parameters<BaseBridge['importArchiveWindow']>[0]) {
        if (!owner() || archiveImporting || stage !== 'idle' || candidate || parked || leaseHeld)
            return Promise.reject(Error('Saved adaptive audio restore unavailable'));
        const selected = active, token = generation;
        archiveImporting = true;
        const work = (async () => {
            try {
                const result = await selected.bridge.importArchiveWindow(input);
                if (!owner() || active !== selected || generation !== token) throw Error('Saved adaptive audio restore superseded');
                return result;
            } finally { archiveImporting = false; changed(); }
        })();
        return track(work);
    }
    return { updateHead, importArchiveWindow, requestProfile, suspendTransport, suspendNetwork, rebindTransport, tick, setMuted, pause, play, pauseCommitted, previewReservation, reserve, status, programmeAvailability, programmeReceivedEdge, element: () => active.element,
        qualityStatus: () => ({ stage, profile: active.profile, candidate: candidate?.profile ?? null, parked: parked?.profile ?? null, parkedEdge, boundary, failure, budget: pool.status(),
            lastHandover: !!options.diagnostics && !closed && lastHandover?.generation === generation ? lastHandover : null }), close, whenSettled };
}
