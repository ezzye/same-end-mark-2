/** Contiguous native playout, not encoded retained backlog, controls priority. */
export function retainedNativeHealth(input: {
    begun: boolean;
    positioned: boolean;
    phase: string;
    native: {
        currentTime: number;
        buffered: [
            number,
            number
        ][];
        state: string;
    } | null;
    paused: boolean;
    seeking: boolean;
}) {
    const { native, phase } = input;
    const time = native?.currentTime;
    const range = typeof time === 'number' && Number.isFinite(time) ? (Array.isArray(native?.buffered) ? native.buffered : []).find(([start, end]) => Number.isFinite(start) && Number.isFinite(end) && start <= time && time < end) : undefined;
    const bufferSeconds = range && typeof time === 'number' ? Math.max(0, range[1] - time) : 0;
    const ready = input.begun && input.positioned && !input.seeking && bufferSeconds > 0 && ['ready', 'paused', 'playing'].includes(phase);
    const stalled = input.begun && phase !== 'ended' && (!ready || (phase === 'playing' && (!['playing', 'ending'].includes(native?.state ?? '') || input.paused || input.seeking)));
    return { bufferSeconds, ready, stalled };
}
/** Detect a native clock that has stopped while the app still owns sound. */
export function createRetainedClockHealth(now: () => number = () => performance.now()) {
    let previous: number | undefined, advancedAt: number | undefined;
    return {
        stalled(time: number | undefined, playing: boolean) {
            const at = now();
            if (!playing || !Number.isFinite(time) || !Number.isFinite(at)) {
                previous = undefined;
                advancedAt = undefined;
                return false;
            }
            if (previous === undefined || time! > previous) {
                previous = time;
                advancedAt = at;
                return false;
            }
            if (time! < previous) {
                previous = time;
                advancedAt = at;
                return true;
            }
            return advancedAt !== undefined && at - advancedAt >= 2000;
        },
    };
}

/** A final source announcement does not mean missing final objects arrived. */
export function needsRetainedReception(phase: string): boolean {
    return !['ended', 'error', 'closed'].includes(phase);
}

/** Only a verified receiver end and an audibly committed final cursor are consumed. */
export function retainedTerminalConsumed(status: {
    failed: string | null;
    /** Saved, source-verified terminal position; never a fabricated native EOS. */
    restoredTerminal?: boolean;
    receiver: {phase: string; ledger: {cursor: number | null; receivedEdge: number | null}};
    playback: {phase: string; native: {state: string} | null};
} | undefined): boolean {
    const cursor=status?.receiver.ledger.cursor,edge=status?.receiver.ledger.receivedEdge;
    return !!status && !status.failed && status.receiver.phase==='ended' &&
        (status.restoredTerminal === true || status.playback.phase==='ended' && status.playback.native?.state==='ended') &&
        typeof cursor==='number' && Number.isFinite(cursor) &&
        typeof edge==='number' && Number.isFinite(edge) && cursor===edge;
}


/** Select status evidence only for the exact source attached to this player. */
export function retainedHeadForIdentity<T extends {epochId: string; recordingId?: string; profile?: string}>(
    identity: {recordingId: string; epochId: string; profile: string} | null | undefined,
    heads: (T | null | undefined)[],
): T | undefined {
    if (!identity) return undefined;
    return heads.find((head): head is T => !!head && head.epochId === identity.epochId &&
        (head.recordingId ?? head.epochId) === identity.recordingId &&
        (head.profile ?? 'legacy') === identity.profile) ?? undefined;
}
