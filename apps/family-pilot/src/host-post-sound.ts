/** Native playback readiness, independent of the mute applied by the speaker router. */
export function observePostSound(media: HTMLMediaElement, changed: () => void) {
  let playingSource = '';
  const reset = () => { playingSource = ''; changed(); };
  media.addEventListener('playing', () => { playingSource = media.currentSrc; changed(); });
  for (const event of ['pause', 'ended', 'waiting', 'emptied', 'abort', 'error', 'loadstart']) {
    media.addEventListener(event, reset);
  }
  media.addEventListener('seeking', changed);
  media.addEventListener('seeked', changed);
  return () => !!playingSource && playingSource === media.currentSrc &&
    !media.paused && !media.ended && !media.seeking && media.readyState >= 3 && media.playbackRate > 0;
}
