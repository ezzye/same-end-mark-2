/** Bounded session-local scheduling before RTCDataChannel.send, not network QoS. */
export type SendClass = 'essential' | 'optional';
type Payload = string | Uint8Array;
type Job = {
  payload: Payload;
  bytes: number;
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
};
export interface SharedSendHandle {
  send(payload: Payload, current: () => boolean): Promise<void>;
  trySend(payload: Payload, current: () => boolean): boolean;
  close(): void;
}
export interface SharedSendArbiter {
  register(channel: RTCDataChannel, peer: string, kind: SendClass): SharedSendHandle;
  close(): void;
}

const MAX_CHANNELS = 64, MAX_PEERS = 7, MAX_JOBS = 128, MAX_PENDING = 256 * 1024;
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
  // Native bytes on a retired channel cannot be proved delivered. Keep their
  // last known upper bound for this whole session, including channel churn.
  let closed = false, count = 0, pending = 0, retiredNative = 0, essentialBytes = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Once optional traffic has used its turn, let one waiting essential head
  // drain enough native space to fit. Otherwise 1 KiB refills can indefinitely
  // prevent a 64 KiB head from ever seeing an empty global buffer.
  let essentialDrain: Entry | undefined;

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
  function optionalNativeBytes(): number {
    let total = 0;
    try {
      for (const entry of entries) if (entry.kind === 'optional') {
        const amount = entry.channel.bufferedAmount;
        if (!Number.isFinite(amount) || amount < 0) return Infinity;
        total += Math.max(amount, entry.channel.readyState === 'open' ? 0 : entry.lastNative);
      }
      return total;
    } catch { return Infinity; }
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
  function rejectJob(entry: Entry, job: Job, reason: string) {
    remove(entry, job);
    job.reject(Error(reason));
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
        rejectJob(entry, job, current ? 'sender queue timed out' : 'send no longer current');
      }
    }
  }
  function choose(kind: SendClass, available: number): Entry | undefined {
    const eligible = [...entries].filter(entry => entry.kind === kind && entry.queue.length > 0 && entry.queue[0].bytes <= available);
    if (!eligible.length) return undefined;
    // Rotate through every eligible peer, then rotate that peer's channel heads.
    const peers = [...new Set(eligible.map(entry => entry.peer))];
    const previous = peers.indexOf(lastPeer[kind] ?? '');
    const peer = peers[(previous + 1) % peers.length];
    const channels = eligible.filter(entry => entry.peer === peer);
    const key = `${kind}:${peer}`;
    const priorChannel = channels.indexOf(lastChannel.get(key)!);
    return channels[(priorChannel + 1) % channels.length];
  }
  function pump() {
    if (closed) return;
    drainStale();
    if (essentialDrain && (essentialDrain.closed || !entries.has(essentialDrain) || !essentialDrain.queue.length)) essentialDrain = undefined;
    let rounds = 0;
    while (count && rounds++ < MAX_JOBS) {
      const used = nativeBytes();
      if (!Number.isFinite(used) || !Number.isFinite(retiredNative) || used + retiredNative + pending > MAX_TOTAL) break;
      const optionalWaiting = [...entries].some(entry => entry.kind === 'optional' && entry.queue.length > 0);
      const optionalUsed = optionalNativeBytes();
      if (!Number.isFinite(optionalUsed)) break;
      // A byte-weighted opportunity after 16 KiB of essential traffic. Reserve
      // one optional frame when its turn is due, then allow a blocked essential
      // head to drain the global native budget. This is not network QoS.
      const optional = choose('optional', Math.min(MAX_NATIVE-used, MAX_OPTIONAL_NATIVE-optionalUsed));
      const reserve = optionalWaiting && essentialBytes >= 16*1024 && !optional && optionalUsed < MAX_OPTIONAL_NATIVE ? OPTIONAL_FRAME : 0;
      const essential = choose('essential', MAX_NATIVE-used-reserve);
      const demand = choose('essential', MAX_NATIVE);
      const entry = essentialDrain
        ? (essentialDrain.queue[0].bytes <= MAX_NATIVE-used ? essentialDrain : undefined)
        : optional && (essentialBytes >= 16*1024 || !essential) ? optional : essential;
      if (!entry) break;
      const job = entry.queue[0];
      remove(entry, job);
      try {
        if (!isCurrent(entry, job)) throw Error('send no longer current');
        sendNative(entry.channel, job.payload);
        entry.lastNative += job.bytes;
        if (entry === essentialDrain) essentialDrain = undefined;
        if (entry.kind === 'optional' && demand && demand.queue.length && demand.queue[0].bytes > MAX_NATIVE-used-job.bytes) essentialDrain = demand;
        essentialBytes = entry.kind === 'essential' ? Math.min(16*1024, essentialBytes + job.bytes) : 0;
        lastPeer[entry.kind] = entry.peer;
        lastChannel.set(`${entry.kind}:${entry.peer}`, entry);
        job.resolve();
      } catch (error) {
        job.reject(error instanceof Error ? error : Error('send failed'));
      }
    }
    schedule();
  }
  return {
    register(channel, peer, kind) {
      const peerSet = new Set([...entries].map(entry => entry.peer));
      if (closed || !Number.isFinite(retiredNative) || retiredNative >= MAX_RETIRED || entries.size >= MAX_CHANNELS || !peer ||
          !['essential', 'optional'].includes(kind) ||
          [...entries].some(entry => entry.channel === channel) ||
          (!peerSet.has(peer) && peerSet.size >= MAX_PEERS)) {
        throw Error('sender registration unavailable');
      }
      const entry: Entry = {channel, peer, kind, queue: [], closed: false, lastNative: 0};
      entries.add(entry);
      const close = () => {
        if (entry.closed) return;
        entry.closed = true;
        if (essentialDrain === entry) essentialDrain = undefined;
        for (const job of [...entry.queue]) rejectJob(entry, job, 'sender channel closed');
        try {
          const observed = entry.channel.bufferedAmount;
          retiredNative += Number.isFinite(observed) && observed >= 0
            ? Math.max(observed, entry.lastNative) : Infinity;
        } catch { retiredNative = Infinity; }
        entries.delete(entry);
        for (const [key, value] of lastChannel) if (value === entry) lastChannel.delete(key);
        if (!count && timer !== undefined) { clearTimeout(timer); timer = undefined; }
      };
      return {
        close,
        send(payload, isStillCurrent) {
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
            entry.queue.push({payload: snapshot, bytes: n, deadline: Date.now() + QUEUE_TIMEOUT_MS, current: isStillCurrent, resolve, reject});
            count++;
            pending += n;
            pump();
          });
        },
        trySend(payload, isStillCurrent) {
          const n = bytes(payload);
          if (closed || entry.closed || essentialDrain || entry.queue.length ||
              !Number.isSafeInteger(n) || n <= 0 || n > ESSENTIAL_FRAME || kind !== 'essential') return false;
          try {
            const buffered = nativeBytes();
            if (!isStillCurrent() || channel.readyState !== 'open' || !Number.isFinite(buffered) ||
                buffered + n > MAX_NATIVE - (essentialBytes >= 16*1024 && [...entries].some(e => e.kind === 'optional' && e.queue.length) && optionalNativeBytes() < MAX_OPTIONAL_NATIVE ? OPTIONAL_FRAME : 0) || pending + buffered + retiredNative + n > MAX_TOTAL) return false;
            sendNative(channel, payload);
            entry.lastNative += n;
            essentialBytes = Math.min(16*1024, essentialBytes + n);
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
        for (const job of [...entry.queue]) rejectJob(entry, job, 'sender session closed');
      }
      entries.clear();
      lastChannel.clear();
    }
  };
}
