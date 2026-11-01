// Outgoing room signalling only. This does not pace heads or media.
export const SIGNAL_BUSY = 'Connection updates are busy. Use Rejoin live to retry.';
export const GATEWAY_ERROR = 'The room service could not deliver a connection update. Use Rejoin live to retry.';
export const GATEWAY_BUSY = 'The room service is busy. Use Rejoin live to retry.';

const SEND_INTERVAL_MS = 500;
const COALESCE_MS = 150;
const MAX_BATCH = 8;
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

type Job = {to: string; wire: string; bytes: number; priority: number; created: number; current: () => boolean};
type Options = {
  signal: AbortSignal;
  batch?: boolean;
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
      // Preserve each target’s priority order; unrelated targets need not block a batch.
      const ordered = jobs.map((job,index)=>({job,index})).sort((a,b)=>a.job.priority-b.job.priority||a.index-b.index);
      const first = ordered[0].job;
      if(options.batch && time-first.created<COALESCE_MS){
        timer=schedule(pump,Math.min(COALESCE_MS-(time-first.created),MAX_AGE_MS-(time-first.created)));
        return;
      }
      const selected: Job[] = [first];
      let wire=first.wire;
      if(options.batch){
        for(const {job} of ordered.slice(1)){
          if(selected.length>=MAX_BATCH)break;
          if(job.to!==first.to)continue;
          const candidate=[...selected,job];
          const packed=JSON.stringify({type:'signal-batch',to:first.to,items:candidate.map(item=>JSON.parse(item.wire).data)});
          if(new TextEncoder().encode(packed).length>MAX_MESSAGE_BYTES)break;
          selected.push(job);wire=packed;
        }
      }
      const chosen=new Set(selected);jobs=jobs.filter(job=>!chosen.has(job));
      for(const job of selected)pendingBytes-=job.bytes;
      try {
        options.send(wire);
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
        const value = JSON.parse(wire).data as {description?: unknown; candidate?:unknown; signal?:{description?:unknown; candidate?:unknown}} | null;
        const description = !!(value?.description || value?.signal?.description);
        const routed = isRoutedCandidate(value?.candidate) || isRoutedCandidate(value?.signal?.candidate);
        jobs.push({to, wire, bytes, priority:description?0:routed?1:2, created:now(), current});
        pendingBytes += bytes;
        if (timer === undefined) pump();
      } catch { reportBusy(); }
    },
  };
}
