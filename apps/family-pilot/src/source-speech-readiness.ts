type Source = {signal: AbortSignal; track?: {readyState: string; addEventListener?: EventTarget['addEventListener']; removeEventListener?: EventTarget['removeEventListener']}};
type Context<T extends Source> = {
  wanted: () => boolean;
  current: (source: T) => boolean;
  supported: () => boolean;
  prepared: () => boolean;
  prepare: (signal: AbortSignal, progress: (loaded: number, total: number) => void) => Promise<unknown>;
  ready: (source: T) => void;
  status: (text: string) => void;
};

/** Prepare only the selected source. Keep one preparation alive until it settles,
 * including after cancellation, so source changes cannot overlap model loading.
 */
export function createSourceSpeechReadiness<T extends Source>(ctx: Context<T>) {
  let desired: T | undefined, generation = 0, scheduled = false;
  let active: {abort: AbortController; detach: () => void} | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined, attempts = 0;
  const cancelRetry = () => { clearTimeout(retry); retry = undefined; };
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => { scheduled = false; pump(); });
  };
  function pump() {
    const source = desired;
    if (active || !source || !ctx.current(source) || source.signal.aborted || !ctx.wanted()) return;
    // An absent/dead tab-audio track must never trigger a model download.
    if (!source.track || source.track.readyState !== 'live') {
      desired = undefined;
      ctx.status('No shared audio was selected. Video, pictures and chat can continue.');
      return;
    }
    if (!ctx.supported()) {
      desired = undefined;
      ctx.status('Automatic transcription is unavailable in this browser. Clips and chat can continue.');
      return;
    }
    const stamp = generation, abort = new AbortController();
    const ended = () => {
      abort.abort();
      if (generation === stamp && desired === source) {
        desired = undefined;
        if (ctx.current(source)) ctx.status('Transcription preparation stopped when shared audio ended. Clips and chat can continue.');
      }
    };
    source.signal.addEventListener('abort', ended, {once: true});
    source.track.addEventListener?.('ended', ended, {once: true});
    const job = active = {abort, detach: () => {
      source.signal.removeEventListener('abort', ended);
      source.track?.removeEventListener?.('ended', ended);
    }};
    const current = () => generation === stamp && desired === source && !abort.signal.aborted &&
      !source.signal.aborted && source.track?.readyState === 'live' && ctx.wanted() && ctx.current(source);
    void (async () => {
      try {
        if (!ctx.prepared()) {
          if (current()) ctx.status('Preparing the local English model automatically (about 31 MB)…');
          attempts++;
          await ctx.prepare(abort.signal, (loaded, total) => {
            if (current()) ctx.status(`Preparing the local English model: ${Math.round(loaded / Math.max(total, 1) * 100)}%`);
          });
        }
        if (current()) { desired = undefined; attempts = 0; ctx.ready(source); }
      } catch {
        if (current()) {
          // Two backed-off retries handle transient outages without a download storm.
          if (attempts < 3) {
            const delay = attempts === 1 ? 15_000 : 60_000;
            ctx.status('Transcription preparation paused. It will retry automatically; clips and chat can continue.');
            retry = setTimeout(() => { retry = undefined; if (generation === stamp) schedule(); }, delay);
          } else {
            desired = undefined;
            ctx.status('Automatic transcription could not prepare after three attempts. Clips and chat can continue; use Retry English model to try again.');
          }
        } else if (generation === stamp && desired === source && source.track?.readyState !== 'live') {
          desired = undefined;
          if (ctx.current(source)) ctx.status('Transcription preparation stopped when shared audio ended. Clips and chat can continue.');
        }
      } finally {
        job.detach();
        if (active === job) active = undefined;
        // An aborted source is terminal, not an instruction to restart preparation.
        if (desired?.signal.aborted) desired = undefined;
        if (generation !== stamp) schedule();
      }
    })();
  }
  return {
    update(source?: T) {
      generation++;
      cancelRetry(); attempts = 0;
      desired = source;
      active?.abort.abort();
      schedule();
    },
    clear() { generation++; cancelRetry(); attempts = 0; desired = undefined; active?.abort.abort(); },
    get busy() { return !!active; },
  };
}
