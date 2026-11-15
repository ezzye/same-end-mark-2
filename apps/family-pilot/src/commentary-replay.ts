/** Paced per-peer replay. The sender's bounded room queue reports admission,
 * not delivery, so modern viewers acknowledge each signed item. */
export type ReplayItem = {
  id: string;
  revision: number;
  signature: string;
  raw: string;
  marker?: string;
  kind: "post" | "proof";
  rawProof?: string;
};
type Queue = {
  items: ReplayItem[];
  acknowledged: boolean;
  attempts: number;
  timer?: ReturnType<typeof setTimeout>;
};
const PACE_MS = 350,
  ACK_MS = 3000,
  MAX_ATTEMPTS = 20,
  MAX_PEERS = 8,
  MAX_ITEMS = 600;

export function createCommentaryReplay(options: {
  current: (peer: string) => boolean;
  valid: (item: ReplayItem) => boolean;
  send: (peer: string, raw: string) => boolean;
}) {
  const queues = new Map<string, Queue>();
  function stop(peer: string) {
    const q = queues.get(peer);
    if (q?.timer !== undefined) clearTimeout(q.timer);
    queues.delete(peer);
  }
  function clear() {
    for (const peer of queues.keys()) stop(peer);
  }
  function schedule(peer: string, q: Queue, delay: number) {
    q.timer = setTimeout(() => pump(peer, q), delay);
  }
  function pump(peer: string, q: Queue) {
    q.timer = undefined;
    if (queues.get(peer) !== q) return;
    if (!options.current(peer)) {
      stop(peer);
      return;
    }
    while (q.items.length && !options.valid(q.items[0])) {
      q.items.shift();
      q.attempts = 0;
    }
    const item = q.items[0];
    if (!item) {
      stop(peer);
      return;
    }
    if (++q.attempts > MAX_ATTEMPTS) {
      q.items.shift();
      q.attempts = 0;
      schedule(peer, q, PACE_MS);
      return;
    }
    // Set the retry before send: test transports can deliver an ACK synchronously.
    schedule(peer, q, q.acknowledged ? ACK_MS : PACE_MS);
    const marked = !item.marker || options.send(peer, item.marker);
    const accepted = marked && options.send(peer, item.raw);
    if (queues.get(peer) !== q) return;
    if (!q.acknowledged && accepted) {
      q.items.shift();
      q.attempts = 0;
    }
  }
  function start(peer: string, items: ReplayItem[], acknowledged: boolean) {
    if (
      !options.current(peer) ||
      (!queues.has(peer) && queues.size >= MAX_PEERS)
    )
      return;
    stop(peer);
    const q: Queue = {
      items: items.slice(0, MAX_ITEMS),
      acknowledged,
      attempts: 0,
    };
    queues.set(peer, q);
    schedule(peer, q, PACE_MS);
  }
  function append(peer: string, item: ReplayItem) {
    const q = queues.get(peer);
    if (!q) {
      start(peer, [item], true);
      return;
    }
    // Replace superseded unsent states of this post; never retain old bodies.
    q.items = q.items.filter((x) => x.kind !== item.kind || x.id !== item.id);
    if (q.items.length < MAX_ITEMS) q.items.push(item);
  }
  function acknowledge(
    peer: string,
    id: string,
    revision: number,
    signature: string,
  ) {
    const q = queues.get(peer),
      item = q?.items[0];
    if (
      !q?.acknowledged ||
      !item ||
      item.id !== id ||
      item.revision !== revision ||
      item.signature !== signature
    )
      return;
    q.items.shift();
    q.attempts = 0;
    if (q.timer !== undefined) clearTimeout(q.timer);
    if (q.items.length) schedule(peer, q, PACE_MS);
    else stop(peer);
  }
  return { start, append, acknowledge, stop, clear };
}
