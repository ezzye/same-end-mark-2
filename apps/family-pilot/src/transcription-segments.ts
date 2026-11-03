export type TranscriptionSegment = {text: string; startMs: number; endMs: number};

// Intersect model timing with the audio actually supplied. A model can predict
// timestamps beyond a short chunk; that must not end a live transcription.
export function normalizeTranscriptionSegments(result: unknown, duration: number): {segments: TranscriptionSegment[]; omittedSegments: number; adjustedSegments: number} {
  if (!Number.isFinite(duration) || duration <= 0 || duration > 10000 || !result || typeof result !== 'object' || Array.isArray(result)) throw Error('Invalid transcription result.');
  const raw = (result as {segments?: unknown}).segments;
  if (!Array.isArray(raw) || raw.length > 64) throw Error('Invalid transcription result.');
  const segments: TranscriptionSegment[] = []; let omittedSegments = 0, adjustedSegments = 0;
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw Error('Invalid transcription segment.');
    const {text, startMs, endMs} = item as Record<string, unknown>;
    if (typeof text !== 'string' || text.length > 500 || typeof startMs !== 'number' || typeof endMs !== 'number' || !Number.isFinite(startMs) || !Number.isFinite(endMs)) throw Error('Invalid transcription segment.');
    const start = Math.max(0, startMs), end = Math.min(duration, endMs), trimmed = text.trim();
    if (!trimmed || endMs <= startMs || end <= start) { omittedSegments++; continue; }
    if (start !== startMs || end !== endMs) adjustedSegments++;
    segments.push({text: trimmed, startMs: start, endMs: end});
  }
  return {segments, omittedSegments, adjustedSegments};
}
