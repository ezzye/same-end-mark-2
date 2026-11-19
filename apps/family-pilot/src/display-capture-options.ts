/** Ask the browser to quiet local tab playback without changing captured audio. */
export function displayCaptureOptions(frameRate: 15 | 30): DisplayMediaStreamOptions {
  const audio: MediaTrackConstraints & {suppressLocalAudioPlayback: boolean} = {
    echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: true,
  };
  // A browser may ignore this hint; the user must still choose the programme tab.
  return {video: {frameRate}, audio, selfBrowserSurface: 'exclude', surfaceSwitching: 'exclude'} as DisplayMediaStreamOptions;
}
