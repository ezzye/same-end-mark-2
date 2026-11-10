import type { ObjectDescriptorV2 } from './contracts-v2';
import type { createLiveAudioRoom } from './live-audio-room';
type Room = ReturnType<typeof createLiveAudioRoom>;
/** A rendition descriptor must be checked against its own signed profile. */
export function retainedFetch(room: Pick<Room, 'fetch' | 'fetchRendition'>, profile: 'legacy' | 'aac96' | 'aac48mono', descriptor: ObjectDescriptorV2, signal: AbortSignal) {
    return profile === 'legacy' ? room.fetch(descriptor, signal) : room.fetchRendition(profile, descriptor, signal);
}
