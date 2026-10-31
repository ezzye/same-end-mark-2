/**
 * Keyframes follow a target-time grid, while the muxer measures from the last
 * actual boundary. A late frame followed by an on-time frame is slightly less
 * than one target interval apart. Leave two output frames of phase/rounding
 * tolerance so that boundary is not skipped. The keyframe target is unchanged.
 *
 * Keep the minimum at least 75% of the target, including for low frame rates,
 * so extra encoder keyframes cannot produce a flood of tiny fragments. This is
 * a minimum cut threshold, not a maximum latency or encoder-stall guarantee.
 */
export function fragmentMinimumSeconds(
  targetSeconds: number,
  frameRate: number,
): number {
  if (
    !Number.isFinite(targetSeconds) ||
    targetSeconds <= 0 ||
    !Number.isFinite(frameRate) ||
    frameRate <= 0
  ) {
    throw new Error("Invalid fragment timing settings.");
  }
  return targetSeconds - Math.min(targetSeconds / 4, 2 / frameRate);
}
