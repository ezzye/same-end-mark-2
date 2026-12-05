export type SceneObservation = {
  kind: 'cut' | 'dark-transition' | 'title';
  startMonoMs: number;
  endMonoMs: number;
  title?: string;
};

const SAMPLE_GAP_MS = 3_200;
const SHOT_HOLD_MS = 5_000;
const NEW_SHOT_HOLD_MS = 2_500;
const SCENE_INTERVAL_MS = 120_000;
const CUT_DISTANCE = 0.23;
const STABLE_DISTANCE = 0.14;
const COLUMNS = 40;
const ROWS = 24;
export const DRAMA_SAMPLE_SIZE = {width: COLUMNS, height: ROWS};

export function describeDramaFrame(pixels: Uint8ClampedArray) {
  if (pixels.length !== COLUMNS * ROWS * 4) throw Error('Unexpected sample size');
  const rgb = new Uint8Array(COLUMNS * ROWS * 3);
  let dark = 0, brightCentre = 0, brightEdge = 0;
  for (let i = 0; i < COLUMNS * ROWS; i++) {
    const r = pixels[i * 4], g = pixels[i * 4 + 1], b = pixels[i * 4 + 2];
    rgb[i * 3] = r;
    rgb[i * 3 + 1] = g;
    rgb[i * 3 + 2] = b;
    const luma = .2126 * r + .7152 * g + .0722 * b;
    if (luma <= 16) dark++;
    if (luma < 62) continue;
    const x = i % COLUMNS, y = Math.floor(i / COLUMNS);
    if (x >= 3 && x < COLUMNS - 3 && y >= 5 && y < 16) brightCentre++;
    else brightEdge++;
  }
  const total = COLUMNS * ROWS;
  return {rgb, dark: dark / total >= .975,
    titleLike: dark / total >= .84 && brightCentre >= 10 && brightEdge <= 6};
}

type Frame = ReturnType<typeof describeDramaFrame>;
type TimedFrame = {frame: Frame; at: number};
type Pending = {previous: TimedFrame; first: TimedFrame; kind: 'cut' | 'dark-transition'};
function distance(a: Frame, b: Frame) {
  let change = 0;
  for (let i = 0; i < a.rgb.length; i++) change += Math.abs(a.rgb[i] - b.rgb[i]);
  return change / (a.rgb.length * 255);
}

/** Picture cues describe visible edits. They do not infer plot or speaker identity. */
export function createDramaSceneDetector() {
  let prior: TimedFrame | undefined, heldSince = 0, lastScene = -Infinity;
  let pending: Pending | undefined, darkFrom: TimedFrame | undefined, darkAt = 0, darkSeen = false;
  let priorShot: Frame | undefined;
  let cuts: number[] = [];

  function resetContinuity() {
    prior = undefined;
    pending = undefined;
    darkFrom = undefined;
    priorShot = undefined;
  }
  function recordCut(at: number) {
    cuts = [...cuts.filter(time => at - time <= 65_000), at].slice(-32);
  }
  return {
    gap() { resetContinuity(); cuts = []; },
    observe(frame: Frame, at: number): SceneObservation | undefined {
      if (!Number.isFinite(at) || at < 0 || prior && at <= prior.at) return;
      if (prior && at - prior.at > SAMPLE_GAP_MS) {
        resetContinuity();
        cuts = [];
      }
      const previous = prior;
      prior = {frame, at};
      if (!previous) { heldSince = at; return; }

      if (frame.dark || frame.titleLike) {
        if (!previous.frame.dark && !previous.frame.titleLike) {
          darkFrom = previous.at - heldSince >= SHOT_HOLD_MS ? previous : undefined;
          darkAt = at;
          darkSeen = false;
          pending = undefined;
        }
        darkSeen ||= frame.dark;
        return;
      }
      if (previous.frame.dark || previous.frame.titleLike) {
        if (darkFrom && darkSeen && at - darkAt >= 650 && at - darkAt <= 8_000 && distance(darkFrom.frame, frame) >= CUT_DISTANCE) {
          recordCut(darkAt);
          pending = {previous: darkFrom, first: prior, kind: 'dark-transition'};
        }
        heldSince = at;
        darkFrom = undefined;
        return;
      }

      if (distance(previous.frame, frame) >= CUT_DISTANCE) {
        recordCut(at);
        // Fast cutting, reactions between familiar angles and brief flashes can all change pixels.
        pending = previous.at - heldSince >= SHOT_HOLD_MS && (!priorShot || distance(priorShot, frame) >= CUT_DISTANCE)
          ? {previous, first: prior, kind: 'cut'} : undefined;
        priorShot = previous.frame;
        heldSince = at;
        return;
      }
      if (distance(previous.frame, frame) > STABLE_DISTANCE) heldSince = at;
      if (!pending) return;
      if (distance(pending.first.frame, frame) > STABLE_DISTANCE) { pending = undefined; return; }
      if (at - pending.first.at < NEW_SHOT_HOLD_MS) return;
      const scene = pending;
      pending = undefined;
      if (at - lastScene < SCENE_INTERVAL_MS) return;
      lastScene = at;
      return {kind: scene.kind, startMonoMs: scene.previous.at, endMonoMs: at};
    },
    /** Include reaction and take the next cut when it falls inside the normal edit range. */
    padding(startMonoMs: number, endMonoMs: number) {
      const before = cuts.filter(at => at >= startMonoMs - 15_000 && at <= startMonoMs - 4_000).at(-1);
      const after = cuts.find(at => at >= endMonoMs + 3_000 && at <= endMonoMs + 11_000);
      return {beforeMs: before === undefined ? 11_000 : startMonoMs - before + 500,
        afterMs: after === undefined ? 8_000 : after - endMonoMs + 500};
    }
  };
}

const CREDITS = /\b(?:credits?|starring|written|directed|produced|production|present(?:s|ed)|pictures|studios?|copyright)\b/iu;
const TIME_CARD = /^(?:(?:\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|several|many)\s+(?:minutes?|hours?|days?|weeks?|months?|years?)\s+(?:later|earlier|ago)|(?:the\s+)?next\s+(?:morning|night|day)|the end)$/iu;
const PLACE_DATE = /^[\p{L}][\p{L}\p{M} .'-]{1,32},\s*(?:1[0-9]{3}|20[0-9]{2})$/u;
const normalizeTitle = (text: string) => text.normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLocaleLowerCase('en');

/** Restrict this to single centred cards. The bottom subtitle band is never read. */
export function dramaTitleCard(text: string, confidence: number, programmeTitle?: string, programmeTracks = false): string | undefined {
  const line = text.trim().replace(/[^\S\r\n]+/g, ' ');
  // An explicit now-playing label identifies a track on a music programme.
  // Ordinary subtitles and arbitrary words on screen do not identify songs.
  const track = programmeTracks && /^now playing(?: *[:–—-] *| +)(.+)$/iu.exec(line);
  const card = track ? track[1].trim() : line;
  if (!Number.isFinite(confidence) || confidence < 80 || card.length < 4 || card.length > 58 ||
      !/^[\p{L}\p{N}][\p{L}\p{M}\p{N} ,.'’!?-]*$/u.test(card) || CREDITS.test(card)) return;
  const titleMatch = programmeTitle && normalizeTitle(card) === normalizeTitle(programmeTitle.replace(/\s+\((?:\d{4}\s+)?film\)$/i, ''));
  if (track || titleMatch || TIME_CARD.test(card) || PLACE_DATE.test(card)) return card;
}

export function createDramaTitleConfirmation() {
  let prior: {title: string; at: number} | undefined;
  const published = new Set<string>();
  return {
    gap() { prior = undefined; },
    observe(title: string | undefined, at: number): SceneObservation | undefined {
      const previous = prior;
      prior = title ? {title, at} : undefined;
      if (!title || !previous || previous.title !== title || at - previous.at < 850 || at - previous.at > 4_000 || published.has(title)) return;
      if (published.size >= 16) published.delete(published.values().next().value!);
      published.add(title);
      return {kind:'title', startMonoMs:previous.at, endMonoMs:at, title};
    }
  };
}
