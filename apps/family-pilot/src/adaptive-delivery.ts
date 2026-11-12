/** Conservative admission of whole peer media objects, not an ISP capacity test.
 * All times use the observer's monotonic performance.now() clock, and sizes are bytes.
 */
import type {PeerDeliveryObservation} from './contracts';
import {deliverySettings} from '../delivery-policy.mjs';
import {liveAudioCostReserve, type LiveAudioCostEvidence} from './live-audio-cost';
export type DeliveryObservation = PeerDeliveryObservation;
type Transfer = {start: number; last: number; expected: number; bytes: number};
type Sample = {start: number; end: number; bytes: number};
type Charge = {at: number; bytes: number};
type Reservation = {bytes: number; debit: number; begun: boolean; charge?: Charge; coldVideo?:boolean; continuationOffered?:boolean; continuationDeadline?:number};
export type VideoContinuation = object;
type Continuation = {token:VideoContinuation; origin:number; target:string; charge:Charge; settled:boolean; bytes:number; deadline:number; maxDeadline:number; generation:number};
export type LiveAudioInput = {required:false} | {required:true; atMs:number; bufferSeconds:number|null; stalled:boolean; switching?:boolean; rateBytesPerSecond?:number; renditionCost?:LiveAudioCostEvidence; deadline?:{state:string;deadlineAtMs:number|null}; serviceTiming?:{durationMs:number;atMs:number;current:()=>boolean}|null};
export type LiveAudioHealth = {required:boolean; critical:boolean; reason:string; reserveBytesPerSecond:number};

// These are engineering bounds, not claims about link capacity. The admission
// ceiling counts whole requested objects (not protocol overhead or wire bytes).
const WINDOW = 300_000, HARD = 30 * 1024 * 1024, INITIAL = 512 * 1024;
const FALLBACK_MAX = 256 * 1024, VIDEO_PROBE_MAX = 3 * 1024 * 1024;
const MAX_ACTIVE = 64, MAX_HISTORY = 128, STALL = 15_000, RATE_TTL = 180_000;
// Fast tiny completions are too short to estimate alone; group real bytes over a
// short elapsed interval. Slow tiny completions still signal a downshift.
// Payload floor reflects the existing requested 96 kbit/s AAC encoder. The 1.5x
// factor is a heuristic for protocol/retransmission overhead, not a capacity measurement.
const AUDIO_FLOOR=12_000, AUDIO_RESERVE_FACTOR=1.5, AUDIO_LOW_SECONDS=0.5, AUDIO_RECOVER_SECONDS=1, AUDIO_HEALTH_TTL=5000, AUDIO_RATE_MAX=2*1024*1024;
const MICRO_BYTES = 32 * 1024, MICRO_EVIDENCE = 64 * 1024, MICRO_WINDOW = 10_000;
const validTime = (n: number) => Number.isFinite(n) && n >= 0;
const validBytes = (n: number) => Number.isSafeInteger(n) && n >= 0;

export class AdaptiveDeliveryPolicy {
  private readonly settings: ReturnType<typeof deliverySettings>;
  constructor(settings?:unknown) { this.settings=deliverySettings(settings); }
  private continuation: Continuation | undefined;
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
  private liveDeadline:{at:number;service:{durationMs:number;atMs:number;current:()=>boolean}}|undefined;
  private liveRequired = false;
  private liveCritical = true;
  private liveReason = 'live-audio-unavailable';
  private liveAt = -Infinity;
  private liveReserve = AUDIO_FLOOR*AUDIO_RESERVE_FACTOR;

  /** Feed verified playback-buffer health on the monotonic clock. This does not
   * estimate spare network capacity. Rate, when known, is AAC payload bytes/sec. */
  setLiveAudio(input: LiveAudioInput) {
    if (input?.required === false) {
      this.liveRequired=false;this.liveCritical=true;this.liveAt=-Infinity;this.liveReason='live-audio-unavailable';this.liveReserve=AUDIO_FLOOR*AUDIO_RESERVE_FACTOR;return;
    }
    this.liveDeadline=undefined;
    const entering=!this.liveRequired;
    this.liveRequired=true;
    const rate=input?.rateBytesPerSecond;
    if (!input || input.required!==true || !validTime(input.atMs) || input.atMs<this.clock || typeof input.stalled!=='boolean' || (input.switching!==undefined&&typeof input.switching!=='boolean') ||
        typeof input.bufferSeconds!=='number' || !Number.isFinite(input.bufferSeconds) || input.bufferSeconds<0 || input.bufferSeconds>120 ||
        (rate!==undefined && (!Number.isFinite(rate)||rate<0||rate>AUDIO_RATE_MAX))) {
      this.liveAt=-Infinity;this.liveCritical=true;this.liveReason='live-audio-unavailable';return;
    }
    const wasCritical=entering||this.liveAudioHealth(input.atMs).critical;
    this.refill(input.atMs);this.clock=input.atMs;if(entering)this.tokens=Math.min(this.tokens,INITIAL);
    this.liveAt=input.atMs;
    const deadline = input.deadline, service = input.serviceTiming;
    if (deadline?.state === 'playing' && typeof deadline.deadlineAtMs === 'number' &&
        Number.isFinite(deadline.deadlineAtMs) && service && Number.isFinite(service.durationMs) &&
        service.durationMs >= 0 && Number.isFinite(service.atMs) && service.atMs <= input.atMs &&
        input.atMs - service.atMs < RATE_TTL && typeof service.current === 'function')
      this.liveDeadline = {at: deadline.deadlineAtMs, service};
    const renditionReserve=input.renditionCost?liveAudioCostReserve(input.renditionCost,input.atMs):undefined;
    this.liveReserve=renditionReserve===undefined?Math.ceil(Math.max(AUDIO_FLOOR,rate??0)*AUDIO_RESERVE_FACTOR):
      Math.max(renditionReserve,Math.ceil(((rate??0)+input.renditionCost!.controlBytesPerSecond+(input.renditionCost!.transitioning?12000:0))*AUDIO_RESERVE_FACTOR));
    if(input.switching||input.renditionCost?.transitioning){this.liveCritical=true;this.liveReason='live-audio-switching'}
    else if(input.stalled){this.liveCritical=true;this.liveReason='live-audio-stalled'}
    else if(input.bufferSeconds<AUDIO_LOW_SECONDS){this.liveCritical=true;this.liveReason='live-audio-low-buffer'}
    else if(wasCritical && input.bufferSeconds<AUDIO_RECOVER_SECONDS){this.liveCritical=true;this.liveReason='live-audio-recovering'}
    else {this.liveCritical=false;this.liveReason='live-audio-healthy'}
  }
  /** Invalidate health after a source or path replacement; keep audio required. */
  resetLiveAudio(){this.liveDeadline=undefined;this.continuation=undefined;this.liveAt=-Infinity;this.liveCritical=true;this.liveReason='live-audio-unavailable';this.liveReserve=AUDIO_FLOOR*AUDIO_RESERVE_FACTOR}
  liveAudioHealth(now=this.clock):LiveAudioHealth {
    if(!this.liveRequired)return {required:false,critical:false,reason:'live-audio-not-required',reserveBytesPerSecond:0};
    if(!validTime(now)||now<this.liveAt||now-this.liveAt>AUDIO_HEALTH_TTL)return {required:true,critical:true,reason:'live-audio-health-stale',reserveBytesPerSecond:this.liveReserve};
    let deadlineRisk = false;
    const deadline = this.liveDeadline;
    if (deadline && now >= deadline.service.atMs && now - deadline.service.atMs < RATE_TTL) {
      try { deadlineRisk = deadline.service.current() && deadline.at <= now + deadline.service.durationMs; } catch { /* Unknown timing never relaxes baseline health. */ }
    }
    return {required:true,critical:this.liveCritical||deadlineRisk,reason:deadlineRisk?'saved-audio-deadline':this.liveReason,reserveBytesPerSecond:this.liveReserve};
  }

  /** Full new-room reset only. Old sinks remain invalid after this reset. */
  reset() {
    this.liveRequired=false;this.resetLiveAudio();this.resetMeasurementGeneration();
    this.charges = []; this.reservations.clear();
    this.clock = 0; this.tokenAt = 0; this.tokens = INITIAL;
    this.lastVideoProbe = this.lastFallbackProbe = this.lastAudioProbe = -Infinity; this.overshot = false;
  }
  /** New engine: preserve all admissions, reservations, token state and cooldowns. */
  resetMeasurementGeneration() {
    this.resetLiveAudio();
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
    const audio=this.liveAudioHealth(at);
    const optionalRate=audio.required?(audio.critical?0:Math.max(0,this.rate-audio.reserveBytesPerSecond)):this.rate;
    this.tokens = Math.min(HARD, this.tokens + optionalRate * 0.5 * freshMs / 1000);
    this.tokenAt = Math.max(this.tokenAt, at);
  }
  private clearPath(epoch: number) {
    this.resetLiveAudio();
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
    if (e.kind !== 'complete' && e.kind !== 'failed' && e.kind !== 'cancelled') return;
    this.active.delete(e.id);
    if (e.kind === 'cancelled') return;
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
    const audio=this.liveAudioHealth(at),optionalRate=audio.required?(audio.critical?0:Math.max(0,estimated-audio.reserveBytesPerSecond)):estimated;
    const allowanceBytes = Math.min(HARD, Math.max(INITIAL, Math.floor(optionalRate * 300 * 0.5)));
    this.tokens = Math.min(this.tokens, allowanceBytes);
    const usedBytes = this.charges.reduce((n,s) => n+s.bytes,0);
    const reservedBytes = [...this.reservations.values()].reduce((n,r) => n+(r.begun?0:r.bytes),0);
    return {estimatedBytesPerSecond:estimated, allowanceBytes, availableBytes:Math.floor(this.tokens), usedBytes,
      reservedBytes, confidence, blocked:this.overshot};
  }
  // One intentional focus change or audio-safety interruption may continue a
  // cold probe. Both whole requests stay charged within the original deadlines.
  offerVideoContinuation(id:number, atMs:number, target:string):VideoContinuation|undefined {
    const r=this.reservations.get(id);
    if(typeof target!=='string'||!target||target.length>256||!r?.coldVideo||!r.begun||!r.charge||r.continuationOffered||this.overshot||!validTime(atMs)||atMs<this.clock||atMs>=r.charge.at+20000)return;
    r.continuationOffered=true;const token={};this.continuation={token,origin:id,target,charge:r.charge,settled:false,bytes:r.bytes,deadline:r.charge.at+20000,maxDeadline:r.charge.at+60000,generation:this.generation};return token;
  }
  decide(input: {kind:'video'|'audio'|'image'; bytes:number; local:boolean; atMs:number; continuation?:VideoContinuation; continuationTarget?:string}):
    {allowed:boolean; reason:string; retryAtMs:number; reservationId?:number; probeTimeoutMs?:number; probeMaxTimeoutMs?:number; probeDeadlineAtMs?:number; probeMaxDeadlineAtMs?:number} {
    const s = this.snapshot(input.atMs), now = this.clock;
    if (!validTime(input.atMs) || input.atMs < now || !validBytes(input.bytes) || !input.bytes ||
        !['video','audio','image'].includes(input.kind)) return {allowed:false,reason:'invalid-input',retryAtMs:now};
    const audio=this.liveAudioHealth(now);
    if (input.local) return {allowed:true,reason:'local-cache',retryAtMs:now};
    if(audio.required&&audio.critical)return {allowed:false,reason:audio.reason,retryAtMs:now+1000};
    if (this.overshot) return {allowed:false,reason:'admission-overshoot',retryAtMs:Infinity};
    if (this.reservations.size >= MAX_ACTIVE) return {allowed:false,reason:'reservation-limit',retryAtMs:now+1000};
    // Never reuse identifiers, including across reset; fail closed at integer exhaustion.
    if (!Number.isSafeInteger(this.nextReservation)) return {allowed:false,reason:'reservation-id-exhausted',retryAtMs:Infinity};
    if (input.bytes > HARD-s.usedBytes-s.reservedBytes) {
      if (input.bytes > HARD) return {allowed:false,reason:'hard-limit',retryAtMs:Infinity};
      const expiry = this.charges.length ? Math.min(...this.charges.map(c => c.at+WINDOW)) : now+1000;
      return {allowed:false,reason:'hard-limit',retryAtMs:Math.max(now+1000,expiry)};
    }
    const offered=this.continuation;
    const continuation=!!offered&&input.continuation===offered.token&&input.kind==='video'&&input.continuationTarget===offered.target&&offered.settled&&this.charges.includes(offered.charge)&&offered.generation===this.generation&&!this.reservations.has(offered.origin)&&now<offered.deadline&&offered.bytes+input.bytes<=VIDEO_PROBE_MAX;
    if(continuation){
      this.continuation=undefined;
      const reservationId=this.nextReservation++;this.reservations.set(reservationId,{bytes:input.bytes,debit:0,begun:false,continuationDeadline:offered!.deadline});
      return {allowed:true,reason:'probe-continuation',retryAtMs:now,reservationId,probeTimeoutMs:offered!.deadline-now,probeMaxTimeoutMs:offered!.maxDeadline-now,probeDeadlineAtMs:offered!.deadline,probeMaxDeadlineAtMs:offered!.maxDeadline};
    }
    const fallback = input.kind !== 'video';
    const targetSeconds = input.kind === 'video' ? this.settings.videoTargetSeconds :
      input.kind === 'audio' ? this.settings.audioTargetSeconds : this.settings.imageTargetSeconds;
    const optionalRate=audio.required?Math.max(0,s.estimatedBytesPerSecond-audio.reserveBytesPerSecond):s.estimatedBytesPerSecond;
    const timely = optionalRate > 0 && input.bytes / optionalRate <= targetSeconds;
    const normal = input.bytes <= s.availableBytes && (fallback
      ? (timely || (!audio.required && !s.confidence && input.bytes <= FALLBACK_MAX))
      : (timely && (s.confidence >= 2 || (s.confidence >= 1 && this.largestSuccess >= 64*1024))));
    const probeAt = input.kind === 'image' ? this.lastFallbackProbe+this.settings.imageProbeMs : input.kind === 'audio' ? this.lastAudioProbe+this.settings.audioProbeMs : this.lastVideoProbe+this.settings.videoProbeMs;
    const probeMax = input.kind === 'image' ? FALLBACK_MAX : VIDEO_PROBE_MAX;
    let reason = 'measured-delivery';
    if (!normal) {
      if (input.bytes <= probeMax && now >= probeAt) {
        reason = 'recovery-probe';
        if (input.kind === 'image') this.lastFallbackProbe=now; else if (input.kind === 'audio') this.lastAudioProbe=now; else this.lastVideoProbe=now;
      } else {
        const deficit = Math.max(0,input.bytes-s.availableBytes);
        const canBecomeNormal = fallback ? (timely || (!audio.required && !s.confidence && input.bytes <= FALLBACK_MAX))
          : (timely && (s.confidence >= 2 || (s.confidence >= 1 && this.largestSuccess >= 64*1024)));
        const refillAt = canBecomeNormal && optionalRate > 0 && deficit
          ? now + Math.ceil(deficit / (optionalRate*0.5)*1000) : Infinity;
        const candidate = Math.min(probeAt > now ? probeAt : Infinity, refillAt);
        return {allowed:false,reason:'delivery-budget',retryAtMs:Number.isFinite(candidate)?Math.max(now+1,candidate):now+1000};
      }
    }
    const reservationId=this.nextReservation++, debit=normal?input.bytes:0;
    this.tokens-=debit; this.reservations.set(reservationId,{bytes:input.bytes,debit,begun:false,coldVideo:input.kind==='video'&&reason==='recovery-probe'});
    return {allowed:true,reason,retryAtMs:now,reservationId,
      ...(reason === 'recovery-probe' ? {probeTimeoutMs:input.kind==='image'?10000:input.kind==='audio'?180000:20000} : {})};
  }
  /** Call immediately before starting the fetch. From here cancellation keeps the charge. */
  begin(id:number, atMs:number) {
    const r=this.reservations.get(id);
    if (!r || r.begun || !validTime(atMs) || atMs<this.clock || r.continuationDeadline!==undefined&&(atMs>=r.continuationDeadline||this.liveAudioHealth(atMs).critical&&this.liveAudioHealth(atMs).required)) return false;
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
    if (!r || !r.begun || !validTime(atMs) || atMs<this.clock || !validBytes(actualRemoteBytes)) {if(this.continuation?.origin===id)this.continuation=undefined;return false;}
    if(this.continuation?.origin===id){if(cacheOnly&&actualRemoteBytes===0)this.continuation=undefined;else this.continuation.settled=true}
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
