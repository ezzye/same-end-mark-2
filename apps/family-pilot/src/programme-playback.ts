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
    finished?: boolean;
    finishReason?: 'ended' | 'error' | 'skipped';
};
type Intent = 'live' | 'manual' | 'paused';
export function createProgrammePlayback(ctx: {
    ports: Record<ProgrammeKind, ProgrammePort>;
    changed?: () => void;
    automaticAudioBlocked?: (id: string, token: number) => void;
}) {
    let visual: { playing: boolean; pending: boolean; blocked: boolean } = { playing: false, pending: false, blocked: false };
    let visualGeneration = 0, visualUserPaused = false, visualRequests = 0, unsafeVisual = false;
    let live: LiveAvailability = { sourceId: null, available: false, connected: false, decodable: false, positionExpired: false };
    let intent: Intent = 'paused', previousIntent: Exclude<Intent, 'paused'> = 'live';
    let selection: Selection | undefined;
    let owner: SoundKind | null = null, pending: SoundKind | null = null;
    let blocked: SoundKind | null = null, generation = 0;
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
    const recordedVideo = () => selection?.kind === 'video' && selection.sound === 'recorded' && selection.ready && !selection.finished;
    const liveReady = (jump = jumpOnLive) => liveUsable() && (jump && live.returnReady !== undefined ? live.returnReady : live.startReady !== false);
    const snapshot = () => ({ intent, previousIntent, owner, pending, blocked, soundError, visual: { ...visual }, live: { ...live }, selection: selection ? { ...selection } : undefined });
    function silence() {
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
    function start(kind: SoundKind, jump = false, preserveBlocked?: SoundKind) {
        if (unsafeVisual || intent === 'paused' || (kind === 'live' && !liveReady(jump)))
            return;
        if (pending === kind || owner === kind)
            return;
        if (!silence()) {
            blocked = kind;
            notify();
            return;
        }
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
            if (kind === 'live' && jump)
                ctx.ports.live.seekLatest?.();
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
                return;
            }
            pending = null;
            owner = kind;
            try {
                ctx.ports[kind].mute(false);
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
        }, () => {
            playingRequests[kind]--;
            if (stamp !== generation || pending !== kind) {
                if (kind === 'video') clearUnsafeVisual();
                return;
            }
            pending = null;
            if (!quiet(kind))
                soundError = 'could-not-silence';
            blocked = kind;
            if (kind === 'video') visual = {playing:false,pending:false,blocked:true};
            // A blocked automatic clip must not strand a live listener in silence.
            // The clip remains selected and blocked until an explicit retry.
            if (!soundError && kind !== 'live' && selection?.kind === kind && selection.origin === 'auto' && selection.returnAllowed && intent === 'live' && liveReady(true)) {
                start('live', true, kind);
                return;
            }
            const rejected = selection?.kind === 'audio' && selection.origin === 'auto' ? {id:selection.id,token:selection.token,generation} : undefined;
            notify();
            if (rejected && generation === rejected.generation && !soundError && kind === 'audio' && selection?.kind === 'audio' && selection.id === rejected.id && selection.token === rejected.token && selection.origin === 'auto' && selection.returnAllowed && blocked === 'audio' && !pending && !owner && intent === 'live' && !liveReady(true) && !playingRequests.audio) {
                try { ctx.automaticAudioBlocked?.(rejected.id, rejected.token); } catch { /* Observer failure keeps selection blocked. */ }
            }
        });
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
        const mayReturn = automaticReturn && selection.origin === 'auto' && selection.returnAllowed && intent === 'live';
        if (owner === kind || pending === kind)
            silence();
        if (kind === 'video') { visualGeneration++; visual = {playing:false,pending:false,blocked:false}; }
        blocked = null;
        if (mayReturn) {
            selection = undefined;
            jumpOnLive = true;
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
        setLive(next: LiveAvailability) {
            const changedSource = live.sourceId !== next.sourceId;
            live = { ...next, positionExpired: !!next.positionExpired || !!live.positionExpired || (changedSource && intent === 'paused' && !!live.sourceId) };
            if (changedSource)
                jumpOnLive = true;
            if (changedSource && (owner === 'live' || pending === 'live')) {
                silence();
                jumpOnLive = true;
            }
            if (!liveUsable() && (owner === 'live' || pending === 'live'))
                silence();
            // A disconnected peer does not invalidate audio already received and decodable.
            maybeLive();
            notify();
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
            if (origin === 'manual' && kind === 'audio') {
                previousIntent = 'manual';
                if (intent !== 'paused')
                    intent = 'manual';
                blocked = null;
            }
            if (selection?.kind === 'video') stopVisual();
            if (selection && (owner === selection.kind || pending === selection.kind))
                silence();
            if (kind === 'video') {
                visualUserPaused = false;
                if (origin === 'manual' && (intent === 'manual' || intent === 'paused' && previousIntent === 'manual')) { if (intent !== 'paused') intent = 'live'; previousIntent = 'live'; jumpOnLive = true; }
            }
            selection = { kind, id, token: ++nextToken, origin, ready: false, returnAllowed: origin === 'auto', sound: kind === 'video' && videoSound?.sound === 'recorded' && videoSound.hasVerifiedAudio === true ? 'recorded' : 'live' };
            if (kind === 'video' && intent === 'live') maybeLive();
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
        clipReady(token: number) {
            if (!selection || selection.token !== token || selection.ready)
                return;
            selection.ready = true;
            if (intent !== 'paused') {
                if (selection.kind === 'video' && selection.sound !== 'recorded') startVisual(); else start(selection.kind);
            }
            notify();
        },
        clipEnded(token: number) { finish(token, true, 'ended'); },
        clipError(token: number) { finish(token, true, 'error'); },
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
                if (selection.kind === 'video' && selection.sound !== 'recorded') { if (intent === 'live') maybeLive(); startVisual(); } else if (selection.kind !== 'video' || !visualUserPaused) start(selection.kind);
            }
            else if (intent === 'live')
                maybeLive();
            notify();
        },
        clearVisual(token: number) { if (selection?.kind === 'video' && selection.token === token && !selection.finished) { stopVisual(); if (owner === 'video' || pending === 'video') silence(); selection = undefined; notify(); } },
        get visualPaused() { return visualUserPaused && selection?.kind === 'video' && !selection.finished; },
        pauseVisual() { visualUserPaused = true; stopVisual(); if (owner === 'video' || pending === 'video') { if (selection) selection.returnAllowed = false; silence(); } notify(); },
        resumeVisual() { visualUserPaused = false; this.resume(); },
        backToLive() {
            stopVisual();
            intent = previousIntent = 'live';
            selection = undefined;
            blocked = null;
            live.positionExpired = false;
            jumpOnLive = true;
            silence();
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
            notify();
        },
    };
}
