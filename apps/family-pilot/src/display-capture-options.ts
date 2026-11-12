/** Ask the browser to quiet local tab playback without changing captured audio. */
export function displayCaptureOptions(frameRate: 15 | 30): DisplayMediaStreamOptions {
  const audio: MediaTrackConstraints & {suppressLocalAudioPlayback: boolean} = {
    echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: true,
  };
  return {video: {frameRate}, audio};
}
