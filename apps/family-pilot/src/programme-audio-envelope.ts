/** Per-fragment source ceiling for reserved retained audio. This is not a bandwidth shaper. */
export const PROGRAMME_AUDIO_SOURCE_ENVELOPE = Object.freeze({
    maxBytesPerSecond: 32768,
    burstBytes: 8192,
    maxFragmentBytes: 512 * 1024,
    minFragmentSeconds: 0.5,
    allowTerminalShortFragment: true,
});

export type ProgrammeAudioProfile = 'legacy' | 'aac96' | 'aac48mono';

/** Validate encoded media before it is stored or included in a signed head. */
export function assertProgrammeAudioMediaEnvelope(value: {
    profile: ProgrammeAudioProfile;
    durationTicks: number;
    timescale: number;
    lengthBytes: number;
    previous?: {durationTicks: number; timescale: number};
}): void {
    const {profile, durationTicks, timescale, lengthBytes, previous} = value;
    if (!['legacy', 'aac96', 'aac48mono'].includes(profile) ||
        !Number.isSafeInteger(durationTicks) || durationTicks <= 0 ||
        !Number.isSafeInteger(timescale) || timescale <= 0 || timescale > 1000000 ||
        !Number.isSafeInteger(lengthBytes) || lengthBytes <= 0 || lengthBytes > PROGRAMME_AUDIO_SOURCE_ENVELOPE.maxFragmentBytes ||
        previous !== undefined && (!Number.isSafeInteger(previous.durationTicks) || previous.durationTicks <= 0 ||
            !Number.isSafeInteger(previous.timescale) || previous.timescale <= 0 || previous.timescale > 1000000))
        throw Error('Invalid programme audio envelope input');
    const duration = BigInt(durationTicks), scale = BigInt(timescale), bytes = BigInt(lengthBytes);
    // A short fragment seals this epoch; the next media object must be refused.
    if (previous && BigInt(previous.durationTicks) * 2n < BigInt(previous.timescale))
        throw Error('Programme audio source sealed after short fragment');
    if (bytes * scale > 32768n * duration + 8192n * scale)
        throw Error('Programme audio source envelope exceeded');
}
