import { createLiveProgrammeAudio } from './live-programme-audio';
import { observeMediaPlaying } from './media-playing-evidence';
import type { AudioRenditionProfile } from './live-audio-rendition-contract';
import type { createLiveAudioRoom } from './live-audio-room';
type Room = ReturnType<typeof createLiveAudioRoom>;
// Keep availability fresh for future upgrades/downgrades; only the selected lanes fetch media.
const AUDIO_METADATA_PROFILES: readonly AudioRenditionProfile[] = Object.freeze(['aac96', 'aac48mono']);
/** Owns at most one modern graph until every cleanup operation is verified. */
export function createAppProgrammeAudioOwner() {
    let leased = false;
    const open = (options: {
        initialProfile: AudioRenditionProfile;
        diagnostics?: boolean;
        current: () => boolean;
        changed: () => void;
        heartbeat?: {setInterval: typeof setInterval; clearInterval: typeof clearInterval};
    }) => {
        if (leased)
            return undefined;
        let context: AudioContext | undefined, controller: ReturnType<typeof createLiveProgrammeAudio> | undefined, room: Room | undefined, observers: ReturnType<typeof observeMediaPlaying>[] = [];
        leased = true;
        const closeContext = (ctx: AudioContext) => { try {
            return Promise.resolve(ctx.close());
        }
        catch (e) {
            return Promise.reject(e);
        } };
        try {
            context = new AudioContext();
            const elements: [
                HTMLAudioElement,
                HTMLAudioElement
            ] = [new Audio(), new Audio()];
            let preferredProfile: AudioRenditionProfile = options.initialProfile;
            controller = createLiveProgrammeAudio({ context, elements, diagnostics: options.diagnostics === true, initialProfile: options.initialProfile, fetch: (view, d, signal) => { if (!room || !options.current())
                    throw Error('Audio room unavailable'); return view.profile === 'legacy' ? room.fetch(d, signal) : room.fetchRendition(view.profile, d, signal); }, subscribe: (_profiles, preferred) => { if (!options.current()) return;
                    preferredProfile = preferred ?? preferredProfile;
                    if (room) room.subscribe([...AUDIO_METADATA_PROFILES], [preferredProfile]); }, onChange: () => { if (options.current())
                    options.changed(); } });
            observers = elements.map(el => observeMediaPlaying(el, () => { if (options.current())
                options.changed(); }));
            let closing: Promise<{
                verified: boolean;
            }> | undefined, unlocking: Promise<void> | undefined, heartbeatTimer: ReturnType<typeof setInterval> | undefined, heartbeatClosed = false;
            const setHeartbeat = options.heartbeat?.setInterval ?? setInterval, clearHeartbeat = options.heartbeat?.clearInterval ?? clearInterval;
            const stopHeartbeat = () => { if (heartbeatTimer !== undefined) { clearHeartbeat(heartbeatTimer); heartbeatTimer = undefined; } };
            const pulse = () => { if (heartbeatClosed || !room || !options.current()) { stopHeartbeat(); return; } controller?.tick(); };
            return { controller, unlock() { if (unlocking)
                    return unlocking; try {
                    const raw = Promise.resolve(context!.resume());
                    unlocking = raw;
                    void raw.then(() => { if (unlocking === raw)
                        unlocking = undefined; }, () => { if (unlocking === raw)
                        unlocking = undefined; });
                    return raw;
                }
                catch (e) {
                    return Promise.reject(e);
                } }, bind(value: Room) { if (heartbeatClosed || !options.current()) return; room = value; value.subscribe([...AUDIO_METADATA_PROFILES], [preferredProfile]); if (!heartbeatClosed && room === value && options.current() && heartbeatTimer === undefined) heartbeatTimer = setHeartbeat(pulse, 200); }, playing() { const i = elements.indexOf(controller!.element()); const status = controller!.status(); return i >= 0 && observers[i].playing && !status.control.muted && status.control.volume > 0 && status.control.automationKnown && status.control.contextState === 'running'; }, close() { if (closing)
                    return closing; heartbeatClosed = true; stopHeartbeat(); const c = controller!, ctx = context!; room = undefined; let error: unknown; try {
                    c.close();
                }
                catch (e) {
                    error = e;
                } for (const observer of observers)
                    try {
                        observer.close();
                    }
                    catch (e) {
                        error ??= e;
                    } const contextClose = closeContext(ctx), resume = unlocking; closing = (async () => { const results = await Promise.allSettled([c.whenSettled(), contextClose, ...(resume ? [resume] : [])]); const verified = !error && results[0].status === 'fulfilled' && results[0].value.verified && results[0].value.pendingOperations === 0 && !results[0].value.pendingTimer && results[1].status === 'fulfilled' && ctx.state === 'closed'; if (verified)
                    leased = false; return { verified }; })(); return closing; } };
        }
        catch (constructionError) {
            try {
                controller?.close();
            }
            catch { }
            for (const observer of observers)
                try {
                    observer.close();
                }
                catch { }
            if (context) {
                const ctx = context;
                void Promise.allSettled([controller?.whenSettled() ?? Promise.resolve({ verified: true }), closeContext(ctx)]).then(r => { if (!(constructionError instanceof AggregateError) && r[0].status === 'fulfilled' && r[0].value.verified && r[1].status === 'fulfilled' && ctx.state === 'closed')
                    leased = false; });
            }
            else
                leased = false;
            return undefined;
        }
    };
    return { open, leased: () => leased };
}

/** Finish primary immediately; optional work retains its own lease until it actually settles. */
export function finishProgrammeAudioCapture(room:Pick<Room,'sourceCaptureId'|'finish'>,recordingId:string,reason:'ended'|'error',slot:{stop:(id:string,reason:'finish'|'cancel')=>Promise<void>}):Promise<void>{
 try{void Promise.resolve(slot.stop(recordingId,reason==='ended'?'finish':'cancel')).catch(()=>{})}catch{/* Optional cleanup does not own primary completion. */}
 if(room.sourceCaptureId()!==recordingId)return Promise.resolve();
 try{return Promise.resolve(room.finish(reason))}catch(e){return Promise.reject(e)}
}
