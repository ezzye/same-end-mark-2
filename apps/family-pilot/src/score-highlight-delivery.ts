// One confirmed reading gets either a signed video caption or a signed text post.
export const SCORE_HIGHLIGHT_LIFETIME_MS = 30_000;
export type ScoreClipOutcome = { committed(): void; unavailable(): void };

export function createScoreHighlightDelivery(
  now = () => performance.now(),
  schedule = (fn: () => void, delay: number) => setTimeout(fn, delay),
  cancel = (timer: ReturnType<typeof setTimeout>) => clearTimeout(timer),
) {
  let generation = 0;
  const pending = new Set<{ clear(): void }>();
  let writing: Promise<void> | undefined;

  return {
    reset() {
      generation++;
      for(const attempt of pending)attempt.clear();
      pending.clear();
      writing = undefined;
    },
    start(current: () => boolean, videoDeadline: number, sendText: (current: () => boolean) => void | Promise<void>,
      offer?: (current: () => boolean, outcome: ScoreClipOutcome) => boolean) {
      const id = generation;
      const eligible = () => id === generation && current();
      if (!eligible()) return;
      // Each score keeps its own deadline while other clips are exporting.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const attempt = {
        clear() { if (timer !== undefined) cancel(timer); },
        fallback() {
          if (!pending.has(attempt)) return;
          close();
          // Preserve the order of scoreboard readings when a signer is busy.
          const write = async () => { if (eligible()) await sendText(eligible); };
          const operation = (writing ? writing.then(write) : write()).catch(() => {});
          writing = operation;
          void operation.then(() => { if (writing === operation) writing = undefined; });
        },
      };
      function close() {
        if (pending.delete(attempt)) attempt.clear();
      }
      pending.add(attempt);
      const remaining = videoDeadline - now();
      if (!offer || remaining <= 0) { attempt.fallback(); return; }
      timer = schedule(attempt.fallback, remaining);
      const videoCurrent = () => pending.has(attempt) && eligible() && now() < videoDeadline;
      const offerVideo = () => {
        if (!videoCurrent()) { attempt.fallback(); return; }
        try {
          if (!offer(videoCurrent, { committed: close, unavailable: attempt.fallback })) attempt.fallback();
        } catch { attempt.fallback(); }
      };
      // Finish an already-started text fallback before offering a clip.
      // The clip still uses its original deadline.
      if (writing) void writing.then(offerVideo);
      else offerVideo();
    },
  };
}
