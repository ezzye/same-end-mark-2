// These two functions are serialised separately by Playwright into the viewer page.
export function observeFirstMotion() {
  if (window !== window.top) return;
  const id = 'room-live-video';
  let active, observation;
  const starts = ['play', 'playing', 'seeked'];
  const ends = ['pause', 'seeking', 'emptied', 'loadstart', 'abort', 'error', 'ended'];

  function stop() {
    if (active?.callback !== undefined) active.video.cancelVideoFrameCallback(active.callback);
    active = undefined;
  }
  function reset(event) {
    if (event.target === active?.video) stop();
  }
  function start(event) {
    const video = event.target;
    if (video !== document.getElementById(id) || video === active?.video || video.paused || video.seeking) return;
    stop();
    const attempt = active = {video};
    let first;
    function presented(_now, frame) {
      if (active !== attempt) return;
      attempt.callback = undefined;
      if (video !== document.getElementById(id) || !video.isConnected || video.paused || video.seeking || video.ended) {
        stop();
        return;
      }
      if (video.readyState >= 2 && video.videoWidth > 0 && frame.width > 0 && frame.height > 0 &&
          Number.isFinite(frame.presentationTime) && Number.isFinite(frame.mediaTime) &&
          Number.isInteger(frame.presentedFrames) && frame.presentedFrames > 0) {
        const epochMs = performance.timeOrigin + frame.presentationTime;
        if (!first || first.src !== video.currentSrc || first.srcObject !== video.srcObject ||
            frame.mediaTime < first.mediaTime || frame.presentedFrames < first.count) {
          first = {epochMs, mediaTime:frame.mediaTime, count:frame.presentedFrames, src:video.currentSrc, srcObject:video.srcObject};
        } else if (frame.presentedFrames > first.count && frame.mediaTime > first.mediaTime && epochMs > first.epochMs) {
          observation = {
            firstEpochMs:first.epochMs, firstMediaTime:first.mediaTime, firstPresentedFrames:first.count,
            presentationEpochMs:epochMs, mediaTime:frame.mediaTime, presentedFrames:frame.presentedFrames,
          };
          stop();
          for (const type of starts) document.removeEventListener(type, start, true);
          for (const type of ends) document.removeEventListener(type, reset, true);
          return;
        }
      } else {
        first = undefined;
      }
      attempt.callback = video.requestVideoFrameCallback(presented);
    }
    attempt.callback = video.requestVideoFrameCallback(presented);
  }
  window.__sameEndLabFirstMotion = () => observation;
  for (const type of starts) document.addEventListener(type, start, true);
  for (const type of ends) document.addEventListener(type, reset, true);
}

export function firstMotionResult(pictureBeganMs) {
  const row = window.__sameEndLabFirstMotion?.();
  if (!row) throw Error('The viewer did not present two advancing programme frames.');
  if (!Number.isFinite(pictureBeganMs) || row.firstEpochMs < pictureBeganMs) {
    throw Error('The moving picture was not measured against this room’s programme start.');
  }
  return {...row, elapsedMs:row.presentationEpochMs - pictureBeganMs};
}
