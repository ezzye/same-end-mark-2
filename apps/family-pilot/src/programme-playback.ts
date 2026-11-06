/** Coordinates sound only. Retrieval, decoding, and source lifetime belong to the caller. */
export type ProgrammeKind = 'live' | 'video' | 'audio';
export type ClipKind = Exclude<ProgrammeKind, 'live'>;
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
    positionExpired?: boolean;
};
type Selection = {
    kind: ClipKind;
    id: string;
    token: number;
    origin: 'auto' | 'manual';
    ready: boolean;
    returnAllowed: boolean;
    finished?: boolean;
    finishReason?: 'ended' | 'error' | 'skipped';
};
type Intent = 'live' | 'manual' | 'paused';
export function createProgrammePlayback(ctx: {
    ports: Record<ProgrammeKind, ProgrammePort>;
    changed?: () => void;
}) {
    const kinds: ProgrammeKind[] = ['live', 'video', 'audio'];
    let live: LiveAvailability = { sourceId: null, available: false, connected: false, decodable: false, positionExpired: false };
    let intent: Intent = 'paused', previousIntent: Exclude<Intent, 'paused'> = 'live';
    let selection: Selection | undefined;
    let owner: ProgrammeKind | null = null, pending: ProgrammeKind | null = null;
    let blocked: ProgrammeKind | null = null, generation = 0;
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
    const liveReady = () => liveUsable() && live.startReady !== false;
    const snapshot = () => ({ intent, previousIntent, owner, pending, blocked, soundError, live: { ...live }, selection: selection ? { ...selection } : undefined });
    function silence() {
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
        soundError = safe.size === kinds.length ? null : 'could-not-silence';
        return !soundError;
    }
    function start(kind: ProgrammeKind, jump = false, preserveBlocked?: ProgrammeKind) {
        if (intent === 'paused' || (kind === 'live' && !liveReady()))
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
                if (pending !== kind && owner !== kind && !quiet(kind)) {
                    soundError = 'could-not-silence';
                    notify();
                }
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
            notify();
        }, () => {
            playingRequests[kind]--;
            if (stamp !== generation || pending !== kind)
                return;
            pending = null;
            if (!quiet(kind))
                soundError = 'could-not-silence';
            blocked = kind;
            // A blocked automatic clip must not strand a live listener in silence.
            // The clip remains selected and blocked until an explicit retry.
            if (!soundError && kind !== 'live' && selection?.kind === kind && selection.origin === 'auto' && selection.returnAllowed && intent === 'live' && liveReady()) {
                start('live', true, kind);
                return;
            }
            notify();
        });
    }
    function maybeLive() {
        if (intent !== 'live' || !liveReady()) return;
        if ((!selection || (selection.origin === 'auto' && !selection.ready)) && !blocked)
            start('live', jumpOnLive);
        else if (selection?.origin === 'auto' && selection.ready && blocked === selection.kind)
            start('live', jumpOnLive, blocked);
    }
    function finish(token: number, automaticReturn: boolean, reason: 'ended' | 'error' | 'skipped') {
        if (!selection || selection.token !== token || selection.finished)
            return;
        const kind = selection.kind;
        const mayReturn = automaticReturn && selection.origin === 'auto' && selection.returnAllowed && intent === 'live';
        if (owner === kind || pending === kind)
            silence();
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
        /** Selection is only a request. Call clipReady after media can actually start. */
        selectClip(kind: ClipKind, id: string, origin: 'auto' | 'manual') {
            if (!id || (origin === 'auto' && (intent !== 'live' || !!selection)))
                return undefined;
            if (origin === 'manual') {
                previousIntent = 'manual';
                if (intent !== 'paused')
                    intent = 'manual';
                blocked = null;
            }
            if (selection && (owner === selection.kind || pending === selection.kind))
                silence();
            selection = { kind, id, token: ++nextToken, origin, ready: false, returnAllowed: origin === 'auto' };
            notify();
            return selection.token;
        },
        canTakeManualControl(kind: ClipKind, id: string, token: number) {
            return !!selection && selection.kind === kind && selection.id === id && selection.token === token && selection.ready && !selection.finished;
        },
        takeManualControl(kind: ClipKind, id: string, token: number) {
            if (!selection || selection.kind !== kind || selection.id !== id || selection.token !== token || !selection.ready || selection.finished) return false;
            selection.origin = 'manual'; selection.returnAllowed = false; previousIntent = 'manual';
            if (intent !== 'paused') intent = 'manual';
            notify(); return true;
        },
        clipReady(token: number) {
            if (!selection || selection.token !== token || selection.ready)
                return;
            selection.ready = true;
            if (intent !== 'paused')
                start(selection.kind);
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
                start(selection.kind);
            }
            else if (intent === 'live')
                maybeLive();
            notify();
        },
        backToLive() {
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
