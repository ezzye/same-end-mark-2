import {PeerFetchUnavailable} from './peer-fetch-errors';
import {LIVE_AUDIO_RENDITION_WINDOW} from './live-audio-rendition-contract';
import { AudioMp4Timing } from './audio-mp4-timing';
import { createExperimentalNativeAudio, type NativeAudioSnapshot } from './experimental-native-audio';
import { LIVE_AUDIO_MIME, LIVE_AUDIO_WINDOW, type LiveAudioHead } from './live-audio-contract';
import type { ObjectDescriptorV2 } from './contracts-v2';
import {verifiedLegacyAudioView,sourceTimeFromPresentation,presentationTimeFromSource} from './live-audio-view';
import type {VerifiedAudioView} from './live-audio-view';
/** Buffer before a new live start; keep enough behind the head for stable playback. */
export const LIVE_AUDIO_START_RESERVE_SECONDS = 3.5;
export const LIVE_AUDIO_RETURN_CUSHION_SECONDS = 3.5;
/** Modern profiles retain extra sound for a measured, source-aligned handover. */
export const LIVE_AUDIO_RENDITION_RESERVE_SECONDS = 5.5;
export function liveAudioReserveSeconds(profile:VerifiedAudioView['profile']|undefined):number {
    return profile==='aac96'||profile==='aac48mono'?LIVE_AUDIO_RENDITION_RESERVE_SECONDS:LIVE_AUDIO_START_RESERVE_SECONDS;
}
export function liveReturnPosition(start:number,end:number,cushion=LIVE_AUDIO_RETURN_CUSHION_SECONDS):number {
    if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<start||!Number.isFinite(cushion)||cushion<=0||cushion>30)throw Error('Invalid live audio range');
    return Math.max(start,end-cushion);
}
/** Choose the shortest verified head tail that covers the startup reserve.
 * If the retained window is shorter, use all of it and let readiness wait.
 * The signed head's normal room validation remains authoritative. */
export function liveAudioTailStart(head: Pick<VerifiedAudioView,'media'|'map'>, maxWindow=LIVE_AUDIO_WINDOW, sourceSeconds?:number, reserveSeconds=LIVE_AUDIO_START_RESERVE_SECONDS): ObjectDescriptorV2 {
    const media = head.media, scale = head.map.timescale;
    if(!Number.isFinite(reserveSeconds)||reserveSeconds<=0||reserveSeconds>30)throw Error('Invalid live audio reserve');
    if (!Array.isArray(media) || media.length < 1 || media.length > maxWindow ||
        !Number.isSafeInteger(scale) || scale <= 0) throw Error('Invalid live audio tail');
    for (let i = media.length - 1; i >= 0; i--) {
        const item = media[i], later = media[i + 1];
        if (!item || item.kind !== 'media' || !Number.isSafeInteger(item.sequence) || item.sequence < 1 ||
            !Number.isSafeInteger(item.startTicks) || !Number.isSafeInteger(item.durationTicks) || item.durationTicks <= 0 ||
            !Number.isSafeInteger(item.startTicks + item.durationTicks) ||
            later && (item.sequence + 1 !== later.sequence || item.startTicks + item.durationTicks !== later.startTicks))
            throw Error('Invalid live audio tail timing');
    }
    if(sourceSeconds!==undefined){
        if(!Number.isFinite(sourceSeconds))throw Error('Invalid requested source time');
        const trackTime=sourceSeconds-head.map.firstCommonTicks/head.map.commonTimescale;
        const match=media.findIndex(d=>trackTime >= (d.startTicks-head.map.firstPtsTicks)/scale && trackTime < (d.startTicks+d.durationTicks-head.map.firstPtsTicks)/scale);
        if(match<0)throw new PeerFetchUnavailable('Requested source time is outside the retained audio window');
        // Include one prior fragment where available for decoder pre-roll.
        return media[Math.max(0,match-1)];
    }
    // Validate the entire signed tail before choosing a suffix.
    let seconds = 0, first = media.length - 1;
    for (let i = media.length - 1; i >= 0; i--) {
        seconds += media[i].durationTicks / scale;
        first = i;
        if (seconds >= reserveSeconds) break;
    }
    return media[first];
}
type Options = {
    element: HTMLAudioElement;
    fetch: (d: ObjectDescriptorV2, signal?: AbortSignal) => Promise<Uint8Array>;
    onChange?: () => void;
    now?: () => number;
    startSourceSeconds?: () => number | undefined;
};
/** Reception is independent of audible ownership. Call play only after the room arbiter grants sound. */
export function createLiveAudioViewer(o: Options) {
    const now = o.now ?? Date.now;
    let head: VerifiedAudioView | undefined, player: ReturnType<typeof createExperimentalNativeAudio> | undefined, inspector: AudioMp4Timing | undefined, abort = new AbortController(), generation = 0, next = 0, working = false, closed = false, error = '', lastProgress = 0, progressSince: number | undefined, lastHeadReceived = 0, receivedEdgeMs: number | null = null, receivedBytes = 0, startedAt = 0, native: NativeAudioSnapshot | undefined, positionExpired = false, joiningLatest = false, keepLatestWhilePaused = false, userIntentPaused = false, retryAt = 0, retryAttempts = 0, failureClass: 'availability' | 'unrecoverable' | null = null, exhaustedAt = 0, exhaustedSequence = -1, exhaustedEndTicks = -1;
    const operations=new Set<Promise<unknown>>();let cleanupError:string|undefined;
    const track=<T>(p:Promise<T>,cleanup=false)=>{operations.add(p);void p.then(()=>operations.delete(p),e=>{operations.delete(p);if(cleanup)cleanupError??=e instanceof Error?e.message:String(e)});return p;};
    let receivingHeld=false;
    let requestedStart:number|undefined,verifiedMediaObjects=0,lastVerifiedAtMs:number|null=null,lastVerifiedMonoMs:number|null=null;let verifiedRateWindow:{bytes:number|null;duration:number}[]=[];
    const notify = () => { try {
        o.onChange?.();
    }
    catch { } };
    const reset = () => { generation++; abort.abort(); abort = new AbortController(); const old = player; player = undefined; inspector = undefined; next = 0; native = undefined; receivedEdgeMs = null;verifiedMediaObjects=0;lastVerifiedAtMs=null;lastVerifiedMonoMs=null;verifiedRateWindow=[]; if (old)
        void track((async()=>{let problem:unknown;try{await old.close()}catch(e){problem=e}try{if(typeof old.whenSettled==='function')await old.whenSettled()}catch(e){problem??=e}if(problem)throw problem})(),true).catch(() => { }); };
    const clearFailure = () => { error = ''; retryAt = 0; retryAttempts = 0; failureClass = null; exhaustedAt = 0; exhaustedSequence = -1; exhaustedEndTicks = -1; };
    const progress = () => { const d=head?.media.at(-1); return d ? { sequence:d.sequence, end:d.startTicks+d.durationTicks } : undefined; };
    const markAvailability = (message:string) => {if(userIntentPaused&&!player)positionExpired=true;error=message;failureClass='availability';retryAttempts++;retryAt=now()+3000;if(retryAttempts>=3){const d=progress();exhaustedAt=now();exhaustedSequence=d?.sequence??-1;exhaustedEndTicks=d?.end??-1;} };
    const current = (g: number) => !closed && generation === g && !abort.signal.aborted;
    // An explicit position supersedes only the lookup request belonging to
    // this exact viewer session, after the native assignment succeeds.
    const positionExplicit = (target:number) => {
        const g=generation, selectedHead=head, selectedPlayer=player, request=requestedStart;
        o.element.currentTime=target;
        if (!current(g) || head!==selectedHead || player!==selectedPlayer || requestedStart!==request) return false;
        requestedStart=undefined;
        return true;
    };
    const pump = () => {
        if (working || closed || receivingHeld || positionExpired || error && (retryAttempts >= 3 || now() < retryAt) || !head || head.expiresAtMs <= now() || !head.media.length)
            return;
        working = true;
        const g = generation;
        let failed = false;
        const work=(async () => {
            const h = head!;
            if (!player) {
                requestedStart=o.startSourceSeconds?.();const first = liveAudioTailStart(h,h.profile==='legacy'?LIVE_AUDIO_WINDOW:LIVE_AUDIO_RENDITION_WINDOW,requestedStart,liveAudioReserveSeconds(h.profile));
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
            while (current(g) && !receivingHeld && head && head.epochId === h.epochId) {
                const d = head.media.find(x => x.sequence === next);
                if (!d) {
                    if (head.media[0].sequence > next) {
                        const hasBuffer=player?.snapshot().buffered.some(([a,b])=>o.element.currentTime>=a&&o.element.currentTime<b)??false;
                        if(hasBuffer){markAvailability('Waiting for live sound');}
                        else if(keepLatestWhilePaused||player?.snapshot().intent===true){markAvailability('Waiting for live sound');reset();}
                        else {positionExpired=true;error='Sound fell behind; this position is no longer available. Use Back to sound.';reset();}
                        notify();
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
                    o.element.currentTime=liveReturnPosition(last[0],end,liveAudioReserveSeconds(h.profile));
                }
                if(end!==undefined && end-o.element.currentTime+d.durationTicks/h.map.timescale>29.5){
                    positionExpired=true;error='Sound fell behind; this position is no longer available. Use Back to sound.';reset();notify();return;
                }
                await player!.append('media', d.sequence, bytes);
                if (!current(g))
                    return;
                next++;verifiedMediaObjects++;lastVerifiedAtMs=now();lastVerifiedMonoMs=performance.now();
                verifiedRateWindow.push({bytes:Number.isSafeInteger(d.lengthBytes)&&d.lengthBytes>0?d.lengthBytes:null,duration:d.durationTicks/h.map.timescale});if(verifiedRateWindow.length>12)verifiedRateWindow.shift();
                if(requestedStart!==undefined){const target=presentationTimeFromSource(requestedStart,h.map),ranges=player!.snapshot().buffered;if(ranges.some(([a,b])=>target>=a&&target<b)){o.element.currentTime=target;requestedStart=undefined;}}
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
            if(e instanceof PeerFetchUnavailable){markAvailability(e.message);}
            else {if(userIntentPaused)positionExpired=true;error=e instanceof Error ? e.message : String(e);failureClass='unrecoverable';retryAttempts=3;retryAt=0;joiningLatest=false;reset();}
            notify();
        } }).finally(() => { working = false; if (!failed && !closed && !receivingHeld && head && (g !== generation || !error && next && head.media.some(d => d.sequence === next)))
            pump(); });
        void track(work);
    };
    return {
        /** Only for a verified legacy/main alias with the same source, mapping and init. */
        adoptViewAlias(h:VerifiedAudioView){
            if(closed||!head||head.epochId!==h.epochId||head.recordingId!==h.recordingId||!['legacy','aac96'].includes(head.profile)||!['legacy','aac96'].includes(h.profile)||(['timescale','movieTimescale','editMediaTimeTicks','firstPtsTicks','firstCommonTicks','commonTimescale'] as const).some(k=>head!.map[k]!==h.map[k])||(['kind','track','sequence','mediaStartMs','durationMs','startTicks','durationTicks','mime','codecConfigId','lengthBytes','infoHash','sha256'] as const).some(k=>head!.init[k]!==h.init[k]))return false;
            head=JSON.parse(JSON.stringify(h)) as VerifiedAudioView;lastHeadReceived=now();notify();pump();return true;
        },
        update(h: LiveAudioHead) { this.updateView(verifiedLegacyAudioView(h)); },
        updateView(h: VerifiedAudioView) { if (closed)
            return; if (!head || h.epochId !== head.epochId || h.recordingId!==head.recordingId || h.profile!==head.profile) {
            if (head)
                reset();
            clearFailure();
            lastProgress = 0;
            progressSince = now();
        } head = JSON.parse(JSON.stringify(h)) as VerifiedAudioView; lastHeadReceived = now(); notify(); pump(); },
        tick() { if (!closed) {
            const d=progress();if(!positionExpired && !userIntentPaused && failureClass==='availability' && retryAttempts>=3 && head?.state==='running' && head.expiresAtMs>now() && now()-exhaustedAt>=30000 && d && d.sequence>exhaustedSequence && d.end>exhaustedEndTicks){clearFailure();}
            if (head && head.expiresAtMs > now() && !working) pump();
            notify();
        } },
        /** Explicitly discard an expired or failed position. No sound starts here. */
        rejoin() { if(closed)return false;positionExpired=false;userIntentPaused=false;joiningLatest=true;clearFailure();progressSince=now();reset();notify();pump();return true; },
        play() { return track((async()=>{if (!player)throw Error('Waiting for live sound');keepLatestWhilePaused=false;userIntentPaused=false;await player.play();})()); },
        pause(options?:{keepLatest?:boolean}) { keepLatestWhilePaused=options?.keepLatest===true;userIntentPaused=!keepLatestWhilePaused;if(userIntentPaused&&!player&&!!error)positionExpired=true;player?.pause(); },
        backToLive() { return track((async()=>{if (!head || head.expiresAtMs <= now())
            throw Error('Waiting for live sound');
            if(positionExpired || !player){if(!this.rejoin())throw Error('Live sound cannot be rejoined');const fence=generation,deadline=performance.now()+10000;
                while(current(fence)&&performance.now()<deadline&&(joiningLatest||!player||!player.snapshot().buffered.length))await new Promise(resolve=>setTimeout(resolve,50));
                if(!current(fence))throw Error('Live audio changed while waiting');
            }
            if(joiningLatest||!player)throw Error('Waiting for live sound');const b=player.snapshot().buffered;if(!b.length)throw Error('Waiting for live sound');
            const [start,end]=b[b.length-1];if(!positionExplicit(liveReturnPosition(start,end,liveAudioReserveSeconds(head?.profile))))throw Error('Live audio changed while positioning');keepLatestWhilePaused=false;await player!.play();})()); },
        setReceiving(enabled:boolean){if(typeof enabled!=='boolean')throw Error('Invalid receiving state');if(closed)return;receivingHeld=!enabled;if(enabled)pump();notify();},
        status() {
            const age = head ? Math.max(0, now() - lastHeadReceived) : Infinity;
            const buffered = native?.buffered ?? [], position = o.element.currentTime;
            const containing = Number.isFinite(position)&&position>=0 ? buffered.find(([start, stop]) => position >= start - 0.05 && position < stop) : undefined;
            const contiguousAhead = containing ? Math.max(0, containing[1] - Math.max(containing[0], position)) : 0;
            const last = buffered.at(-1), returnAhead = last ? Math.max(0, last[1] - last[0]) : 0;
            const ended = head?.state === 'ended';
            const startReady = requestedStart===undefined && (contiguousAhead >= liveAudioReserveSeconds(head?.profile) || (ended && contiguousAhead > 0));
            const returnReady = returnAhead >= liveAudioReserveSeconds(head?.profile) || (ended && returnAhead > 0);
            const stalled = !!head && head.state === 'running' && (age > 5000 || progressSince !== undefined && now() - progressSince > 5000);
            const state = !head || head.expiresAtMs <= now() || stalled ? 'waiting' : error || head.state === 'error' ? 'error' : native?.state ?? 'waiting';
            return { epochId: head?.epochId ?? null, positionExpired, joiningLatest,
                verifiedMediaObjects,lastVerifiedAtMs,lastVerifiedMonoMs,verifiedPayloadBytesPerSecond:verifiedRateWindow.length&&verifiedRateWindow.every(v=>v.bytes!==null&&Number.isFinite(v.duration)&&v.duration>0)?verifiedRateWindow.reduce((sum,v)=>sum+v.bytes!,0)/verifiedRateWindow.reduce((sum,v)=>sum+v.duration,0):null,receivingHeld, recordingId: receivedEdgeMs === null ? null : head?.recordingId ?? null, requestedSourcePending:requestedStart!==undefined, actualConfig:null, profile:head?.profile??null, sourceCurrentTime:head&&native&&Number.isFinite(position)&&position>=0?sourceTimeFromPresentation(position,head.map):null, receivedEdgeMs,
                sourceState: head?.state ?? 'unknown', state, failureClass, retryAttempts,
                retryExhausted: retryAttempts >= 3, detail: error || native?.detail || '', headAgeMs: age,
                bufferSeconds: contiguousAhead, startReady, returnReady, startReserveSeconds:liveAudioReserveSeconds(head?.profile), stalled, bytesReceived: receivedBytes,
                rateBitsPerSecond: startedAt && now() > startedAt ? receivedBytes * 8000 / (now() - startedAt) : 0, native };
        },
        seekLatest(){if(!player)return false;const b=player.snapshot().buffered;if(!b.length)return false;const [start,end]=b[b.length-1];return positionExplicit(liveReturnPosition(start,end,liveAudioReserveSeconds(head?.profile)));},
        seekSource(seconds:number){if(!player||!head||!Number.isFinite(seconds))return false;const target=presentationTimeFromSource(seconds,head.map);if(!player.snapshot().buffered.some(([a,b])=>target>=a&&target<b))return false;return positionExplicit(target);},
        close() { closed = true; reset(); head = undefined; notify(); },
        async whenSettled(){while(operations.size)await Promise.allSettled([...operations]);return {pendingOperations:operations.size,verified:!cleanupError,detail:cleanupError};}
    };
}
