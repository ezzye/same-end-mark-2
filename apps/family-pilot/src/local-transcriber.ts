import {repetitiveSpeech} from '../speech-concern.mjs';
import {ASR_MODEL, ASR_RUNTIME} from '../asr-assets.mjs';
import {createSharedSpeechWorker, type SpeechLease} from './shared-speech-worker';

type Segment = {text: string; startMs: number; endMs: number};
/** Local evidence only; never added to the published transcript wire format. */
export type SpeechWindowEvidence = Readonly<{continuity:number; startMs:number; endMs:number; omittedSegments:number;concern?:'repetitive-speech'}>;
type PrepareOptions = {signal?: AbortSignal; onProgress?: (loaded: number, total: number) => void};
type Options = {
  track: MediaStreamTrack; sourceStartedAt: number; signal?: AbortSignal;
  onSegment: (segment: Segment, evidence: SpeechWindowEvidence) => void;
  onState?: (state: string) => void; onError?: (error: Error) => void;
};
const RATE = 16000, WINDOW = RATE * 10;
let prepared: Uint8Array | undefined, preparing = false;
// CacheStorage writes cannot be cancelled. Retain the slot until the actual
// operation settles, even if the requesting source times out or is cancelled.
let pendingCacheWrite: Promise<void> | undefined;
const aborted = () => new DOMException('Transcription cancelled.', 'AbortError');
const assertActive = (signal?: AbortSignal) => { if (signal?.aborted) throw aborted(); };
const sha256 = async (bytes: Uint8Array) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes.buffer as ArrayBuffer))].map(n => n.toString(16).padStart(2, '0')).join('');
export const localTranscriberPrepared = () => !!prepared;
export const localTranscriberSupported = () => typeof Worker === 'function' && typeof AudioContext === 'function' && typeof AudioWorkletNode === 'function' && typeof crypto === 'object' && typeof crypto.subtle?.digest === 'function' && globalThis.isSecureContext === true;

async function bounded<T>(promise: Promise<T>, timeout: number, signal?: AbortSignal): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => reject?.(aborted());
  let reject: ((error: Error) => void) | undefined;
  try {
    assertActive(signal);
    return await Promise.race([promise, new Promise<T>((_, no) => {
      reject = no;
      timer = setTimeout(() => no(Error('Local transcription preparation timed out.')), timeout);
      signal?.addEventListener('abort', cancel, {once: true});
    })]);
  } finally { if (timer) clearTimeout(timer); signal?.removeEventListener('abort', cancel); }
}
async function readExact(response: Response, bytes: number, progress: ((received: number) => void) | undefined, signal: AbortSignal, timeout: number): Promise<Uint8Array> {
  if (!response.ok || !response.body) throw Error('The local transcription model is unavailable.');
  const reader = response.body.getReader();
  let output: Uint8Array | undefined = new Uint8Array(bytes), received = 0, closed = false;
  try {
    return await bounded((async () => {
      while (true) {
        const next = await reader.read();
        if (closed || !output) throw aborted();
        if (next.done) break;
        if (received + next.value.byteLength > bytes) throw Error('Model download exceeded its size limit.');
        output.set(next.value, received); received += next.value.byteLength; progress?.(received);
      }
      if (received !== bytes) throw Error('Model download was incomplete.');
      return output;
    })(), timeout, signal);
  } finally {
    closed = true; output = undefined;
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
          const bytes = await readExact(saved, ASR_MODEL.bytes, undefined, controller.signal, 5000);
          if (await sha256(bytes) === ASR_MODEL.sha256) {
            assertActive(controller.signal); prepared = bytes; progress(bytes.byteLength);
            return {modelBytes: bytes.byteLength, fromCache: true};
          }
          await bounded(cache.delete(key), 3000, controller.signal);
        }
      } catch { assertActive(controller.signal); cache = undefined; }
    }
    const bytes = new Uint8Array(ASR_MODEL.bytes);
    let loaded = 0;
    for (const part of ASR_MODEL.parts) {
      assertActive(controller.signal);
      const response = await bounded(fetch(part.path, {signal: controller.signal, redirect: 'error', credentials: 'omit'}), 20000, controller.signal);
      const chunk = await readExact(response, part.bytes, n => progress(loaded + n), controller.signal, 30000);
      if (await sha256(chunk) !== part.sha256) throw Error('Model download integrity check failed.');
      bytes.set(chunk, loaded); loaded += chunk.byteLength;
    }
    if (await sha256(bytes) !== ASR_MODEL.sha256) throw Error('Local model integrity check failed.');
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
    assertActive(controller.signal); prepared = bytes; progress(bytes.byteLength);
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

/** Borrow an audio track; only the derived track and this worker are owned here. */
export async function createLocalTranscriber(options: Options): Promise<{stop(): Promise<void>}> {
  assertActive(options.signal);
  if (!localTranscriberSupported() || !prepared) throw Error('Prepare local English transcription first.');
  if (options.track.kind !== 'audio' || options.track.readyState !== 'live' || !Number.isFinite(options.sourceStartedAt)) throw Error('A live shared audio track is required.');
  const clone = options.track.clone();
  let lease: SpeechLease | undefined, context: AudioContext | undefined, node: AudioWorkletNode | undefined, source: MediaStreamAudioSourceNode | undefined;
  let stopped = false, started = false, failure: Error | undefined;
  let watch: ReturnType<typeof setInterval> | undefined;
  const state = (value: string) => { if (!stopped) { try { options.onState?.(value); } catch { /* Observers do not own capture. */ } } };
  const stopNow = () => {
    if (stopped) return;
    stopped = true;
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

  let samples = new Float32Array(WINDOW), used = 0, firstFrame = 0, expectedFrame: number | undefined, anchor: number | undefined, continuity = 0;
  const enqueue = (pcm:Float32Array, startMs:number) => {
    const windowContinuity=continuity, windowStart=Math.round(startMs), windowEnd=Math.round(startMs+pcm.length/16);
    lease!.submit(pcm, {
      result: result => {
        if (stopped) return;
        try {
          const concern=repetitiveSpeech(result.segments.map(segment=>segment.text).join(' '))?'repetitive-speech':undefined;
          const evidence=Object.freeze({continuity:windowContinuity,startMs:windowStart,endMs:windowEnd,omittedSegments:result.omittedSegments,concern});
          for (const segment of result.segments) {
            options.onSegment({text:segment.text,startMs:Math.round(startMs+segment.startMs),endMs:Math.round(startMs+segment.endMs)},evidence);
            if (stopped) return;
          }
          if (result.omittedSegments) state('incomplete');
          else if (result.adjustedSegments) state('timing-adjusted');
          else state('listening');
        } catch (error) { fail(error instanceof Error ? error : Error('Local transcription failed.')); }
      },
      error: error => { if (error.message === 'Speech window superseded.') state('behind'); else if (error.name !== 'AbortError') fail(error); }
    });
  };
  try {
    state('preparing');
    context = new AudioContext({sampleRate: RATE});
    if (context.sampleRate !== RATE) throw Error('This browser cannot prepare shared audio for transcription.');
    lease = acquireLocalSpeechLease('live', {signal:options.signal,onFatal:fail});
    await lease.ready; current();
    await bounded(context.audioWorklet.addModule(ASR_RUNTIME.worklet), 15000, options.signal); current();
    node = new AudioWorkletNode(context, 'same-end-shared-audio-v1', {numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit', outputChannelCount: [1]});
    source = context.createMediaStreamSource(new MediaStream([clone]));
    node.port.onmessage = event => {
      if (stopped) return;
      try {
        const m = event.data;
        if (m?.type !== 'pcm' || !(m.pcm instanceof ArrayBuffer) || m.pcm.byteLength !== 2048 * 4 || !Number.isSafeInteger(m.frame) || m.frame < 0) throw Error('Invalid shared audio samples.');
        const block = new Float32Array(m.pcm);
        if (anchor === undefined) anchor = Math.max(0, performance.now() - options.sourceStartedAt - block.length / 16) - m.frame / 16;
        if (expectedFrame !== undefined && m.frame !== expectedFrame) { used = 0; continuity++; state('behind'); }
        if (!used) firstFrame = m.frame;
        for (let index = 0; index < block.length;) {
          const count = Math.min(WINDOW - used, block.length - index);
          samples.set(block.subarray(index, index + count), used); used += count; index += count;
          if (used === WINDOW) {
            let energy = 0; for (const value of samples) energy += value * value;
            if (Math.sqrt(energy / WINDOW) >= 0.002) enqueue(samples, Math.max(0, anchor + firstFrame / 16));
            samples = new Float32Array(WINDOW); used = 0; firstFrame = m.frame + index;
          }
        }
        expectedFrame = m.frame + block.length;
        node!.port.postMessage({type: 'credit'});
      } catch (error) { fail(error instanceof Error ? error : Error('Shared audio processing failed.')); }
    };
    source.connect(node); node.connect(context.destination); await bounded(context.resume(), 5000, options.signal); current();
    watch = setInterval(() => { if (options.track.readyState !== 'live') ended(); }, 500);
    started = true; state('listening');
    return {stop};
  } catch (error) { await stop(); throw error; }
}
