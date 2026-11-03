import { gapDecision, recordingDecision, roundElapsed, type RoundClock } from './clip-round-schedule';
import type { MediaInput, Publisher, PublisherOptions } from './contracts';
import { CLIP_MAX_BYTES, CLIP_MAX_OBJECTS } from './clip-contract';
import { ownCaptureTracks, selectCaptureTracks } from './capture-lifetime';
import { picturePreset } from './picture-presets';
type Dependencies = {
    choose: () => Promise<MediaStream>;
    publisher: (stream: MediaStream, options: PublisherOptions) => Promise<Publisher>;
    publish: (caption: string, objects: MediaInput[], duration: number, signal: AbortSignal) => Promise<unknown>;
    capacity: () => {
        used: number;
        count: number;
        busy: boolean;
    };
    current: () => boolean;
    changed: (status: string) => void;
    sourceChanged?: (source: {track?:MediaStreamTrack;startedAt:number;signal:AbortSignal}|undefined) => void;
    now?: () => RoundClock;
    setTimer?: (fn: () => void, delay: number) => ReturnType<typeof setTimeout>;
    clearTimer?: (id: ReturnType<typeof setTimeout>) => void;
};
type Round = {
    start: RoundClock;
    objects: MediaInput[];
    bytes: number;
    release: () => void;
    publisher?: Publisher;
    finishing: boolean;
};
type Run = {
    abort: AbortController;
    caption: string;
    stream?: MediaStream;
    release?: () => void;
    timer?: ReturnType<typeof setTimeout>;
    round?: Round;
    last?: RoundClock;
    number: number;
    phase: 'picker' | 'recording' | 'finishing' | 'gap';
    listeners: (() => void)[];
};
export function createClipRounds(deps: Dependencies) {
    let run: Run | undefined;
    const now = deps.now || (() => ({ mono: performance.now(), wall: Date.now() }));
    const setTimer = deps.setTimer || ((fn, delay) => setTimeout(fn, delay));
    const clearTimer = deps.clearTimer || (id => clearTimeout(id));
    const valid = (r: Run) => run === r && !r.abort.signal.aborted && deps.current();
    const status = (text: string) => deps.changed(text);
    function stop(message = 'Clip rounds stopped.') {
        const r = run;
        if (!r)
            return;
        run = undefined;
        try { deps.sourceChanged?.(undefined); } catch {}
        if (r.timer !== undefined)
            clearTimer(r.timer);
        r.abort.abort();
        for (const remove of r.listeners)
            remove();
        r.round?.release();
        r.release?.();
        void r.round?.publisher?.stop().catch(() => { });
        status(message);
    }
    function schedule(r: Run, delay: number) {
        if (r.timer !== undefined)
            clearTimer(r.timer);
        r.timer = setTimer(() => { r.timer = undefined; wake(); }, Math.max(1, delay));
    }
    function fail(r: Run, error: unknown) {
        if (run === r)
            stop(error instanceof Error ? error.message : 'Clip rounds stopped after an error.');
    }
    async function finish(r: Run, round: Round) {
        if (!valid(r) || r.round !== round || round.finishing)
            return;
        round.finishing = true;
        r.phase = 'finishing';
        const elapsed = roundElapsed(round.start, now());
        round.release();
        status('Finishing a clip. Sharing stays active between rounds.');
        try {
            if (!round.publisher)
                throw Error('Clip preparation timed out.');
            await round.publisher.stop();
            if (!valid(r) || r.round !== round)
                return;
            const last = round.objects.at(-1);
            const duration = last ? last.mediaStartMs + last.durationMs : 0;
            if (elapsed >= 180000 || duration > 180000)
                throw Error('Recording exceeded three minutes and was not shared.');
            const suffix = ` · Round ${r.number}`;
            await deps.publish(r.caption.slice(0, 120 - suffix.length) + suffix, round.objects, duration, r.abort.signal);
            if (!valid(r) || r.round !== round)
                return;
            r.last = round.start;
            r.round = undefined;
            r.phase = 'gap';
            status('Clip added. Sharing stays active between rounds until you stop.');
            wake();
        }
        catch (error) {
            fail(r, error);
        }
    }
    async function startRound(r: Run) {
        if (!valid(r) || !r.stream)
            return;
        try {
            const capacity = deps.capacity();
            if (capacity.count >= 12 || capacity.used + 65536 >= CLIP_MAX_BYTES)
                return stop('Clip storage is full. Clip rounds stopped.');
            if (capacity.busy)
                return stop('Another clip operation is busy. Clip rounds stopped.');
            const clone = r.stream.clone();
            let releaseClone: () => void;
            try {
                releaseClone = ownCaptureTracks(clone);
            }
            catch (error) {
                for (const track of clone.getTracks())
                    track.stop();
                throw error;
            }
            const round: Round = { start: now(), objects: [], bytes: 0, release: releaseClone, finishing: false };
            r.number++;
            r.round = round;
            r.phase = 'recording';
            status('Recording a clip. Sharing stays active between rounds until you stop.');
            schedule(r, 179000);
            const publisher = await deps.publisher(clone, {
                ...picturePreset('less-data'), fragmentSeconds: 2, signal: r.abort.signal,
                onObject: async (object) => {
                    if (!valid(r) || r.round !== round)
                        throw new DOMException('Clip cancelled', 'AbortError');
                    if (!round.finishing && recordingDecision(round.start, now()).action === 'overrun') {
                        stop('Recording exceeded three minutes and was not shared.');
                        throw Error('Recording exceeded three minutes.');
                    }
                    round.bytes += object.bytes.length;
                    let used: number;
                    try {
                        used = deps.capacity().used;
                    }
                    catch (error) {
                        stop('Clip storage could not be checked. Clip rounds stopped.');
                        throw error;
                    }
                    if (round.bytes + used + 65536 > CLIP_MAX_BYTES || round.objects.length >= CLIP_MAX_OBJECTS) {
                        stop('Clip storage is full. Clip rounds stopped.');
                        throw Error('Clip storage is full.');
                    }
                    round.objects.push(object);
                },
                onState: (state, detail) => {
                    if (valid(r) && r.round === round && !round.finishing && (state === 'error' || state === 'capture-ended'))
                        stop(detail || 'Capture ended. Clip rounds stopped.');
                }
            });
            if (!valid(r) || r.round !== round) {
                round.release();
                await publisher.stop().catch(() => { });
                return;
            }
            round.publisher = publisher;
            wake();
        }
        catch (error) {
            fail(r, error);
        }
    }
    function wake() {
        const r = run;
        if (!r)
            return;
        if (!valid(r))
            return stop('Clip rounds stopped.');
        if (r.phase === 'recording' && r.round) {
            const decision = recordingDecision(r.round.start, now());
            if (decision.action === 'overrun')
                return stop('Recording exceeded three minutes and was not shared.');
            if (decision.action === 'finish')
                return void finish(r, r.round);
            return schedule(r, decision.delay);
        }
        if (r.phase === 'gap' && r.last) {
            const decision = gapDecision(r.last, now());
            if (decision.action === 'start')
                return void startRound(r);
            return schedule(r, decision.delay);
        }
    }
    function start(caption: string) {
        if (run)
            return;
        const r: Run = { abort: new AbortController(), caption, number: 0, phase: 'picker', listeners: [] };
        run = r;
        let selected: Promise<MediaStream>;
        try {
            selected = deps.choose();
        }
        catch (error) {
            fail(r, error);
            return;
        }
        status('Choose a tab or screen. Sharing remains active between rounds.');
        void selected.then(returned => {
            let release: () => void;
            try {
                release = ownCaptureTracks(returned);
            }
            catch (error) {
                for (const track of returned.getTracks())
                    track.stop();
                fail(r, error);
                return;
            }
            if (!valid(r)) {
                release();
                return;
            }
            r.release = release;
            try {
                r.stream = selectCaptureTracks(returned);
                for (const track of r.stream.getTracks()) {
                    if (track.readyState !== 'live')
                        throw Error('Sharing ended. Clip rounds stopped.');
                    const ended = () => { if (run === r)
                        stop('Sharing ended. Clip rounds stopped.'); };
                    track.addEventListener('ended', ended, { once: true });
                    r.listeners.push(() => track.removeEventListener('ended', ended));
                }
                try { deps.sourceChanged?.({track:r.stream.getAudioTracks()[0],startedAt:performance.now(),signal:r.abort.signal}); } catch {}
                void startRound(r);
            }
            catch (error) {
                fail(r, error);
            }
        }, error => fail(r, error));
    }
    return { start, stop, wake, get active() { return !!run; } };
}
