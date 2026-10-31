export class CaptureEndedError extends Error {
  constructor(kind: 'audio' | 'video') {
    super(
      `${kind === 'audio' ? 'Shared sound' : 'Screen sharing'} ended. Choose a tab or screen again to start another cast.`,
    );
    this.name = 'CaptureEndedError';
  }
}

export function abortReason(signal: AbortSignal): Error {
  const reason = signal.reason;
  return reason instanceof Error || reason instanceof DOMException
    ? reason
    : new DOMException('Cancelled', 'AbortError');
}

export interface CaptureLifetime {
  readonly signal: AbortSignal;
  assertLive(): void;
  wait<T>(operation: Promise<T>, label: string, timeoutMs?: number): Promise<T>;
  cancel(reason?: Error): void;
  dispose(): void;
}

/** Observe the two encoded tracks without taking ownership of stopping them. */
export function createCaptureLifetime(stream: MediaStream, parent: AbortSignal): CaptureLifetime {
  const video = stream.getVideoTracks()[0],
    audio = stream.getAudioTracks()[0];
  if (!video || !audio)
    throw new Error(
      'A screen and shared sound are required. Choose a browser tab and enable its sound-sharing option.',
    );
  const controller = new AbortController();
  let disposed = false;
  const endedVideo = () => cancel(new CaptureEndedError('video'));
  const endedAudio = () => cancel(new CaptureEndedError('audio'));
  const parentAborted = () => cancel(abortReason(parent));
  function dispose() {
    if (disposed) return;
    disposed = true;
    video.removeEventListener('ended', endedVideo);
    audio.removeEventListener('ended', endedAudio);
    parent.removeEventListener('abort', parentAborted);
  }
  function cancel(reason: Error = new DOMException('Cancelled', 'AbortError')) {
    if (controller.signal.aborted) return;
    dispose();
    controller.abort(reason);
  }
  const assertLive = () => {
    if (controller.signal.aborted) throw abortReason(controller.signal);
    if (disposed) throw new DOMException('Capture observation was released', 'AbortError');
    if (parent.aborted) cancel(abortReason(parent));
    else if (video.readyState !== 'live') cancel(new CaptureEndedError('video'));
    else if (audio.readyState !== 'live') cancel(new CaptureEndedError('audio'));
    if (controller.signal.aborted) throw abortReason(controller.signal);
  };
  video.addEventListener('ended', endedVideo);
  audio.addEventListener('ended', endedAudio);
  parent.addEventListener('abort', parentAborted, {once: true});
  // Recheck after registration, including an already-aborted parent.
  if (parent.aborted) cancel(abortReason(parent));
  else if (video.readyState !== 'live') cancel(new CaptureEndedError('video'));
  else if (audio.readyState !== 'live') cancel(new CaptureEndedError('audio'));
  const wait = <T>(operation: Promise<T>, label: string, timeoutMs = 15000): Promise<T> =>
    new Promise((resolve, reject) => {
      let settled = false;
      const interrupted = () => finish(abortReason(controller.signal));
      const timer = setTimeout(
        () => finish(new Error(`${label} timed out. Please try again.`)),
        timeoutMs,
      );
      function finish(error?: Error, value?: T) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        controller.signal.removeEventListener('abort', interrupted);
        if (error) reject(error);
        else resolve(value as T);
      }
      controller.signal.addEventListener('abort', interrupted, {once: true});
      if (controller.signal.aborted) interrupted();
      operation.then(
        (value) => finish(undefined, value),
        (error) => finish(error instanceof Error ? error : new Error(String(error))),
      );
    });
  return {signal: controller.signal, assertLive, wait, cancel, dispose};
}
