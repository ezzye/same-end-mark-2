/** Conservative admission of whole peer media objects, not an ISP capacity test.
 * All times use the observer's monotonic performance.now() clock, and sizes are bytes.
 */
import type {PeerDeliveryObservation} from './contracts';
export type DeliveryObservation = PeerDeliveryObservation;
type Transfer = {start: number; last: number; expected: number; bytes: number};
type Sample = {start: number; end: number; bytes: number};
type Charge = {at: number; bytes: number};
type Reservation = {bytes: number; debit: number; begun: boolean; charge?: Charge};

// These are engineering bounds, not claims about link capacity. The admission
// ceiling counts whole requested objects (not protocol overhead or wire bytes).
const WINDOW = 300_000, HARD = 30 * 1024 * 1024, INITIAL = 512 * 1024;
const FALLBACK_MAX = 256 * 1024, VIDEO_PROBE_MAX = 3 * 1024 * 1024;
const FALLBACK_PROBE_MS = 30_000, AUDIO_PROBE_MS = 60_000, VIDEO_PROBE_MS = 120_000;
const MAX_ACTIVE = 64, MAX_HISTORY = 128, STALL = 15_000, RATE_TTL = 180_000;
// Clips may arrive later in the timeline; targets bound delay rather than require live playback.
const VIDEO_TARGET_SECONDS = 180, AUDIO_TARGET_SECONDS = 180, IMAGE_TARGET_SECONDS = 60;
// Fast tiny completions are too short to estimate alone; group real bytes over a
// short elapsed interval. Slow tiny completions still signal a downshift.
const MICRO_BYTES = 32 * 1024, MICRO_EVIDENCE = 64 * 1024, MICRO_WINDOW = 10_000;
const validTime = (n: number) => Number.isFinite(n) && n >= 0;
const validBytes = (n: number) => Number.isSafeInteger(n) && n >= 0;

export class AdaptiveDeliveryPolicy {
  private active = new Map<number, Transfer>();
  private samples: Sample[] = [];
  private microSamples: Sample[] = [];
  private charges: Charge[] = [];
  private reservations = new Map<number, Reservation>();
  private nextReservation = 1;
  private generation = 0;
  private epoch = -1;
  private highestStartedId = -1;
  private clock = 0;
  private tokens = INITIAL;
  private tokenAt = 0;
  private rate = 0;
  private confidence = 0;
  private largestSuccess = 0;
  private lastSuccess = -Infinity;
  private lastVideoProbe = -Infinity;
  private lastFallbackProbe = -Infinity;
  private lastAudioProbe = -Infinity;
  private overshot = false;

  /** Full new-room reset only. Old sinks remain invalid after this reset. */
  reset() {
    this.resetMeasurementGeneration();
    this.charges = []; this.reservations.clear();
    this.clock = 0; this.tokenAt = 0; this.tokens = INITIAL;
    this.lastVideoProbe = this.lastFallbackProbe = this.lastAudioProbe = -Infinity; this.overshot = false;
  }
  /** New engine: preserve all admissions, reservations, token state and cooldowns. */
  resetMeasurementGeneration() {
    this.generation++;
    this.epoch = -1; this.highestStartedId = -1; this.active.clear(); this.samples = []; this.microSamples = [];
    this.rate = 0; this.confidence = 0; this.largestSuccess = 0; this.lastSuccess = -Infinity;
    this.tokens = Math.min(this.tokens, INITIAL); this.tokenAt = this.clock;
  }
  generationSink() {
    const generation = this.generation;
    return {generation, consume: (e: DeliveryObservation) => {
      if (generation === this.generation) this.consume(e);
    }};
  }
  private refill(at: number) {
    const freshUntil = Math.min(at, this.lastSuccess + RATE_TTL);
    const freshMs = Math.max(0, freshUntil - this.tokenAt);
    this.tokens = Math.min(HARD, this.tokens + this.rate * 0.5 * freshMs / 1000);
    this.tokenAt = Math.max(this.tokenAt, at);
  }
  private clearPath(epoch: number) {
    this.epoch = epoch; this.active.clear(); this.samples = []; this.microSamples = [];
    this.rate = 0; this.confidence = 0; this.largestSuccess = 0; this.lastSuccess = -Infinity;
    this.tokens = Math.min(this.tokens, INITIAL);
  }
  private consume(e: DeliveryObservation) {
    if (!Number.isSafeInteger(e.pathEpoch) || e.pathEpoch < 0 || !validTime(e.atMs) ||
        e.pathEpoch < this.epoch || e.atMs < this.clock) return;
    this.refill(e.atMs);
    if (e.kind === 'path-reset') {
      if (e.pathEpoch > this.epoch) this.clearPath(e.pathEpoch);
      this.clock = e.atMs;
      return;
    }
    if (e.pathEpoch > this.epoch) this.clearPath(e.pathEpoch);
    if (!Number.isSafeInteger(e.id) || e.id < 0 || !validTime(e.startedAtMs) || e.startedAtMs > e.atMs ||
        !validBytes(e.expectedBytes) || !validBytes(e.remoteVerifiedBytes) || e.remoteVerifiedBytes > e.expectedBytes) return;
    this.clock = e.atMs;
    if (e.kind === 'start') {
      if (e.id <= this.highestStartedId || this.active.size >= MAX_ACTIVE || e.remoteVerifiedBytes !== 0 || !e.expectedBytes) return;
      this.highestStartedId = e.id;
      this.active.set(e.id, {start:e.startedAtMs, last:e.atMs, expected:e.expectedBytes, bytes:0});
      return;
    }
    const t = this.active.get(e.id);
    if (!t || e.startedAtMs !== t.start || e.expectedBytes !== t.expected || e.atMs < t.last || e.remoteVerifiedBytes < t.bytes) return;
    t.last = e.atMs; t.bytes = e.remoteVerifiedBytes;
    if (e.kind === 'progress') {
      if (e.atMs - t.start >= 5000 && this.rate > 0)
        this.rate = Math.min(this.rate, t.bytes * 1000 / (e.atMs - t.start));
      return;
    }
    if (e.kind !== 'complete' && e.kind !== 'failed') return;
    this.active.delete(e.id);
    if (e.kind === 'failed') { this.rate *= 0.5; this.confidence = 0; this.samples = []; this.microSamples = []; return; }
    if (!t.bytes || e.atMs <= t.start) return;
    if (Number.isFinite(this.lastSuccess) && e.atMs - this.lastSuccess >= RATE_TTL) {
      this.rate = 0; this.confidence = 0; this.largestSuccess = 0; this.samples = []; this.microSamples = [];
    }
    const current = {start:t.start, end:e.atMs, bytes:t.bytes};
    if (t.bytes < MICRO_BYTES && e.atMs - t.start < 1000) {
      this.microSamples = [...this.microSamples.filter(s => s.end > e.atMs - MICRO_WINDOW), current].slice(-MAX_HISTORY);
      const bytes = this.microSamples.reduce((n,s) => n+s.bytes, 0);
      if (bytes < MICRO_EVIDENCE) return;
      // Count overlapping transfer time once; credited fragments are removed so
      // their bytes cannot strengthen a later batch a second time.
      const intervals = this.microSamples.map(s=>({start:s.start,end:s.end})).sort((a,b)=>a.start-b.start);
      let union=0, start=intervals[0].start, end=intervals[0].end;
      for (const interval of intervals.slice(1)) {
        if (interval.start<=end) end=Math.max(end,interval.end);
        else { union+=end-start; start=interval.start; end=interval.end; }
      }
      union+=end-start;
      const aggregate = bytes * 1000 / Math.max(1000,union);
      // A sub-second batch has too little duration to lower an established rate.
      this.rate = this.rate ? (union>=1000 && aggregate<this.rate ? aggregate : Math.max(this.rate, this.rate*0.5 + aggregate*0.5)) : aggregate;
      this.confidence = Math.min(3, this.confidence+1);
      this.largestSuccess = Math.max(this.largestSuccess, bytes); this.lastSuccess = e.atMs;
      this.microSamples = [];
      return;
    }
    // Combine overlapping completions over union time; do not sum individual rates.
    // Non-overlapping old samples do not poison recovery from a changed link.
    const group = [current, ...this.samples.filter(s => s.start < current.end && s.end > current.start)];
    const start = Math.min(...group.map(s => s.start)), end = Math.max(...group.map(s => s.end));
    const measured = group.reduce((n,s) => n+s.bytes, 0) * 1000 / Math.max(1000,end-start);
    this.samples = [...this.samples.filter(s => s.end > e.atMs - RATE_TTL),current].slice(-MAX_HISTORY);
    this.rate = this.rate ? (measured < this.rate ? measured : this.rate * 0.5 + measured * 0.5) : measured;
    this.confidence = Math.min(3, this.confidence + 1);
    this.largestSuccess = Math.max(this.largestSuccess, t.bytes); this.lastSuccess = e.atMs;
  }
  snapshot(now: number) {
    const at = validTime(now) ? Math.max(this.clock, now) : this.clock;
    this.refill(at); this.clock = at;
    this.charges = this.charges.filter(s => s.at > at - WINDOW || [...this.reservations.values()].some(r => r.charge === s));
    const age = at - this.lastSuccess;
    let estimated = age >= RATE_TTL ? 0 : this.rate;
    for (const t of this.active.values()) if (at - t.last >= STALL && at - t.start >= STALL)
      estimated = Math.min(estimated, t.bytes * 1000 / (at - t.start));
    const confidence = age >= RATE_TTL ? 0 : this.confidence;
    const allowanceBytes = Math.min(HARD, Math.max(INITIAL, Math.floor(estimated * 300 * 0.5)));
    this.tokens = Math.min(this.tokens, allowanceBytes);
    const usedBytes = this.charges.reduce((n,s) => n+s.bytes,0);
    const reservedBytes = [...this.reservations.values()].reduce((n,r) => n+(r.begun?0:r.bytes),0);
    return {estimatedBytesPerSecond:estimated, allowanceBytes, availableBytes:Math.floor(this.tokens), usedBytes,
      reservedBytes, confidence, blocked:this.overshot};
  }
  decide(input: {kind:'video'|'audio'|'image'; bytes:number; local:boolean; atMs:number}):
    {allowed:boolean; reason:string; retryAtMs:number; reservationId?:number; probeTimeoutMs?:number} {
    const s = this.snapshot(input.atMs), now = this.clock;
    if (!validTime(input.atMs) || input.atMs < now || !validBytes(input.bytes) || !input.bytes ||
        !['video','audio','image'].includes(input.kind)) return {allowed:false,reason:'invalid-input',retryAtMs:now};
    if (input.local) return {allowed:true,reason:'local-cache',retryAtMs:now};
    if (this.overshot) return {allowed:false,reason:'admission-overshoot',retryAtMs:Infinity};
    if (this.reservations.size >= MAX_ACTIVE) return {allowed:false,reason:'reservation-limit',retryAtMs:now+1000};
    // Never reuse identifiers, including across reset; fail closed at integer exhaustion.
    if (!Number.isSafeInteger(this.nextReservation)) return {allowed:false,reason:'reservation-id-exhausted',retryAtMs:Infinity};
    if (input.bytes > HARD-s.usedBytes-s.reservedBytes) {
      if (input.bytes > HARD) return {allowed:false,reason:'hard-limit',retryAtMs:Infinity};
      const expiry = this.charges.length ? Math.min(...this.charges.map(c => c.at+WINDOW)) : now+1000;
      return {allowed:false,reason:'hard-limit',retryAtMs:Math.max(now+1000,expiry)};
    }
    const fallback = input.kind !== 'video';
    const targetSeconds = input.kind === 'video' ? VIDEO_TARGET_SECONDS :
      input.kind === 'audio' ? AUDIO_TARGET_SECONDS : IMAGE_TARGET_SECONDS;
    const timely = s.estimatedBytesPerSecond > 0 && input.bytes / s.estimatedBytesPerSecond <= targetSeconds;
    const normal = input.bytes <= s.availableBytes && (fallback
      ? (timely || (!s.confidence && input.bytes <= FALLBACK_MAX))
      : (timely && (s.confidence >= 2 || (s.confidence >= 1 && this.largestSuccess >= 64*1024))));
    const probeAt = input.kind === 'image' ? this.lastFallbackProbe+FALLBACK_PROBE_MS : input.kind === 'audio' ? this.lastAudioProbe+AUDIO_PROBE_MS : this.lastVideoProbe+VIDEO_PROBE_MS;
    const probeMax = input.kind === 'image' ? FALLBACK_MAX : VIDEO_PROBE_MAX;
    let reason = 'measured-delivery';
    if (!normal) {
      if (input.bytes <= probeMax && now >= probeAt) {
        reason = 'recovery-probe';
        if (input.kind === 'image') this.lastFallbackProbe=now; else if (input.kind === 'audio') this.lastAudioProbe=now; else this.lastVideoProbe=now;
      } else {
        const deficit = Math.max(0,input.bytes-s.availableBytes);
        const canBecomeNormal = fallback ? (timely || (!s.confidence && input.bytes <= FALLBACK_MAX))
          : (timely && (s.confidence >= 2 || (s.confidence >= 1 && this.largestSuccess >= 64*1024)));
        const refillAt = canBecomeNormal && s.estimatedBytesPerSecond > 0 && deficit
          ? now + Math.ceil(deficit / (s.estimatedBytesPerSecond*0.5)*1000) : Infinity;
        const candidate = Math.min(probeAt > now ? probeAt : Infinity, refillAt);
        return {allowed:false,reason:'delivery-budget',retryAtMs:Number.isFinite(candidate)?Math.max(now+1,candidate):now+1000};
      }
    }
    const reservationId=this.nextReservation++, debit=normal?input.bytes:0;
    this.tokens-=debit; this.reservations.set(reservationId,{bytes:input.bytes,debit,begun:false});
    return {allowed:true,reason,retryAtMs:now,reservationId,
      ...(reason === 'recovery-probe' ? {probeTimeoutMs:input.kind==='image'?10000:input.kind==='audio'?180000:20000} : {})};
  }
  /** Call immediately before starting the fetch. From here cancellation keeps the charge. */
  begin(id:number, atMs:number) {
    const r=this.reservations.get(id);
    if (!r || r.begun || !validTime(atMs) || atMs<this.clock) return false;
    this.refill(atMs); this.clock=atMs; r.begun=true; r.charge={at:atMs,bytes:r.bytes}; this.charges.push(r.charge);
    this.compactCharges(); return true;
  }
  /** Only cancel before begin; refund of a started request requires proven cache-only completion. */
  cancel(id:number) {
    const r=this.reservations.get(id); if (!r || r.begun) return false;
    this.tokens=Math.min(HARD,this.tokens+r.debit); this.reservations.delete(id); return true;
  }
  settle(id:number, atMs:number, actualRemoteBytes:number, cacheOnly=false) {
    const r=this.reservations.get(id);
    if (!r || !r.begun || !validTime(atMs) || atMs<this.clock || !validBytes(actualRemoteBytes)) return false;
    this.refill(atMs); this.clock=atMs;
    if (actualRemoteBytes>r.bytes) this.overshot=true;
    if (cacheOnly && actualRemoteBytes===0 && r.charge) {
      this.charges=this.charges.filter(c=>c!==r.charge); this.tokens=Math.min(HARD,this.tokens+r.debit);
    }
    this.reservations.delete(id); this.compactCharges(); return true;
  }
  private compactCharges() {
    while (this.charges.length>MAX_HISTORY) {
      const protectedCharges=new Set([...this.reservations.values()].map(r=>r.charge));
      const indexes=this.charges.map((c,i)=>protectedCharges.has(c)?-1:i).filter(i=>i>=0);
      if (indexes.length<2) break;
      const a=this.charges[indexes[0]], b=this.charges[indexes[1]];
      this.charges.splice(indexes[1],1); this.charges.splice(indexes[0],1);
      this.charges.unshift({at:Math.max(a.at,b.at),bytes:a.bytes+b.bytes});
    }
  }
}
