/** Keep a selected asset's position without treating preparation as viewing. */
export function createMediaPositionLifecycle(options: {
  media: HTMLMediaElement;
  on: (name: string, handler: EventListener) => void;
  current: () => boolean;
  owned: () => boolean;
  manual: () => boolean;
  durationMatches: () => boolean;
  read: () => number | undefined;
  write: (time: number) => void;
  waitForRead?: () => Promise<unknown> | undefined;
}) {
  const {media} = options;
  let metadata = false, changed = false, restored = false;
  let gate: 'new' | 'waiting' | 'ready' = 'new';
  let timer: ReturnType<typeof setTimeout> | undefined;

  function restore() {
    if (!options.current() || !options.manual() || !metadata || !options.durationMatches() ||
        changed || restored || media.currentTime !== 0) return;
    const target = options.read();
    if (target === undefined || !Number.isFinite(target) || target < 0 || target >= media.duration) return;
    try { media.currentTime = target; restored = true; } catch { /* Retry on later metadata. */ }
  }
  function save() {
    if (!options.owned() || !options.manual() || !metadata || !options.durationMatches() ||
        media.ended || !Number.isFinite(media.currentTime) || media.currentTime < 0 ||
        (!changed && !restored && media.currentTime === 0)) return;
    options.write(media.currentTime);
  }
  function ready(retry: () => void) {
    if (gate === 'ready') return true;
    if (gate === 'waiting') return false;
    let pending: Promise<unknown> | undefined;
    try { pending = options.waitForRead?.(); } catch { /* Storage cannot prevent playback. */ }
    if (!pending) { gate = 'ready'; restore(); return true; }
    gate = 'waiting';
    const finish = () => {
      if (gate !== 'waiting') return;
      gate = 'ready';
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      restore();
      retry();
    };
    // A failed or stalled disk must not prevent an explicit Play indefinitely.
    timer = setTimeout(finish, 1500);
    void Promise.resolve(pending).then(finish, finish);
    return false;
  }
  function dispose() {
    gate = 'ready';
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  }
  options.on('loadedmetadata', () => { metadata = true; restore(); });
  options.on('durationchange', () => { if (metadata) restore(); });
  options.on('seeking', () => { if (metadata && options.manual() && !restored) changed = true; });
  options.on('timeupdate', () => {
    if (metadata && options.manual() && (media.currentTime > 0 || changed || restored)) {
      changed = true;
      save();
    }
  });
  return {restore, save, ready, dispose};
}
