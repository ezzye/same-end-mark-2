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

/** Freeze the initially selected tracks so later additions cannot change the cast profile. */
export function selectCaptureTracks(stream: MediaStream): MediaStream {
  const video = stream.getVideoTracks()[0], audio = stream.getAudioTracks()[0];
  return new MediaStream([...(video ? [video] : []), ...(audio ? [audio] : [])]);
}

/** Own initially returned, event-observed and currently present tracks until release. */
export function ownCaptureTracks(stream: MediaStream): () => void {
  const tracks = new Set(stream.getTracks());
  const added = (event: MediaStreamTrackEvent) => tracks.add(event.track);
  stream.addEventListener('addtrack', added);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    for (const track of stream.getTracks()) tracks.add(track);
    stream.removeEventListener('addtrack', added);
    for (const track of tracks) track.stop();
  };
}

/** Observe the selected tracks without taking ownership of stopping them. */
export function createCaptureLifetime(stream: MediaStream, parent: AbortSignal): CaptureLifetime {
  const video = stream.getVideoTracks()[0],
    audio = stream.getAudioTracks()[0];
  if (!video) throw new Error('A screen or tab video track is required.');
  const controller = new AbortController();
  let disposed = false;
  const endedVideo = () => cancel(new CaptureEndedError('video'));
  const endedAudio = () => cancel(new CaptureEndedError('audio'));
  const parentAborted = () => cancel(abortReason(parent));
  function dispose() {
    if (disposed) return;
    disposed = true;
    video.removeEventListener('ended', endedVideo);
    audio?.removeEventListener('ended', endedAudio);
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
    else if (audio && audio.readyState !== 'live') cancel(new CaptureEndedError('audio'));
    if (controller.signal.aborted) throw abortReason(controller.signal);
  };
  video.addEventListener('ended', endedVideo);
  audio?.addEventListener('ended', endedAudio);
  parent.addEventListener('abort', parentAborted, {once: true});
  // Recheck after registration, including an already-aborted parent.
  if (parent.aborted) cancel(abortReason(parent));
  else if (video.readyState !== 'live') cancel(new CaptureEndedError('video'));
  else if (audio && audio.readyState !== 'live') cancel(new CaptureEndedError('audio'));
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
