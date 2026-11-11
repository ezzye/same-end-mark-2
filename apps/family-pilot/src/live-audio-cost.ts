import type { AudioRenditionProfile } from './live-audio-rendition-contract';
type Control = {
    atMs: number;
    bytes: number;
};
const WINDOW_MS = 10000, MAX_CHARGES = 256;
/** Actual received audio-control payload. A 1.5x allowance elsewhere covers unmeasured transport overhead. */
export class LiveAudioControlCost {
    private charges: Control[] = [];
    private firstAt: number | undefined;
    private clock = 0;
    private overflowAt = -Infinity;
    record(bytes: number, atMs: number) {
        if (!Number.isSafeInteger(bytes) || bytes < 1 || bytes > 4096 || !Number.isFinite(atMs) || atMs < this.clock)
            return;
        this.clock = atMs;
        this.firstAt ??= atMs;
        this.charges = this.charges.filter(c => c.atMs > atMs - WINDOW_MS);
        if (this.charges.length >= MAX_CHARGES) {
            this.overflowAt = atMs;
            this.charges.shift();
        }
        this.charges.push({ atMs, bytes });
    }
    reset() { this.charges = []; this.firstAt = undefined; this.overflowAt = -Infinity; }
    estimate(atMs: number) {
        if (!Number.isFinite(atMs) || atMs < this.clock || this.firstAt === undefined || atMs - this.firstAt < 3000 || atMs - this.overflowAt <= WINDOW_MS)
            return null;
        const entries = this.charges.filter(c => c.atMs > atMs - WINDOW_MS);
        if (entries.length < 3 || atMs - entries.at(-1)!.atMs > 5000)
            return null;
        let peak = 0;
        for (let i = 0; i < entries.length; i++) {
            let bytes = 0;
            for (let j = i; j < entries.length && entries[j].atMs - entries[i].atMs < 1000; j++)
                bytes += entries[j].bytes;
            peak = Math.max(peak, bytes);
        }
        return Math.max(1024, peak, entries.reduce((sum, c) => sum + c.bytes, 0) * 1000 / Math.min(WINDOW_MS, atMs - this.firstAt));
    }
}
/** Local append evidence, not a claim about nominal bitrate or link capacity. */
export type LiveAudioCostEvidence = {
    profile: AudioRenditionProfile;
    verifiedMediaObjects: number;
    payloadBytesPerSecond: number;
    controlBytesPerSecond: number;
    atMs: number;
    transitioning: boolean;
};
export function liveAudioCostReserve(evidence: LiveAudioCostEvidence, atMs: number): number | undefined {
    const e = evidence;
    if (!e || !['aac96', 'aac48mono'].includes(e.profile) || !Number.isSafeInteger(e.verifiedMediaObjects) || e.verifiedMediaObjects < 3 ||
        !Number.isFinite(atMs) || atMs < 0 || !Number.isFinite(e.atMs) || e.atMs < 0 || e.atMs > atMs || atMs - e.atMs > 5000 || typeof e.transitioning !== 'boolean' ||
        !Number.isFinite(e.payloadBytesPerSecond) || e.payloadBytesPerSecond <= 0 || e.payloadBytesPerSecond > 2 * 1024 * 1024 ||
        !Number.isFinite(e.controlBytesPerSecond) || e.controlBytesPerSecond < 1024 || e.controlBytesPerSecond > 2 * 1024 * 1024)
        return undefined;
    // The requested profile is only a conservative floor. Actual verified bytes
    // can raise it; a quality label alone can never lower the legacy reserve.
    const floor = e.profile === 'aac48mono' ? 6000 : 12000;
    return Math.ceil((Math.max(floor, e.payloadBytesPerSecond) + e.controlBytesPerSecond + (e.transitioning ? 12000 : 0)) * 1.5);
}
