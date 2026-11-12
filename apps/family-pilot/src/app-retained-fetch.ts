import type { ObjectDescriptorV2 } from './contracts-v2';
import type { createLiveAudioRoom } from './live-audio-room';
type Room = ReturnType<typeof createLiveAudioRoom>;
/** A rendition descriptor must be checked against its own signed profile. */
export function retainedFetch(room: Pick<Room, 'fetch' | 'fetchRendition'>, profile: 'legacy' | 'aac96' | 'aac48mono', descriptor: ObjectDescriptorV2, signal: AbortSignal, onVerifiedRemote?: (current:()=>boolean)=>void) {
    return profile === 'legacy' ? (onVerifiedRemote?room.fetch(descriptor, signal, onVerifiedRemote):room.fetch(descriptor, signal)) : (onVerifiedRemote?room.fetchRendition(profile, descriptor, signal, onVerifiedRemote):room.fetchRendition(profile, descriptor, signal));
}
