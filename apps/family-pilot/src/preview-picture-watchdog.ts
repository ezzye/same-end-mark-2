/** Local policy for established sound-priority playback; no media or transport actions. */
export interface PictureObservation {
  time: number;
  eligible: boolean;
  audioTime: number;
  presentedFrames: number;
}
const STALL_MS = 15000;
const MAX_SAMPLE_GAP_MS = 3000;
const MIN_AUDIO_PROGRESS = 5;
const valid = (value: number) => Number.isFinite(value) && value >= 0;

export function createPreviewPictureWatchdog() {
  let previous: PictureObservation | undefined;
  let audioEstablished = false, pictureEstablished = false;
  let lastFrameAt = 0, audioAtLastFrame = 0, lastAudioAt = 0;
  const reset = () => { previous = undefined; audioEstablished = false; pictureEstablished = false; lastFrameAt = 0; audioAtLastFrame = 0; lastAudioAt = 0; };
  const usable = (sample: PictureObservation) => sample.eligible && valid(sample.time) && valid(sample.audioTime) && valid(sample.presentedFrames);
  return {
    reset,
    sample(sample: PictureObservation): boolean {
      if (!usable(sample)) { reset(); return false; }
      if (!previous || sample.time <= previous.time || sample.time - previous.time > MAX_SAMPLE_GAP_MS ||
          sample.audioTime < previous.audioTime || sample.presentedFrames < previous.presentedFrames) {
        reset(); previous = sample; lastFrameAt = sample.time; audioAtLastFrame = sample.audioTime; return false;
      }
      if (audioEstablished && sample.time - lastAudioAt > MAX_SAMPLE_GAP_MS) {
        // A quiet audio clock breaks the continuous sound-only observation.
        lastFrameAt = sample.time; audioAtLastFrame = sample.audioTime;
      }
      if (sample.audioTime > previous.audioTime + 0.001) { audioEstablished = true; lastAudioAt = sample.time; }
      if (sample.presentedFrames > previous.presentedFrames) {
        pictureEstablished = true; lastFrameAt = sample.time; audioAtLastFrame = sample.audioTime;
      }
      previous = sample;
      return audioEstablished && pictureEstablished && sample.time - lastFrameAt >= STALL_MS &&
        sample.audioTime - audioAtLastFrame >= MIN_AUDIO_PROGRESS && sample.time - lastAudioAt <= MAX_SAMPLE_GAP_MS;
    },
    /** Recheck before teardown without making a new high-frequency sample. */
    stillStalled(sample: PictureObservation): boolean {
      return !!previous && usable(sample) && sample.time >= previous.time && sample.time - previous.time <= MAX_SAMPLE_GAP_MS &&
        sample.presentedFrames === previous.presentedFrames && sample.audioTime >= previous.audioTime &&
        audioEstablished && pictureEstablished && sample.time - lastFrameAt >= STALL_MS &&
        sample.audioTime - audioAtLastFrame >= MIN_AUDIO_PROGRESS && sample.time - lastAudioAt <= MAX_SAMPLE_GAP_MS;
    },
  };
}
