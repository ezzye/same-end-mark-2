const NOTICE_DELAY_MS = 20_000;
const MAX_ATTEMPT_GAP_MS = 2_000;

export const reachCopy = {
  trouble: (people: number) => people === 1
    ? 'Updates are slow to send to 1 person.'
    : `Updates are slow to send to ${people} people.`,
};

export function createReachNotice(options: {show: (words: string) => void; now: () => number}) {
  const blocked = new Map<string, {first: number; last: number}>();
  let shown = '';

  function refresh() {
    const now = options.now();
    let slow = 0;
    for (const [peer, run] of blocked) {
      if (now - run.last >= MAX_ATTEMPT_GAP_MS) blocked.delete(peer);
      else if (run.last - run.first >= NOTICE_DELAY_MS) slow++;
    }
    const words = slow ? reachCopy.trouble(slow) : '';
    if (words === shown) return;
    shown = words;
    options.show(words);
  }

  function forget(peer: string) {
    if (blocked.delete(peer)) refresh();
  }

  return {
    // The browser can accept a send without confirming that the peer received it.
    attempt(peer: string, accepted: boolean) {
      if (accepted) { forget(peer); return; }
      const now = options.now();
      const run = blocked.get(peer);
      if (!run || now - run.last >= MAX_ATTEMPT_GAP_MS) {
        blocked.set(peer, {first: now, last: now});
        if (run && run.last - run.first >= NOTICE_DELAY_MS) refresh();
        return;
      }
      const crossed = run.last - run.first < NOTICE_DELAY_MS && now - run.first >= NOTICE_DELAY_MS;
      run.last = now;
      if (crossed) refresh();
    },
    refresh() {
      if (blocked.size || shown) refresh();
    },
    forget,
    reset() {
      blocked.clear();
      if (shown) refresh();
    },
  };
}
