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

// Only structurally valid ICE candidates receive a queue ordering hint.
function isRoutedCandidate(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const candidate = (value as {candidate?: unknown}).candidate;
  if (typeof candidate !== 'string' || candidate.length > 4096 || !candidate) return false;
  const fields = candidate.split(' ');
  if (fields.length < 8 || fields.some(field => !field || field.length > 256) || (fields.length - 8) % 2 !== 0) return false;
  const [foundation, component, transport, priority, address, port, marker, kind] = fields;
  if (!/^candidate:[A-Za-z0-9+/]{1,32}$/.test(foundation) || !/^[12]$/.test(component) || !/^(udp|tcp)$/i.test(transport) ||
      !/^\d{1,10}$/.test(priority) || Number(priority)>4294967295 || !/^[A-Za-z0-9.:%_-]{1,255}$/.test(address) ||
      !/^\d{1,5}$/.test(port) || Number(port)>65535 || Number(port)===0 || marker!=='typ' ||
      !fields.slice(8).every(field => /^[A-Za-z0-9.:%_+/-]+$/.test(field))) return false;
  return kind==='srflx' || kind==='prflx' || kind==='relay';
}

export type SignalQueueErrorDetail = {
  kind: 'candidate-drop' | 'hard';
  reason: 'expired' | 'capacity' | 'evicted' | 'oversize' | 'serialize' | 'send' | 'internal';
  signalKind: 'description' | 'candidate' | 'other';
  to?: string;
};
type Job = {wire: string; bytes: number; priority: number; created: number; current: () => boolean; to: string; signalKind: SignalQueueErrorDetail['signalKind']};
type Options = {
  signal: AbortSignal;
  current: () => boolean;
  send: (wire: string) => void;
  error: (message: string, detail?: SignalQueueErrorDetail) => void;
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
  const lastDestination = new Map<number,string>();
  const moveDestinationToBack = (priority:number,to:string) => {
    const same = jobs.filter(job => job.priority === priority && job.to === to);
    if (same.length) jobs = jobs.filter(job => job.priority !== priority || job.to !== to).concat(same);
  };
  const reportBusy = (reason: SignalQueueErrorDetail['reason'], job?: Pick<Job, 'signalKind' | 'to'>) => {
    const signalKind = job?.signalKind ?? 'other';
    const detail: SignalQueueErrorDetail = {
      kind: signalKind === 'candidate' && (reason === 'expired' || reason === 'capacity' || reason === 'evicted') ? 'candidate-drop' : 'hard',
      reason, signalKind, to: job?.to,
    };
    try { options.error(SIGNAL_BUSY, detail); }
    catch { /* UI callbacks cannot escape timers. */ }
  };
  const prune = (time: number) => {
    const expired: Job[] = [];
    jobs = jobs.filter(job => {
      if (!jobIsCurrent(job)) { pendingBytes -= job.bytes; return false; }
      if (time - job.created >= MAX_AGE_MS) { pendingBytes -= job.bytes; expired.push(job); return false; }
      return true;
    });
    if (!jobs.length && timer !== undefined) { cancel(timer); timer = undefined; }
    for (const job of expired) reportBusy('expired', job);
  };
  const dispose = () => {
    if (closed) return;
    closed = true;
    if (timer !== undefined) cancel(timer);
    timer = undefined;
    jobs = [];
    pendingBytes = 0;
    options.signal.removeEventListener('abort', dispose);
  };
  const jobIsCurrent = (job: Pick<Job, 'current'>) => {
    try { return options.current() && job.current(); } catch { return false; }
  };
  const pump = () => {
    timer = undefined;
    if (closed) return;
    if (options.signal.aborted) { dispose(); return; }
    try {
      if (!options.current()) { dispose(); return; }
      const time = now();
      prune(time);
      if (!jobs.length) return;
      const delay = Math.max(0, SEND_INTERVAL_MS - (time - lastSent));
      if (delay > 0) {
        const expiry = Math.min(...jobs.map(job => Math.max(0, MAX_AGE_MS - (time - job.created))));
        timer = schedule(pump, Math.min(delay, expiry));
        return;
      }
      // Serve descriptions first, then routed ICE. Within each class take turns by peer.
      const best = Math.min(...jobs.map(job => job.priority));
      const job = jobs.splice(jobs.findIndex(job => job.priority === best), 1)[0];
      pendingBytes -= job.bytes;
      try {
        options.send(job.wire);
        lastSent = now();
        lastDestination.set(best,job.to);
      } catch {
        // The socket's outcome is unknown. Do not retry or send later jobs.
        dispose();
        reportBusy('send', job);
        return;
      }
      // Rotate this destination behind every other waiting destination in the
      // same class. Its own jobs retain their original order.
      moveDestinationToBack(best,job.to);
      if (jobs.length) timer = schedule(pump, Math.max(0, SEND_INTERVAL_MS - (now() - lastSent)));
    } catch { dispose(); reportBusy('internal'); }
  };
  options.signal.addEventListener('abort', dispose, {once: true});
  if (options.signal.aborted) dispose();

  return {
    dispose,
    enqueue(to: string, data: unknown, current: () => boolean) {
      if (closed) return;
      try {
        const wire = JSON.stringify({type: 'signal', to, data});
        const bytes = wire.length > MAX_MESSAGE_BYTES ? wire.length : new TextEncoder().encode(wire).length;
        if (bytes > MAX_MESSAGE_BYTES) {
          if (jobIsCurrent({current})) reportBusy('oversize', {signalKind:'other',to});
          return;
        }
        const value = JSON.parse(wire).data as {description?: unknown; candidate?:unknown; signal?:{description?:unknown; candidate?:unknown}} | null;
        const description = !!(value?.description || value?.signal?.description);
        const routed = isRoutedCandidate(value?.candidate) || isRoutedCandidate(value?.signal?.candidate);
        const signalKind = description?'description':value?.candidate || value?.signal?.candidate?'candidate':'other';
        const priority = description?0:routed?1:2;
        const incoming: Job = {wire, bytes, priority, created:now(), current, to, signalKind};
        prune(incoming.created);
        if (!jobIsCurrent(incoming)) return;
        // The wire includes the destination, media lane and the full ICE record.
        // Keep the original deadline; only the latest producer may send this copy.
        const ice = (value?.candidate ?? value?.signal?.candidate) as {candidate?:unknown} | undefined;
        if (signalKind === 'candidate' && typeof ice?.candidate === 'string' && ice.candidate.startsWith('candidate:')) {
          const pending = jobs.find(job => job.wire === wire);
          if (pending) {
            pending.current = current;
            return;
          }
        }
        if (jobs.length >= MAX_PENDING || pendingBytes + bytes > MAX_PENDING_BYTES) {
          // Plan the whole admission first. Prefer dropping newest jobs in the
          // worst lower-priority class, preserving older equal-priority work.
          const eligible = jobs.map((job, index) => ({job, index}))
            .filter(({job}) => job.priority > priority)
            .sort((a,b) => b.job.priority - a.job.priority || b.index - a.index);
          const victims: typeof eligible = [];
          let remainingCount = jobs.length, remainingBytes = pendingBytes;
          for (const candidate of eligible) {
            if (remainingCount < MAX_PENDING && remainingBytes + bytes <= MAX_PENDING_BYTES) break;
            victims.push(candidate);
            remainingCount--;
            remainingBytes -= candidate.job.bytes;
          }
          if (remainingCount >= MAX_PENDING || remainingBytes + bytes > MAX_PENDING_BYTES) { reportBusy('capacity', incoming); return; }
          for (const {index} of [...victims].sort((a,b) => b.index - a.index)) jobs.splice(index,1);
          pendingBytes = remainingBytes;
          for (const {job} of victims) reportBusy('evicted',job);
        }
        jobs.push(incoming);
        pendingBytes += bytes;
        const previous = lastDestination.get(priority);
        if (previous && previous !== to) moveDestinationToBack(priority,previous);
        if (timer === undefined) pump();
      } catch { reportBusy('serialize', {signalKind:'other',to}); }
    },
  };
}
