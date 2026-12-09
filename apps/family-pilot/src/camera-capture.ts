// Sharing a camera (ADR-134). A host on a phone or a computer shares footage from one of the device's cameras, with
// the microphone's sound, in place of a tab. The picture and sound then travel exactly as a shared tab's do.
// Whether a device may share is decided by what its browser can do, never by what kind of device it is.

// 'guest' is a source another person in the room is sending to the host, who shares it as their own (ADR-137).
export type CaptureKind = 'display' | 'camera' | 'file' | 'guest';
export type CameraChoice = {deviceId?: string; facing?: 'environment' | 'user'};
export type CameraOption = {value: string; label: string};

type Devices = Pick<MediaDevices, 'getUserMedia'> & Partial<Pick<MediaDevices, 'enumerateDevices'>>;
type Scope = {navigator?: {mediaDevices?: Partial<MediaDevices>}; VideoEncoder?: unknown};

/** A camera can be shared where the browser can open one and can encode its picture. */
export function cameraPossible(scope: Scope = globalThis as Scope): boolean {
  return typeof scope.navigator?.mediaDevices?.getUserMedia === 'function' && typeof scope.VideoEncoder === 'function';
}

export function displayPossible(scope: Scope = globalThis as Scope): boolean {
  return typeof scope.navigator?.mediaDevices?.getDisplayMedia === 'function';
}

/** The value of a camera menu entry, back as a choice. Anything unrecognised means the device's default camera. */
export function parseCameraChoice(value: string | null | undefined): CameraChoice {
  if (value === 'environment' || value === 'user') return {facing: value};
  if (typeof value === 'string' && value.startsWith('id:') && value.length > 3 && value.length <= 515) return {deviceId: value.slice(3)};
  return {};
}

/**
 * Ask for one camera at a size the room's picture can use. Echo cancellation stays on because the host may be
 * listening to the room; noise suppression stays off because a crowd is the sound, not the noise.
 */
export function cameraConstraints(choice: CameraChoice, frameRate: 15 | 30, sound = true): MediaStreamConstraints {
  const video: MediaTrackConstraints = {width: {ideal: 1280}, height: {ideal: 720}, frameRate: {ideal: frameRate, max: 30}};
  if (choice.deviceId) video.deviceId = {exact: choice.deviceId};
  else if (choice.facing) video.facingMode = {ideal: choice.facing};
  return {video, audio: sound ? {echoCancellation: true, noiseSuppression: false, autoGainControl: true} : false};
}

const errorName = (error: unknown) => (error as {name?: unknown} | null)?.name;

/** Open the chosen camera with the microphone. A device with no microphone still shares its picture. */
export async function chooseCamera(devices: Devices, choice: CameraChoice, frameRate: 15 | 30): Promise<MediaStream> {
  let stream: MediaStream;
  try {
    stream = await devices.getUserMedia(cameraConstraints(choice, frameRate));
  } catch (error) {
    if (errorName(error) !== 'NotFoundError') throw new Error(cameraProblem(error), {cause: error});
    try {
      stream = await devices.getUserMedia(cameraConstraints(choice, frameRate, false));
    } catch (second) {
      throw new Error(cameraProblem(second), {cause: second});
    }
  }
  if (stream.getVideoTracks()[0]?.readyState !== 'live') {
    for (const track of stream.getTracks()) track.stop();
    throw new Error('The camera could not be started.');
  }
  return stream;
}

/** Why a camera could not be shared, in words for the person. */
export function cameraProblem(error: unknown): string {
  const name = errorName(error);
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'The camera or microphone is blocked for this site. Allow them in the browser’s site settings, then choose Share a camera again.';
  if (name === 'NotFoundError') return 'No camera was found on this device.';
  if (name === 'OverconstrainedError') return 'That camera is no longer available. Choose another camera.';
  if (name === 'NotReadableError' || name === 'AbortError') return 'The camera is in use by something else, or could not be started.';
  return 'The camera could not be started.';
}

/**
 * The camera menu. A phone offers back and front before the browser has named its cameras; every device then lists
 * each camera the browser names. Browsers name cameras only after the person has allowed one.
 */
export function cameraOptions(devices: readonly Pick<MediaDeviceInfo, 'kind' | 'deviceId' | 'label'>[], handheld: boolean): CameraOption[] {
  const options: CameraOption[] = handheld
    ? [{value: 'environment', label: 'Back camera'}, {value: 'user', label: 'Front camera'}]
    : [{value: '', label: 'Default camera'}];
  const seen = new Set<string>();
  for (const device of devices) {
    if (device.kind !== 'videoinput' || !device.deviceId || !device.label || device.deviceId.length > 512 || seen.has(device.deviceId)) continue;
    seen.add(device.deviceId);
    options.push({value: 'id:' + device.deviceId, label: device.label.slice(0, 80)});
    if (options.length >= 12) break;
  }
  return options;
}

export async function listCameras(devices: Partial<Pick<MediaDevices, 'enumerateDevices'>> | undefined, handheld: boolean): Promise<CameraOption[]> {
  try {
    return cameraOptions(await devices?.enumerateDevices?.() ?? [], handheld);
  } catch {
    return cameraOptions([], handheld);
  }
}

/** What the one sharing button says: what it will share, or what it will switch to while something is shared. */
export function sourceAction(selected: CaptureKind, current: CaptureKind, active: boolean, menu = false): string {
  // Beside a menu that already names the source, the button only needs its verb.
  if (menu) return !active ? 'Share' : selected !== current ? 'Switch' : selected === 'camera' ? 'Switch camera' : selected === 'file' ? 'Play another' : 'Share another';
  if (!active) return selected === 'camera' ? 'Share a camera' : selected === 'file' ? 'Share a video file' : 'Share screen and sound';
  if (selected === current) return selected === 'camera' ? 'Switch camera' : selected === 'file' ? 'Play another video' : 'Share another tab';
  return selected === 'camera' ? 'Switch to a camera' : selected === 'file' ? 'Switch to a video file' : 'Switch to a tab';
}

export function sourceStart(selected: CaptureKind): string {
  return selected === 'camera' ? 'Start with a camera' : selected === 'file' ? 'Start with a video file' : 'Start with a tab';
}

export const sourceName = (kind: CaptureKind) => kind === 'camera' ? 'Camera' : kind === 'file' ? 'Video file' : kind === 'guest' ? 'Guest' : 'Tab or screen';

/** The camera after this one: back and front swap on a phone; otherwise the next camera the browser names. */
export function nextCamera(values: readonly string[], selection: string, settings?: MediaTrackSettings): string | undefined {
  if (values.includes('environment') && values.includes('user')) {
    const facing = settings?.facingMode || selection;
    if (facing === 'user') return 'environment';
    if (facing === 'environment') return 'user';
    if (!settings?.deviceId) return 'environment';
  }
  const current = settings?.deviceId ? 'id:' + settings.deviceId : selection;
  const named = values.filter(value => value.startsWith('id:'));
  if (named.length < 2) return undefined;
  return named[(named.indexOf(current) + 1) % named.length];
}

/** The few words on the page that differ between a shared tab, a shared camera and a video file. */
export function captureWords(kind: CaptureKind) {
  return kind === 'guest' ? {
    choosing: 'Putting a guest on air.',
    asking: 'Putting a guest on air.',
    picking: 'Putting a guest on air',
    sharing: 'A guest is on air',
    ended: 'The guest’s source ended. Choose what to share next.',
    endedBar: 'The guest’s source ended. Your room is still open.',
    reselect: 'Share again',
    stopped: 'The guest is off air.',
    soundless: 'The guest’s source has no sound.',
    unavailable: 'That guest’s picture has not arrived yet. Try again in a moment.',
  } : kind === 'file' ? {
    choosing: 'Choose a video file. It plays to the room until it ends or you stop.',
    asking: 'Choose a video file to play to the room.',
    picking: 'Choose a video file',
    sharing: 'Playing your video to the room',
    ended: 'The video finished. Choose Share a video file to play another.',
    endedBar: 'The video finished. Your room is still open.',
    reselect: 'Choose a video file',
    stopped: 'The video stopped playing to the room.',
    soundless: 'This video has no sound.',
    unavailable: 'This browser cannot play a video file to the room. Use an up-to-date Chrome or Edge.',
  } : kind === 'camera' ? {
    choosing: 'Allow the camera and microphone. Sharing stays active until you stop.',
    asking: 'Allow the camera and microphone to share.',
    picking: 'Allow the camera to share',
    sharing: 'Sharing your camera',
    ended: 'Camera sharing ended. Choose Share a camera to resume.',
    endedBar: 'Camera sharing ended. Your room is still open.',
    reselect: 'Share the camera again',
    stopped: 'Camera sharing stopped.',
    soundless: 'No microphone sound is being shared.',
    unavailable: 'This browser cannot share a camera. Use an up-to-date Chrome, Edge or Safari.',
  } : {
    choosing: 'Choose a tab or screen. Sharing stays active until you stop.',
    asking: 'Choose the programme tab and share its audio.',
    picking: 'Choose what to share',
    sharing: 'Sharing your screen',
    ended: 'Browser sharing ended. Choose the tab again to resume sharing.',
    endedBar: 'Browser sharing ended. Your room is still open.',
    reselect: 'Choose tab again',
    stopped: 'Screen sharing stopped.',
    soundless: 'No sound was shared. Choose a browser tab with Share tab audio to include sound.',
    unavailable: 'Use a laptop browser to share a match story.',
  };
}
