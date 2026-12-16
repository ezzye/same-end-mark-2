export type FinishedReason = 'ended' | 'error' | 'skipped' | undefined;

/** Sound is one preference shared by the source and all clips. */
export function soundControlCopy(state: {
    owner: 'live' | 'audio' | 'video' | null;
    pending: 'live' | 'audio' | 'video' | null;
    blocked?: 'live' | 'audio' | 'video' | null;
    selection?: { kind: 'video' | 'audio'; finished?: boolean; sound?: 'recorded' | 'live' };
}, enabled: boolean): { label: string; note: string } {
    if (state.blocked) return {label: 'Enable sound', note: state.blocked === 'video' && state.owner === 'live'
        ? 'Clip sound is blocked. Tap to retry. Sound is a preference for the whole stream.'
        : 'Sound is blocked. Tap to try again. Sound is a preference for the whole stream.'};
    const source = state.owner === 'video' ? 'clip sound' : state.owner === 'audio' ? 'earlier audio' : state.owner === 'live' ? 'buffered source sound' : null;
    const pending = state.pending === 'video' ? 'clip sound' : state.pending === 'audio' ? 'earlier audio' : state.pending === 'live' ? 'buffered source sound' : null;
    return {label: enabled ? 'Mute sound' : 'Enable sound', note: `Sound applies to the whole stream.${source ? ` Selected sound: ${source}.` : pending ? ` Preparing ${pending}.` : ''}`};
}

/** Only describe clip sound as playing when the current native playback is evidenced. */
export function playingPictureStatus(sound: {owner: string | null; enabled: boolean; muted: boolean; volume: number; observedPlaying: boolean}, fallback: string, pictureOnly = false): string {
    if (pictureOnly && sound.owner !== 'live') return 'Earlier clip playing · no sound in this clip';
    if (sound.owner !== 'video') return `Earlier clip playing · ${fallback}`;
    if (!sound.enabled || sound.muted || sound.volume <= 0) return 'Earlier clip playing · sound is muted';
    return sound.observedPlaying ? 'Earlier clip playing · clip sound playing' : 'Earlier clip playing · clip sound is not currently playing';
}

/** Return wording follows the active playback implementation, including the final tail. */
export function returnToSoundCopy(retained: boolean, ended: boolean, consumed: boolean, decodable: boolean, expired: boolean): {label: string; note: string} {
    if (consumed) return {label: 'Back to stream', note: 'Shared sound has ended. Back to stream leaves the highlight; new sound may be shared later.'};
    const label = ended && decodable ? 'Back to final sound' : 'Back to sound';
    if (retained) return {label, note: expired ? 'Your saved sound position is no longer available.' : 'Returns to your saved sound position when available.'};
    return {label, note: 'Returns near the latest playable sound received and may jump ahead.'};
}

export type SourceSoundStatus = {
    ownsLive: boolean; muted: boolean; volume: number; paused: boolean; ended: boolean;
    readyState: number; nativeState?: string; sourceState?: string; stalled?: boolean; observedPlaying: boolean;
};

/** Describe observed source sound without assuming an owner is audible. */
export function sourceSoundStatus(sound: SourceSoundStatus): string {
    if (sound.sourceState === 'ended' && (sound.ended || sound.nativeState === 'ended')) return 'shared sound has ended';
    if (sound.muted || sound.volume === 0) return 'sound is muted';
    if (sound.ownsLive && !sound.paused && !sound.ended && sound.readyState >= 3 && sound.nativeState === 'playing' && !sound.stalled && sound.observedPlaying)
        return sound.sourceState === 'ended' ? 'final shared sound continues' : 'buffered source sound continues';
    return 'source sound is not currently playing';
}

/** Describe the completed picture and the observed source audio separately. */
export function finishedPictureStatus(reason: FinishedReason, sound: SourceSoundStatus, pictureOnly = false): string {
    const clip = reason === 'error' ? 'Earlier clip unavailable' : reason === 'skipped' ? 'Earlier clip skipped' : 'Earlier clip finished';
    if (pictureOnly && !sound.ownsLive) return clip + ' · no sound in this clip';
    return `${clip} · ${sourceSoundStatus(sound)}`;
}

/** Ownership alone is not evidence that earlier audio is audible. */
export function earlierAudioStatus(enabled: boolean, observedPlaying: boolean): string {
    return !enabled ? 'Sound is muted' : observedPlaying ? 'Earlier audio playing' : 'Earlier audio is not currently playing';
}
