// Only the read-only configuration fetch is retried. Room actions have their own lifetimes.
export function createStartupConfig<T>(options: {
  request: (signal: AbortSignal) => Promise<Response>;
  valid: (value: unknown) => value is T;
  status: (state: 'loading' | 'retrying' | 'failed' | 'invalid' | 'error' | 'ready') => void;
  ready: (config: T) => void;
  delayMs?: number;
  timeoutMs?: number;
}) {
  let generation = 0, active: AbortController | undefined, ready = false, interrupted = false;
  const cancelled = () => new DOMException('Startup cancelled', 'AbortError');
  async function run() {
    if (ready || active) return;
    const abort = active = new AbortController(), stamp = ++generation;
    const current = () => !abort.signal.aborted && stamp === generation;
    const wait = (ms: number) => new Promise<void>((resolve, reject) => {
      const stop = () => { clearTimeout(timer); reject(cancelled()); };
      const timer = setTimeout(() => { abort.signal.removeEventListener('abort', stop); resolve(); }, ms);
      abort.signal.addEventListener('abort', stop, {once:true});
      if (abort.signal.aborted) stop();
    });
    try {
      options.status('loading');
      for (let attempt = 0; attempt < 3; attempt++) {
        let result: { response: Response; value?: unknown; invalid?: boolean };
        const requestAbort = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        let stop: () => void = () => {};
        try {
          const cancellation = new Promise<never>((_, reject) => {
            stop = () => { requestAbort.abort(); reject(cancelled()); };
            abort.signal.addEventListener('abort', stop, {once:true});
            if (abort.signal.aborted) stop();
            timer = setTimeout(() => { requestAbort.abort(); reject(Error('Configuration request timed out')); }, options.timeoutMs ?? 15000);
          });
          result = await Promise.race([(async () => {
            const response = await options.request(requestAbort.signal);
            if (!response.ok) return {response};
            try { return {response, value: await response.json()}; }
            catch (error) {
              if (error instanceof TypeError) throw error;
              return {response, invalid: true};
            }
          })(), cancellation]);
          if (!current()) return;
        } catch {
          if (!current()) return;
          if (attempt === 2) { options.status('failed'); return; }
          options.status('retrying');
          await wait(options.delayMs ?? 1000);
          continue;
        } finally {
          clearTimeout(timer);
          abort.signal.removeEventListener('abort', stop);
        }
        const {response} = result;
        if (!response.ok) {
          if (response.status >= 500 && response.status <= 599 && attempt < 2) {
            options.status('retrying'); await wait(options.delayMs ?? 1000); continue;
          }
          options.status(response.status >= 500 && response.status <= 599 ? 'failed' : 'invalid'); return;
        }
        // A malformed or invalid response is a configuration error, not a transient failure.
        if (result.invalid || !options.valid(result.value)) { options.status('invalid'); return; }
        const value = result.value;
        ready = true;
        options.ready(value);
        options.status('ready');
        return;
      }
    } catch {
      // A preparation callback can have started other work: do not replay it.
      // Keep failures visible and never leave an unhandled rejection.
      if (current()) { ready = true; try { options.status('error'); } catch {} }
    } finally {
      if (active === abort) active = undefined;
    }
  }
  return {
    start: () => { interrupted = false; return run(); },
    suspend: () => { interrupted = !!active; generation++; active?.abort(); active = undefined; },
    resume: () => { if (interrupted) { interrupted = false; return run(); } return Promise.resolve(); },
  };
}
