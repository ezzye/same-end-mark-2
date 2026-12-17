import type {MediaInput,ObjectDescriptor} from './contracts';
import {MOMENT_DRAFT_MS} from './clip-policy';

export const CONTEXT_WINDOW_MAX_MS = 40_000;
// Reserve one second for packet and edit timing expansion during remux.
// This is a selection margin, not a guarantee; actual duration is checked independently.
export const CONTEXT_WINDOW_REMUX_HEADROOM_MS = 1_000;
export const CONTEXT_WINDOW_INPUT_MAX_BYTES = 3 * 1024 * 1024;
// Desired context on each side. Fragment, byte, retention and remux bounds still
// decide the actual duration; unavailable lead-in or follow-through stays partial.
export const CONTEXT_PADDING_MS = 15_000;
export const CAPTURE_CLOCK_MAX_SPAN_MS = 4_000;
const MAX_FRAGMENTS = 64;

/** The encoder's media-zero arrival lies in this measured monotonic interval.
 * It is not a match clock or an exact physical capture timestamp. */
export type CaptureMediaClock = {
  sourceMonoMs: number;
  originEarliestMonoMs: number;
  originLatestMonoMs: number;
};
export type CueInterval = {startMs: number; endMs: number};
type Part = MediaInput | ObjectDescriptor;
export type ClipWindowPlan<T extends Part=MediaInput> =
  | {state: 'wait'; untilMediaMs: number}
  | {state: 'unavailable'; reason: 'clock' | 'input' | 'missing' | 'budget'}
  | {
    state: 'ready';
    objects: readonly T[];
    coverage: 'complete' | 'partial';
    requestedStartMs: number;
    requestedEndMs: number;
    cueMediaStartMs: number;
    cueMediaEndMs: number;
  };

function fragmentEnd(object: Part) {
  return object.mediaStartMs + object.durationMs;
}

/** Selection only: the exporter must independently inspect actual MP4 packets. */
function validInputs<T extends Part>(objects: readonly T[], length: (item:T)=>number = o=>'bytes' in o && o.bytes instanceof Uint8Array ? o.bytes.byteLength : 0): boolean {
  if (!Array.isArray(objects)) return false;
  const init = objects[0];
  if (!init || !init.mime || !init.codecConfigId || init.kind !== 'init' || init.sequence !== 0 ||
      init.mediaStartMs !== 0 || init.durationMs !== 0 ||
      objects.length < 2 || objects.length > MAX_FRAGMENTS + 1) return false;
  return objects.every((object, index) =>
    object.track === 'muxed' && object.kind === (index ? 'media' : 'init') &&
    object.mime === init.mime && object.codecConfigId === init.codecConfigId &&
    Number.isSafeInteger(length(object)) && length(object) > 0 &&
    Number.isSafeInteger(object.sequence) && object.sequence >= (index ? 1 : 0) &&
    Number.isSafeInteger(object.mediaStartMs) && object.mediaStartMs >= 0 &&
    Number.isSafeInteger(object.durationMs) && object.durationMs >= (index ? 1 : 0) &&
    Number.isSafeInteger(fragmentEnd(object)) &&
    (!index || object.durationMs <= 6_000));
}

function follows(previous: Part, next: Part) {
  return next.sequence === previous.sequence + 1 &&
    Math.abs(next.mediaStartMs - fragmentEnd(previous)) <= 5;
}

function ready<T extends Part>(
  init: T, parts: readonly T[], start: number, end: number,
  cueStart: number, cueEnd: number,
): Extract<ClipWindowPlan<T>, {state: 'ready'}> {
  return {
    state: 'ready', objects: [init, ...parts],
    coverage: parts[0].mediaStartMs <= start + 5 && fragmentEnd(parts.at(-1)!) >= end - 5
      ? 'complete' : 'partial',
    requestedStartMs: start, requestedEndMs: end,
    cueMediaStartMs: cueStart, cueMediaEndMs: cueEnd,
  };
}

/** Keep both sides of an uncertain audio hint where the retained ring permits it.
 * Missing past data is never fabricated, and nonconsecutive fragments never join. */
export function planContextWindow(
  objects: readonly MediaInput[], cue: CueInterval, clock: CaptureMediaClock,
  allowPartialPost = false,
  padding: {beforeMs: number; afterMs: number} = {beforeMs: CONTEXT_PADDING_MS, afterMs: CONTEXT_PADDING_MS},
): ClipWindowPlan {
  return selectContext(objects,cue,clock,allowPartialPost,padding,o=>o.bytes instanceof Uint8Array?o.bytes.byteLength:0);
}

/** Select in the host's existing stream index. Only the chosen parts will be read locally. */
export function planPublishedWindow(objects: readonly ObjectDescriptor[],cue:CueInterval,clock:CaptureMediaClock,
  padding:{beforeMs:number;afterMs:number},required:CueInterval):ClipWindowPlan<ObjectDescriptor> {
  return selectContext(objects,cue,clock,true,padding,o=>o.lengthBytes,required);
}

function selectContext<T extends Part>(objects:readonly T[],cue:CueInterval,clock:CaptureMediaClock,
  allowPartialPost:boolean,padding:{beforeMs:number;afterMs:number},length:(o:T)=>number,required?:CueInterval):ClipWindowPlan<T>{
  const {sourceMonoMs, originEarliestMonoMs: earliest, originLatestMonoMs: latest} = clock;
  if (![sourceMonoMs, earliest, latest, cue.startMs, cue.endMs].every(Number.isFinite) ||
      latest < earliest || latest - earliest > CAPTURE_CLOCK_MAX_SPAN_MS ||
      cue.startMs < 0 || cue.endMs <= cue.startMs || cue.endMs - cue.startMs > 30_000) {
    return {state: 'unavailable', reason: 'clock'};
  }
  if (!validInputs(objects,length)) return {state: 'unavailable', reason: 'input'};
  const intendedCueStart = sourceMonoMs + cue.startMs - latest;
  const intendedCueEnd = sourceMonoMs + cue.endMs - earliest;
  if (intendedCueEnd <= 0) return {state: 'unavailable', reason: 'missing'};
  const cueStart = Math.max(0, intendedCueStart);
  const cueEnd = Math.max(cueStart, intendedCueEnd);
  // Keep a negative requested boundary: starting the recording late does not
  // manufacture the missing lead-in, even when the surviving cue is covered.
  const start = intendedCueStart - padding.beforeMs;
  const end = cueEnd + padding.afterMs;
  const media = objects.slice(1);
  const availableEnd = fragmentEnd(media.at(-1)!);
  if (availableEnd < end - 5 && !allowPartialPost) return {state: 'wait', untilMediaMs: end};

  let best: {parts: T[]; score: number; complete: boolean} | undefined;
  let coreSeen = false;
  for (let first = 0; first < media.length; first++) {
    let bytes = length(objects[0]);
    for (let last = first; last < media.length; last++) {
      if (last > first && !follows(media[last - 1], media[last])) break;
      bytes += length(media[last]);
      const left = media[first].mediaStartMs, right = fragmentEnd(media[last]);
      if (right - left > CONTEXT_WINDOW_MAX_MS - CONTEXT_WINDOW_REMUX_HEADROOM_MS || last - first + 1 > 23) break;
      if (left > cueStart + 5 || right < cueEnd - 5) continue;
      if (required && (left > required.startMs + 5 || right < required.endMs - 5)) continue;
      coreSeen = true;
      if (bytes > CONTEXT_WINDOW_INPUT_MAX_BYTES) continue;
      const complete = left <= start + 5 && right >= end - 5;
      const overlap = Math.max(0, Math.min(right, end) - Math.max(left, start));
      const balancedContext = Math.min(Math.max(0, cueStart - left), Math.max(0, right - cueEnd));
      const excess = Math.max(0, start - left) + Math.max(0, right - end);
      const score = overlap * 2 + balancedContext - excess;
      if (!best || complete && !best.complete || complete === best.complete && score > best.score) {
        best = {parts: media.slice(first, last + 1), score, complete};
      }
    }
  }
  if (!best) return {state: 'unavailable', reason: coreSeen ? 'budget' : 'missing'};
  return ready(objects[0], best.parts, start, end, cueStart, cueEnd);
}

/** A roughly 30-second contiguous candidate; packet/keyframe validation remains mandatory. */
export function planBaselineWindow(objects: readonly MediaInput[], first = false): ClipWindowPlan {
  if (!validInputs(objects)) return {state: 'unavailable', reason: 'input'};
  const media = objects.slice(1);
  const candidates: MediaInput[][] = [];
  let overBudget = false;
  for (let i = 0; i < media.length; i++) {
    let bytes = objects[0].bytes.byteLength;
    for (let j = i; j < media.length; j++) {
      if (j > i && !follows(media[j - 1], media[j])) break;
      bytes += media[j].bytes.byteLength;
      const duration = fragmentEnd(media[j]) - media[i].mediaStartMs;
      if (duration > MOMENT_DRAFT_MS + 6_000) break;
      if (duration >= MOMENT_DRAFT_MS - 100) {
        if (bytes > CONTEXT_WINDOW_INPUT_MAX_BYTES) overBudget = true;
        else candidates.push(media.slice(i, j + 1));
        break;
      }
    }
  }
  const parts = first ? candidates[0] : candidates.at(-1);
  if (!parts) {
    if (overBudget) return {state: 'unavailable', reason: 'budget'};
    if (fragmentEnd(media.at(-1)!) - media[0].mediaStartMs >= MOMENT_DRAFT_MS)
      return {state: 'unavailable', reason: 'missing'};
    return {state: 'wait', untilMediaMs: media[0].mediaStartMs + MOMENT_DRAFT_MS};
  }
  const start = parts[0].mediaStartMs, end = fragmentEnd(parts.at(-1)!);
  return ready(objects[0], parts, start, end, start, end);
}
