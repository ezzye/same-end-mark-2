// Audio packet timestamps and callback delays are timing observations. Neither measures missing sound.
type Sharer = 'host' | 'additional';
type SoundSource = {track?: MediaStreamTrack; signal: AbortSignal};
export type CaptureHealth = {active: boolean; worstLagMs: number; worstHeldMs: number; worstRoomUpdateMs: number};
type Clock = {
  now: () => number;
  everySecond: (callback: () => void) => () => void;
  visible: () => boolean;
  onVisibilityChange: (callback: () => void) => () => void;
};
const browserClock: Clock = {
  now: () => performance.now(),
  everySecond(callback) {
    const timer = setInterval(callback, 1000);
    return () => clearInterval(timer);
  },
  visible: () => !document.hidden,
  onVisibilityChange(callback) {
    document.addEventListener('visibilitychange', callback);
    return () => document.removeEventListener('visibilitychange', callback);
  },
};

// Keep the fastest arrival offset in the current and preceding minute. Constant space and
// constant work even if thousands of packets arrive back to back as the encoder catches up.
export function createAudioLagMeter() {
  let minute = -Infinity, currentBest = Infinity, previousBest = Infinity;
  return (mediaSeconds: number, at: number) => {
    if (!Number.isFinite(mediaSeconds) || !Number.isFinite(at)) return 0;
    const next = Math.floor(at / 60_000);
    if (next !== minute) {
      previousBest = next === minute + 1 ? currentBest : Infinity;
      currentBest = Infinity;
      minute = next;
    }
    const offset = at - mediaSeconds * 1000;
    currentBest = Math.min(currentBest, offset);
    return Math.max(0, offset - Math.min(previousBest, currentBest));
  };
}

export function captureHealthText(lagMs: number) {
  if (lagMs < 2000) return '';
  const delay = Math.round(lagMs / 1000);
  return lagMs >= 25_000
    ? `Clip sound ran ${delay} seconds behind. Gaps are possible. Closing a busy tab may help.`
    : `Clip sound ran ${delay} seconds behind while this tab was sharing.`;
}

export function createCaptureHealthMonitor(
  render: (state: CaptureHealth, message: string) => void,
  clock: Clock = browserClock,
) {
  let sharer: Sharer | undefined, owner: AbortSignal | undefined, stop: (() => void) | undefined;
  let worstLag = 0, worstHold = 0, worstRoomUpdate = 0, recentLag = 0, lastSlow = -Infinity;
  function update() {
    try {
      render({active: !!owner, worstLagMs: Math.round(worstLag), worstHeldMs: Math.round(worstHold),
        worstRoomUpdateMs: Math.round(worstRoomUpdate)},
        owner ? captureHealthText(recentLag) : '');
    } catch { /* Local diagnostics cannot interrupt capture. */ }
  }
  return {
    sourceChanged(from: Sharer, source?: SoundSource) {
      const signal = source?.track && !source.signal.aborted ? source.signal : undefined;
      if (!signal && from !== sharer) return;
      if (owner === signal && from === sharer) return;
      stop?.();
      if (!signal) return;
      owner = signal;
      sharer = from;
      worstLag = worstHold = worstRoomUpdate = recentLag = 0;
      lastSlow = -Infinity;
      let previousTick = clock.now();
      const removeVisibility = clock.onVisibilityChange(() => { previousTick = clock.now(); });
      const clear = clock.everySecond(() => {
        const at = clock.now();
        if (clock.visible()) worstHold = Math.max(worstHold, at - previousTick - 1000);
        previousTick = at;
        if (at - lastSlow >= 8000) recentLag = 0;
        update();
      });
      const finish = () => {
        clear();
        removeVisibility();
        signal.removeEventListener('abort', finish);
        owner = undefined;
        sharer = undefined;
        stop = undefined;
        update();
      };
      stop = finish;
      signal.addEventListener('abort', finish, {once: true});
      update();
    },
    // Time only synchronous work in the room's periodic update, excluding time waiting to run.
    timeRoomUpdate(updateRoom: () => void) {
      const source = owner;
      if (!source) return updateRoom();
      const start = clock.now();
      try { updateRoom(); } finally {
        if (source === owner) worstRoomUpdate = Math.max(worstRoomUpdate, clock.now() - start);
      }
    },
    // Each recorder has its own media clock, including a fallback started on the same tab.
    packetObserver(encoder: AbortSignal) {
      const source = owner;
      if (!source) return undefined;
      const lag = createAudioLagMeter();
      return (mediaSeconds: number) => {
        if (encoder.aborted || source !== owner) return;
        const at = clock.now(), ms = lag(mediaSeconds, at);
        worstLag = Math.max(worstLag, ms);
        if (ms >= 2000 && (ms >= recentLag || at - lastSlow >= 8000)) {
          recentLag = ms;
          lastSlow = at;
        }
      };
    },
  };
}
