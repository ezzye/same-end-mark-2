import {ASR_MODEL, ASR_RUNTIME} from '../asr-assets.mjs';
import {normalizeTranscriptionSegments} from './transcription-segments';

type Engine = {
  HEAPU8: Uint8Array; HEAPF32: Float32Array;
  _malloc(bytes: number): number; _free(pointer: number): void;
  UTF8ToString(pointer: number): string;
  _asr_init(pointer: number, bytes: number): number;
  _asr_transcribe(pointer: number, samples: number): number;
  _asr_result(): number; _asr_error(): number; _asr_destroy(): void;
};
type Scope = {onmessage: ((event: MessageEvent) => void) | null; postMessage(value: unknown): void; importScripts(url: string): void};
const scope = globalThis as unknown as Scope;
declare function createSameEndAsr(options: {locateFile: () => string; print: () => void; printErr: () => void}): Promise<Engine>;
let engine: Engine | undefined, initializing = false, processing = false;
const errorText = (error: unknown) => error instanceof Error ? error.message.slice(0, 160) : 'Local transcription failed.';
const digest = async (bytes: ArrayBuffer) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(n => n.toString(16).padStart(2, '0')).join('');

scope.onmessage = event => {
  void handle(event.data).catch(error => scope.postMessage({type: 'error', message: errorText(error)}));
};
async function handle(message: unknown) {
  if (!message || typeof message !== 'object') throw Error('Invalid transcription request.');
  const m = message as Record<string, unknown>;
  if (m.type === 'init') {
    if (engine || initializing || !(m.model instanceof ArrayBuffer) || m.model.byteLength !== ASR_MODEL.bytes) throw Error('Invalid model initialization.');
    initializing = true;
    if (await digest(m.model) !== ASR_MODEL.sha256) throw Error('Local model integrity check failed.');
    scope.importScripts(ASR_RUNTIME.script);
    const candidate = await createSameEndAsr({locateFile: () => ASR_RUNTIME.wasm, print: () => {}, printErr: () => {}});
    let pointer = 0;
    try {
      pointer = candidate._malloc(m.model.byteLength);
      if (!pointer) throw Error('Not enough memory for local transcription.');
      candidate.HEAPU8.set(new Uint8Array(m.model), pointer);
      if (candidate._asr_init(pointer, m.model.byteLength) !== 0) throw Error(candidate.UTF8ToString(candidate._asr_error()));
    } catch (error) { candidate._asr_destroy(); throw error; }
    finally { if (pointer) candidate._free(pointer); }
    engine = candidate;
    scope.postMessage({type: 'ready', memoryBytes: engine.HEAPU8.buffer.byteLength});
    return;
  }
  if (m.type !== 'chunk' || !engine || processing || !Number.isSafeInteger(m.id) || !(m.pcm instanceof ArrayBuffer) || m.pcm.byteLength < 16000 * 4 || m.pcm.byteLength > 160000 * 4 || m.pcm.byteLength % 4) throw Error('Invalid audio window.');
  processing = true;
  let pointer = 0;
  const started = performance.now();
  try {
    const pcm = new Float32Array(m.pcm);
    for (const sample of pcm) if (!Number.isFinite(sample) || Math.abs(sample) > 1) throw Error('Invalid audio sample.');
    pointer = engine._malloc(m.pcm.byteLength);
    if (!pointer) throw Error('Not enough memory for an audio window.');
    engine.HEAPF32.set(pcm, pointer >>> 2);
    if (engine._asr_transcribe(pointer, pcm.length) !== 0) throw Error(engine.UTF8ToString(engine._asr_error()));
    const raw = engine.UTF8ToString(engine._asr_result());
    if (raw.length > 32768) throw Error('Transcription result exceeded its limit.');
    const result = JSON.parse(raw), duration = pcm.length / 16;
    const {segments, omittedSegments, adjustedSegments} = normalizeTranscriptionSegments(result, duration);
    scope.postMessage({type: 'result', id: m.id, segments, omittedSegments, adjustedSegments, memoryBytes: engine.HEAPU8.buffer.byteLength, elapsedMs: performance.now() - started});
  } finally { if (pointer) engine._free(pointer); processing = false; }
}
