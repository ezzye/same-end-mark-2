/** Coordinates sound ownership and independently muted pictures. Retrieval, decoding and source lifetime belong to the caller. */
export type ProgrammeKind = 'live' | 'video' | 'audio';
export type ClipKind = Exclude<ProgrammeKind, 'live'>;
type SoundKind = ProgrammeKind;
/** Caller must verify an actual supported soundtrack from the selected media. */
export type VideoSound = { sound: 'recorded' | 'live'; hasVerifiedAudio: boolean };
export type ProgrammePort = {
    /** Muting is synchronous and must apply to pending native play() calls too. */
    mute: (muted: boolean) => void;
    pause: () => void;
    play: () => Promise<void> | void;
    /** Synchronously seek into the newest playable received live audio. */
    seekLatest?: () => void;
};
export type LiveAvailability = {
    sourceId: string | null;
    available: boolean;
    connected: boolean;
    decodable: boolean;
    /** Gates new live starts, not a stream already playing or starting. */
    startReady?: boolean;
    /** The latest contiguous range can support an explicit seek-and-return. */
    returnReady?: boolean;
    positionExpired?: boolean;
};
type Selection = {
    kind: ClipKind;
    id: string;
    token: number;
    origin: 'auto' | 'manual';
    ready: boolean;
    sound?: 'recorded' | 'live';
    returnAllowed: boolean;
    envelope?: PreservedEnvelope;
    finished?: boolean;
    finishReason?: 'ended' | 'error' | 'skipped';
};
type Intent = 'live' | 'manual' | 'paused';
/** Same finite envelope passed to the retained receiver's previewReservation/reserve. */
export type PreservedEnvelope = {clipSeconds: number; maxBytesPerSecond: number; recoverySeconds: number; maxFragments: number};
export type PreservedLive = {
    /** False only when no retained source exists or it has audibly ended. */
    requiresReservation?: () => boolean;
    /** Verify the just-paused bridge has a confirmed cursor for the same receiver. */
    pauseCommitted: () => boolean;
    previewReservation: (envelope: PreservedEnvelope) => {ok: boolean};
    /** The handle must capture the exact receiver and lease, including across source changes. */
    reserve: (envelope: PreservedEnvelope) => {ok: true; lease: {release: () => boolean}} | {ok: false};
};
export function createProgrammePlayback(ctx: {
    ports: Record<ProgrammeKind, ProgrammePort>;
    changed?: () => void;
    automaticAudioBlocked?: (id: string, token: number) => void;
    preservedLive?: PreservedLive;
    /** Optional clock for bounded reservation retries. */
    now?: () => number;
}) {
    let visual: { playing: boolean; pending: boolean; blocked: boolean } = { playing: false, pending: false, blocked: false };
    let visualGeneration = 0, visualUserPaused = false, visualRequests = 0, unsafeVisual = false;
    let live: LiveAvailability = { sourceId: null, available: false, connected: false, decodable: false, positionExpired: false };
    let intent: Intent = 'paused', previousIntent: Exclude<Intent, 'paused'> = 'live';
    let selection: Selection | undefined;
    let owner: SoundKind | null = null, pending: SoundKind | null = null;
    let blocked: SoundKind | null = null, generation = 0;
    let sourceChangeBlocked = false, transferInFlight = false, reservationDeferred = false;
    // A denied reserve following a successful preview must not be retried on
    // every unrelated state notification. Require a new readiness transition.
    let deferredPreviewReady = false, previewProbeInFlight = false;
    let retryAfter = 0;
    const now = () => { try { const n = ctx.now?.() ?? Date.now(); return Number.isFinite(n) ? n : Date.now(); } catch { return Date.now(); } };
    let liveGrant = false, lease: {release: () => boolean} | undefined;
    const orphanLeases = new Set<{release: () => boolean}>();
    let jumpOnLive = false, nextToken = 0, soundError: 'could-not-silence' | null = null;
    const playingRequests: Record<ProgrammeKind, number> = { live: 0, video: 0, audio: 0 };
    const notify = () => { try {
        ctx.changed?.();
    }
    catch { /* Observers must not interrupt sound cleanup. */ } };
    const quiet = (kind: ProgrammeKind) => { let muted = false, paused = false; try {
        ctx.ports[kind].mute(true);
        muted = true;
    }
    catch { } try {
        ctx.ports[kind].pause();
        paused = true;
    }
    catch { } return muted || paused; };
    const liveUsable = () => !!live.sourceId && live.available && live.decodable && !live.positionExpired;
    const needsReservation = () => { try { return !!ctx.preservedLive && ctx.preservedLive.requiresReservation?.() !== false; } catch { return true; } };
    const recordedVideo = () => selection?.kind === 'video' && selection.sound === 'recorded' && selection.ready && !selection.finished;
    const liveReady = (jump = jumpOnLive) => !sourceChangeBlocked && liveUsable() && (ctx.preservedLive ? live.startReady !== false : jump && live.returnReady !== undefined ? live.returnReady : live.startReady !== false);
    const snapshot = () => ({ intent, previousIntent, owner, pending, blocked, soundError, ...(ctx.preservedLive ? {sourceChangeBlocked} : {}), visual: { ...visual }, live: { ...live }, selection: selection ? { ...selection } : undefined });
    function releaseLease() {
        for (const orphan of orphanLeases) {
            try { if (!orphan.release()) return false; } catch { return false; }
            orphanLeases.delete(orphan);
        }
        if (lease === undefined) return true;
        const held = lease;
        try { if (!held.release()) return false; } catch { return false; }
        if (lease === held) lease = undefined;
        return lease === undefined;
    }
    function silence() {
        if (ctx.preservedLive) return silencePreserved();
        // Muted picture is independent of sound. Include video only while it
        // is, or is about to become, an actual sound owner.
        const kinds: ProgrammeKind[] = recordedVideo() || owner === 'video' || pending === 'video' || playingRequests.video > 0 ? ['live', 'audio', 'video'] : ['live', 'audio'];
        generation++;
        pending = owner = null;
        // Mute every output before pausing any; native pause events may be synchronous.
        const safe = new Set<ProgrammeKind>();
        for (const kind of kinds) {
            try {
                ctx.ports[kind].mute(true);
                safe.add(kind);
            }
            catch { }
        }
        // pause() cannot cancel a pending native play() promise. That target must
        // remain muted until every outstanding start has actually settled.
        for (const kind of kinds) {
            try {
                ctx.ports[kind].pause();
                if (!playingRequests[kind])
                    safe.add(kind);
            }
            catch { }
        }
        soundError = !unsafeVisual && safe.size === kinds.length ? null : 'could-not-silence';
        return !soundError;
    }
    function silencePreserved() {
        const stamp = ++generation;
        // Stop any clip before revoking a lease or permitting retained live sound.
        let safe = true;
        for (const kind of ['video', 'audio'] as const) {
            try { ctx.ports[kind].mute(true); } catch { safe = false; }
            if (stamp !== generation) return false;
            try { ctx.ports[kind].pause(); } catch { if (playingRequests[kind]) safe = false; }
            if (stamp !== generation) return false;
        }
        // Retained pause must sample the final heard position while its grant and
        // native unmuted state still hold. A failure cannot authorize a transfer.
        try { ctx.ports.live.pause(); } catch { safe = false; }
        if (stamp !== generation) return false;
        if (liveGrant) { try { if (!ctx.preservedLive!.pauseCommitted()) safe = false; } catch { safe = false; } }
        if (stamp !== generation) return false;
        liveGrant = false;
        try { ctx.ports.live.mute(true); } catch { safe = false; }
        if (stamp !== generation) return false;
        pending = owner = null;
        if (safe && !releaseLease()) safe = false;
        if (stamp !== generation) return false;
        soundError = safe && !unsafeVisual ? null : 'could-not-silence';
        return !soundError;
    }
    function start(kind: SoundKind, jump = false, preserveBlocked?: SoundKind) {
        if (needsReservation() && (kind === 'video' && recordedVideo() || kind === 'audio')) {
            // A protected return must be reserved before recorded sound starts.
            if (liveGrant && owner === 'live') startPreservedClip();
            else { if (kind === 'video') showMutedFallback(selection?.token); maybeLive(); }
            return;
        }
        if (unsafeVisual || orphanLeases.size > 0 || (ctx.preservedLive && (transferInFlight || !!soundError || playingRequests[kind] > 0)) || intent === 'paused' || (kind === 'live' && !liveReady(jump))) {
            if (kind === 'video' && !!soundError) { blocked = kind; showMutedFallback(selection?.token); }
            return;
        }
        if (pending === kind || owner === kind)
            return;
        const selectedToken = kind === 'live' ? undefined : selection?.token;
        const expectedGeneration = generation + 1;
        if (!silence()) {
            if (generation !== expectedGeneration) return;
            blocked = kind;
            if (kind === 'video') visual = {playing:false,pending:false,blocked:true};
            notify();
            if (kind === 'video' && selection?.token === selectedToken) showMutedFallback(selectedToken);
            return;
        }
        if (kind !== 'live' && (!selection || selection.token !== selectedToken || selection.kind !== kind || !selection.ready || selection.finished)) return;
        const stamp = generation;
        pending = kind;
        if (kind === 'video') visual = { playing: false, pending: true, blocked: false };
        blocked = preserveBlocked ?? null;
        notify();
        if (stamp !== generation || pending !== kind)
            return;
        let result: Promise<void> | void;
        playingRequests[kind]++;
        try {
            if (kind === 'live' && ctx.preservedLive) {
                // Provisional permission is deliberately independent of owner.
                liveGrant = true;
                ctx.ports.live.mute(false);
                if (stamp !== generation || pending !== kind || !liveGrant) { playingRequests[kind]--; return; }
            } else if (kind === 'live' && jump) ctx.ports.live.seekLatest?.();
            result = ctx.ports[kind].play();
        }
        catch (error) {
            result = Promise.reject(error);
        }
        Promise.resolve(result).then(() => {
            playingRequests[kind]--;
            if (stamp !== generation || pending !== kind || intent === 'paused') {
                // A newer attempt on the same element owns its mute/pause state.
                if (pending !== kind && owner !== kind && !(kind === 'video' && (visual.pending || visual.playing)) && !quiet(kind)) {
                    soundError = 'could-not-silence';
                    notify();
                }
                if (kind === 'video') clearUnsafeVisual();
                retryCurrentClip();
                return;
            }
            pending = null;
            owner = kind;
            try {
                if (!(kind === 'live' && ctx.preservedLive)) ctx.ports[kind].mute(false);
            }
            catch {
                if (!quiet(kind))
                    soundError = 'could-not-silence';
                owner = null;
                blocked = kind;
            }
            if (kind === 'live' && owner) {
                live.positionExpired = false;
                jumpOnLive = false;
            }
            if (kind === 'video') visual = owner === 'video' ? {playing:true,pending:false,blocked:false} : {playing:false,pending:false,blocked:true};
            notify();
            if (kind === 'video' && owner !== 'video' && stamp === generation && selection?.token === selectedToken) showMutedFallback(selectedToken);
            if (kind === 'live' && ctx.preservedLive && stamp === generation && owner === 'live' &&
                (recordedVideo() && !visualUserPaused && blocked !== 'video' || selection?.kind === 'audio' && selection.ready && !selection.finished && blocked !== 'audio')) startPreservedClip();
        }, () => {
            playingRequests[kind]--;
            if (stamp !== generation || pending !== kind) {
                if (kind === 'video') clearUnsafeVisual();
                retryCurrentClip();
                return;
            }
            pending = null;
            if (kind === 'live' && ctx.preservedLive) {
                if (!silencePreserved()) soundError = 'could-not-silence';
            } else if (!quiet(kind)) soundError = 'could-not-silence';
            blocked = kind;
            if (kind === 'video') visual = {playing:false,pending:false,blocked:true};
            // A blocked automatic clip must not strand a live listener in silence.
            // The clip remains selected and blocked until an explicit retry.
            if (!soundError && kind !== 'live' && selection?.kind === kind && selection.origin === 'auto' && selection.returnAllowed && intent === 'live' && liveReady(true)) {
                start('live', true, kind);
                if (kind === 'video' && selection?.token === selectedToken) showMutedFallback(selectedToken);
                return;
            }
            if (kind === 'video' && selection?.token === selectedToken) showMutedFallback(selectedToken);
            const rejected = selection?.kind === 'audio' && selection.origin === 'auto' ? {id:selection.id,token:selection.token,generation} : undefined;
            notify();
            if (rejected && generation === rejected.generation && !soundError && kind === 'audio' && selection?.kind === 'audio' && selection.id === rejected.id && selection.token === rejected.token && selection.origin === 'auto' && selection.returnAllowed && blocked === 'audio' && !pending && !owner && intent === 'live' && !liveReady(true) && !playingRequests.audio) {
                try { ctx.automaticAudioBlocked?.(rejected.id, rejected.token); } catch { /* Observer failure keeps selection blocked. */ }
            }
        });
    }
    function retryCurrentClip() {
        const item = selection;
        if (!ctx.preservedLive || !item || !item.ready || item.finished || intent === 'paused' || blocked || soundError ||
            pending || playingRequests[item.kind] || item.kind === 'video' && (item.sound !== 'recorded' || visualUserPaused)) return;
        if (owner === 'live' && liveGrant) startPreservedClip();
        else if (!owner) start(item.kind);
    }
    function startPreservedClip() {
        const selected = selection;
        if (!selected || (selected.kind === 'video' && selected.sound !== 'recorded') || !selected.ready || selected.finished ||
            intent === 'paused' || selected.kind === 'video' && visualUserPaused || sourceChangeBlocked || transferInFlight || unsafeVisual || !!soundError || orphanLeases.size > 0 || pending === selected.kind || owner === selected.kind ||
            playingRequests[selected.kind] || !liveGrant || owner !== 'live') return;
        const kind = selected.kind;
        const envelope = selected.envelope;
        if (!envelope || !Number.isFinite(envelope.clipSeconds) || envelope.clipSeconds <= 0 ||
            !Number.isFinite(envelope.recoverySeconds) || envelope.recoverySeconds < 0 ||
            !Number.isSafeInteger(envelope.maxBytesPerSecond) || envelope.maxBytesPerSecond <= 0 ||
            !Number.isSafeInteger(envelope.maxFragments) || envelope.maxFragments <= 0) {
            blocked = kind; notify(); if (kind === 'video') showMutedFallback(selected.token); return;
        }
        if (kind === 'video' && (visual.playing || visual.pending)) {
            stopVisual();
            if (selection?.token !== selected.token || snapshot().intent === 'paused' || unsafeVisual) return;
        }
        const stamp = ++generation, token = selected.token;
        const current = () => stamp === generation && selection?.token === token && intent !== 'paused';
        pending = kind; blocked = null;
        if (kind === 'video') visual = {playing:false,pending:true,blocked:false};
        try { ctx.ports[kind].mute(true); } catch { pending = null; blocked = kind; if (kind === 'video') visual = {playing:false,pending:false,blocked:true}; notify(); return; }
        if (!current()) return;
        notify();
        if (!current()) return;
        playingRequests[kind]++;
        let result: Promise<void> | void;
        try { result = ctx.ports[kind].play(); } catch (error) { result = Promise.reject(error); }
        Promise.resolve(result).then(() => {
            playingRequests[kind]--;
            if (!current()) { retryCurrentClip(); return; }
            let allowed = false;
            try { allowed = ctx.preservedLive!.previewReservation(envelope).ok === true; } catch { }
            if (!current()) return;
            if (!allowed) {
                if (!quiet(kind)) { pending = null; blocked = kind; soundError = 'could-not-silence'; notify(); return; }
                if (!current()) return;
                pending = null;
                blocked = kind; reservationDeferred = true; deferredPreviewReady = false; retryAfter = 0;
                if (kind === 'video') visual = {playing:false,pending:false,blocked:false};
                notify(); if (kind === 'video') showMutedFallback(token); return;
            }
            // Keep the grant until pause has committed the final heard cursor.
            try { ctx.ports.live.pause(); } catch { allowed = false; }
            if (!current()) return;
            if (allowed) { try { allowed = ctx.preservedLive!.pauseCommitted() === true; } catch { allowed = false; } }
            if (!current()) return;
            if (!allowed) {
                quiet(kind); if (!current()) return;
                liveGrant = false;
                try { ctx.ports.live.mute(true); } catch { }
                if (!current()) return;
                pending = owner = null; blocked = kind;
                if (kind === 'video') visual = {playing:false,pending:false,blocked:true}; soundError = 'could-not-silence'; notify(); if(kind==='video')showMutedFallback(token); return;
            }
            liveGrant = false;
            try { ctx.ports.live.mute(true); } catch { allowed = false; }
            if (!current()) return;
            owner = null;
            if (allowed) {
                // Synchronous hooks may reenter backToLive/reset before they return
                // a lease. No new grant is safe until that exact handle is settled.
                transferInFlight = true;
                try {
                    const admitted = ctx.preservedLive!.reserve(envelope);
                    if (admitted.ok) {
                        if (!current()) {
                            let released = false;
                            try { released = admitted.lease.release(); } catch { }
                            if (!released) { orphanLeases.add(admitted.lease); soundError = 'could-not-silence'; notify(); }
                        } else lease = admitted.lease;
                    } else allowed = false;
                } catch { allowed = false; }
                finally { transferInFlight = false; }
            }
            if (!current()) {
                // Reconcile only after the obsolete handle is actually released.
                if (!soundError && !orphanLeases.size && intent === 'live' && !owner && !pending && liveReady(false)) {
                    if (!selection || recordedVideo()) start('live', false);
                    else maybeLive();
                }
                return;
            }
            if (!allowed) {
                if (!quiet(kind)) { soundError = 'could-not-silence'; }
                if (!current()) return;
                pending = null; blocked = kind; reservationDeferred = true; deferredPreviewReady = true; retryAfter = now() + 5000;
                if (kind === 'video') visual = {playing:false,pending:false,blocked:false};
                if (!soundError && intent === 'live' && liveReady(false)) start('live', false, kind); else notify();
                if (kind === 'video') showMutedFallback(token);
                return;
            }
            pending = null; owner = kind;
            try { ctx.ports[kind].mute(false); } catch { allowed = false; }
            if (!current()) return;
            if (!allowed) {
                if (!silencePreserved()) soundError = 'could-not-silence';
                blocked = kind; if (kind === 'video') visual = {playing:false,pending:false,blocked:true};
                if (!soundError && intent === 'live' && liveReady(false)) start('live', false, kind); else notify();
                if (kind === 'video') showMutedFallback(token);
                return;
            }
            if (kind === 'video') visual = {playing:true,pending:false,blocked:false}; notify();
        }, () => {
            playingRequests[kind]--;
            if (!current()) { retryCurrentClip(); return; }
            quiet(kind); if (!current()) return;
            pending = null; blocked = kind; if (kind === 'video') visual = {playing:false,pending:false,blocked:true}; notify();
            if (kind === 'video') showMutedFallback(token);
        });
    }
    function showMutedFallback(token:number|undefined) {
        if (!ctx.preservedLive || token === undefined || selection?.token !== token || selection.kind !== 'video' || !selection.ready || selection.finished || intent === 'paused' || visualUserPaused || playingRequests.video || visualRequests) return;
        startVisual(); // startVisual requires a successful synchronous mute before play.
    }
    // Picture never owns sound. Its async start has its own generation so a
    // late result cannot alter the live owner or a newer picture attempt.
    function stopVisual() {
        visualGeneration++;
        visual = { playing: false, pending: false, blocked: false };
        let muted = false, paused = false;
        try { ctx.ports.video.mute(true); muted = true; } catch { }
        try { ctx.ports.video.pause(); paused = true; } catch { }
        unsafeVisual = !muted && (!paused || visualRequests > 0 || playingRequests.video > 0);
        if (unsafeVisual) { silence(); soundError = 'could-not-silence'; }
    }
    /** Cancel only the muted prepared video while live still owns sound. */
    function cancelPreparedVideo(): 'none' | 'cancelled' | 'interrupted' {
        if (!ctx.preservedLive || selection?.kind !== 'video' || pending !== 'video' || owner !== 'live' || lease !== undefined) return 'none';
        const token = selection.token, stamp = ++generation;
        pending = null;
        stopVisual();
        return generation === stamp && selection?.token === token ? 'cancelled' : 'interrupted';
    }
    function clearUnsafeVisual() {
        if (unsafeVisual && visualRequests === 0 && playingRequests.video === 0) {
            let safe = false;
            try { ctx.ports.video.mute(true); safe = true; } catch { }
            try { ctx.ports.video.pause(); safe = true; } catch { }
            if (safe) { unsafeVisual = false; soundError = null; }
            notify();
        }
    }
    function visualSettled() {
        visualRequests--;
        clearUnsafeVisual();
    }
    function startVisual() {
        if (unsafeVisual || intent === 'paused' || visualUserPaused || !selection || selection.kind !== 'video' || !selection.ready || selection.finished || visual.pending || visual.playing) return;
        const stamp = ++visualGeneration, token = selection.token;
        visual = { playing: false, pending: true, blocked: false };
        try { ctx.ports.video.mute(true); } catch { visual.pending = false; visual.blocked = true; notify(); return; }
        notify();
        if (stamp !== visualGeneration || selection?.token !== token) return;
        let result: Promise<void> | void;
        visualRequests++;
        try { result = ctx.ports.video.play(); } catch (e) { result = Promise.reject(e); }
        Promise.resolve(result).then(() => {
            visualSettled();
            if (stamp !== visualGeneration || selection?.token !== token || intent === 'paused') {
                if (!visual.pending && !visual.playing && pending !== 'video' && owner !== 'video') quiet('video');
                return;
            }
            try { ctx.ports.video.mute(true); } catch { quiet('video'); visual = { playing: false, pending: false, blocked: true }; notify(); return; }
            visual = { playing: true, pending: false, blocked: false }; notify();
        }, () => {
            visualSettled();
            if (stamp !== visualGeneration || selection?.token !== token) return;
            quiet('video'); visual = { playing: false, pending: false, blocked: true }; notify();
        });
    }
    function maybeLive() {
        if (intent !== 'live' || !liveReady()) return;
        if (ctx.preservedLive) {
            // A ready clip is only a request: restore the saved source first
            // after temporary unavailability, then prepare it on live ack.
            // Keep an autoplay rejection visible and do not retry that clip.
            if (!owner && !pending && blocked !== 'live')
                start('live', false, blocked ?? undefined);
            return;
        }
        if ((!selection || selection.kind === 'video' && !recordedVideo() || (selection.origin === 'auto' && !selection.ready)) && !blocked)
            start('live', jumpOnLive);
        else if (selection?.kind === 'audio' && selection.origin === 'auto' && selection.ready && blocked === selection.kind)
            start('live', jumpOnLive, blocked);
    }
    function finish(token: number, automaticReturn: boolean, reason: 'ended' | 'error' | 'skipped') {
        if (!selection || selection.token !== token || selection.finished)
            return;
        const kind = selection.kind;
        if (kind === 'video' && selection.sound !== 'recorded') {
            stopVisual();
            if (selection.origin === 'auto' && automaticReturn) selection = undefined;
            else { selection.finished = true; selection.finishReason = reason; selection.returnAllowed = false; }
            notify(); return;
        }
        const mayReturn = automaticReturn && intent === 'live' && (selection.origin === 'auto' && selection.returnAllowed || !!ctx.preservedLive && (kind === 'video' || kind === 'audio'));
        const cancelled = kind === 'video' ? cancelPreparedVideo() : 'none';
        if (cancelled === 'interrupted') return;
        if (cancelled === 'none' && (owner === kind || pending === kind))
            silence();
        if (kind === 'video') { visualGeneration++; visual = {playing:false,pending:false,blocked:false}; }
        blocked = null;
        if (mayReturn) {
            selection = undefined;
            jumpOnLive = !ctx.preservedLive;
            maybeLive();
        }
        else {
            selection.finished = true;
            selection.finishReason = reason;
            selection.returnAllowed = false;
            if (intent !== 'paused')
                intent = previousIntent = 'manual';
        }
        notify();
    }
    return {
        get state() { return snapshot(); },
        /** Permission only; the native bridge must also verify its own audibility and element ownership. */
        get canConsumeLive() { return !!ctx.preservedLive && liveGrant; },
        setLive(next: LiveAvailability) {
            const changedSource = live.sourceId !== next.sourceId;
            const replacement = !!ctx.preservedLive && !!live.sourceId && changedSource;
            if (replacement) {
                sourceChangeBlocked = true;
                // Retire the old owner before installing the replacement identity.
                const expected = generation + 1;
                silence();
                if (generation !== expected) return;
            }
            live = { ...next, positionExpired: !!next.positionExpired || !!live.positionExpired || (changedSource && intent === 'paused' && !!live.sourceId) };
            if (changedSource)
                jumpOnLive = true;
            if (!replacement && changedSource && ctx.preservedLive && (lease !== undefined || pending === 'video')) silence();
            if (!replacement && changedSource && (owner === 'live' || pending === 'live')) {
                silence();
                jumpOnLive = true;
            }
            if (!liveUsable() && (owner === 'live' || pending === 'live'))
                silence();
            // A disconnected peer does not invalidate audio already received and decodable.
            maybeLive();
            if (owner === 'live' && liveGrant && reservationDeferred && !previewProbeInFlight && selection?.ready && !selection.finished && blocked === selection.kind && !(selection.kind === 'video' && visualUserPaused)) {
                const selected = selection, stamp = generation;
                let ready = false;
                previewProbeInFlight = true;
                try { ready = !!selected.envelope && ctx.preservedLive!.previewReservation(selected.envelope).ok === true; } catch { }
                finally { previewProbeInFlight = false; }
                // Preview hooks can synchronously reenter and change selection or intent.
                if (stamp === generation && selection === selected && intent !== 'paused' && owner === 'live' && liveGrant && reservationDeferred && blocked === selected.kind && !(selected.kind === 'video' && visualUserPaused)) {
                    const improved = ready && (!deferredPreviewReady || now() >= retryAfter);
                    deferredPreviewReady = ready;
                    if (improved) { blocked = null; reservationDeferred = false; startPreservedClip(); }
                }
            }
            notify();
        },
        /** Caller has explicitly verified continuity for this exact replacement source. */
        acknowledgeSourceChange(sourceId: string) {
            if (!ctx.preservedLive || !sourceChangeBlocked || !sourceId || live.sourceId !== sourceId ||
                liveGrant || owner || pending || lease !== undefined || orphanLeases.size || soundError) return false;
            sourceChangeBlocked = false;
            notify();
            return true;
        },
        releaseBlockedAutomaticAudio(token: number) {
            if (!selection || selection.kind !== 'audio' || selection.origin !== 'auto' || selection.token !== token || selection.finished || intent !== 'live' || blocked !== 'audio' || soundError || pending || owner || playingRequests.audio || liveReady(true)) return false;
            selection = undefined;
            notify();
            return true;
        },
        /** Selection is only a request. Call clipReady after media can actually start. */
        selectClip(kind: ClipKind, id: string, origin: 'auto' | 'manual', videoSound?: VideoSound) {
            if (!id || (origin === 'auto' && (intent !== 'live' || !!selection)))
                return undefined;
            if (kind === 'audio' && origin === 'auto' && liveUsable()) return undefined;
            if (origin === 'manual' && kind === 'audio' && !needsReservation()) {
                previousIntent = 'manual';
                if (intent !== 'paused')
                    intent = 'manual';
                blocked = null;
            }
            const cancelled = cancelPreparedVideo();
            if (cancelled === 'interrupted') return undefined;
            if (cancelled === 'none' && selection?.kind === 'video') stopVisual();
            if (selection && (owner === selection.kind || pending === selection.kind))
                silence();
            if (kind === 'video') {
                visualUserPaused = false;
                if (origin === 'manual' && (intent === 'manual' || intent === 'paused' && previousIntent === 'manual')) { if (intent !== 'paused') intent = 'live'; previousIntent = 'live'; jumpOnLive = true; }
            }
            selection = { kind, id, token: ++nextToken, origin, ready: false, returnAllowed: origin === 'auto', sound: kind === 'video' && videoSound?.sound === 'recorded' && videoSound.hasVerifiedAudio === true ? 'recorded' : 'live' };
            reservationDeferred = false;
            // A replacement request must not leave the listener silent while
            // its media downloads. Restore the saved source under its existing
            // intent; readiness will perform the reserved handoff afterwards.
            if (intent === 'live' && (kind === 'video' || kind === 'audio' && needsReservation())) maybeLive();
            notify();
            return selection.token;
        },
        canTakeManualControl(kind: ClipKind, id: string, token: number) {
            return !!selection && selection.kind === kind && selection.id === id && selection.token === token && selection.ready && !selection.finished;
        },
        takeManualControl(kind: ClipKind, id: string, token: number) {
            if (!selection || selection.kind !== kind || selection.id !== id || selection.token !== token || !selection.ready || selection.finished) return false;
            selection.origin = 'manual'; selection.returnAllowed = false;
            if (kind === 'audio') { previousIntent = 'manual'; if (intent !== 'paused') intent = 'manual'; }
            notify(); return true;
        },
        setVideoSound(token: number, value: VideoSound) {
            if (!selection || selection.kind !== 'video' || selection.token !== token || selection.ready) return false;
            selection.sound = value.sound === 'recorded' && value.hasVerifiedAudio === true ? 'recorded' : 'live';
            return true;
        },
        clipReady(token: number, envelope?: PreservedEnvelope) {
            if (!selection || selection.token !== token || selection.ready)
                return;
            selection.ready = true;
            if (envelope) selection.envelope = {...envelope};
            if (intent !== 'paused') {
                if (selection.kind === 'video' && selection.sound !== 'recorded') startVisual(); else start(selection.kind);
            }
            notify();
        },
        clipEnded(token: number) { finish(token, true, 'ended'); },
        clipError(token: number) { finish(token, true, 'error'); },
        /** Caller must enforce elapsed clip/envelope limits and invoke this on expiry. */
        expirePreservedClip(token: number) { if (ctx.preservedLive) finish(token, true, 'error'); },
        skipClip(token: number) { finish(token, true, 'skipped'); },
        pause() {
            if (intent !== 'paused')
                previousIntent = intent;
            if (selection)
                selection.returnAllowed = false;
            intent = 'paused';
            blocked = null;
            stopVisual();
            silence();
            notify();
        },
        resume() {
            if (!selection && live.positionExpired) {
                notify();
                return;
            }
            if (intent === 'paused')
                intent = previousIntent;
            blocked = null;
            if (selection?.ready) {
                selection.finished = false;
                selection.finishReason = undefined;
                if (selection.kind === 'video' && selection.sound !== 'recorded') { if (intent === 'live') maybeLive(); startVisual(); }
                else if (selection.kind !== 'video' || !visualUserPaused) start(selection.kind);
            }
            else if (intent === 'live')
                maybeLive();
            notify();
        },
        clearVisual(token: number) {
            if (selection?.kind === 'video' && selection.token === token && !selection.finished) {
                const returnSaved = !!ctx.preservedLive && intent === 'live' && (owner === 'video' || pending === 'video');
                const cancelled = cancelPreparedVideo();
                if (cancelled === 'interrupted') return;
                if (cancelled === 'none') {
                    stopVisual();
                    if (owner === 'video' || pending === 'video') silence();
                }
                selection = undefined;
                if (returnSaved && !soundError && liveReady(false)) { blocked = null; start('live', false); }
                notify();
            }
        },
        get visualPaused() { return visualUserPaused && selection?.kind === 'video' && !selection.finished; },
        pauseVisual() {
            visualUserPaused = true;
            const cancelled = cancelPreparedVideo();
            if (cancelled === 'interrupted') return;
            if (cancelled === 'none') {
                stopVisual();
                if (owner === 'video' || pending === 'video') { if (selection) selection.returnAllowed = false; silence(); }
            }
            notify();
        },
        resumeVisual() { visualUserPaused = false; this.resume(); },
        backToLive() {
            const cancelled = cancelPreparedVideo();
            if (cancelled === 'interrupted') return;
            if (cancelled === 'none') stopVisual();
            intent = previousIntent = 'live';
            selection = undefined;
            blocked = null;
            live.positionExpired = false;
            jumpOnLive = true;
            if (cancelled === 'none') silence();
            maybeLive();
            notify();
        },
        reset() {
            visualUserPaused = false;
            stopVisual();
            intent = 'paused';
            previousIntent = 'live';
            selection = undefined;
            blocked = null;
            jumpOnLive = false;
            live = { sourceId: null, available: false, connected: false, decodable: false, positionExpired: false };
            silence();
            sourceChangeBlocked = false;
            notify();
        },
    };
}
