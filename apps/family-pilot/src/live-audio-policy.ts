import { audioDeliverySettings } from '../audio-delivery-policy.mjs';
import type { PeerDeliveryObservation } from './contracts';
import type { AudioRenditionProfile } from './live-audio-rendition-contract';
type Transfer = {
    start: number;
    expected: number;
    bytes: number;
    last: number;
};
type Sample = {
    start: number;
    end: number;
    bytes: number;
};
type Health = {
    atMs: number;
    profile: AudioRenditionProfile | 'legacy' | null;
    bufferSeconds: number;
    stalled: boolean;
    playing: boolean;
    paused: boolean;
    transitioning: boolean;
    mainCostBytesPerSecond: number;
    hasMain: boolean;
    hasSmall: boolean;
};
const time = (v: number) => Number.isFinite(v) && v >= 0;
const bytes = (v: number) => Number.isSafeInteger(v) && v >= 0;
/** Receiver-local evidence. Completed remote transfers measure effective delivery, not ISP line capacity. */
export class LiveAudioRenditionPolicy {
    readonly settings: ReturnType<typeof audioDeliverySettings>;
    private active = new Map<number, Transfer>();
    private samples: Sample[] = [];
    private path = -1;
    private lastId = -1;
    private clock = 0;
    private lowSince: number | undefined;
    private highSince: number | undefined;
    private lastSwitch = -Infinity;
    private failures = 0;
    constructor(settings?: unknown) { this.settings = audioDeliverySettings(settings); }
    resetPath() { this.active.clear(); this.samples = []; this.lowSince = this.highSince = undefined; this.failures = 0; }
    observe(e: PeerDeliveryObservation) {
        if (!Number.isSafeInteger(e.pathEpoch) || e.pathEpoch < 0 || e.pathEpoch < this.path || !time(e.atMs) || e.atMs < this.clock)
            return;
        if (e.pathEpoch > this.path) {
            this.resetPath();
            this.path = e.pathEpoch;
            this.lastId = -1;
        }
        this.clock = e.atMs;
        if (e.kind === 'path-reset')
            return;
        if (!bytes(e.id) || !time(e.startedAtMs) || e.startedAtMs > e.atMs || !bytes(e.expectedBytes) || !e.expectedBytes || e.expectedBytes > 2 * 1024 * 1024 || !bytes(e.remoteVerifiedBytes) || e.remoteVerifiedBytes > e.expectedBytes)
            return;
        if (e.kind === 'start') {
            if (e.id <= this.lastId || this.active.size >= 32 || e.remoteVerifiedBytes !== 0)
                return;
            this.lastId = e.id;
            this.active.set(e.id, { start: e.startedAtMs, expected: e.expectedBytes, bytes: 0, last: e.atMs });
            return;
        }
        const transfer = this.active.get(e.id);
        if (!transfer || transfer.start !== e.startedAtMs || transfer.expected !== e.expectedBytes || e.atMs < transfer.last || e.remoteVerifiedBytes < transfer.bytes)
            return;
        transfer.bytes = e.remoteVerifiedBytes;
        transfer.last = e.atMs;
        if (e.kind === 'progress')
            return;
        if (!['complete', 'failed', 'cancelled'].includes(e.kind))
            return;
        this.active.delete(e.id);
        if (e.kind === 'cancelled')
            return;
        if (e.kind === 'failed') {
            this.samples = [];
            this.failures = Math.min(32, this.failures + 1);
            this.highSince = undefined;
            return;
        }
        if (transfer.bytes <= 0 || e.atMs <= transfer.start)
            return;
        this.samples = [...this.samples.filter(s => s.end > e.atMs - this.settings.historyMs), { start: transfer.start, end: e.atMs, bytes: transfer.bytes }].slice(-128);
        this.failures = 0;
    }
    capacity(atMs: number) {
        if (!time(atMs) || atMs < this.clock)
            return null;
        const samples = this.samples.filter(s => s.end > atMs - this.settings.historyMs);
        const total = samples.reduce((sum, s) => sum + s.bytes, 0);
        if (samples.length < this.settings.minObjects || total < 32768)
            return null;
        const intervals = samples.map(s => ({ start: s.start, end: s.end })).sort((a, b) => a.start - b.start);
        let elapsed = 0, start = intervals[0].start, end = intervals[0].end;
        for (const interval of intervals.slice(1)) {
            if (interval.start <= end)
                end = Math.max(end, interval.end);
            else {
                elapsed += end - start;
                start = interval.start;
                end = interval.end;
            }
        }
        elapsed += end - start;
        // Enough verified remote bytes delivered faster than the observation
        // floor still prove a conservative lower bound. They are not no evidence.
        return total * 1000 / Math.max(250, elapsed);
    }
    switched(atMs: number) { if (time(atMs) && atMs >= this.clock) {
        this.clock = atMs;
        this.lastSwitch = atMs;
        this.lowSince = this.highSince = undefined;
    } }
    choose(h: Health): {
        profile: AudioRenditionProfile;
        reason: string;
        capacityBytesPerSecond: number | null;
    } {
        const current = h.profile === 'aac48mono' ? 'aac48mono' : 'aac96';
        const stay = (reason: string) => ({ profile: current as AudioRenditionProfile, reason, capacityBytesPerSecond: this.capacity(h.atMs) });
        if (!this.settings.enabled)
            return stay('disabled');
        if (!time(h.atMs) || h.atMs < this.clock || !Number.isFinite(h.bufferSeconds) || h.bufferSeconds < 0 || h.bufferSeconds > 120 || !Number.isFinite(h.mainCostBytesPerSecond) || h.mainCostBytesPerSecond < 0 || h.mainCostBytesPerSecond > 2 * 1024 * 1024)
            return stay('unknown-health');
        this.clock = h.atMs;
        if (!h.profile)
            return { profile: this.settings.initialProfile === 'aac48mono' && h.hasSmall ? 'aac48mono' : 'aac96', reason: 'initial', capacityBytesPerSecond: this.capacity(h.atMs) };
        if (h.paused || h.transitioning) {
            this.lowSince = this.highSince = undefined;
            return stay('intent-or-transition');
        }
        const capacity = this.capacity(h.atMs);
        const constrained = h.stalled || this.failures >= 2 || h.bufferSeconds < this.settings.downBufferSeconds || capacity !== null && capacity < h.mainCostBytesPerSecond * 1.25;
        if (current === 'aac96' && h.hasSmall && constrained) {
            this.highSince = undefined;
            this.lowSince ??= h.atMs;
            if (h.stalled || h.atMs - this.lowSince >= this.settings.downHoldMs)
                return { profile: 'aac48mono', reason: 'protect-live-audio', capacityBytesPerSecond: capacity };
            return stay('confirming-low-buffer');
        }
        this.lowSince = undefined;
        // Enter at the upper reserve, then tolerate the normal head/fragment cadence
        // until the protective lower reserve is crossed. Capacity still stays fresh.
        const reserveForUpgrade = h.bufferSeconds >= this.settings.upBufferSeconds || this.highSince !== undefined && h.bufferSeconds >= this.settings.downBufferSeconds;
        const headroom = current === 'aac48mono' && h.hasMain && h.playing && !h.stalled && reserveForUpgrade && capacity !== null && capacity >= h.mainCostBytesPerSecond * 1.5 && h.atMs - this.lastSwitch >= this.settings.switchCooldownMs;
        if (!headroom) {
            this.highSince = undefined;
            return stay('retain-current');
        }
        this.highSince ??= h.atMs;
        return h.atMs - this.highSince >= this.settings.upHoldMs ? { profile: 'aac96', reason: 'sustained-headroom', capacityBytesPerSecond: capacity } : stay('confirming-headroom');
    }
}
