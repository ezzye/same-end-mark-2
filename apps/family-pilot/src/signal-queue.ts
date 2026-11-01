// Outgoing room signalling only. This does not pace heads or media.
export const SIGNAL_BUSY = 'Connection updates are busy. Use Rejoin live to retry.';
export const GATEWAY_ERROR = 'The room service could not deliver a connection update. Use Rejoin live to retry.';
export const GATEWAY_BUSY = 'The room service is busy. Use Rejoin live to retry.';

const SEND_INTERVAL_MS = 500;
const MAX_AGE_MS = 10_000;
const MAX_PENDING = 64;
const MAX_PENDING_BYTES = 512 * 1024;
const MAX_MESSAGE_BYTES = 30 * 1024;

export function classifyUntypedMessage(value: unknown): string {
  try {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return GATEWAY_ERROR;
    const frame = value as Record<string, unknown>;
    const keys = Object.keys(frame);
    const validKeys = keys.every(key => ['message', 'requestId', 'connectionId'].includes(key));
    const validValues = keys.every(key => typeof frame[key] === 'string' && (frame[key] as string).length <= 256);
    if (!validKeys || !validValues || typeof frame.message !== 'string' || frame.message.length > 128) return GATEWAY_ERROR;
    if (frame.message === 'LimitExceededException' || frame.message === 'TooManyRequestsException') return GATEWAY_BUSY;
  } catch { /* Malformed values are never displayed. */ }
  return GATEWAY_ERROR;
}

type Job = {wire: string; bytes: number; description: boolean; created: number; current: () => boolean};
type Options = {
  signal: AbortSignal;
  current: () => boolean;
  send: (wire: string) => void;
  error: (message: string) => void;
  now?: () => number;
  schedule?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  cancel?: (id: ReturnType<typeof setTimeout>) => void;
};

export function createSignalQueue(options: Options) {
  const now = options.now || (() => performance.now());
  const schedule = options.schedule || ((fn, ms) => setTimeout(fn, ms));
  const cancel = options.cancel || clearTimeout;
  let jobs: Job[] = [];
  let pendingBytes = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastSent = -Infinity;
  let closed = false;

  const reportBusy = () => { try { options.error(SIGNAL_BUSY); } catch { /* UI callbacks cannot escape timers. */ } };
  const dispose = () => {
    if (closed) return;
    closed = true;
    if (timer !== undefined) cancel(timer);
    timer = undefined;
    jobs = [];
    pendingBytes = 0;
    options.signal.removeEventListener('abort', dispose);
  };
  const jobIsCurrent = (job: Job) => {
    try { return options.current() && job.current(); } catch { return false; }
  };
  const pump = () => {
    timer = undefined;
    if (closed) return;
    if (options.signal.aborted) { dispose(); return; }
    try {
      if (!options.current()) { dispose(); return; }
      const time = now();
      let expired = false;
      jobs = jobs.filter(job => {
        if (!jobIsCurrent(job)) { pendingBytes -= job.bytes; return false; }
        if (time - job.created >= MAX_AGE_MS) { pendingBytes -= job.bytes; expired = true; return false; }
        return true;
      });
      if (expired) reportBusy();
      if (!jobs.length) return;
      const delay = Math.max(0, SEND_INTERVAL_MS - (time - lastSent));
      if (delay > 0) {
        const expiry = Math.min(...jobs.map(job => Math.max(0, MAX_AGE_MS - (time - job.created))));
        timer = schedule(pump, Math.min(delay, expiry));
        return;
      }
      const priorityIndex = jobs.findIndex(job => job.description);
      const job = jobs.splice(priorityIndex < 0 ? 0 : priorityIndex, 1)[0];
      pendingBytes -= job.bytes;
      try {
        options.send(job.wire);
        lastSent = now();
      } catch {
        // The socket's outcome is unknown. Do not retry or send later jobs.
        dispose();
        reportBusy();
        return;
      }
      if (jobs.length) timer = schedule(pump, Math.max(0, SEND_INTERVAL_MS - (now() - lastSent)));
    } catch { dispose(); reportBusy(); }
  };
  options.signal.addEventListener('abort', dispose, {once: true});
  if (options.signal.aborted) dispose();

  return {
    dispose,
    enqueue(to: string, data: unknown, current: () => boolean) {
      if (closed) return;
      try {
        const wire = JSON.stringify({type: 'signal', to, data});
        const bytes = new TextEncoder().encode(wire).length;
        if (bytes > MAX_MESSAGE_BYTES || jobs.length >= MAX_PENDING || pendingBytes + bytes > MAX_PENDING_BYTES) {
          reportBusy();
          return;
        }
        const value = data as {description?: unknown; signal?: {description?: unknown}} | null;
        const description = !!(value?.description || value?.signal?.description);
        jobs.push({wire, bytes, description, created: now(), current});
        pendingBytes += bytes;
        if (timer === undefined) pump();
      } catch { reportBusy(); }
    },
  };
}
