// Preserve the existing capture proof's per-second frame, clock, RMS and tone limits.
export function captureWindowChecks(input) {
  const {audio, v2, elapsed, frames, videoDelta, audioDelta, skew, rms, tone} = input;
  const checks = {
    wall: elapsed >= .95 && elapsed <= 1.2,
    frames: frames >= 29,
    videoClock: videoDelta >= .95,
    source: input.source === true,
    events: input.events === true,
    errors: input.errors === true,
    dimensions: input.dimensions === true,
  };
  if (audio) {
    checks.audioClock = audioDelta >= .95;
    checks.tone = tone > -60;
    checks.rms = rms > .005;
  }
  if (v2) checks.skew = Math.abs(skew) <= .1;
  return checks;
}

export function encoderChecks(host, audio) {
  const matches = config => config.width === 640 && config.height === 360 &&
    config.framerate === 30 && config.bitrate === 700000;
  const matching = host.videos.filter(item => item.configs.some(matches));
  return {
    preparation: matching.some(item => item.encodes === 1),
    programme: matching.some(item => item.encodes > 20),
    audio: audio
      ? host.audios.some(item => item.encodes > 10 && item.configs.some(config =>
          config.codec === 'mp4a.40.2' && config.bitrate === 96000))
      : host.audios.length === 0 && host.audioContexts === 0 && host.audioConstructs === 0,
  };
}
