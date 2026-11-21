import {CLIP_ROOM_CARD_LIMIT} from './clip-policy';

type Options = {
  peers: () => readonly string[];
  frames: () => readonly string[];
  valid: (peer: string, raw: string) => boolean;
  send: (peer: string, raw: string) => boolean;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
};
type Job = {frames: string[]; index: number; started: number; timer?: ReturnType<typeof setTimeout>};

/** Periodic repair supplements local queue admission; admission is not a delivery receipt. */
export function createPacedRoomSnapshot(options: Options) {
  const now = options.now ?? (() => performance.now());
  const setTimer = options.setTimer ?? setTimeout;
  const clearTimer = options.clearTimer ?? clearTimeout;
  const jobs = new Map<string, Job>();
  const nextFrame = new Map<string, number>();
  let nextSweep = 0;
  let lastScheduled: string | undefined;
  const concurrentRepairs = 8;

  function forget(peer: string) {
    const job = jobs.get(peer);
    if (job?.timer !== undefined) clearTimer(job.timer);
    jobs.delete(peer);
    nextFrame.delete(peer);
  }
  function step(peer: string, job: Job) {
    job.timer = undefined;
    if (jobs.get(peer) !== job || !options.peers().includes(peer) || now() - job.started > 90_000) {
      forget(peer);
      return;
    }
    while (job.index < job.frames.length && !options.valid(peer, job.frames[job.index])) job.index++;
    if (job.index >= job.frames.length) { jobs.delete(peer); return; }
    if (options.send(peer, job.frames[job.index])) job.index++;
    job.timer = setTimer(() => step(peer, job), 500);
  }
  function start(peer: string) {
    if (jobs.has(peer) || jobs.size >= concurrentRepairs || !options.peers().includes(peer)) return;
    const available = options.frames();
    const previous = nextFrame.get(peer) ?? 0;
    const start = previous < available.length ? previous : 0;
    const end = Math.min(available.length, start + CLIP_ROOM_CARD_LIMIT);
    // The per-peer batch stays bounded while later sweeps reach other frames.
    if (end < available.length) nextFrame.set(peer, end);
    else nextFrame.delete(peer);
    const frames = available.slice(start, end).filter(raw => new TextEncoder().encode(raw).length <= 4096);
    if (!frames.length) return;
    const job: Job = {frames, index: 0, started: now()};
    jobs.set(peer, job);
    step(peer, job);
  }
  return {
    start,
    forget,
    tick() {
      for (const peer of nextFrame.keys()) if (!options.peers().includes(peer)) forget(peer);
      for (const peer of jobs.keys()) if (!options.peers().includes(peer)) forget(peer);
      if (now() < nextSweep) return;
      nextSweep = now() + 45_000;
      const peers = options.peers();
      const first = lastScheduled === undefined ? 0 : peers.indexOf(lastScheduled) + 1;
      for (let offset = 0; offset < peers.length && jobs.size < concurrentRepairs; offset++) {
        const peer = peers[(first + offset) % peers.length];
        if (jobs.has(peer)) continue;
        start(peer);
        lastScheduled = peer;
      }
    },
    clear() { for (const peer of [...jobs.keys()]) forget(peer); nextFrame.clear(); nextSweep = 0; lastScheduled = undefined; },
  };
}
