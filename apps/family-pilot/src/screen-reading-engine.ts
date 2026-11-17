// Speak the pinned tesseract.js 6.0.1 worker protocol directly. Its public
// createWorker promise does not give us ownership until setup completes.
const DEFAULT_PARAMETERS = {
  tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789:-+ ',
};

type AssetPaths = {worker: string; core: string; lang: string};
type WorkerOptions = {
  signal?: AbortSignal;
  timeoutMs?: number;
  makeWorker?: (url: string) => Worker;
  setTimer?: (callback: () => void, delay: number) => unknown;
  clearTimer?: (timer: unknown) => void;
};
type PendingJob = {resolve: (data: unknown) => void; reject: (error: Error) => void};

export async function createScreenReadingEngine(
  paths: AssetPaths,
  parameters: Record<string, string> = DEFAULT_PARAMETERS,
  options: WorkerOptions = {},
) {
  const started = performance.now();
  const {signal} = options;
  const abortError = () => new DOMException('Screen reading stopped', 'AbortError');
  if (signal?.aborted) throw abortError();
  if (typeof location !== 'undefined') {
    for (const path of Object.values(paths)) {
      if (new URL(path, location.href).origin !== location.origin) {
        throw Error('Screen reading assets must be same-origin');
      }
    }
  }

  const worker = options.makeWorker ? options.makeWorker(paths.worker) : new Worker(paths.worker);
  const setTimer = options.setTimer ?? ((callback, delay) => setTimeout(callback, delay));
  const clearTimer = options.clearTimer ?? (timer => clearTimeout(timer as ReturnType<typeof setTimeout>));
  const jobs = new Map<string, PendingJob>();
  const failure = new AbortController();
  let stopped = false;
  let sequence = 0;

  function stop(error: Error) {
    if (stopped) return;
    stopped = true;
    signal?.removeEventListener('abort', abort);
    worker.onmessage = null;
    worker.onerror = null;
    worker.onmessageerror = null;
    worker.terminate();
    for (const job of jobs.values()) job.reject(error);
    jobs.clear();
  }

  function abort() {
    stop(abortError());
  }

  signal?.addEventListener('abort', abort, {once: true});
  function workerFailed() {
    const error = Error('Screen recogniser worker failed');
    stop(error);
    failure.abort(error);
  }

  worker.onerror = event => {
    event.preventDefault();
    workerFailed();
  };
  worker.onmessageerror = workerFailed;
  worker.onmessage = event => {
    const {jobId, action, status, data} = event.data ?? {};
    if (status !== 'resolve' && status !== 'reject') return;
    const key = action + '-' + jobId;
    const job = jobs.get(key);
    if (!job) return;
    jobs.delete(key);
    if (status === 'resolve') job.resolve(data);
    else job.reject(Error('Screen recogniser job failed'));
  };

  function runJob(action: string, payload: unknown): Promise<unknown> {
    if (stopped) return Promise.reject(abortError());
    const jobId = String(++sequence);
    const key = action + '-' + jobId;
    return new Promise((resolve, reject) => {
      jobs.set(key, {resolve, reject});
      try {
        worker.postMessage({workerId: 'screen-reading', jobId, action, payload});
      } catch (error) {
        jobs.delete(key);
        reject(error);
      }
    });
  }

  const timer = setTimer(() => stop(Error('Screen recogniser startup timed out')), options.timeoutMs ?? 45_000);
  try {
    await runJob('load', {options: {lstmOnly: true, corePath: paths.core, logging: false}});
    await runJob('loadLanguage', {langs: 'eng', options: {langPath: paths.lang, gzip: true, lstmOnly: true}});
    await runJob('initialize', {langs: 'eng', oem: 1, config: {}});
    await runJob('setParameters', {params: parameters});
    if (stopped) throw abortError();
  } catch (error) {
    stop(error instanceof Error ? error : Error('Screen recogniser failed'));
    throw error;
  } finally {
    clearTimer(timer);
  }

  return {
    failure: failure.signal,
    loadMs: Math.round(performance.now() - started),
    async recognise(image: Blob, options: {tessedit_pageseg_mode?: string; tessedit_char_whitelist?: string} = {}) {
      const bytes = new Uint8Array(await image.arrayBuffer());
      const result = await runJob('recognize', {image: bytes, options, output: {text: true}});
      const {text, confidence} = result as {text: string; confidence: number};
      return {text, confidence};
    },
    async close() {
      stop(abortError());
    },
  };
}
