import type {ClipLocalContext} from './clip-context-moments';

/** A clip-relative interval in integer milliseconds. It identifies a cue, not visual truth. */
export type ClipFocus = {startMs:number; endMs:number};

export function validClipFocus(focus: ClipFocus, durationMs: number) {
  return Number.isSafeInteger(focus.startMs) && Number.isSafeInteger(focus.endMs)
    && focus.startMs >= 0 && focus.startMs < focus.endMs && focus.endMs <= durationMs;
}

/** Map this recorder's cue onto the portion included in its signed clip. */
export function captureClipFocus(context: ClipLocalContext | undefined, durationMs: number): ClipFocus | undefined {
  if (!context?.hint && !context?.event) return;
  const startMs = Math.floor(Math.max(0, context.cueMediaStartMs - context.sourceStartMs));
  const endMs = Math.ceil(Math.min(durationMs, context.cueMediaEndMs - context.sourceStartMs));
  const focus = {startMs, endMs};
  return validClipFocus(focus, durationMs) ? focus : undefined;
}
