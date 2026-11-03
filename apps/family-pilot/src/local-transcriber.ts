import {ASR_MODEL, ASR_RUNTIME} from '../asr-assets.mjs';

type Segment = {text: string; startMs: number; endMs: number};
type PrepareOptions = {signal?: AbortSignal; onProgress?: (loaded: number, total: number) => void};
type Options = {
  track: MediaStreamTrack; sourceStartedAt: number; signal?: AbortSignal;
  onSegment: (segment: Segment) => void;
  onState?: (state: string) => void; onError?: (error: Error) => void;
};
const RATE = 16000, WINDOW = RATE * 10, MAX_HEAP = 768 * 1024 * 1024;
let prepared: Uint8Array | undefined, preparing = false;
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

/** Explicit user action only; no audio is read or sent during preparation. */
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
    if (typeof caches !== 'undefined') {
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
    if (cache) { try { await bounded(cache.put(key, new Response(bytes.buffer, {headers: {'Content-Type': 'application/octet-stream'}})), 5000, controller.signal); } catch { assertActive(controller.signal); } }
    assertActive(controller.signal); prepared = bytes; progress(bytes.byteLength);
    return {modelBytes: bytes.byteLength, fromCache: false};
  } finally { controller.abort(); options.signal?.removeEventListener('abort', cancel); preparing = false; }
}

/** Borrow an audio track; only the derived track and this worker are owned here. */
export async function createLocalTranscriber(options: Options): Promise<{stop(): Promise<void>}> {
  assertActive(options.signal);
  if (!localTranscriberSupported() || !prepared) throw Error('Prepare local English transcription first.');
  if (options.track.kind !== 'audio' || options.track.readyState !== 'live' || !Number.isFinite(options.sourceStartedAt)) throw Error('A live shared audio track is required.');
  const clone = options.track.clone();
  let worker: Worker | undefined, context: AudioContext | undefined, node: AudioWorkletNode | undefined, source: MediaStreamAudioSourceNode | undefined;
  let stopped = false, started = false, failure: Error | undefined;
  let initTimer: ReturnType<typeof setTimeout> | undefined, inferTimer: ReturnType<typeof setTimeout> | undefined, watch: ReturnType<typeof setInterval> | undefined;
  let resolveReady: () => void = () => {}, rejectReady: (error: Error) => void = () => {};
  const ready = new Promise<void>((yes, no) => { resolveReady = yes; rejectReady = no; });
  // A late startup error must remain handled even if an earlier operation throws.
  void ready.catch(() => {});
  const state = (value: string) => { if (!stopped) { try { options.onState?.(value); } catch { /* Observers do not own capture. */ } } };
  const stopNow = () => {
    if (stopped) return;
    stopped = true;
    if (initTimer) clearTimeout(initTimer); if (inferTimer) clearTimeout(inferTimer); if (watch) clearInterval(watch);
    options.signal?.removeEventListener('abort', cancel);
    options.track.removeEventListener('ended', ended); clone.removeEventListener('ended', ended);
    node?.port.postMessage({type: 'stop'}); if(node){node.port.onmessage=null;node.port.close()} node?.disconnect(); source?.disconnect();
    clone.stop(); if(worker){worker.onmessage=null;worker.onerror=null;worker.onmessageerror=null;worker.terminate()} rejectReady(failure || aborted());
  };
  const stop = async () => { stopNow(); if (context && context.state !== 'closed') await bounded(context.close(), 2500).catch(() => {}); };
  const fail = (error: Error) => { if (stopped) return; failure = error; stopNow(); void stop(); if (started) { try { options.onError?.(error); } catch { /* Error observers cannot revive this worker. */ } } };
  const cancel = () => { stopNow(); void stop(); };
  const ended = () => fail(Error('Shared audio ended.'));
  const current = () => { assertActive(options.signal); if (stopped) throw failure || aborted(); };
  options.signal?.addEventListener('abort', cancel, {once: true});
  options.track.addEventListener('ended', ended, {once: true}); clone.addEventListener('ended', ended, {once: true});

  type Window = {id: number; pcm: Float32Array; startMs: number};
  let nextId = 0, inFlight: Window | undefined, pending: Window | undefined;
  let samples = new Float32Array(WINDOW), used = 0, firstFrame = 0, expectedFrame: number | undefined, anchor: number | undefined;
  const send = (window: Window) => {
    inFlight = window;
    inferTimer = setTimeout(() => fail(Error('Local transcription could not keep up.')), 45000);
    worker!.postMessage({type: 'chunk', id: window.id, pcm: window.pcm.buffer}, [window.pcm.buffer]);
  };
  const enqueue = (window: Window) => {
    if (!inFlight) send(window);
    else { if (pending) state('behind'); pending = window; }
  };
  try {
    state('preparing');
    context = new AudioContext({sampleRate: RATE});
    if (context.sampleRate !== RATE) throw Error('This browser cannot prepare shared audio for transcription.');
    worker = new Worker(ASR_RUNTIME.worker);
    worker.onerror = event => { event.preventDefault(); fail(Error('Local transcription worker failed.')); };
    worker.onmessageerror = () => fail(Error('Local transcription worker message failed.'));
    worker.onmessage = event => {
      if (stopped) return;
      try {
        const message = event.data;
        if (message?.type === 'error') throw Error('The local speech engine could not complete this audio window.');
        if (!Number.isSafeInteger(message?.memoryBytes) || message.memoryBytes > MAX_HEAP || message.memoryBytes < 0) throw Error('Invalid local speech memory report.');
        if (message.type === 'ready') { if (initTimer) clearTimeout(initTimer); resolveReady(); return; }
        if (message.type !== 'result' || !inFlight || message.id !== inFlight.id || !Array.isArray(message.segments) || message.segments.length > 64) throw Error('Unexpected local speech result.');
        const omitted = message.omittedSegments ?? 0, adjusted = message.adjustedSegments ?? 0;
        if (![omitted, adjusted].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 64)) throw Error('Invalid local speech timing report.');
        if (inferTimer) clearTimeout(inferTimer);
        const window = inFlight; inFlight = undefined;
        for (const segment of message.segments) {
          if (!segment || typeof segment.text !== 'string' || segment.text.length > 500 || typeof segment.startMs !== 'number' || typeof segment.endMs !== 'number' || !Number.isFinite(segment.startMs) || !Number.isFinite(segment.endMs) || segment.startMs < 0 || segment.endMs > 10000 || segment.endMs <= segment.startMs) throw Error('Invalid local speech timing.');
          options.onSegment({text: segment.text, startMs: Math.round(window.startMs + segment.startMs), endMs: Math.round(window.startMs + segment.endMs)});
          if (stopped) return;
        }
        if (omitted) state('incomplete');
        else if (adjusted) state('timing-adjusted');
        if (pending) { const next = pending; pending = undefined; send(next); }
        else if (!omitted && !adjusted) state('listening');
      } catch (error) { fail(error instanceof Error ? error : Error('Local transcription failed.')); }
    };
    initTimer = setTimeout(() => fail(Error('Local transcription did not start in time.')), 45000);
    const model = prepared.slice().buffer;
    worker.postMessage({type: 'init', model}, [model]);
    await ready; current();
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
        if (expectedFrame !== undefined && m.frame !== expectedFrame) { used = 0; state('behind'); }
        if (!used) firstFrame = m.frame;
        for (let index = 0; index < block.length;) {
          const count = Math.min(WINDOW - used, block.length - index);
          samples.set(block.subarray(index, index + count), used); used += count; index += count;
          if (used === WINDOW) {
            let energy = 0; for (const value of samples) energy += value * value;
            if (Math.sqrt(energy / WINDOW) >= 0.002) enqueue({id: ++nextId, pcm: samples, startMs: Math.max(0, anchor + firstFrame / 16)});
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
