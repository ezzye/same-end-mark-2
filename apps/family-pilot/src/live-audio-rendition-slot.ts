import type {AudioSample} from 'mediabunny';
import {randomKey} from './authority';
import {createLiveAudioRenditionSource, type RenditionOptions, type RenditionSnapshot} from './live-audio-rendition-source';
import type {createLiveAudioRoom} from './live-audio-room';

type Room = Pick<ReturnType<typeof createLiveAudioRoom>, 'sourceCaptureId'|'beginRendition'|'publishRendition'|'finishRendition'>;
type Source = ReturnType<typeof createLiveAudioRenditionSource>;
type Lease = {room: Room; recordingId: string; constructed: Promise<void>; constructionStarted: boolean; source?: Source; stopping?: Promise<void>; state?: RenditionSnapshot; detail?: string};
type Options = {changed?: () => void; createSource?: (options: RenditionOptions) => Source; epoch?: () => string};

/** One optional encoder across capture and room replacements. Unknown cleanup retains its lease. */
export function createLiveAudioRenditionSlot(options: Options = {}) {
    let lease: Lease | undefined;
    const notify = () => { try { options.changed?.(); } catch { } };
    const owned = (entry: Lease) => lease === entry && entry.room.sourceCaptureId() === entry.recordingId;
    const releaseVerified = (entry: Lease, state: RenditionSnapshot) => {
        entry.state = state;
        if (state.cleanup?.verified && lease === entry) lease = undefined;
        notify();
    };
    const begin = (room: Room, recordingId: string) => {
        if (lease || room.sourceCaptureId() !== recordingId) return false;
        let constructionDone!: () => void;
        const entry: Lease = {room, recordingId, constructed: new Promise<void>(resolve => { constructionDone = resolve; }), constructionStarted: false};
        lease = entry;
        try {
            room.beginRendition('aac48mono', (options.epoch ?? randomKey)());
            if (entry.stopping) return false;
            entry.constructionStarted = true;
            entry.source = (options.createSource ?? createLiveAudioRenditionSource)({
                onObject: async object => {
                    if (!owned(entry)) throw Error('Optional audio capture replaced');
                    await room.publishRendition('aac48mono', object);
                },
                onState: state => { entry.state = state; notify(); }
            });
            void entry.source.whenSettled().then(state => {
                if (entry.stopping) { entry.state = state; notify(); }
                else releaseVerified(entry, state);
            }, error => {
                entry.detail = error instanceof Error ? error.message : String(error); notify();
            });
            notify();
            return true;
        } catch (error) {
            entry.detail = error instanceof Error ? error.message : String(error);
            // A factory that throws after invocation has unknown cleanup.
            if (!entry.constructionStarted && lease === entry) lease = undefined;
            notify();
            return false;
        } finally { constructionDone(); }
    };
    const tap = (recordingId: string, sample: AudioSample) => {
        const entry = lease;
        if (!entry || entry.recordingId !== recordingId || entry.stopping || !owned(entry)) return;
        try { entry.source?.tap(sample); } catch { /* Optional work cannot fail the primary. */ }
    };
    const stop = (recordingId: string, reason: 'finish'|'cancel' = 'finish'): Promise<void> => {
        const entry = lease;
        if (!entry || entry.recordingId !== recordingId) return Promise.resolve();
        if (entry.stopping) return entry.stopping;
        entry.stopping = (async () => {
            try {
                await entry.constructed;
                if (!entry.source) {
                    if (!entry.constructionStarted && lease === entry) lease = undefined;
                    notify(); return;
                }
                const state = await entry.source!.stop(reason);
                entry.state = state;
                if (reason === 'finish' && state.state === 'finished' && owned(entry))
                    await entry.room.finishRendition('aac48mono', 'ended');
                releaseVerified(entry, state);
            } catch (error) {
                entry.detail = error instanceof Error ? error.message : String(error);
                if (entry.state?.cleanup?.verified) releaseVerified(entry, entry.state);
                else notify();
            }
        })();
        return entry.stopping;
    };
    return {
        begin, tap, stop,
        cancel() { return lease ? stop(lease.recordingId, 'cancel') : Promise.resolve(); },
        status() { return lease ? {leased: true, recordingId: lease.recordingId, stopping: !!lease.stopping,
            state: lease.state ? {...lease.state, cleanup: lease.state.cleanup ? {...lease.state.cleanup} : undefined} : undefined,
            detail: lease.detail ?? null} : {leased: false}; }
    };
}
