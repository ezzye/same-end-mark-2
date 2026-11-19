export type RoundClock = {
    mono: number;
    wall: number;
};
export function roundElapsed(start: RoundClock, now: RoundClock): number {
    return Math.max(0, now.mono - start.mono, now.wall - start.wall);
}
