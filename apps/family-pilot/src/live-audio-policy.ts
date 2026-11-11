import { audioDeliverySettings } from '../audio-delivery-policy.mjs';
import type { PeerDeliveryObservation } from './contracts';
import type { AudioRenditionProfile } from './live-audio-rendition-contract';
type Transfer = {
    start: number;
    expected: number;
    bytes: number;
    last: number;
    remoteAt?: number;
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
    mainPayloadBytesPerSecond?: number;
    hasMain: boolean;
    hasSmall: boolean;
    activeSourceState?: string;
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
    private lastValidChoose: number | undefined;
    private lastSwitch = -Infinity;
    private bufferPeak?: {at: number; buffer: number};
    private failures = 0;
    private diagnostic?: {rows: Record<string, unknown>[]; sequence: number; dropped: number; chooseCount: number; lastAt?: number; maxGapMs: number; signature?: string};
    constructor(settings?: unknown, diagnostics = false) { this.settings = audioDeliverySettings(settings); if (diagnostics) this.diagnostic = {rows: [], sequence: 0, dropped: 0, chooseCount: 0, maxGapMs: 0}; }
    private recordDiagnostic(kind: string, extra: Record<string, unknown> = {}) {
        const d = this.diagnostic; if (!d) return;
        const row = {sequence: ++d.sequence, kind, atMs: this.clock, pathEpoch: this.path, highSince: this.highSince ?? null, lastSwitch: Number.isFinite(this.lastSwitch) ? this.lastSwitch : null, failures: this.failures, sampleCount: this.samples.length, freshestEnd: this.samples.length ? this.samples[this.samples.length - 1].end : null, ...extra};
        if (d.rows.length === 64) { d.rows.shift(); d.dropped++; } d.rows.push(row);
    }
    diagnosticSnapshot() { const d = this.diagnostic; return d ? {enabled: true, rows: d.rows.map(row => ({...row})), sequence: d.sequence, dropped: d.dropped, chooseCount: d.chooseCount, maxGapMs: d.maxGapMs} : {enabled: false, rows: [], sequence: 0, dropped: 0, chooseCount: 0, maxGapMs: 0}; }
    resetPath() { const previousHighSince = this.highSince ?? null; this.active.clear(); this.samples = []; this.lowSince = this.highSince = this.lastValidChoose = undefined; this.failures = 0; this.bufferPeak = undefined; if (this.diagnostic) { this.diagnostic.signature = undefined; this.recordDiagnostic('path-reset', {previousHighSince}); } }
    observe(e: PeerDeliveryObservation) {
        if (!Number.isSafeInteger(e.pathEpoch) || e.pathEpoch < 0 || e.pathEpoch < this.path || !time(e.atMs) || e.atMs < this.clock)
            return;
        if (e.pathEpoch > this.path) {
            this.resetPath();
            this.path = e.pathEpoch;
            this.lastId = -1;
            if (this.diagnostic) this.recordDiagnostic('path-changed');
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
        if (e.kind === 'remote-start') {
            if (e.remoteVerifiedBytes !== 0 || transfer.bytes !== 0 || transfer.remoteAt !== undefined) return;
            transfer.remoteAt = e.atMs; transfer.last = e.atMs; return;
        }
        transfer.bytes = e.remoteVerifiedBytes;
        transfer.last = e.atMs;
        if (e.kind === 'progress' && transfer.bytes > 0 && transfer.remoteAt === undefined) transfer.remoteAt = e.atMs;
        if (e.kind === 'progress')
            return;
        if (!['complete', 'failed', 'cancelled'].includes(e.kind))
            return;
        this.active.delete(e.id);
        if (e.kind === 'cancelled')
            return;
        if (e.kind === 'failed') {
            const previousHighSince = this.highSince ?? null;
            this.samples = [];
            this.failures = Math.min(32, this.failures + 1);
            this.highSince = undefined;
            if (this.diagnostic) { this.diagnostic.signature = undefined; this.recordDiagnostic('transfer-failed', {previousHighSince}); }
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
        const previousHighSince = this.highSince ?? null;
        this.lowSince = this.highSince = undefined;
        if (this.diagnostic) { this.diagnostic.signature = undefined; this.recordDiagnostic('switched', {previousHighSince}); }
    } }
    choose(h: Health) {
        const d = this.diagnostic, previousHighSince = this.highSince;
        const result = this.chooseImpl(h);
        if (d) {
            d.chooseCount++;
            if (time(h.atMs) && (d.lastAt === undefined || h.atMs >= d.lastAt)) { if (d.lastAt !== undefined) d.maxGapMs = Math.max(d.maxGapMs, h.atMs - d.lastAt); d.lastAt = h.atMs; }
            const valid = time(h.atMs) && h.atMs >= this.clock && Number.isFinite(h.bufferSeconds) && h.bufferSeconds >= 0 && h.bufferSeconds <= 120 && Number.isFinite(h.mainCostBytesPerSecond) && h.mainCostBytesPerSecond >= 0 && h.mainCostBytesPerSecond <= 2 * 1024 * 1024;
            const capacity = result.capacityBytesPerSecond;
            // Bits identify failed upgrade gates; they are evidence, not policy inputs.
            const reserve = h.bufferSeconds >= this.settings.upBufferSeconds || previousHighSince !== undefined && h.bufferSeconds >= Math.max(1, this.settings.downBufferSeconds - .5);
            const gates = (!valid ? 1 : 0) | (h.profile !== 'aac48mono' ? 2 : 0) | (!h.hasMain ? 4 : 0) | (!h.playing ? 8 : 0) | (h.stalled ? 16 : 0) | (!reserve ? 32 : 0) | (capacity === null || capacity < h.mainCostBytesPerSecond * 1.5 ? 64 : 0) | (h.atMs - this.lastSwitch < this.settings.switchCooldownMs ? 128 : 0) | (h.paused ? 256 : 0) | (h.transitioning ? 512 : 0) | (!this.settings.enabled ? 1024 : 0) | (this.highSince !== undefined && h.bufferSeconds < this.settings.upBufferSeconds ? 2048 : 0);
            const signature = JSON.stringify([result.reason, gates, this.highSince ?? null, h.profile, result.profile]);
            if (signature !== d.signature || previousHighSince !== this.highSince) {
                d.signature = signature;
                this.recordDiagnostic('choose', {atMs: h.atMs, previousHighSince: previousHighSince ?? null, holdAgeMs: this.highSince === undefined || !time(h.atMs) ? null : Math.max(0, h.atMs - this.highSince), reason: result.reason, currentProfile: h.profile, requestedProfile: result.profile, bufferSeconds: h.bufferSeconds, capacityBytesPerSecond: capacity, mainCostBytesPerSecond: h.mainCostBytesPerSecond, playing: h.playing, paused: h.paused, transitioning: h.transitioning, stalled: h.stalled, hasMain: h.hasMain, hasSmall: h.hasSmall, failedUpgradeGates: gates, freshSampleCount: time(h.atMs) ? this.samples.filter(sample => sample.end > h.atMs - this.settings.historyMs).length : 0});
            }
        }
        return result;
    }
    private chooseImpl(h: Health): {
        profile: AudioRenditionProfile;
        reason: string;
        capacityBytesPerSecond: number | null;
    } {
        const current = h.profile === 'aac48mono' ? 'aac48mono' : 'aac96';
        const stay = (reason: string) => ({ profile: current as AudioRenditionProfile, reason, capacityBytesPerSecond: this.capacity(h.atMs) });
        if (!this.settings.enabled)
            return stay('disabled');
        if (!time(h.atMs) || h.atMs < this.clock || !Number.isFinite(h.bufferSeconds) || h.bufferSeconds < 0 || h.bufferSeconds > 120 || !Number.isFinite(h.mainCostBytesPerSecond) || h.mainCostBytesPerSecond < 0 || h.mainCostBytesPerSecond > 2 * 1024 * 1024 || h.mainPayloadBytesPerSecond !== undefined && (!Number.isFinite(h.mainPayloadBytesPerSecond) || h.mainPayloadBytesPerSecond <= 0 || h.mainPayloadBytesPerSecond > 2 * 1024 * 1024)) {
            this.highSince = this.lastValidChoose = undefined;
            this.bufferPeak = undefined;
            return stay('unknown-health');
        }
        if (this.lastValidChoose !== undefined && h.atMs - this.lastValidChoose > this.settings.historyMs)
            this.highSince = undefined;
        this.lastValidChoose = h.atMs;
        this.clock = h.atMs;
        if (!h.profile)
            return { profile: this.settings.initialProfile === 'aac48mono' && h.hasSmall ? 'aac48mono' : 'aac96', reason: 'initial', capacityBytesPerSecond: this.capacity(h.atMs) };
        if (h.paused || h.transitioning) {
            this.lowSince = this.highSince = undefined;
            this.bufferPeak = undefined;
            return stay('intent-or-transition');
        }
        const capacity = this.capacity(h.atMs);
        if (current === 'aac48mono' && h.hasMain && (h.activeSourceState === 'error' || h.activeSourceState === 'ended')) {
            this.highSince = this.lowSince = undefined;
            return {profile: 'aac96', reason: 'healthy-main-fallback', capacityBytesPerSecond: capacity};
        }
        if (current !== 'aac96' || !h.playing || h.stalled) this.bufferPeak = undefined;
        else {
            if (!this.bufferPeak || h.atMs - this.bufferPeak.at > 3000 || h.bufferSeconds > this.bufferPeak.buffer) this.bufferPeak = {at: h.atMs, buffer: h.bufferSeconds};
            const peak = this.bufferPeak, payload = h.mainPayloadBytesPerSecond ?? 12000;
            const overdue = [...this.active.values()].some(transfer => transfer.remoteAt !== undefined && h.atMs >= transfer.remoteAt && h.atMs - transfer.remoteAt <= this.settings.historyMs && h.atMs - transfer.remoteAt > Math.max(500, transfer.expected / payload * 1250));
            if (h.hasSmall && h.bufferSeconds < this.settings.upBufferSeconds && peak.buffer - h.bufferSeconds >= .25 && overdue) {
                this.highSince = this.lowSince = undefined;
                return {profile: 'aac48mono', reason: 'overdue-remote-transfer', capacityBytesPerSecond: capacity};
            }
        }
        const constrained = h.stalled || this.failures >= 2 || h.bufferSeconds < this.settings.downBufferSeconds || capacity !== null && capacity < h.mainCostBytesPerSecond * 1.25;
        if (current === 'aac96' && h.hasSmall && constrained) {
            this.highSince = undefined;
            this.lowSince ??= h.atMs;
            if (h.stalled || h.atMs - this.lowSince >= this.settings.downHoldMs)
                return { profile: 'aac48mono', reason: 'protect-live-audio', capacityBytesPerSecond: capacity };
            return stay('confirming-low-buffer');
        }
        this.lowSince = undefined;
        // Enter at the upper reserve; tolerate short fragment-cadence troughs
        // while capacity remains healthy, but require the upper reserve to switch.
        const reserveForUpgrade = h.bufferSeconds >= this.settings.upBufferSeconds || this.highSince !== undefined && h.bufferSeconds >= Math.max(1, this.settings.downBufferSeconds - .5);
        const headroom = current === 'aac48mono' && h.hasMain && h.playing && !h.stalled && reserveForUpgrade && capacity !== null && capacity >= h.mainCostBytesPerSecond * 1.5 && h.atMs - this.lastSwitch >= this.settings.switchCooldownMs;
        if (!headroom) {
            this.highSince = undefined;
            return stay('retain-current');
        }
        this.highSince ??= h.atMs;
        if (h.atMs - this.highSince < this.settings.upHoldMs)
            return stay('confirming-headroom');
        if (h.bufferSeconds < this.settings.upBufferSeconds)
            return stay('awaiting-upgrade-reserve');
        return { profile: 'aac96', reason: 'sustained-headroom', capacityBytesPerSecond: capacity };
    }
}
