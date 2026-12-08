/** Bounded session-local scheduling before RTCDataChannel.send, not network QoS. */
export type SendClass = 'essential' | 'playback-repair' | 'optional';
// Existing callers use true for editorial preference among bulk objects.
// Realtime is reserved for verified live transfers and ordered slot release.
type SlotPriority = boolean | 'realtime';
type Turn = SendClass | 'preferred' | 'realtime';
type Payload = string | Uint8Array;
export type LiveCopy = Readonly<{hash: string; sequence: number}>;
type Job = {
  payload: Payload;
  bytes: number;
  priority: SlotPriority;
  liveCopy?: LiveCopy;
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
  liveWrites: number;
  closed: boolean;
  lastNative: number;
  onDrain: () => void;
};
export interface SharedSendHandle {
  /** Keep the link available between frames of a live wire chunk already in hand. */
  beginLiveWrite?(): () => void;
  send(payload: Payload, current: () => boolean, priority?: SlotPriority, liveCopy?: LiveCopy): Promise<void>;
  trySend(payload: Payload, current: () => boolean, purpose?: 'live-head'): boolean;
  close(): void;
}
export interface SharedSendArbiter {
  register(channel: RTCDataChannel, peer: string, kind: SendClass): SharedSendHandle;
  close(): void;
}

export class SenderWriteStale extends Error {
  constructor() {
    super('send no longer current');
    this.name = 'SenderWriteStale';
  }
}
export class SenderQueueTimeout extends Error {
  constructor() {
    super('sender queue timed out');
    this.name = 'SenderQueueTimeout';
  }
}

const MAX_CHANNELS_PER_PEER = 9, MAX_JOBS = 128, MAX_PENDING = 256 * 1024;
const MAX_NATIVE = 64 * 1024, MAX_OPTIONAL_NATIVE = 2 * 1024;
const MAX_HEAD_NATIVE = 2 * MAX_OPTIONAL_NATIVE;
const MAX_RETIRED = 256 * 1024, MAX_TOTAL = MAX_PENDING + MAX_NATIVE + MAX_RETIRED;
// Give one scheduled copy a bounded lead without suspending any other transfer.
const FIRST_COPY_BYTES = 64 * 1024, FIRST_COPY_TURN = 16 * 1024, FIRST_COPY_MS = 1500;
const RECENT_FIRST_COPIES = 64;
const OPTIONAL_FRAME = 1024, ESSENTIAL_FRAME = 64 * 1024, QUEUE_TIMEOUT_MS = 12000;
const bytes = (payload: Payload) => typeof payload === 'string'
  ? new TextEncoder().encode(payload).length : payload.byteLength;
function sendNative(channel: RTCDataChannel, payload: Payload) {
  if (typeof payload === 'string') channel.send(payload);
  else channel.send(new Uint8Array(payload));
}

export function createSharedSendArbiter(): SharedSendArbiter {
  const entries = new Set<Entry>();
  const lastPeer = new Map<Turn, string>();
  const lastChannel = new Map<string, Entry>();
  let preferTurn = true;
  const triedCopies = new Set<string>();
  let firstCopy: {entry: Entry; hash: string; deadline: number; total: number; turn: number} | undefined;

  function chooseFirstCopy(available: number, ordinary: Entry): Entry | undefined {
    const fits = (entry: Entry) => entry.queue[0]?.priority === 'realtime' &&
      entry.queue[0].bytes <= available;
    if (firstCopy && (firstCopy.entry.closed || firstCopy.deadline <= Date.now() || firstCopy.total >= FIRST_COPY_BYTES)) {
      firstCopy = undefined;
      return undefined;
    }
    if (firstCopy && firstCopy.turn >= FIRST_COPY_TURN) {
      firstCopy.turn = 0;
      return undefined;
    }
    if (!firstCopy) {
      const ready = [...entries].filter(entry => fits(entry) && entry.queue[0].liveCopy);
      ready.sort((a, b) => a.queue[0].liveCopy!.sequence - b.queue[0].liveCopy!.sequence);
      const lead = ready[0];
      const hash = lead?.queue[0].liveCopy?.hash;
      if (!hash || triedCopies.has(hash) ||
          !ready.some(entry => entry.peer !== lead.peer && entry.queue[0].liveCopy?.hash === hash)) {
        return undefined;
      }
      const entry = ordinary.queue[0].liveCopy?.hash === hash ? ordinary : lead;
      firstCopy = {entry, hash, deadline: Date.now() + FIRST_COPY_MS, total: 0, turn: 0};
      triedCopies.add(hash);
      if (triedCopies.size > RECENT_FIRST_COPIES) triedCopies.delete(triedCopies.values().next().value!);
    }
    const {entry, hash} = firstCopy;
    const head = entry.queue[0];
    return fits(entry) && head.liveCopy?.hash === hash ? entry : undefined;
  }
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
        rejectJob(entry, job, current ? new SenderQueueTimeout() : new SenderWriteStale());
      }
    }
  }
  function choose(turn: Turn, available: number): Entry | undefined {
    const registered = [...entries].filter(entry => {
      if (turn === 'realtime') return entry.kind !== 'essential';
      return entry.kind === (turn === 'preferred' ? 'optional' : turn);
    });
    const eligible = new Set(registered.filter(entry => {
      const head = entry.queue[0];
      if (!head || head.bytes > available) return false;
      if (turn === 'realtime') return head.priority === 'realtime';
      return turn !== 'preferred' || head.priority === true;
    }));
    if (!eligible.size) return undefined;
    // Keep cursor positions in the registered order even while their queues
    // are empty or cannot fit. Skipping them must not restart rotation.
    const peers = [...new Set(registered.map(entry => entry.peer))];
    const previous = peers.indexOf(lastPeer.get(turn) ?? '');
    for (let offset = 1; offset <= peers.length; offset++) {
      const peer = peers[(previous + offset) % peers.length];
      const channels = registered.filter(entry => entry.peer === peer);
      const key = `${turn}:${peer}`;
      const prior = channels.indexOf(lastChannel.get(key)!);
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
      // A shorter bulk frame must not consume the next available bytes when
      // a live frame is waiting. Only the head of each ordered channel competes.
      let turn: Turn = 'optional';
      for (const entry of entries) {
        if (entry.liveWrites) turn = 'realtime';
        if (!entry.queue.length) continue;
        if (entry.kind === 'essential') { turn = 'essential'; break; }
        if (entry.queue[0].priority === 'realtime') turn = 'realtime';
        else if (entry.kind === 'playback-repair' && turn === 'optional') turn = 'playback-repair';
      }
      const available = (turn === 'essential' ? MAX_NATIVE : MAX_OPTIONAL_NATIVE) - used;
      let entry: Entry | undefined;
      if (turn === 'optional' && preferTurn) {
        entry = choose('preferred', available);
        if (entry) turn = 'preferred';
      }
      entry ??= choose(turn, available);
      if (!entry) break;
      const preferredCopy = turn === 'realtime' ? chooseFirstCopy(available, entry) : undefined;
      entry = preferredCopy ?? entry;
      const job = entry.queue[0];
      remove(entry, job);
      try {
        if (!isCurrent(entry, job)) throw new SenderWriteStale();
        sendNative(entry.channel, job.payload);
        entry.lastNative += job.bytes;
        if (firstCopy?.entry === entry && job.liveCopy?.hash === firstCopy.hash) {
          firstCopy.total += job.bytes;
          firstCopy.turn += job.bytes;
        }
        if (!preferredCopy) {
          lastPeer.set(turn, entry.peer);
          lastChannel.set(`${turn}:${entry.peer}`, entry);
        }
        if (turn === 'preferred' || turn === 'optional') preferTurn = turn === 'optional';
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
          !['essential', 'playback-repair', 'optional'].includes(kind) ||
          [...entries].some(entry => entry.channel === channel)) {
        throw Error('sender registration unavailable');
      }
      const onDrain = () => { if (count) pump(); };
      const entry: Entry = {channel, peer, kind, queue: [], liveWrites: 0, closed: false, lastNative: 0, onDrain};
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
        if (!count && timer !== undefined) { clearTimeout(timer); timer = undefined; }
      };
      return {
        close,
        beginLiveWrite() {
          entry.liveWrites++;
          let released = false;
          return () => {
            if (released) return;
            released = true;
            if (--entry.liveWrites === 0 && count) pump();
          };
        },
        send(payload, isStillCurrent, priority = false, liveCopy) {
          const n = bytes(payload);
          const buffered = nativeBytes();
          if (closed || entry.closed || !Number.isFinite(buffered) || !Number.isSafeInteger(n) || n <= 0 ||
              n > (kind === 'essential' ? ESSENTIAL_FRAME : OPTIONAL_FRAME) ||
              count >= MAX_JOBS || pending + n > MAX_PENDING || pending + buffered + retiredNative + n > MAX_TOTAL) {
            return Promise.reject(Error('sender queue unavailable'));
          }
          let snapshot: Payload;
          try { snapshot = typeof payload === 'string' ? payload : new Uint8Array(payload); }
          catch { return Promise.reject(Error('sender payload unavailable')); }
          return new Promise<void>((resolve, reject) => {
            entry.queue.push({payload: snapshot, bytes: n, priority: kind === 'essential' ? false : priority, liveCopy: kind !== 'essential' && priority === 'realtime' && liveCopy ? {...liveCopy} : undefined, deadline: Date.now() + QUEUE_TIMEOUT_MS, current: isStillCurrent, resolve, reject});
            count++;
            pending += n;
            pump();
          });
        },
        trySend(payload, isStillCurrent, purpose) {
          const n = bytes(payload);
          if (closed || entry.closed || entry.queue.length ||
              !Number.isSafeInteger(n) || n <= 0 || n > ESSENTIAL_FRAME || kind !== 'essential') return false;
          try {
            const buffered = nativeBytes();
            // Signed heads have a retry queue above the transport. Keep them out of
            // the shared native backlog when a link stops draining. A large legacy
            // window can still send in one frame once the sender has drained.
            const limit = purpose === 'live-head' ? Math.max(MAX_HEAD_NATIVE, n) : MAX_NATIVE;
            if (!isStillCurrent() || channel.readyState !== 'open' || !Number.isFinite(buffered) ||
                buffered + n > limit || pending + buffered + retiredNative + n > MAX_TOTAL) return false;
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
      lastPeer.clear();
    }
  };
}
