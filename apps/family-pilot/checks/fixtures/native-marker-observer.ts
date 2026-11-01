/**
 * Test-only native media graph marker observer. No AudioDecoder and no audible second path.
 *
 * The worklet measures a threshold-crossing interval in the AudioContext sample clock.
 * getOutputTimestamp projects that interval onto the browser's output-performance clock;
 * it does NOT measure physical speaker output or the wall time the worklet ran. The
 * rVFC expectedDisplayTime is a browser presentation proxy, not a photodiode reading.
 *
 * The caller must choose and record clock/API uncertainty budgets BEFORE a trial, with
 * supporting evidence. Web APIs do not specify a universal finite error bound here.
 * Observed agreement of anchors alone does not prove one. Missing bounds, insufficient
 * bracketing, a suspended context, overflow, or invalid frame association is inconclusive.
 */

export type Interval = {lo: number; hi: number}; // performance milliseconds unless stated otherwise
export type MarkerEvent = {id: number; firstFrame: number; lastFrame: number; sampleRate: number; quietFrames: number; rms: number};
export type ClockAnchor = {before: number; after: number; contextTime: number; performanceTime: number};
export type MarkerClockPolicy = {
  /** Evidence-backed, predeclared bound for getOutputTimestamp pair accuracy/quantisation in ms. */
  pairErrorMs: number;
  /** Additional predeclared bound on interpolation/clock rate error between anchors, in ms. */
  interpolationErrorMs: number;
  /** Predeclared evidence-backed bound for codec/envelope and threshold onset ambiguity, in ms. */
  onsetErrorMs: number;
  /** Maximum allowed context-clock separation of bracketing anchors in seconds. */
  maxAnchorGapSeconds: number;
  /** Maximum width of one performance.now() bracket around the API read, in ms. */
  maxReadBracketMs: number;
};
export type MarkerProjection = {interval?: Interval; reason?: string; anchorCount: number};
export type VideoMarker = {expectedDisplayTime: number; frameIndex: number; expectedFrameIndex: number; pixelConfidence: boolean};
export type VideoPolicy = {presentationErrorMs: number};
export type ReportedVideoMarker = VideoMarker & {presentationTime:number};

// Each 2ms RMS crossing is an interval rather than a fabricated exact signal onset.
// A 50ms quiet history arms one event, and another quiet period is required to re-arm.
const processorSource = `
class NativeMarkerProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super(); const o=options.processorOptions || {};
    this.n=Math.max(1, Math.round(sampleRate*0.002));
    this.q=Math.max(1, Math.round(sampleRate*0.05));
    this.threshold=o.threshold; this.quietThreshold=o.quietThreshold;
    this.window=new Float32Array(this.n); this.sum=0; this.pos=0; this.filled=0;
    this.quiet=0; this.armed=false; this.id=0; this.stopped=false;
    this.port.onmessage=e=>{if(e.data && e.data.type==='stop') this.stopped=true;};
  }
  process(inputs,outputs) {
    const output=outputs[0]; if(output) for(const ch of output) ch.fill(0);
    if(this.stopped) return false;
    const input=inputs[0]; if(!input || !input.length) return true;
    const length=input[0].length;
    for(let i=0;i<length;i++){
      let x=0; for(let c=0;c<input.length;c++) x+=input[c][i]||0; x/=input.length;
      const sq=x*x; this.sum+=sq-this.window[this.pos]; this.window[this.pos]=sq;
      this.pos=(this.pos+1)%this.n; this.filled=Math.min(this.n,this.filled+1);
      const rms=Math.sqrt(Math.max(0,this.sum)/this.filled);
      if(this.filled===this.n && rms<=this.quietThreshold){this.quiet++; if(this.quiet>=this.q)this.armed=true;}
      else if(rms>this.quietThreshold && !this.armed)this.quiet=0;
      if(this.armed && rms>=this.threshold){
        const end=currentFrame+i; this.port.postMessage({id:++this.id,firstFrame:end-this.n+1,lastFrame:end,sampleRate,quietFrames:this.quiet,rms});
        this.armed=false;this.quiet=0;
      }
    }
    return true;
  }
}
registerProcessor('same-end-native-marker-observer',NativeMarkerProcessor);
`;
const modules = new WeakMap<AudioContext, Promise<void>>();

const finiteNonnegative = (x: number) => Number.isFinite(x) && x >= 0;
export function sampleMarkerClock(context: AudioContext): ClockAnchor {
  if (context.state !== 'running' || typeof context.getOutputTimestamp !== 'function') throw Error('Audio output clock unavailable');
  const before = performance.now();
  const {contextTime, performanceTime} = context.getOutputTimestamp();
  const after = performance.now();
  if (typeof contextTime !== 'number' || typeof performanceTime !== 'number' || ![before, after, contextTime, performanceTime].every(Number.isFinite) || contextTime < 0 || performanceTime <= 0 || after < before) throw Error('Invalid audio output timestamp');
  return {before, after, contextTime, performanceTime};
}

/**
 * Uses all supplied bracketing anchors: each yields a projected interval; their hull
 * retains, rather than averages away, disagreement. Bounds are caller-supplied, not
 * inferred from a few measurements. All times use the receiver realm's performance clock.
 */
export function projectMarker(event: MarkerEvent, anchors: ClockAnchor[], policy: MarkerClockPolicy): MarkerProjection {
  const fail = (reason: string): MarkerProjection => ({reason, anchorCount: anchors.length});
  if (![policy.pairErrorMs, policy.interpolationErrorMs, policy.onsetErrorMs, policy.maxReadBracketMs].every(finiteNonnegative) || !Number.isFinite(policy.maxAnchorGapSeconds) || policy.maxAnchorGapSeconds <= 0) return fail('Missing finite predeclared clock and onset bounds');
  if (!Number.isSafeInteger(event.firstFrame) || !Number.isSafeInteger(event.lastFrame) || event.firstFrame < 0 || event.lastFrame < event.firstFrame || !Number.isFinite(event.sampleRate) || event.sampleRate <= 0 || !Number.isSafeInteger(event.quietFrames) || event.quietFrames < Math.floor(event.sampleRate * .05)) return fail('Invalid or unarmed marker event');
  const first = event.firstFrame / event.sampleRate, last = event.lastFrame / event.sampleRate;
  if (anchors.length < 2 || anchors.length > 4096) return fail('Insufficient or excessive clock anchors');
  const ordered = [...anchors].sort((a,b) => a.contextTime-b.contextTime);
  for (const a of ordered) if (![a.before,a.after,a.contextTime,a.performanceTime].every(Number.isFinite) || a.before > a.after || a.after-a.before > policy.maxReadBracketMs || a.contextTime < 0 || a.performanceTime <= 0) return fail('Invalid or imprecise clock read');
  const before = ordered.filter(a => a.contextTime <= first).at(-1);
  const after = ordered.find(a => a.contextTime >= last);
  if (!before || !after || after.contextTime-before.contextTime > policy.maxAnchorGapSeconds) return fail('Marker lacks close bracketing clock anchors');
  const error = policy.pairErrorMs + policy.interpolationErrorMs + policy.onsetErrorMs;
  const candidates = [before,after].map(a => ({lo: a.performanceTime + 1000*(first-a.contextTime)-error, hi: a.performanceTime + 1000*(last-a.contextTime)+error}));
  return {interval:{lo:Math.min(...candidates.map(x=>x.lo)), hi:Math.max(...candidates.map(x=>x.hi))},anchorCount:anchors.length};
}
export function markerOffset(tone: Interval, video: VideoMarker, policy: VideoPolicy): Interval | undefined {
  if (![tone.lo,tone.hi,video.expectedDisplayTime].every(Number.isFinite) || tone.lo>tone.hi || !finiteNonnegative(policy.presentationErrorMs) || !video.pixelConfidence || !Number.isSafeInteger(video.frameIndex) || video.frameIndex !== video.expectedFrameIndex) return undefined;
  return {lo:tone.lo-video.expectedDisplayTime-policy.presentationErrorMs, hi:tone.hi-video.expectedDisplayTime+policy.presentationErrorMs};
}

/**
 * Browser-reported proxy only: enclose the worklet sample interval with the actual
 * output timestamps immediately bracketing it. The frozen 25ms limits are sampling
 * quality constraints, not physical accuracy claims. Each read must be finite,
 * ordered and no more than 25ms old. Consecutive identical clock pairs are
 * coalesced only for selecting distinct brackets; raw readings are retained.
 * Unbracketed, conflicting, stale or discontinuous readings are inconclusive.
 */
export function projectReportedMarker(event: MarkerEvent, anchors: ClockAnchor[]): MarkerProjection {
  const fail=(reason:string):MarkerProjection=>({reason,anchorCount:anchors.length});
  if (!Number.isSafeInteger(event.firstFrame) || !Number.isSafeInteger(event.lastFrame) || event.firstFrame<0 || event.lastFrame<event.firstFrame || !Number.isFinite(event.sampleRate) || event.sampleRate<=0 || !Number.isSafeInteger(event.quietFrames) || event.quietFrames<Math.floor(event.sampleRate*.05)) return fail('Invalid or unarmed marker event');
  if (anchors.length<2 || anchors.length>4096) return fail('Insufficient or excessive clock anchors');
  let previous:ClockAnchor|undefined; const distinct:ClockAnchor[]=[];
  for (const a of anchors) {
    if (![a.before,a.after,a.contextTime,a.performanceTime].every(Number.isFinite) || a.before>a.after || a.contextTime<0 || a.performanceTime<=0 || a.performanceTime>a.after || a.after-a.performanceTime>25) return fail('Invalid or stale reported clock anchor');
    if(previous && a.before<previous.after)return fail('Reordered clock reads');
    const identical=!!previous && a.contextTime===previous.contextTime && a.performanceTime===previous.performanceTime;
    if(previous && !identical && (a.contextTime<=previous.contextTime || a.performanceTime<=previous.performanceTime))return fail('Conflicting or nonmonotone reported anchors');
    if(!identical)distinct.push(a);previous=a;
  }
  const first=event.firstFrame/event.sampleRate, last=event.lastFrame/event.sampleRate;
  const left=distinct.filter(a=>a.contextTime<=first).at(-1), right=distinct.find(a=>a.contextTime>=last);
  if (!left || !right || left===right) return fail('Marker lacks two bracketing reported clock anchors');
  if ((right.contextTime-left.contextTime)*1000>25 || right.performanceTime-left.performanceTime>25) return fail('Reported clock bracket exceeds 25ms');
  return {interval:{lo:left.performanceTime,hi:right.performanceTime},anchorCount:anchors.length};
}

/** The rVFC endpoints and decoded frame ID define a browser proxy, not display physics. */
export function reportedVideoInterval(video:ReportedVideoMarker):Interval|undefined {
  if (![video.presentationTime,video.expectedDisplayTime].every(Number.isFinite) || !video.pixelConfidence || !Number.isSafeInteger(video.frameIndex) || video.frameIndex!==video.expectedFrameIndex) return undefined;
  return {lo:Math.min(video.presentationTime,video.expectedDisplayTime),hi:Math.max(video.presentationTime,video.expectedDisplayTime)};
}
export function subtractIntervals(a:Interval|undefined,b:Interval|undefined):Interval|undefined {
  if (!a || !b || ![a.lo,a.hi,b.lo,b.hi].every(Number.isFinite) || a.lo>a.hi || b.lo>b.hi) return undefined;
  return {lo:a.lo-b.hi,hi:a.hi-b.lo};
}
export function evaluateMarkerGates(first: Interval | undefined, later: Interval | undefined): {status:'pass'|'fail'|'inconclusive'; drift?:Interval; reason:string} {
  if (!first || !later || ![first.lo,first.hi,later.lo,later.hi].every(Number.isFinite) || first.lo>first.hi || later.lo>later.hi) return {status:'inconclusive',reason:'Marker intervals unavailable'};
  const drift = {lo:later.lo-first.hi, hi:later.hi-first.lo};
  const outside = (v:Interval, limit:number) => v.hi < -limit || v.lo > limit;
  if (outside(first,100) || outside(later,100) || outside(drift,50)) return {status:'fail',drift,reason:'Observed interval lies outside a frozen gate'};
  const inside = (v:Interval, limit:number) => v.lo >= -limit && v.hi <= limit;
  if (inside(first,100) && inside(later,100) && inside(drift,50)) return {status:'pass',drift,reason:'Both offsets and their change fit the frozen gates'};
  return {status:'inconclusive',drift,reason:'Uncertainty overlaps a frozen gate boundary'};
}

/** Call in receiver realm. `graph` stays connected to the original audible path. */
export async function createNativeMarkerObserver(context: AudioContext, graph: MediaElementAudioSourceNode, options: {threshold?:number; quietThreshold?:number; maxEvents?:number} = {}) {
  const threshold=options.threshold ?? .04, quietThreshold=options.quietThreshold ?? .008, maxEvents=options.maxEvents ?? 32;
  if (!Number.isFinite(threshold) || !Number.isFinite(quietThreshold) || quietThreshold < 0 || threshold <= quietThreshold || threshold > 1 || !Number.isInteger(maxEvents) || maxEvents < 1 || maxEvents > 256 || context.state !== 'running') throw Error('Invalid marker observer settings');
  let module = modules.get(context);
  if (!module) {
    const url=URL.createObjectURL(new Blob([processorSource],{type:'text/javascript'}));
    module=context.audioWorklet.addModule(url).finally(()=>URL.revokeObjectURL(url));
    modules.set(context,module);
  }
  try { await module; } catch (error) { modules.delete(context); throw error; }
  const node=new AudioWorkletNode(context,'same-end-native-marker-observer',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1],processorOptions:{threshold,quietThreshold}});
  let silent:GainNode;
  try { silent=context.createGain(); silent.gain.value=0; }
  catch (error) { try { node.port.postMessage({type:'stop'}); } catch {} node.port.close(); try { node.disconnect(); } catch {} throw error; }
  let closed=false, overflow=false; const log:MarkerEvent[]=[];
  node.port.onmessage=e=>{if(closed)return;const x=e.data as MarkerEvent;if(!x || !Number.isSafeInteger(x.id) || !Number.isSafeInteger(x.firstFrame) || !Number.isSafeInteger(x.lastFrame) || !Number.isFinite(x.sampleRate) || !Number.isFinite(x.rms))return;if(log.length>=maxEvents){overflow=true;return;}log.push({...x});};
  try { graph.connect(node); node.connect(silent); silent.connect(context.destination); }
  catch (error) {
    closed=true;node.port.onmessage=null;
    try { node.port.postMessage({type:'stop'}); } catch {}
    try { graph.disconnect(node); } catch {}
    try { node.disconnect(); } catch {}
    try { silent.disconnect(); } catch {}
    node.port.close();
    throw error;
  }
  return {
    sampleClock:()=>{if(closed)throw Error('Marker observer closed');return sampleMarkerClock(context);},
    events:()=>({events:log.map(x=>({...x})),overflow}),
    dispose:()=>{if(closed)return;closed=true;node.port.onmessage=null;try{node.port.postMessage({type:'stop'});}catch{}try{graph.disconnect(node);}catch{}node.disconnect();silent.disconnect();node.port.close();}
  };
}
