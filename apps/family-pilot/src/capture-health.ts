/** How well the sharer's page is keeping up with the sound it captures (ADR-079). Sound buffers wait in a queue of
 * about thirty seconds while the page is busy; a page that stays busy longer loses sound, which the encoder replaces
 * with silence. This module only measures and words that: how late encoded sound is arriving, and how long the page
 * was last held. It changes nothing in the capture. */
export const AUDIO_QUEUE_SECONDS = 30;
const WINDOW_MS = 60_000, BASELINE_MS = 300_000;

/** Lateness of encoded sound against its own recent best, so steady encoder delay and slow clock drift read as zero. */
export function createAudioLagMeter(now: () => number = () => performance.now()) {
  let samples: {at: number; late: number}[] = [];
  return {
    /** mediaSeconds: the packet's time in the recording. Returns how late it arrived, in milliseconds. */
    observe(mediaSeconds: number) {
      const at = now(); if (!Number.isFinite(mediaSeconds) || !Number.isFinite(at)) return 0;
      const late = at - mediaSeconds * 1000;
      samples.push({at, late});
      while (samples.length > 1 && at - samples[0].at > BASELINE_MS) samples.shift();
      if (samples.length > 4000) samples = samples.filter((_, i) => i % 2 === 1 || i === 0);
      let best = late; for (const s of samples) if (s.late < best) best = s.late;
      return Math.max(0, late - best);
    },
    reset() { samples = []; },
  };
}
export function createCaptureHealth(now: () => number = () => performance.now()) {
  let holds: {at: number; ms: number}[] = [], lags: {at: number; ms: number}[] = [], worstLag = 0, worstHold = 0;
  const trim = () => { const at = now(); holds = holds.filter(h => at - h.at <= WINDOW_MS); lags = lags.filter(l => at - l.at <= WINDOW_MS); };
  const add = (list: {at: number; ms: number}[], ms: number) => { if (Number.isFinite(ms) && ms > 0) { list.push({at: now(), ms}); if (list.length > 600) list.shift(); } };
  return {
    /** The page did not run for this long. */
    noteHold(ms: number) { add(holds, ms); if (Number.isFinite(ms)) worstHold = Math.max(worstHold, ms); },
    /** Encoded sound arrived this late. */
    noteAudioLag(ms: number) { add(lags, ms); if (Number.isFinite(ms)) worstLag = Math.max(worstLag, ms); },
    /** The last minute, and the worst of the whole capture. */
    state() { trim(); const max = (l: {ms: number}[]) => l.reduce((n, x) => Math.max(n, x.ms), 0); return {heldMaxMs: Math.round(max(holds)), lagMaxMs: Math.round(max(lags)), worstHeldMs: Math.round(worstHold), worstLagMs: Math.round(worstLag)}; },
    reset() { holds = []; lags = []; worstLag = 0; worstHold = 0; },
  };
}
/** One plain line for the sharer, or '' when sound is keeping up. */
export function captureHealthText(state: {heldMaxMs: number; lagMaxMs: number}): string {
  const lag = state.lagMaxMs / 1000;
  if (lag >= AUDIO_QUEUE_SECONDS - 3) return 'This laptop is too busy to keep up with the sound, and some is being lost from clips. Close other tabs or apps.';
  if (lag >= 2) return `This laptop is busy: sound for clips is being prepared ${Math.round(lag)} seconds late. None is lost while this stays under ${AUDIO_QUEUE_SECONDS} seconds.`;
  return '';
}
let audioLagObserver: ((ms: number) => void) | undefined;
/** Watch how late captured sound is being encoded on this page. One observer; pass undefined to stop. */
export function observeCaptureAudioLag(observer: ((ms: number) => void) | undefined) { audioLagObserver = observer; }
/** Called by the publisher, at most once a second. An observer's failure never reaches the capture. */
export function reportCaptureAudioLag(ms: number) { try { audioLagObserver?.(ms); } catch { /* observer */ } }
