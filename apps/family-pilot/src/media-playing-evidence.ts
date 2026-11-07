/** Presentation evidence only; never starts, seeks, pauses or unmutes media. */
export function observeMediaPlaying(media: HTMLMediaElement, changed: () => void) {
  let source = '', previousTime = NaN, progressed = false;
  const eligible = () => !media.paused && !media.muted && !media.ended && !media.seeking &&
    media.volume > 0 && media.playbackRate > 0 && media.readyState >= 3;
  const resetEvents = new Set(['playing', 'pause', 'ended', 'waiting', 'stalled', 'error',
    'emptied', 'abort', 'loadstart', 'seeking', 'seeked', 'volumechange']);
  const events = [...resetEvents, 'timeupdate', 'ratechange'];
  const update = (event: Event) => {
    const next = media.currentSrc || media.src, time = media.currentTime;
    const sameSource = !!next && next === source;
    if (!sameSource || !eligible() || resetEvents.has(event.type)) progressed = false;
    else if (event.type === 'timeupdate' && Number.isFinite(time) && time > previousTime) progressed = true;
    source = next; previousTime = time;
    changed();
  };
  for (const event of events) media.addEventListener(event, update);
  return {
    get playing() { return progressed && !!source && source === (media.currentSrc || media.src) && eligible(); },
    close() { for (const event of events) media.removeEventListener(event, update); progressed = false; },
  };
}
