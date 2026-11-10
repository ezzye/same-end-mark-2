export type FinishedReason = 'ended' | 'error' | 'skipped' | undefined;

/** Name the sound controlled by every alias, including a paused selection. */
export function soundControlCopy(state: {
    owner: 'live' | 'audio' | 'video' | null;
    pending: 'live' | 'audio' | 'video' | null;
    blocked?: 'live' | 'audio' | 'video' | null;
    selection?: { kind: 'video' | 'audio'; finished?: boolean; sound?: 'recorded' | 'live' };
}, enabled: boolean): { label: string; note: string } {
    const owner = state.owner ?? state.pending;
    const earlier = owner === 'audio' || (owner === null && state.selection?.kind === 'audio' && !state.selection.finished);
    if (state.blocked === 'video' && owner === 'live') return {label: `${enabled ? 'Mute' : 'Enable'} live sound`, note: state.owner === 'live' ? 'Clip sound is blocked. Live sound continues.' : 'Clip sound is blocked. Live sound is starting.'};
    if (state.blocked) return {label: 'Enable sound', note: 'Sound is blocked. Tap to try again when sound is available.'};
    const clip = owner === 'video' || owner === null && state.selection?.kind === 'video' && state.selection.sound === 'recorded' && !state.selection.finished;
    if (clip) return {label: `${enabled ? 'Mute' : 'Enable'} clip sound`, note: 'These controls change the selected clip sound.'};
    return {
        label: `${enabled ? 'Mute' : 'Enable'} ${earlier ? 'earlier audio' : 'live sound'}`,
        note: earlier
            ? 'Earlier video stays muted. These controls change your selected audio clip.'
            : 'Earlier video stays muted. These controls change live sound.',
    };
}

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
