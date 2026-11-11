import {readableViewport,correctReadableScroll} from './readable-viewport';
type Selection = { clipId: string; replayId?: string };
type Options = {
  playback: HTMLElement;
  media: HTMLMediaElement;
  parking: HTMLElement;
  timeline: HTMLElement;
  jump: HTMLButtonElement;
  target: (selection: Selection) => HTMLElement | undefined;
  ready: () => boolean;
  onlyWhenReady?: boolean;
  ownsDirectorScroll?: () => boolean;
  moveOwned?: (target:HTMLElement) => void;
  onFollowingMediaChange?: (active: boolean) => void;
};

// Fractional layout and scroll rounding must not become deliberate reader intent.
const VIEWPORT_EDGE_TOLERANCE_PX = 1;

/** Move one owned player, never recreate it when another feed card changes. */
export function createClipCardStage(options: Options) {
  let selected: Selection | undefined;
  let following = true;
  let revealedKey = '';
  let mounted: HTMLElement | undefined;
  let resizeQueued = false, selectionEpoch = 0;
  let pendingResize: {epoch:number;key:string;source:string;requestedSource:string|null;target:HTMLElement|undefined} | undefined;
  const document = options.playback.ownerDocument || globalThis.document;
  const viewport = document.defaultView;
  let ownScrollPosition: number | undefined;
  let lastObservedScrollY = viewport?.scrollY;
  const key = (value: Selection) => value.replayId ? `replay:${value.replayId}` : `clip:${value.clipId}`;
  const typing = () => {
    const element = document.activeElement;
    return !!element && (element.matches?.('input, textarea, select') || (element as HTMLElement).isContentEditable);
  };
  const syncFollowingMedia = () => options.onFollowingMediaChange?.(!!selected && following && options.ready() && !typing() && !options.media.paused && !options.media.ended && !options.media.error);
  const reading = (event: Event) => {
    if (event.target instanceof Node && options.timeline.contains(event.target)) { selectionEpoch++; following = false; syncFollowingMedia(); }
  };
  options.timeline.addEventListener('wheel', reading, { passive: true });
  options.timeline.addEventListener('touchmove', reading, { passive: true });
  options.timeline.addEventListener('focusin', event => {
    if (event.target instanceof Node && !options.playback.contains(event.target)) { following = false; syncFollowingMedia(); }
  });
  options.timeline.addEventListener('keydown', event => {
    if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(event.key)) { following = false; syncFollowingMedia(); }
  });
  // Input marks a deliberate scroll even during the gap between clips. Layout
  // anchoring and removal of the finished player must not disable lean-back following.
  const userScroll = () => { selectionEpoch++; following = false; ownScrollPosition = undefined; syncFollowingMedia(); };
  viewport?.addEventListener('wheel', userScroll, { passive: true, capture: true });
  viewport?.addEventListener('touchmove', userScroll, { passive: true, capture: true });
  viewport?.addEventListener('keydown', event => {
    if (!typing() && ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(event.key)) userScroll();
  });
  viewport?.addEventListener('scroll', () => {
    lastObservedScrollY = viewport.scrollY;
    // Fullscreen uses a different layout from the document scoreboard. Native
    // scroll clamping there is not a reader gesture; explicit input still wins.
    if (document.fullscreenElement) { ownScrollPosition = undefined; return; }
    if (options.ownsDirectorScroll?.()) return;
    if (ownScrollPosition !== undefined && Math.abs(viewport.scrollY - ownScrollPosition) < 1) {
      ownScrollPosition = undefined;
      return;
    }
    ownScrollPosition = undefined;
    if (!selected || !options.ready()) return;
    // A card can be taller than the viewport while its video is fully visible.
    // Follow the actual player, not the surrounding caption and controls.
    const rect = options.media.getBoundingClientRect();
    const bounds=readableViewport(options.timeline);
    if (rect && (rect.top < bounds.top - VIEWPORT_EDGE_TOLERANCE_PX || rect.bottom > bounds.bottom + VIEWPORT_EDGE_TOLERANCE_PX)) { following = false; syncFollowingMedia(); }
  }, { passive: true });

  for (const type of ['play', 'playing', 'pause', 'ended', 'emptied', 'error']) options.media.addEventListener(type, syncFollowingMedia);
  document.addEventListener?.('focusin', syncFollowingMedia);
  document.addEventListener?.('focusout', () => queueMicrotask(syncFollowingMedia));

  function park() {
    selectionEpoch++;
    selected = undefined;
    revealedKey = '';
    mounted?.classList.remove('card-media-active');
    mounted = undefined;
    if (options.playback.parentElement !== options.parking) options.parking.append(options.playback);
    options.playback.hidden = true;
    options.jump.hidden = true;
    syncFollowingMedia();
  }

  function reveal() {
    if (!selected) return;
    const target = options.target(selected);
    if (!target) return;
    following = true;
    // Keep selection/follow intent, but never scroll the underlying document
    // using fullscreen picture coordinates. A normal update can reveal on exit.
    if (document.fullscreenElement) { syncFollowingMedia(); return; }
    if(options.moveOwned)options.moveOwned(options.media);else {options.media.scrollIntoView({ block: 'nearest' });correctReadableScroll(options.timeline,options.media);}
    ownScrollPosition = viewport?.scrollY;
    lastObservedScrollY = viewport?.scrollY;
    revealedKey = key(selected);
    syncFollowingMedia();
  }

  function correctFollowing() {
    if (!selected || !following || !options.ready() || typing() || document.hidden || document.fullscreenElement || !viewport || viewport.scrollY !== lastObservedScrollY || options.media.paused || options.media.ended || options.media.error) return;
    const rect=options.media.getBoundingClientRect(), height=rect.bottom-rect.top, bounds=readableViewport(options.timeline);
    if (Number.isFinite(rect.top) && Number.isFinite(rect.bottom) && height>0 && height<=bounds.height-4 && (rect.top<bounds.top-VIEWPORT_EDGE_TOLERANCE_PX || rect.bottom>bounds.bottom+VIEWPORT_EDGE_TOLERANCE_PX)) reveal();
  }
  viewport?.addEventListener('resize',()=>{
    if (!selected || !following || !options.ready() || typing() || document.hidden || document.fullscreenElement || options.media.paused || options.media.ended || options.media.error || !viewport.requestAnimationFrame) return;
    pendingResize={epoch:selectionEpoch,key:key(selected),source:options.media.currentSrc,requestedSource:options.media.getAttribute('src'),target:mounted};
    if(resizeQueued)return;
    resizeQueued=true;
    viewport.requestAnimationFrame(()=>{
      resizeQueued=false;
      const pending=pendingResize;pendingResize=undefined;
      if(!pending||pending.epoch!==selectionEpoch||!selected||key(selected)!==pending.key||mounted!==pending.target||options.media.currentSrc!==pending.source||options.media.getAttribute('src')!==pending.requestedSource)return;
      correctFollowing();
    });
  },{passive:true});

  return {
    park,
    follow() { following = true; syncFollowingMedia(); },
    reading() { selectionEpoch++; following = false; syncFollowingMedia(); },
    reveal,
    update(selection: Selection | undefined) {
      if (!selection || options.onlyWhenReady && !options.ready()) { park(); return; }
      const target = options.target(selection);
      if (!target) { park(); return; }
      if (!selected || key(selected)!==key(selection)) selectionEpoch++;
      selected = { ...selection };
      if (mounted !== target) {
        mounted?.classList.remove('card-media-active');
        mounted = target;
        target.classList.add('card-media-active');
      }
      if (options.playback.parentElement !== target) target.append(options.playback);
      options.playback.hidden = false;
      options.jump.hidden = false;
      syncFollowingMedia();
      if (following && options.ready() && !typing() && !document.fullscreenElement) {
        if (key(selection) !== revealedKey) reveal();
        else correctFollowing();
      }
    },
    clear() { park(); following = true; syncFollowingMedia(); },
  };
}
