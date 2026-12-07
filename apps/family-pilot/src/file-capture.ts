// Playing a video file to the room (ADR-134). A host on a phone or a computer picks a video file from the device.
// It plays in a small player on the host's page, and what that player shows and sounds is shared exactly as a
// shared tab is: the room gets the live picture, clips and key moments as if the programme were live. The file
// itself never leaves the device; it is read from disk as it plays.

type Scope = {HTMLMediaElement?: {prototype?: {captureStream?: unknown}}; VideoEncoder?: unknown};
type CapturingVideo = HTMLVideoElement & {captureStream(): MediaStream};
type State = 'idle' | 'choosing' | 'handed' | 'live';

/** A file can be played to the room where the browser can take a stream from a playing video and encode it. */
export function filePossible(scope: Scope = globalThis as Scope): boolean {
  return typeof scope.HTMLMediaElement?.prototype?.captureStream === 'function' && typeof scope.VideoEncoder === 'function';
}

/** A file the browser calls video, or one named like one when the browser gives no type. */
export function looksLikeVideo(file: Pick<File, 'type' | 'name'> | undefined | null): boolean {
  if (!file) return false;
  if (file.type) return file.type.startsWith('video/');
  return /\.(mp4|m4v|mov|webm|mkv)$/i.test(file.name);
}

const OPEN_MS = 15_000, TRACK_MS = 5_000;

export function createFileShare(deps: {
  input: () => HTMLInputElement | null;
  player: () => HTMLVideoElement | null;
  createUrl: (file: File) => string;
  revokeUrl: (url: string) => void;
  /** Show or hide the host's own player. */
  shown?: (visible: boolean) => void;
  openMs?: number;
  trackMs?: number;
  /** Injectable in tests; production creates a dedicated 48 kHz file-audio graph. */
  audioContext?: () => AudioContext;
  mediaStream?: (tracks: MediaStreamTrack[]) => MediaStream;
}) {
  let state: State = 'idle', turn = 0, url: string | undefined, stream: MediaStream | undefined, unlisten: (() => void) | undefined;

  let cancelPending: (() => void) | undefined;
  let original: MediaStream | undefined, audioContext: AudioContext | undefined, audioSource: MediaStreamAudioSourceNode | undefined, audioDestination: MediaStreamAudioDestinationNode | undefined;

  function pick(input: HTMLInputElement): Promise<File> {
    return new Promise((resolve, reject) => {
      const done = () => { cancelPending = undefined; input.removeEventListener('change', changed); input.removeEventListener('cancel', cancelled); };
      const changed = () => { done(); const file = input.files?.[0]; if (file) resolve(file); else reject(new Error('No file was chosen.')); };
      const cancelled = () => { done(); reject(new Error('No file was chosen.')); };
      cancelPending = () => { done(); reject(new DOMException('File selection stopped.', 'AbortError')); };
      input.addEventListener('change', changed);
      input.addEventListener('cancel', cancelled);
      // The same file chosen twice must still report a change.
      input.value = '';
      input.click();
    });
  }

  function opened(player: HTMLVideoElement): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(new Error('This video took too long to open.')), deps.openMs ?? OPEN_MS);
      const finish = (error?: Error) => { cancelPending = undefined; clearTimeout(timer); player.removeEventListener('loadedmetadata', ready); player.removeEventListener('error', failed); if (error) reject(error); else resolve(); };
      const ready = () => finish();
      const failed = () => finish(new Error('This video cannot be played on this device. Try an MP4.'));
      cancelPending = () => finish(new DOMException('File selection stopped.', 'AbortError'));
      player.addEventListener('loadedmetadata', ready);
      player.addEventListener('error', failed);
    });
  }

  async function pictureLive(captured: MediaStream): Promise<void> {
    const live = () => captured.getVideoTracks()[0]?.readyState === 'live';
    const end = Date.now() + (deps.trackMs ?? TRACK_MS);
    while (!live()) {
      if (Date.now() >= end) throw new Error('The video did not start playing.');
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  }

  /** The file has played to its end: end the shared tracks so the room sees sharing end, as when a tab is closed. */
  function finished() {
    const captured = stream;
    if (!captured) return;
    // Picture first: the room treats a lost picture as the end of sharing, and lost sound alone as a soundless share.
    for (const track of [...captured.getVideoTracks(), ...captured.getAudioTracks()]) {
      if (track.readyState !== 'live') continue;
      track.stop();
      track.dispatchEvent(new Event('ended'));
    }
    release();
  }

  function release() {
    turn++;
    state = 'idle';
    cancelPending?.();
    unlisten?.(); unlisten = undefined;
    for (const track of stream?.getTracks() ?? []) track.stop();
    for (const track of original?.getTracks() ?? []) track.stop();
    for (const track of audioDestination?.stream.getTracks() ?? []) track.stop();
    stream = undefined; original = undefined;
    try { audioSource?.disconnect(); } catch { /* Already disconnected. */ }
    try { audioDestination?.disconnect(); } catch { /* Already disconnected. */ }
    audioSource = undefined; audioDestination = undefined;
    const context = audioContext; audioContext = undefined;
    if (context) void context.close().catch(() => {});
    const player = deps.player();
    if (player) {
      try { player.pause(); player.removeAttribute('src'); player.load(); } catch { /* A detached player needs no reset. */ }
    }
    if (url) { try { deps.revokeUrl(url); } catch { /* Already revoked. */ } url = undefined; }
    try { deps.shown?.(false); } catch { /* The page is an observer. */ }
  }

  /** Let the person pick a file, start it playing, and return the stream of what it shows and sounds. */
  async function choose(beforePlayback?: () => Promise<void>): Promise<MediaStream> {
    // A file now playing to the room keeps playing until another has been picked, so a cancelled picker changes
    // nothing (ADR-135). Anything else in progress is abandoned at once.
    const keep = state === 'live';
    if (!keep) release();
    const input = deps.input(), player = deps.player() as CapturingVideo | null;
    if (!input || !player || typeof player.captureStream !== 'function') throw new Error('This browser cannot play a video file to the room.');
    let mine = ++turn, replaced = !keep;
    if (!keep) state = 'choosing';
    const current = () => { if (turn !== mine) throw new DOMException('Another file was chosen.', 'AbortError'); };
    try {
      const file = await pick(input); current();
      if (!looksLikeVideo(file)) throw new Error('Choose a video file, such as an MP4.');
      const selectedUrl = deps.createUrl(file);
      // Verify a replacement before detaching the player that is still feeding guests.
      if (keep) {
        const probe = player.ownerDocument.createElement('video');
        try {
          const ready = opened(probe);
          probe.preload = 'metadata';
          probe.src = selectedUrl;
          await ready;
          current();
          if (!probe.videoWidth || !probe.videoHeight) throw new Error('This file has no picture to share.');
        } catch (error) {
          deps.revokeUrl(selectedUrl);
          throw error;
        } finally {
          probe.removeAttribute('src');
          probe.load();
        }
        release();
        mine = turn;
        replaced = true;
        state = 'choosing';
      }
      url = selectedUrl;
      const ready = opened(player);
      player.loop = false; player.muted = false; player.src = url;
      await ready; current();
      if (!player.videoWidth || !player.videoHeight) throw new Error('This file has no picture to share.');
      // A room started from Home may take seconds to open. Keep the file at its first frame until then.
      if (beforePlayback) { await beforePlayback(); current(); }
      const captured = player.captureStream();
      stream = captured; original = captured;
      // Short files can finish while playback or audio preparation is still pending.
      player.addEventListener('ended', finished);
      unlisten = () => player.removeEventListener('ended', finished);
      try { await player.play(); } catch { throw new Error('The video could not start playing. Choose it again.'); }
      current();
      await pictureLive(captured); current();
      // Chrome can capture a file's native 16 kHz mono audio, which its AAC encoder cannot accept.
      // Resample only file audio; the host's player keeps its ordinary direct output.
      if (captured.getAudioTracks().length) {
        const context = audioContext = deps.audioContext?.() ?? new AudioContext({sampleRate: 48000});
        if (context.sampleRate !== 48000) throw new Error('This device cannot prepare the video sound for sharing.');
        const source = audioSource = context.createMediaStreamSource(captured);
        const destination = audioDestination = context.createMediaStreamDestination();
        source.connect(destination);
        await context.resume(); current();
        const sound = destination.stream.getAudioTracks()[0];
        if (!sound || sound.readyState !== 'live') throw new Error('The video sound could not be prepared for sharing.');
        stream = deps.mediaStream?.([...captured.getVideoTracks(), sound]) ?? new MediaStream([...captured.getVideoTracks(), sound]);
      }
      try { deps.shown?.(true); } catch { /* The page is an observer. */ }
      state = 'handed';
      return stream;
    } catch (error) {
      if (turn === mine && replaced) release();
      throw error;
    }
  }

  /**
   * Told whenever the page redraws whether a file is being shared. The player is let go once sharing that had
   * started is over, or once a stream that was handed over has been stopped without ever being shared.
   */
  function sync(active: boolean) {
    if (active) { if (state === 'handed') state = 'live'; return; }
    if (state === 'live') release();
    else if (state === 'handed' && stream?.getVideoTracks()[0]?.readyState !== 'live') release();
  }

  /** True only for the stream of the file now playing to the room, or handed over to be. */
  function shares(candidate: MediaStream | undefined): boolean {
    return !!stream && candidate === stream && (state === 'handed' || state === 'live');
  }

  return {choose, sync, release, shares, get state() { return state; }};
}
