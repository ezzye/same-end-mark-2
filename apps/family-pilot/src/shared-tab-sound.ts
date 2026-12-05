type CaptureScope = 'story' | 'cast';
export type LocalTabSoundState = 'hidden' | 'unavailable' | 'starting' | 'blocked' | 'on' | 'muted';

/** Give the source the speakers until a sound-bearing post is playing. */
export function createSharedTabSound(deps: {
  document: Pick<Document, 'hidden' | 'addEventListener'>;
  setRoomQuiet: () => void;
  postPlaying: () => boolean;
  controlChanged?: (state: LocalTabSoundState) => void;
  audio?: () => HTMLAudioElement;
  audioStream?: (track: MediaStreamTrack) => MediaStream;
}) {
  let capture: {
    scope: CaptureScope;
    stream: MediaStream;
    video: MediaStreamTrack;
    audio: MediaStreamTrack;
    suppressed: boolean;
    monitor?: HTMLAudioElement;
    blocked?: boolean;
    starting?: boolean;
  } | undefined;
  let quiet = false, muteApplied = true;
  // This preference belongs to this sharing page, including a replacement tab.
  // The capture track is also the programme sent to peers. Never mute it here.
  let localMuted = false;

  function controlState(): LocalTabSoundState {
    if (!capture) return 'hidden';
    if (!capture.monitor) return 'unavailable';
    if (localMuted) return 'muted';
    if (capture.starting) return 'starting';
    return capture.blocked ? 'blocked' : 'on';
  }

  function sync() {
    const monitor = capture?.monitor;
    const roomQuiet = !!capture && (!capture.suppressed ||
      (capture.scope === 'cast' ? deps.document.hidden : !deps.postPlaying()));
    const sourceAudible = !!monitor && !localMuted && roomQuiet && !capture?.blocked && !capture?.starting;
    // Silence the output losing ownership before enabling the other one.
    if (monitor && !sourceAudible) monitor.muted = true;
    if (roomQuiet !== quiet || !muteApplied) {
      quiet = roomQuiet;
      try {
        deps.setRoomQuiet();
        muteApplied = true;
      } catch {
        muteApplied = false;
        return;
      }
    }
    if (monitor && sourceAudible) monitor.muted = false;
  }

  function detach(scope?: CaptureScope, stream?: MediaStream) {
    const current = capture;
    if (!current || (scope && current.scope !== scope) || (stream && current.stream !== stream)) return;
    capture = undefined;
    current.video.removeEventListener('ended', ended);
    current.audio.removeEventListener('ended', ended);
    if (current.monitor) {
      current.monitor.muted = true;
      current.monitor.pause();
      current.monitor.srcObject = null;
    }
    sync();
    deps.controlChanged?.('hidden');
  }

  function ended() { detach(); }

  function startMonitor(current: NonNullable<typeof capture>) {
    const monitor = current.monitor;
    if (!monitor || current.starting) return;
    current.starting = true;
    deps.controlChanged?.(controlState());
    function settled(blocked: boolean) {
      if (capture !== current) return;
      current.starting = false;
      current.blocked = blocked;
      sync();
      deps.controlChanged?.(controlState());
    }
    try { void monitor.play().then(() => settled(false), () => settled(true)); }
    catch { settled(true); }
  }

  function attach(scope: CaptureScope, stream: MediaStream) {
    detach();
    const video = stream.getVideoTracks?.()[0], audio = stream.getAudioTracks?.()[0];
    if (video?.readyState !== 'live' || audio?.readyState !== 'live' || video.getSettings?.().displaySurface !== 'browser') return;
    // The browser may ignore the requested suppression. Only loop back a
    // captured stream whose native playback is confirmed suppressed.
    const settings = audio.getSettings?.() as (MediaTrackSettings & {suppressLocalAudioPlayback?: boolean}) | undefined;
    const suppressed = settings?.suppressLocalAudioPlayback === true;
    let monitor: HTMLAudioElement | undefined;
    if (suppressed) {
      try {
        monitor = deps.audio?.() ?? new Audio();
        monitor.muted = true;
        monitor.srcObject = deps.audioStream?.(audio) ?? new MediaStream([audio]);
      } catch {
        // A browser can create the element and still reject its stream.
        monitor = undefined;
      }
    }
    capture = {scope, stream, video, audio, suppressed, monitor};
    video.addEventListener('ended', ended);
    audio.addEventListener('ended', ended);
    // Begin muted so the picker and autoplay never grant an audible output.
    if (monitor && !localMuted) startMonitor(capture);
    else deps.controlChanged?.(controlState());
    sync();
  }

  deps.document.addEventListener('visibilitychange', sync);
  return {
    attach, detach, refresh: sync,
    get quietRoom() { return quiet; },
    get monitoring() { return !!capture?.monitor; },
    toggleLocalSound() {
      if (!capture?.monitor) return;
      if (!localMuted && !capture.blocked) {
        localMuted = true;
      } else {
        localMuted = false;
        if (capture.blocked || capture.monitor.paused) {
          startMonitor(capture);
          return;
        }
      }
      sync();
      deps.controlChanged?.(controlState());
    },
  };
}

type RetainedOutput = {setMuted(muted: boolean): void; play(): Promise<void>};

/** Keep the retained cursor at the last heard position while the shared tab
 * owns the speakers. Only the exact live owner that was playing may resume. */
export function createRetainedTabSoundHold() {
  let held: {output: RetainedOutput; resume: boolean} | undefined;
  return {
    cancel() { held = undefined; },
    sync(output: RetainedOutput | undefined, quiet: boolean, allowed: boolean, playing: boolean, isMuted?: () => boolean) {
      if (!output) { held = undefined; return; }
      if (quiet) {
        if (held?.output !== output) held = {output, resume: allowed && playing};
        else if (!allowed) held.resume = false;
        output.setMuted(true);
        return;
      }
      if (held?.output !== output || !allowed) held = undefined;
      output.setMuted(!allowed);
      const resume = held?.resume;
      // During a network rebind an adaptive output can postpone unmuting.
      // Retain the exact owner's return until its native output opens again.
      if (resume && isMuted?.()) throw Error('Retained sound is still held');
      held = undefined;
      if (resume) void output.play().catch(() => {});
    },
  };
}
