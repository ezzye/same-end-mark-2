// Serializable Playwright init function: it intentionally has no module closures.
export function installViewerFrameProbe() {
  const log = window.presetViewer = {frames: 0, events: [], overflow: 0};
  let current, callback, disposed = false;
  const stopFrame = () => {
    if (current && callback !== undefined) current.cancelVideoFrameCallback(callback);
    callback = undefined;
  };
  const attach = () => {
    if (disposed) return;
    const next = document.querySelector('#player');
    if (next === current) return;
    stopFrame();
    current = next;
    if (!current) return;
    const owner = current;
    const frame = () => {
      if (disposed || current !== owner || !owner.isConnected || document.querySelector('#player') !== owner) return;
      callback = undefined;
      if (log.frames >= 1000000) log.overflow++;
      else log.frames++;
      callback = owner.requestVideoFrameCallback(frame);
    };
    callback = owner.requestVideoFrameCallback(frame);
  };
  const observer = new MutationObserver(attach);
  const ready = () => { if (!disposed) { observer.observe(document.documentElement, {childList:true, subtree:true}); attach(); } };
  const onMedia = event => {
    const element = event.target;
    if (!(element instanceof HTMLMediaElement)) return;
    const name = element.isConnected && element === document.querySelector('#player') ? 'video' :
      element.isConnected && element === document.querySelector('audio[data-role="independent-audio"]') ? 'audio' : null;
    if (!name) return;
    if (log.events.length >= 256) log.overflow++;
    else log.events.push({name, type:event.type, at:performance.now(), code:element.error?.code ?? null});
  };
  const events = ['waiting','stalled','error','ended'];
  for (const type of events) document.addEventListener(type,onMedia,true);
  document.addEventListener('DOMContentLoaded',ready,{once:true});
  log.dispose = () => {
    if (disposed) return;
    disposed = true;
    document.removeEventListener('DOMContentLoaded',ready);
    for (const type of events) document.removeEventListener(type,onMedia,true);
    observer.disconnect();
    stopFrame();
    current = undefined;
  };
}
