export type FinishedReason = 'ended' | 'error' | 'skipped' | undefined;

/** Describe the completed picture and the observed live audio separately. */
export function finishedPictureStatus(reason: FinishedReason, sound: {
    ownsLive: boolean; muted: boolean; volume: number; paused: boolean; ended: boolean;
    readyState: number; nativeState?: string; sourceState?: string; stalled?: boolean;
}): string {
    const clip = reason === 'error' ? 'Earlier clip unavailable' : reason === 'skipped' ? 'Earlier clip skipped' : 'Earlier clip finished';
    let audio: string;
    if (sound.sourceState === 'ended' && (sound.ended || sound.nativeState === 'ended')) audio = 'shared sound has ended';
    else if (sound.muted || sound.volume === 0) audio = 'sound is muted';
    else if (sound.ownsLive && !sound.paused && !sound.ended && sound.readyState >= 3 && sound.nativeState === 'playing' && !sound.stalled)
        audio = sound.sourceState === 'ended' ? 'final shared sound continues' : 'live sound continues';
    else audio = 'live sound is not currently playing';
    return `${clip} · ${audio}`;
}
