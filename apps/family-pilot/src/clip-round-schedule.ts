export type RoundClock = {
    mono: number;
    wall: number;
};
export const ROUND_RECORD_MS = 179000;
export const ROUND_LIMIT_MS = 180000;
export const ROUND_INTERVAL_MS = 300000;
export function roundElapsed(start: RoundClock, now: RoundClock): number {
    return Math.max(0, now.mono - start.mono, now.wall - start.wall);
}
export function recordingDecision(start: RoundClock, now: RoundClock): {
    action: 'wait' | 'finish' | 'overrun';
    delay: number;
} {
    const elapsed = roundElapsed(start, now);
    if (elapsed >= ROUND_LIMIT_MS)
        return { action: 'overrun', delay: 0 };
    if (elapsed >= ROUND_RECORD_MS)
        return { action: 'finish', delay: 0 };
    return { action: 'wait', delay: ROUND_RECORD_MS - elapsed };
}
export function gapDecision(start: RoundClock, now: RoundClock): {
    action: 'wait' | 'start';
    delay: number;
} {
    const monotonic = Math.max(0, now.mono - start.mono);
    if (monotonic < ROUND_INTERVAL_MS)
        return { action: 'wait', delay: ROUND_INTERVAL_MS - monotonic };
    const elapsed = roundElapsed(start, now);
    const remainder = elapsed % ROUND_INTERVAL_MS;
    if (remainder <= 5000)
        return { action: 'start', delay: 0 };
    return { action: 'wait', delay: ROUND_INTERVAL_MS - remainder };
}
