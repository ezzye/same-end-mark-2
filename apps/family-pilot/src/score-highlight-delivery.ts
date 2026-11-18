// One confirmed reading gets either a signed video caption or a signed text post.
export const SCORE_HIGHLIGHT_LIFETIME_MS = 30_000;
export type ScoreClipOutcome = { committed(): void; unavailable(): void };

export function createScoreHighlightDelivery(
  now = () => performance.now(),
  schedule = (fn: () => void, delay: number) => setTimeout(fn, delay),
  cancel = (timer: ReturnType<typeof setTimeout>) => clearTimeout(timer),
) {
  let generation = 0;
  let pending: { fallback(): void; clear(): void } | undefined;
  let writing: Promise<void> | undefined;

  return {
    reset() {
      generation++;
      pending?.clear();
      pending = undefined;
      writing = undefined;
    },
    start(current: () => boolean, videoDeadline: number, sendText: (current: () => boolean) => void | Promise<void>,
      offer?: (current: () => boolean, outcome: ScoreClipOutcome) => boolean) {
      const id = generation;
      const eligible = () => id === generation && current();
      if (!eligible()) return;
      // A second change can arrive while the previous clip is exporting. Give
      // the first reading its own post, then give the new clip its turn.
      pending?.fallback();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const attempt = {
        clear() { if (timer !== undefined) cancel(timer); },
        fallback() {
          if (pending !== attempt) return;
          close();
          // Preserve the order of scoreboard readings when a signer is busy.
          const write = async () => { if (eligible()) await sendText(eligible); };
          const operation = (writing ? writing.then(write) : write()).catch(() => {});
          writing = operation;
          void operation.then(() => { if (writing === operation) writing = undefined; });
        },
      };
      function close() {
        if (pending === attempt) { attempt.clear(); pending = undefined; }
      }
      pending = attempt;
      const remaining = videoDeadline - now();
      if (!offer || remaining <= 0) { attempt.fallback(); return; }
      timer = schedule(attempt.fallback, remaining);
      const videoCurrent = () => pending === attempt && eligible() && now() < videoDeadline;
      const offerVideo = () => {
        if (!videoCurrent()) { attempt.fallback(); return; }
        try {
          if (!offer(videoCurrent, { committed: close, unavailable: attempt.fallback })) attempt.fallback();
        } catch { attempt.fallback(); }
      };
      // A rapid second highlight must not reach the feed before the earlier
      // score that it just displaced. Recheck its original deadline after signing.
      if (writing) void writing.then(offerVideo);
      else offerVideo();
    },
  };
}
