import {PeerFetchUnavailable} from './peer-fetch-errors';
import { AudioMp4Timing } from './audio-mp4-timing';
import { createExperimentalNativeAudio, type NativeAudioSnapshot } from './experimental-native-audio';
import { LIVE_AUDIO_MIME, type LiveAudioHead } from './live-audio-contract';
import type { ObjectDescriptorV2 } from './contracts-v2';
/** Buffer before a new live start; keep enough behind the head for stable playback. */
export const LIVE_AUDIO_START_RESERVE_SECONDS = 1.5;
export const LIVE_AUDIO_RETURN_CUSHION_SECONDS = 2;
export function liveReturnPosition(start:number,end:number):number {
    if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<start)throw Error('Invalid live audio range');
    return Math.max(start,end-LIVE_AUDIO_RETURN_CUSHION_SECONDS);
}
type Options = {
    element: HTMLAudioElement;
    fetch: (d: ObjectDescriptorV2, signal?: AbortSignal) => Promise<Uint8Array>;
    onChange?: () => void;
    now?: () => number;
};
/** Reception is independent of audible ownership. Call play only after the room arbiter grants sound. */
export function createLiveAudioViewer(o: Options) {
    const now = o.now ?? Date.now;
    let head: LiveAudioHead | undefined, player: ReturnType<typeof createExperimentalNativeAudio> | undefined, inspector: AudioMp4Timing | undefined, abort = new AbortController(), generation = 0, next = 0, working = false, closed = false, error = '', lastProgress = 0, progressSince: number | undefined, lastHeadReceived = 0, receivedEdgeMs: number | null = null, receivedBytes = 0, startedAt = 0, native: NativeAudioSnapshot | undefined, positionExpired = false, joiningLatest = false, keepLatestWhilePaused = false, userIntentPaused = false, retryAt = 0, retryAttempts = 0, failureClass: 'availability' | 'unrecoverable' | null = null, exhaustedAt = 0, exhaustedSequence = -1, exhaustedEndTicks = -1;
    const notify = () => { try {
        o.onChange?.();
    }
    catch { } };
    const reset = () => { generation++; abort.abort(); abort = new AbortController(); const old = player; player = undefined; inspector = undefined; next = 0; native = undefined; receivedEdgeMs = null; if (old)
        void old.close().catch(() => { }); };
    const clearFailure = () => { error = ''; retryAt = 0; retryAttempts = 0; failureClass = null; exhaustedAt = 0; exhaustedSequence = -1; exhaustedEndTicks = -1; };
    const progress = () => { const d=head?.media.at(-1); return d ? { sequence:d.sequence, end:d.startTicks+d.durationTicks } : undefined; };
    const markAvailability = (message:string) => { if(userIntentPaused)positionExpired=true;error=message;failureClass='availability';retryAttempts++;retryAt=now()+3000;if(retryAttempts>=3){const d=progress();exhaustedAt=now();exhaustedSequence=d?.sequence??-1;exhaustedEndTicks=d?.end??-1;} };
    const current = (g: number) => !closed && generation === g && !abort.signal.aborted;
    const pump = () => {
        if (working || closed || positionExpired || error && (retryAttempts >= 3 || now() < retryAt) || !head || head.expiresAtMs <= now() || !head.media.length)
            return;
        working = true;
        const g = generation;
        let failed = false;
        void (async () => {
            const h = head!;
            if (!player) {
                const first = h.media[Math.max(0, h.media.length - 3)];
                const bytes = await o.fetch(h.init, abort.signal);
                if (!current(g))
                    return;
                inspector = new AudioMp4Timing(bytes, h.map.firstCommonTicks / h.map.commonTimescale, h.map.commonTimescale);
                player = createExperimentalNativeAudio(o.element, LIVE_AUDIO_MIME, s => { if (current(g)) {
                    native = s;
                    notify();
                } }, { retainSeconds: 20, maxForwardSeconds: 30, firstMediaSequence: first.sequence });
                await player.append('init', 0, bytes);
                if (!current(g))
                    return;
                next = first.sequence;
                receivedBytes += bytes.length;
                startedAt ||= now();
            }
            while (current(g) && head && head.epochId === h.epochId) {
                const d = head.media.find(x => x.sequence === next);
                if (!d) {
                    if (head.media[0].sequence > next) {
                        if(keepLatestWhilePaused||player?.snapshot().intent===true){markAvailability('Waiting for live sound')}
                        else {positionExpired=true;error='Sound fell behind; this position is no longer available. Use Back to live.'}
                        reset();notify();
                    }
                    break;
                }
                const bytes = await o.fetch(d, abort.signal);
                if (!current(g))
                    return;
                const checked = inspector!.inspect(bytes), m = checked.mapping;
                if (m.timescale !== h.map.timescale || m.movieTimescale !== h.map.movieTimescale || m.editMediaTimeTicks !== h.map.editMediaTimeTicks || m.firstCommonTicks !== h.map.firstCommonTicks || m.commonTimescale !== h.map.commonTimescale || d.sequence === 1 && m.firstPtsTicks !== h.map.firstPtsTicks || checked.fragment.startTicks !== d.startTicks || checked.fragment.durationTicks !== d.durationTicks || d.startTicks < h.map.firstPtsTicks)
                    throw Error('Audio fragment timing rejected');
                // The native renderer caps forward retention at 30 seconds. A
                // paused/borrowed player must not spin through repeated MSE resets.
                const state=player!.snapshot(), ranges=state.buffered, last=ranges.at(-1), end=last?.[1];
                if(end!==undefined && last && keepLatestWhilePaused && end-state.currentTime+d.durationTicks/h.map.timescale>28.5){
                    // Clip owns sound: slide the silent playhead; no sound starts.
                    o.element.currentTime=liveReturnPosition(last[0],end);
                }
                if(end!==undefined && end-o.element.currentTime+d.durationTicks/h.map.timescale>29.5){
                    positionExpired=true;error='Sound fell behind; this position is no longer available. Use Back to live.';reset();notify();return;
                }
                await player!.append('media', d.sequence, bytes);
                if (!current(g))
                    return;
                next++;
                clearFailure();
                lastProgress = now();
                progressSince = lastProgress;
                receivedEdgeMs = 1000 * (h.map.firstCommonTicks / h.map.commonTimescale + (d.startTicks + d.durationTicks - h.map.firstPtsTicks) / h.map.timescale);
                receivedBytes += bytes.length;
                notify();
            }
            if(current(g)&&head&&next>head.media.at(-1)!.sequence&&joiningLatest){joiningLatest=false;notify()}
            if (current(g) && head?.state === 'ended' && next > head.media.at(-1)!.sequence)
                player?.end();
        })().catch(e => { if (current(g)) {
            failed = true;
            if(userIntentPaused)positionExpired=true;
            if(e instanceof PeerFetchUnavailable) markAvailability(e.message);
            else {error=e instanceof Error ? e.message : String(e);failureClass='unrecoverable';retryAttempts=3;retryAt=0;}
            joiningLatest=false;
            reset();
            notify();
        } }).finally(() => { working = false; if (!failed && !closed && head && (g !== generation || !error && next && head.media.some(d => d.sequence === next)))
            pump(); });
    };
    return {
        update(h: LiveAudioHead) { if (closed)
            return; if (!head || h.epochId !== head.epochId) {
            if (head)
                reset();
            clearFailure();
            lastProgress = 0;
            progressSince = now();
        } head = h; lastHeadReceived = now(); notify(); pump(); },
        tick() { if (!closed) {
            const d=progress();if(!positionExpired && !userIntentPaused && failureClass==='availability' && retryAttempts>=3 && head?.state==='running' && head.expiresAtMs>now() && now()-exhaustedAt>=30000 && d && d.sequence>exhaustedSequence && d.end>exhaustedEndTicks){clearFailure();}
            if (head && head.expiresAtMs > now() && !working) pump();
            notify();
        } },
        /** Explicitly discard an expired or failed position. No sound starts here. */
        rejoin() { if(closed)return false;positionExpired=false;userIntentPaused=false;joiningLatest=true;clearFailure();progressSince=now();reset();notify();pump();return true; },
        async play() { if (!player)
            throw Error('Waiting for live sound'); keepLatestWhilePaused=false;userIntentPaused=false;await player.play(); },
        pause(options?:{keepLatest?:boolean}) { keepLatestWhilePaused=options?.keepLatest===true;userIntentPaused=!keepLatestWhilePaused;if(userIntentPaused&&!player&&!!error)positionExpired=true;player?.pause(); },
        async backToLive() { if (!head || head.expiresAtMs <= now())
            throw Error('Waiting for live sound');
            if(positionExpired || !player){if(!this.rejoin())throw Error('Live sound cannot be rejoined');const fence=generation,deadline=performance.now()+10000;
                while(current(fence)&&performance.now()<deadline&&(joiningLatest||!player||!player.snapshot().buffered.length))await new Promise(resolve=>setTimeout(resolve,50));
                if(!current(fence))throw Error('Live audio changed while waiting');
            }
            if(joiningLatest||!player)throw Error('Waiting for live sound');const b=player.snapshot().buffered;if(!b.length)throw Error('Waiting for live sound');
            const [start,end]=b[b.length-1];o.element.currentTime=liveReturnPosition(start,end);keepLatestWhilePaused=false;await player.play(); },
        status() { const age = head ? Math.max(0, now() - lastHeadReceived) : Infinity, b = native?.buffered ?? [], position=native?.currentTime??0, containing=b.find(([start,stop])=>position>=start-0.05&&position<stop),contiguousAhead=containing?Math.max(0,containing[1]-Math.max(containing[0],position)):0,startReady=contiguousAhead>=LIVE_AUDIO_START_RESERVE_SECONDS||(head?.state==='ended'&&contiguousAhead>0); return { epochId: head?.epochId ?? null, positionExpired, joiningLatest, recordingId: receivedEdgeMs === null ? null : head?.epochId ?? null, receivedEdgeMs, sourceState: head?.state ?? 'unknown', state: !head || head.expiresAtMs <= now() || head.state === 'running' && (age > 5000 || progressSince !== undefined && now() - progressSince > 5000) ? 'waiting' : error || head?.state === 'error' ? 'error' : native?.state ?? 'waiting', failureClass, retryAttempts, retryExhausted:retryAttempts>=3, detail: error || native?.detail || '', headAgeMs: age, bufferSeconds: contiguousAhead, startReady, stalled: !!head && head.state === 'running' && (age > 5000 || progressSince !== undefined && now() - progressSince > 5000), bytesReceived: receivedBytes, rateBitsPerSecond: startedAt && now() > startedAt ? receivedBytes * 8000 / (now() - startedAt) : 0, native }; },
        detach() { reset(); head = undefined; clearFailure();positionExpired=false;joiningLatest=false;keepLatestWhilePaused=false;userIntentPaused=false; notify(); },
        close() { closed = true; reset(); head = undefined; notify(); }
    };
}
