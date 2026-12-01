/** Bounded session-local scheduling before RTCDataChannel.send, not network QoS. */
export type SendClass = 'essential' | 'optional';
type Payload = string | Uint8Array;
type Job = {
  payload: Payload;
  bytes: number;
  preferred: boolean;
  deadline: number;
  current: () => boolean;
  resolve: () => void;
  reject: (error: Error) => void;
};
type Entry = {
  channel: RTCDataChannel;
  peer: string;
  kind: SendClass;
  queue: Job[];
  closed: boolean;
  lastNative: number;
  onDrain: () => void;
};
export interface SharedSendHandle {
  send(payload: Payload, current: () => boolean, preferred?: boolean): Promise<void>;
  trySend(payload: Payload, current: () => boolean): boolean;
  close(): void;
}
export interface SharedSendArbiter {
  register(channel: RTCDataChannel, peer: string, kind: SendClass): SharedSendHandle;
  close(): void;
}

export class SenderQueueTimeout extends Error {
  constructor() {
    super('sender queue timed out');
    this.name = 'SenderQueueTimeout';
  }
}

const MAX_CHANNELS_PER_PEER = 9, MAX_JOBS = 128, MAX_PENDING = 256 * 1024;
const MAX_NATIVE = 64 * 1024, MAX_OPTIONAL_NATIVE = 2 * 1024;
const MAX_RETIRED = 256 * 1024, MAX_TOTAL = MAX_PENDING + MAX_NATIVE + MAX_RETIRED;
const OPTIONAL_FRAME = 1024, ESSENTIAL_FRAME = 64 * 1024, QUEUE_TIMEOUT_MS = 12000;
const bytes = (payload: Payload) => typeof payload === 'string'
  ? new TextEncoder().encode(payload).length : payload.byteLength;
function sendNative(channel: RTCDataChannel, payload: Payload) {
  if (typeof payload === 'string') channel.send(payload);
  else channel.send(new Uint8Array(payload));
}

export function createSharedSendArbiter(): SharedSendArbiter {
  const entries = new Set<Entry>();
  const lastPeer: Record<SendClass, string | undefined> = {essential: undefined, optional: undefined};
  const lastChannel = new Map<string, Entry>();
  // Separate rotation preserves ordinary fairness even during preferred turns.
  let lastPreferredPeer: string | undefined, preferTurn = true;
  const lastPreferredChannel = new Map<string, Entry>();
  // Native bytes on a retired channel cannot be proved delivered. Keep their
  // last known upper bound for this whole session, including channel churn.
  let closed = false, count = 0, pending = 0, retiredNative = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function nativeBytes(): number {
    let total = 0;
    try {
      for (const entry of entries) {
        const amount = entry.channel.bufferedAmount;
        if (!Number.isFinite(amount) || amount < 0) return Infinity;
        if (entry.channel.readyState === 'open') entry.lastNative = amount;
        total += Math.max(amount, entry.channel.readyState === 'open' ? 0 : entry.lastNative);
      }
      return total;
    } catch {
      // Unknown native backlog must never be treated as spare capacity.
      return Infinity;
    }
  }
  function isCurrent(entry: Entry, job: Job): boolean {
    return !closed && !entry.closed && entry.channel.readyState === 'open' && job.current();
  }
  function remove(entry: Entry, job: Job) {
    const index = entry.queue.indexOf(job);
    if (index < 0) return;
    entry.queue.splice(index, 1);
    count--;
    pending -= job.bytes;
  }
  function rejectJob(entry: Entry, job: Job, error: Error) {
    remove(entry, job);
    job.reject(error);
  }
  function schedule() {
    if (!closed && count && timer === undefined) {
      timer = setTimeout(() => { timer = undefined; pump(); }, 20);
    }
  }
  function drainStale() {
    for (const entry of entries) for (const job of [...entry.queue]) {
      let current = false;
      try { current = isCurrent(entry, job); } catch { /* Fail closed. */ }
      if (!current || Date.now() >= job.deadline) {
        rejectJob(entry, job, current ? new SenderQueueTimeout() : Error('send no longer current'));
      }
    }
  }
  function choose(kind: SendClass, available: number, preferred = false): Entry | undefined {
    const registered = [...entries].filter(entry => entry.kind === kind);
    const eligible = new Set(registered.filter(entry => entry.queue.length > 0 && entry.queue[0].bytes <= available && (!preferred || entry.queue[0].preferred)));
    if (!eligible.size) return undefined;
    // Keep cursor positions in the registered order even while their queues
    // are empty or cannot fit. Skipping them must not restart rotation.
    const peers = [...new Set(registered.map(entry => entry.peer))];
    const previous = peers.indexOf((preferred ? lastPreferredPeer : lastPeer[kind]) ?? '');
    for (let offset = 1; offset <= peers.length; offset++) {
      const peer = peers[(previous + offset) % peers.length];
      const channels = registered.filter(entry => entry.peer === peer);
      const key = `${kind}:${peer}`;
      const prior = channels.indexOf((preferred ? lastPreferredChannel : lastChannel).get(key)!);
      for (let step = 1; step <= channels.length; step++) {
        const entry = channels[(prior + step) % channels.length];
        if (eligible.has(entry)) return entry;
      }
    }
    return undefined;
  }
  function pump() {
    if (closed) return;
    drainStale();
    let rounds = 0;
    while (count && rounds++ < MAX_JOBS) {
      const used = nativeBytes();
      if (!Number.isFinite(used) || !Number.isFinite(retiredNative) || used + retiredNative + pending > MAX_TOTAL) break;
      const essentialWaiting = [...entries].some(entry => entry.kind === 'essential' && entry.queue.length > 0);
      const available = MAX_OPTIONAL_NATIVE - used;
      const preferred = !essentialWaiting && preferTurn ? choose('optional', available, true) : undefined;
      const entry = essentialWaiting ? choose('essential', MAX_NATIVE - used) : preferred ?? choose('optional', available);
      if (!entry) break;
      const job = entry.queue[0];
      remove(entry, job);
      try {
        if (!isCurrent(entry, job)) throw Error('send no longer current');
        sendNative(entry.channel, job.payload);
        entry.lastNative += job.bytes;
        if (preferred) {
          lastPreferredPeer = entry.peer;
          lastPreferredChannel.set(`${entry.kind}:${entry.peer}`, entry);
        } else {
          lastPeer[entry.kind] = entry.peer;
          lastChannel.set(`${entry.kind}:${entry.peer}`, entry);
        }
        if (entry.kind === 'optional') preferTurn = !preferred;
        job.resolve();
      } catch (error) {
        job.reject(error instanceof Error ? error : Error('send failed'));
      }
    }
    schedule();
  }
  return {
    register(channel, peer, kind) {
      const channelsForPeer = [...entries].filter(entry => entry.peer === peer).length;
      if (closed || !Number.isFinite(retiredNative) || retiredNative >= MAX_RETIRED || channelsForPeer >= MAX_CHANNELS_PER_PEER || !peer ||
          !['essential', 'optional'].includes(kind) ||
          [...entries].some(entry => entry.channel === channel)) {
        throw Error('sender registration unavailable');
      }
      const onDrain = () => { if (count) pump(); };
      const entry: Entry = {channel, peer, kind, queue: [], closed: false, lastNative: 0, onDrain};
      entries.add(entry);
      // Any channel can free room in the shared budget. Keep the timer for
      // partial drains below the threshold and for queue deadlines.
      channel.addEventListener?.('bufferedamountlow', onDrain);
      const close = () => {
        if (entry.closed) return;
        entry.closed = true;
        channel.removeEventListener?.('bufferedamountlow', onDrain);
        for (const job of [...entry.queue]) rejectJob(entry, job, Error('sender channel closed'));
        try {
          const observed = entry.channel.bufferedAmount;
          retiredNative += Number.isFinite(observed) && observed >= 0
            ? Math.max(observed, entry.lastNative) : Infinity;
        } catch { retiredNative = Infinity; }
        entries.delete(entry);
        for (const [key, value] of lastChannel) if (value === entry) lastChannel.delete(key);
        for (const [key, value] of lastPreferredChannel) if (value === entry) lastPreferredChannel.delete(key);
        if (!count && timer !== undefined) { clearTimeout(timer); timer = undefined; }
      };
      return {
        close,
        send(payload, isStillCurrent, preferred = false) {
          const n = bytes(payload);
          const buffered = nativeBytes();
          if (closed || entry.closed || !Number.isFinite(buffered) || !Number.isSafeInteger(n) || n <= 0 ||
              n > (kind === 'optional' ? OPTIONAL_FRAME : ESSENTIAL_FRAME) ||
              count >= MAX_JOBS || pending + n > MAX_PENDING || pending + buffered + retiredNative + n > MAX_TOTAL) {
            return Promise.reject(Error('sender queue unavailable'));
          }
          let snapshot: Payload;
          try { snapshot = typeof payload === 'string' ? payload : new Uint8Array(payload); }
          catch { return Promise.reject(Error('sender payload unavailable')); }
          return new Promise<void>((resolve, reject) => {
            entry.queue.push({payload: snapshot, bytes: n, preferred: kind === 'optional' && preferred === true, deadline: Date.now() + QUEUE_TIMEOUT_MS, current: isStillCurrent, resolve, reject});
            count++;
            pending += n;
            pump();
          });
        },
        trySend(payload, isStillCurrent) {
          const n = bytes(payload);
          if (closed || entry.closed || entry.queue.length ||
              !Number.isSafeInteger(n) || n <= 0 || n > ESSENTIAL_FRAME || kind !== 'essential') return false;
          try {
            const buffered = nativeBytes();
            if (!isStillCurrent() || channel.readyState !== 'open' || !Number.isFinite(buffered) ||
                buffered + n > MAX_NATIVE || pending + buffered + retiredNative + n > MAX_TOTAL) return false;
            sendNative(channel, payload);
            entry.lastNative += n;
            return true;
          } catch { return false; }
        }
      };
    },
    close() {
      if (closed) return;
      closed = true;
      if (timer !== undefined) { clearTimeout(timer); timer = undefined; }
      for (const entry of entries) {
        entry.closed = true;
        entry.channel.removeEventListener?.('bufferedamountlow', entry.onDrain);
        for (const job of [...entry.queue]) rejectJob(entry, job, Error('sender session closed'));
      }
      entries.clear();
      lastChannel.clear();
      lastPreferredChannel.clear();
    }
  };
}
