import {ASR_MODEL, ASR_RUNTIME} from '../asr-assets.mjs';
import {normalizeTranscriptionSegments} from './transcription-segments';
import {speechWindowSilent} from './speech-silence';

type Engine = {
  HEAPU8: Uint8Array; HEAPF32: Float32Array;
  _malloc(bytes: number): number; _free(pointer: number): void;
  UTF8ToString(pointer: number): string;
  _asr_init(pointer: number, bytes: number): number;
  _asr_transcribe(pointer: number, samples: number): number;
  _asr_transcribe_with_hints(pointer: number, samples: number, full: number, compact: number): number;
  _asr_result(): number; _asr_error(): number; _asr_destroy(): void;
};
type Scope = {onmessage: ((event: MessageEvent) => void) | null; postMessage(value: unknown): void; importScripts(url: string): void};
const scope = globalThis as unknown as Scope;
declare function createSameEndAsr(options: {locateFile: () => string; print: () => void; printErr: () => void}): Promise<Engine>;
let engine: Engine | undefined, initializing = false, processing = false;
const errorText = (error: unknown) => error instanceof Error ? error.message.slice(0, 160) : 'Local transcription failed.';
const digest = async (bytes: ArrayBuffer) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(n => n.toString(16).padStart(2, '0')).join('');

const surnameParticles = new Set(['al', 'bin', 'da', 'das', 'de', 'del', 'den', 'der', 'di', 'do', 'dos', 'du', 'el', 'la', 'le', 'ten', 'ter', 'van', 'von']);
const nameCharacters = /^[\p{L}\p{M}\p{N} .’'&/\p{Pd}]+$/u;
function surname(name: string) {
  const parts = name.split(' ');
  let start = parts.length - 1;
  if (start > 0 && /^(?:jr\.?|sr\.?|ii|iii|iv)$/i.test(parts[start])) start--;
  while (start > 0 && surnameParticles.has(parts[start - 1].toLowerCase())) start--;
  return parts.slice(start).join(' ');
}

function encodeHints(value: unknown) {
  if (!Array.isArray(value) || !value.length || value.length > 62) return;
  const names: string[] = [];
  for (const part of value) {
    if (typeof part !== 'string' || !part.length || part.length > 80) return;
    const name = part.normalize('NFC').replace(/\p{Zs}+/gu, ' ').trim();
    if (!nameCharacters.test(name) || !/\p{L}/u.test(name)) return;
    names.push(name);
  }
  const encoder = new TextEncoder();
  const encode = (terms: string[]) => {
    const list = [...new Set(terms)].join(', ');
    return encoder.encode(' ' + list + (list.endsWith('.') ? '' : '.') + '\0');
  };
  // The first two terms are the teams when a team sheet is present. Keep both
  // intact, and offer a complete compact form if the full list will not fit.
  const compact = names.map((name, index) => index < 2 ? name : surname(name));
  return {full: encode(names), compact: encode(compact)};
}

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
  let pointer = 0, hintPointer = 0;
  const started = performance.now();
  try {
    const pcm = new Float32Array(m.pcm);
    for (const sample of pcm) if (!Number.isFinite(sample) || Math.abs(sample) > 1) throw Error('Invalid audio sample.');
    pointer = engine._malloc(m.pcm.byteLength);
    if (!pointer) throw Error('Not enough memory for an audio window.');
    engine.HEAPF32.set(pcm, pointer >>> 2);
    const hints = encodeHints(m.hints);
    if (hints && !speechWindowSilent(pcm)) {
      hintPointer = engine._malloc(hints.full.length + hints.compact.length);
      if (!hintPointer) throw Error('Not enough memory for speech hints.');
      const compactPointer = hintPointer + hints.full.length;
      engine.HEAPU8.set(hints.full, hintPointer);
      engine.HEAPU8.set(hints.compact, compactPointer);
      if (engine._asr_transcribe_with_hints(pointer, pcm.length, hintPointer, compactPointer) !== 0) throw Error(engine.UTF8ToString(engine._asr_error()));
    } else if (engine._asr_transcribe(pointer, pcm.length) !== 0) throw Error(engine.UTF8ToString(engine._asr_error()));
    const raw = engine.UTF8ToString(engine._asr_result());
    if (raw.length > 32768) throw Error('Transcription result exceeded its limit.');
    const result = JSON.parse(raw), duration = pcm.length / 16;
    const {segments, omittedSegments, adjustedSegments} = normalizeTranscriptionSegments(result, duration);
    scope.postMessage({type: 'result', id: m.id, segments, omittedSegments, adjustedSegments, ...(hints ? {hintTokens: hintPointer ? result.hintTokens : 0} : {}), memoryBytes: engine.HEAPU8.buffer.byteLength, elapsedMs: performance.now() - started});
  } finally {
    if (hintPointer) engine._free(hintPointer);
    if (pointer) engine._free(pointer);
    processing = false;
  }
}
