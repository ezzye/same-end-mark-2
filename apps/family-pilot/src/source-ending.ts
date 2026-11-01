import {CaptureEndedError} from './capture-lifetime';
import type {MuxedTimingStatus} from './contracts';

/** A capture cancellation never overrides an independently observed production error. */
export function classifyPictureEnding(
  timing: MuxedTimingStatus|undefined,
  stopError: unknown,
  captureReason: unknown,
): 'finished'|'cancelled'|'failed' {
  if (timing?.state === 'failed') return 'failed';
  const nativeCaptureEnded = captureReason instanceof CaptureEndedError;
  const captureCancellation = stopError instanceof CaptureEndedError ||
    (nativeCaptureEnded && stopError === captureReason);
  if (stopError !== undefined && !captureCancellation) return 'failed';
  if (timing?.state === 'finished' && stopError === undefined) return 'finished';
  if (nativeCaptureEnded && (timing?.state === 'cancelled' || captureCancellation)) return 'cancelled';
  return 'failed';
}
