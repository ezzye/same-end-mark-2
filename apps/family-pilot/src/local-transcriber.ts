import {repetitiveSpeech} from '../speech-concern.mjs';
import {ASR_MODEL, ASR_RUNTIME} from '../asr-assets.mjs';
import {createSharedSpeechWorker, type SpeechLease} from './shared-speech-worker';
import {createSpeechBoundaries} from './speech-boundaries';
import {speechWindowSilent} from './speech-silence';
import {createProgrammeRecognizer, type ProgrammeSpeechResult, type Recognise} from './programme-transcription';

type Segment = {text: string; startMs: number; endMs: number};
/** Capture evidence remains on the host, outside the published transcript wire format. */
export type SpeechWindowEvidence = Readonly<{continuity:number; startMs:number; endMs:number; omittedSegments:number;concern?:'repetitive-speech'; recogniser?:'openai'; timing?:'window'}>;
type PrepareOptions = {signal?: AbortSignal; onProgress?: (loaded: number, total: number) => void};
type Options = {
  track: MediaStreamTrack; sourceStartedAt: number; signal?: AbortSignal;
  onSegment: (segment: Segment, evidence: SpeechWindowEvidence) => void;
  /** Set only with a host opt-in and a verified browser-tab source. */
  hosted?: Recognise;
  onState?: (state: string) => void; onError?: (error: Error) => void;
  /** Returns the same immutable array for the lifetime of the selected roster. */
  speechHints?: () => readonly string[];
  /** Each block of the shared sound as it is heard, with its time in the programme. For local listening only. */
  onPcm?: (block: Float32Array, startMs: number) => void;
};
const RATE = 16000;
const MODEL_DOWNLOAD_MS = 10 * 60_000;
const SHARD_BODY_MS = 120_000;
const SHARD_IDLE_MS = 30_000;
let prepared: Uint8Array | undefined, preparing = false;
const modelReady = new Set<()=>void>();
function storePreparedModel(bytes:Uint8Array){
  prepared=bytes;
  for(const resolve of modelReady)resolve();
  modelReady.clear();
}
// CacheStorage writes cannot be cancelled. Retain the slot until the actual
// operation settles, even if the requesting source times out or is cancelled.
let pendingCacheWrite: Promise<void> | undefined;
const aborted = () => new DOMException('Transcription cancelled.', 'AbortError');
const timedOut = () => Error('Local transcription preparation timed out.');
function timeLeft(deadline: number): number {
  const remaining = deadline - performance.now();
  if (remaining <= 0) throw timedOut();
  return Math.ceil(remaining);
}
const assertActive = (signal?: AbortSignal) => { if (signal?.aborted) throw aborted(); };
const sha256 = async (bytes: Uint8Array) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes.buffer as ArrayBuffer))].map(n => n.toString(16).padStart(2, '0')).join('');
export const localTranscriberPrepared = () => !!prepared;
export const speechCaptureSupported = () => typeof AudioContext === 'function' && typeof AudioWorkletNode === 'function' && globalThis.isSecureContext === true;
export const localTranscriberSupported = () => speechCaptureSupported() && typeof Worker === 'function' && typeof crypto === 'object' && typeof crypto.subtle?.digest === 'function';

async function bounded<T>(promise: Promise<T>, timeout: number, signal?: AbortSignal): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => reject?.(aborted());
  let reject: ((error: Error) => void) | undefined;
  try {
    assertActive(signal);
    return await Promise.race([promise, new Promise<T>((_, no) => {
      reject = no;
      timer = setTimeout(() => no(timedOut()), timeout);
      signal?.addEventListener('abort', cancel, {once: true});
    })]);
  } finally { if (timer) clearTimeout(timer); signal?.removeEventListener('abort', cancel); }
}
async function awaitPreparedModel(signal:AbortSignal) {
  signal.throwIfAborted();
  if(prepared)return;
  let wake!:()=>void;
  const ready=new Promise<void>(resolve=>{wake=resolve;modelReady.add(wake)});
  try{await bounded(ready,10_000,signal)}finally{modelReady.delete(wake)}
}
async function digestMatches(bytes: Uint8Array, expected: string, deadline: number, signal: AbortSignal): Promise<boolean> {
  assertActive(signal);
  const remaining = timeLeft(deadline);
  const digest = await bounded(sha256(bytes), remaining, signal);
  timeLeft(deadline);
  return digest === expected;
}
async function readExact(response: Response, bytes: number, progress: ((received: number) => void) | undefined, signal: AbortSignal, deadline: number, idleMs?: number): Promise<Uint8Array> {
  if (!response.ok || !response.body) throw Error('The local transcription model is unavailable.');
  const reader = response.body.getReader();
  const output = new Uint8Array(bytes);
  let received = 0;
  let nextDeadline = idleMs === undefined ? deadline : Math.min(deadline, performance.now() + idleMs);
  try {
    while (true) {
      assertActive(signal);
      const waitMs = timeLeft(nextDeadline);
      const next = await bounded(reader.read(), waitMs, signal);
      // A suspended tab can resume a read before its timeout callback runs.
      timeLeft(nextDeadline);
      if (next.done) break;
      if (!next.value.byteLength) continue;
      if (received + next.value.byteLength > bytes) throw Error('Model download exceeded its size limit.');
      output.set(next.value, received);
      received += next.value.byteLength;
      if (idleMs !== undefined) nextDeadline = Math.min(deadline, performance.now() + idleMs);
      progress?.(received);
    }
    if (received !== bytes) throw Error('Model download was incomplete.');
    return output;
  } finally {
    // Cancellation of a broken cache reader must not hold up the caller.
    void reader.cancel().catch(() => {});
  }
}

/** Prepare after disclosed sharing or explicit retry; preparation reads no audio. */
export async function prepareLocalTranscriber(options: PrepareOptions = {}): Promise<{modelBytes: number; fromCache: boolean}> {
  assertActive(options.signal);
  if (prepared) return {modelBytes: prepared.byteLength, fromCache: true};
  if (preparing) throw Error('The local model is already being prepared.');
  preparing = true;
  const controller = new AbortController(), cancel = () => controller.abort();
  options.signal?.addEventListener('abort', cancel, {once: true});
  const progress = (loaded: number) => { try { options.onProgress?.(loaded, ASR_MODEL.bytes); } catch { /* Progress cannot own model loading. */ } };
  let cache: Cache | undefined;
  const key = new URL('/asr/cached-model-' + ASR_MODEL.sha256, location.href).href;
  try {
    // A stalled write may also block later operations on the same cache.
    // Bypass cache access until it settles so a new source can prepare.
    if (typeof caches !== 'undefined' && !pendingCacheWrite) {
      try {
        cache = await bounded(caches.open('same-end-local-asr-v1'), 3000, controller.signal);
        const saved = await bounded(cache.match(key), 3000, controller.signal);
        if (saved) {
          const cacheDeadline = performance.now() + 5000;
          const bytes = await readExact(saved, ASR_MODEL.bytes, undefined, controller.signal, cacheDeadline);
          if (await digestMatches(bytes, ASR_MODEL.sha256, cacheDeadline, controller.signal)) {
            assertActive(controller.signal); storePreparedModel(bytes); progress(bytes.byteLength);
            return {modelBytes: bytes.byteLength, fromCache: true};
          }
          await bounded(cache.delete(key), 3000, controller.signal);
        }
      } catch { assertActive(controller.signal); cache = undefined; }
    }
    const bytes = new Uint8Array(ASR_MODEL.bytes);
    const downloadDeadline = performance.now() + MODEL_DOWNLOAD_MS;
    let loaded = 0;
    for (const part of ASR_MODEL.parts) {
      assertActive(controller.signal);
      const headerMs = Math.min(20_000, timeLeft(downloadDeadline));
      const response = await bounded(fetch(part.path, {signal: controller.signal, redirect: 'error', credentials: 'omit'}), headerMs, controller.signal);
      const bodyDeadline = Math.min(downloadDeadline, performance.now() + SHARD_BODY_MS);
      const chunk = await readExact(response, part.bytes, n => progress(loaded + n), controller.signal, bodyDeadline, SHARD_IDLE_MS);
      if (!await digestMatches(chunk, part.sha256, downloadDeadline, controller.signal)) throw Error('Model download integrity check failed.');
      bytes.set(chunk, loaded); loaded += chunk.byteLength;
    }
    if (!await digestMatches(bytes, ASR_MODEL.sha256, downloadDeadline, controller.signal)) throw Error('Local model integrity check failed.');
    assertActive(controller.signal);
    if (cache && !pendingCacheWrite) {
      try {
        const write=Promise.resolve(cache.put(key,new Response(bytes.buffer,{headers:{'Content-Type':'application/octet-stream'}})));
        pendingCacheWrite=write;
        // Observe both outcomes without creating an unhandled rejection; only
        // the write that owns the slot may release it.
        void write.then(()=>{if(pendingCacheWrite===write)pendingCacheWrite=undefined},()=>{if(pendingCacheWrite===write)pendingCacheWrite=undefined});
        await bounded(write,5000,controller.signal);
      } catch { assertActive(controller.signal); }
    }
    assertActive(controller.signal); storePreparedModel(bytes); progress(bytes.byteLength);
    return {modelBytes: bytes.byteLength, fromCache: false};
  } finally { controller.abort(); options.signal?.removeEventListener('abort', cancel); preparing = false; }
}

let shared: ReturnType<typeof createSharedSpeechWorker> | undefined;
/** Acquire after verified model preparation. Audio supplied to this lease stays local. */
export function acquireLocalSpeechLease(priority: 'live'|'clip', options: {signal?:AbortSignal; onFatal?:(error:Error)=>void} = {}): SpeechLease {
  assertActive(options.signal);
  if (!prepared || typeof Worker !== 'function') throw Error('Prepare local English transcription first.');
  if (!shared || shared.closed) shared = createSharedSpeechWorker(prepared);
  return shared.acquire(priority, options);
}

/** Borrow one audio track. Worklet capture can start before the local fallback model is ready. */
export async function createLocalTranscriber(options: Options): Promise<{stop(): Promise<void>}> {
  assertActive(options.signal);
  if (!speechCaptureSupported()) throw Error('Shared audio transcription is unavailable in this browser.');
  if (!options.hosted && (!localTranscriberSupported() || !prepared)) throw Error('Prepare local English transcription first.');
  if (options.track.kind !== 'audio' || options.track.readyState !== 'live' || !Number.isFinite(options.sourceStartedAt)) throw Error('A live shared audio track is required.');
  const clone = options.track.clone();
  let lease: SpeechLease | undefined, context: AudioContext | undefined, node: AudioWorkletNode | undefined, source: MediaStreamAudioSourceNode | undefined;
  let stopped = false, started = false, failure: Error | undefined;
  let watch: ReturnType<typeof setInterval> | undefined;
  const state = (value: string) => { if (!stopped) { try { options.onState?.(value); } catch { /* Observers do not own capture. */ } } };
  const programme=options.hosted&&createProgrammeRecognizer({hosted:options.hosted,state,signal:options.signal});
  const stopNow = () => {
    if (stopped) return;
    stopped = true;
    boundaries.abort();programme?.stop();
    if (watch) clearInterval(watch);
    options.signal?.removeEventListener('abort', cancel);
    options.track.removeEventListener('ended', ended); clone.removeEventListener('ended', ended);
    node?.port.postMessage({type: 'stop'}); if(node){node.port.onmessage=null;node.port.close()} node?.disconnect(); source?.disconnect();
    clone.stop(); lease?.release();
  };
  const stop = async () => { stopNow(); if (context && context.state !== 'closed') await bounded(context.close(), 2500).catch(() => {}); };
  const fail = (error: Error) => { if (stopped) return; failure = error; stopNow(); void stop(); if (started) { try { options.onError?.(error); } catch { /* Error observers cannot revive this worker. */ } } };
  const cancel = () => { stopNow(); void stop(); };
  const ended = () => fail(Error('Shared audio ended.'));
  const current = () => { assertActive(options.signal); if (stopped) throw failure || aborted(); };
  options.signal?.addEventListener('abort', cancel, {once: true});
  options.track.addEventListener('ended', ended, {once: true}); clone.addEventListener('ended', ended, {once: true});

  let expectedFrame: number | undefined, anchor: number | undefined, continuity = 0;
  let currentHints=options.speechHints?.();
  const enqueue = (pcm:Float32Array, startMs:number) => {
    const hints=currentHints;
    const windowContinuity=continuity, windowStart=Math.round(startMs), windowEnd=Math.round(startMs+pcm.length/16);
    const result = (value:ProgrammeSpeechResult) => {
      if (stopped || hints!==options.speechHints?.()) return;
      try {
        const concern=repetitiveSpeech(value.segments.map(segment=>segment.text).join(' '))?'repetitive-speech':undefined;
        const evidence=Object.freeze({continuity:windowContinuity,startMs:windowStart,endMs:windowEnd,
          omittedSegments:value.omittedSegments,concern,...(value.recogniser?{recogniser:value.recogniser}:{}),
          ...(value.timing?{timing:value.timing}:{})});
        for (const segment of value.segments) {
          options.onSegment({text:segment.text,startMs:Math.round(startMs+segment.startMs),endMs:Math.round(startMs+segment.endMs)},evidence);
          if (stopped) return;
        }
        if (value.omittedSegments) state('incomplete');
        else if (value.adjustedSegments) state('timing-adjusted');
        else if (!programme) state('listening');
      } catch (error) { fail(error instanceof Error ? error : Error('Transcription failed.')); }
    };
    const error = (error:Error) => {
      if (error.message === 'Speech window superseded.') state('behind');
      else if (error.name !== 'AbortError') {
        if(programme)state('fallback-unavailable');
        else fail(error);
      }
    };
    if(programme){
      programme.submit({pcm,result,error,local:async(samples,signal)=>{
        signal.throwIfAborted();
        if(!localTranscriberSupported())throw Error('On-device transcription is unavailable.');
        if(!prepared){state('fallback-preparing');await awaitPreparedModel(signal);}
        if(!lease)lease=acquireLocalSpeechLease('live',{signal:options.signal,onFatal:()=>{lease=undefined}});
        await lease.ready;
        signal.throwIfAborted();
        return new Promise((resolve,reject)=>lease!.submit(samples,{result:resolve,error:reject},hints));
      }});
    }else lease!.submit(pcm,{result,error},hints);
  };
  const boundaries = createSpeechBoundaries(({pcm, startSample}) => {
    // Preserve the fixed-window silence policy; R92 did not gate candidate windows.
    if(!speechWindowSilent(pcm)) enqueue(pcm,Math.max(0,anchor!+startSample/16));
  });
  try {
    state('preparing');
    context = new AudioContext({sampleRate: RATE});
    if (context.sampleRate !== RATE) throw Error('This browser cannot prepare shared audio for transcription.');
    if(!programme){lease = acquireLocalSpeechLease('live', {signal:options.signal,onFatal:fail});await lease.ready;current();}
    await bounded(context.audioWorklet.addModule(ASR_RUNTIME.worklet), 15000, options.signal); current();
    node = new AudioWorkletNode(context, 'same-end-shared-audio-v1', {numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit', outputChannelCount: [1]});
    source = context.createMediaStreamSource(new MediaStream([clone]));
    node.port.onmessage = event => {
      if (stopped) return;
      try {
        const m = event.data;
        if (m?.type !== 'pcm' || !(m.pcm instanceof ArrayBuffer) || m.pcm.byteLength !== 2048 * 4 || !Number.isSafeInteger(m.frame) || m.frame < 0) throw Error('Invalid shared audio samples.');
        const block = new Float32Array(m.pcm);
        const hints=options.speechHints?.();
        if(currentHints!==hints){boundaries.reset();continuity++;currentHints=hints}
        if (anchor === undefined) anchor = Math.max(0, performance.now() - options.sourceStartedAt - block.length / 16) - m.frame / 16;
        if (expectedFrame !== undefined && m.frame !== expectedFrame) { boundaries.reset(); continuity++; state('behind'); }
        if (options.onPcm) { try { options.onPcm(block, anchor + m.frame / 16); } catch { /* A listener cannot stop transcription. */ } }
        boundaries.push(block,m.frame);
        expectedFrame = m.frame + block.length;
        node!.port.postMessage({type: 'credit'});
      } catch (error) { fail(error instanceof Error ? error : Error('Shared audio processing failed.')); }
    };
    source.connect(node); node.connect(context.destination); await bounded(context.resume(), 5000, options.signal); current();
    watch = setInterval(() => { if (options.track.readyState !== 'live') ended(); }, 500);
    started = true; state(programme?'hosted-ready':'listening');
    return {stop};
  } catch (error) { await stop(); throw error; }
}
