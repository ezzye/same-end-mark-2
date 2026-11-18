import {isRoomAiResetAt} from './ai-request';
import {inspectScoreStrips, type ScoreStripBox} from './score-strip';

export type GraphicEdge = 'top' | 'bottom';
export type GraphicRegion = 'top-left' | 'top-centre' | 'top-right' | 'centre' | 'bottom-left' | 'bottom-centre' | 'bottom-right';
export type GraphicScope = { roomId: string; hostToken: string; track: MediaStreamTrack; startedAt: number };
export type GraphicReply = { status: 'read'; text: string } | { status: 'empty' | 'unavailable' | 'limited' } | { status: 'day-limited'; retryAtMs: number };
type GraphicSample = { canvas: HTMLCanvasElement; fingerprint: Uint8Array };
type DetectedSample = GraphicSample & { edge: GraphicEdge; box: ScoreStripBox };
type Phase = 'off' | 'watching' | 'preparing' | 'preview' | 'sending' | 'read' | 'empty' | 'unchanged' | 'unavailable' | 'limited' | 'day-limited' | 'no-picture';
type Sample = { fingerprint: Uint8Array; capturedAt: number };
type Preview = Sample & { image: string };
type Detection = DetectedSample & { capturedAt: number };
type CaptureSize = Pick<ImageBitmap, 'width' | 'height'>;
const WIDTH = 160;
const HEIGHT = 32;
const MAX_EDGE = 768;
const MAX_BYTES = 96 * 1024;
export const GRAPHIC_SCAN_MS = 8_000;
const AUTO_SPACING_MS = 30_000;
const PREVIEW_MS = 20_000;
export const GRAPHIC_CONTEXT_MS = 45_000;
const TEXT_LIMIT = 200;

export function supportsGraphicTrack(track: MediaStreamTrack | undefined): track is MediaStreamTrack {
  if (!track || track.kind !== 'video' || track.readyState !== 'live' || track.muted || !track.enabled) return false;
  try {
    return (track.getSettings() as MediaTrackSettings & {displaySurface?: string}).displaySurface === 'browser';
  } catch {
    return false;
  }
}

export function grabProgrammeFrame(track: MediaStreamTrack, signal: AbortSignal): Promise<ImageBitmap> {
  const Capture = window.ImageCapture;
  if (typeof Capture !== 'function' || signal.aborted) return Promise.reject(Error('Graphic capture unavailable'));
  return new Promise((resolve, reject) => {
    let pending = true;
    const finish = () => {
      pending = false;
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    };
    const abort = () => {
      finish();
      reject(Error('Graphic capture stopped'));
    };
    const timer = setTimeout(abort, 4_000);
    signal.addEventListener('abort', abort, {once: true});
    void Promise.resolve().then(() => {
      if (!pending) throw Error('Graphic capture stopped');
      return (new Capture(track) as ImageCapture & {grabFrame(): Promise<ImageBitmap>}).grabFrame();
    }).then(frame => {
      if (!pending) {
        frame.close();
        return;
      }
      finish();
      resolve(frame);
    }, error => {
      if (!pending) return;
      finish();
      reject(error);
    });
  });
}

function canvas2d(width: number, height: number, read = false) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', read ? {willReadFrequently: true} : undefined);
  if (!ctx) throw Error('Graphic canvas unavailable');
  return {canvas, ctx};
}

function boundedFrame(frame: CaptureSize) {
  return Number.isSafeInteger(frame.width) && Number.isSafeInteger(frame.height) &&
    frame.width >= 200 && frame.height >= 120 && frame.width <= 8192 && frame.height <= 8192;
}

function makeSample(frame: ImageBitmap, box: ScoreStripBox): GraphicSample {
  const scale = Math.min(MAX_EDGE / box.width, MAX_EDGE / box.height, 2);
  const {canvas, ctx} = canvas2d(
    Math.max(1, Math.round(box.width * scale)), Math.max(1, Math.round(box.height * scale)));
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(frame, box.x, box.y, box.width, box.height, 0, 0, canvas.width, canvas.height);
  const sample = canvas2d(WIDTH, HEIGHT, true);
  // Compare the plate itself, ignoring a two-pixel rim from detector rounding.
  const rim = Math.min(2, Math.floor(canvas.height / 16));
  sample.ctx.drawImage(canvas, rim, rim, canvas.width - 2 * rim, canvas.height - 2 * rim, 0, 0, WIDTH, HEIGHT);
  const {data} = sample.ctx.getImageData(0, 0, WIDTH, HEIGHT);
  const luma = new Uint8Array(WIDTH * HEIGHT);
  for (let i = 0; i < luma.length; i++) luma[i] = data[4 * i] * .299 + data[4 * i + 1] * .587 + data[4 * i + 2] * .114;
  return {canvas, fingerprint: luma};
}

function looksLikeText(luma: Uint8Array) {
  // A rectangular patch also occurs in play and scenery. Demand a sustained
  // flat face and several separated runs of contrasting ink.
  let dark = 0, light = 0;
  for (const pixel of luma) {
    if (pixel <= 96) dark++;
    if (pixel >= 160) light++;
  }
  const darkBackground = dark > light;
  const background = Math.max(dark, light), ink = Math.min(dark, light);
  if (background < luma.length * .55 || ink < luma.length * .025 || ink > luma.length * .40) return false;
  let runs = 0, inRun = false;
  for (let x = 3; x < WIDTH - 3; x++) {
    let count = 0;
    for (let y = 5; y < HEIGHT - 5; y++) {
      const pixel = luma[y * WIDTH + x];
      if (darkBackground ? pixel >= 160 : pixel <= 96) count++;
    }
    if (count >= 2 && !inRun) runs++;
    inRun = count >= 2;
  }
  return runs >= 4;
}

export function findProgrammeGraphics(frame: ImageBitmap): DetectedSample[] {
  if (!boundedFrame(frame)) return [];
  const band = Math.round(frame.height * .28);
  const scale = Math.min(1, 540 / frame.width, 260 / band);
  const {canvas, ctx} = canvas2d(Math.floor(frame.width * scale), Math.floor(band * scale), true);
  const result: DetectedSample[] = [];
  for (const edge of ['top', 'bottom'] as const) {
    const y = edge === 'top' ? 0 : frame.height - band;
    ctx.drawImage(frame, 0, y, frame.width, band, 0, 0, canvas.width, canvas.height);
    const found = inspectScoreStrips(ctx.getImageData(0, 0, canvas.width, canvas.height));
    const plate = found.ribbon ?? found.darkPanel;
    if (!plate || found.ambiguous || found.splitGraphic) continue;
    const sx = frame.width / canvas.width, sy = band / canvas.height;
    const box = {x: plate.x * sx, y: y + plate.y * sy, width: plate.width * sx, height: plate.height * sy};
    if (box.height < 12 || box.height > .16 * frame.height || box.width > .55 * frame.width) continue;
    const sample = makeSample(frame, box);
    if (looksLikeText(sample.fingerprint)) result.push({...sample, box, edge});
  }
  return result;
}

export function manualProgrammeGraphic(frame: ImageBitmap, region: GraphicRegion): GraphicSample | undefined {
  if (!boundedFrame(frame) || !/^(?:(?:top|bottom)-(?:left|centre|right)|centre)$/.test(region)) return;
  const width = Math.round(frame.width * .48), height = Math.round(frame.height * .25);
  const x = region.endsWith('-left') ? 0 : region.endsWith('-right') ? frame.width - width : Math.round((frame.width - width) / 2);
  const y = region.startsWith('top-') ? 0 : region.startsWith('bottom-') ? frame.height - height : Math.round((frame.height - height) / 2);
  return makeSample(frame, {x, y, width, height});
}

function samePlacement(a: ScoreStripBox, b: ScoreStripBox) {
  const slack = Math.max(3, Math.min(a.height, b.height) * .1);
  return Math.abs(a.x - b.x) <= slack && Math.abs(a.y - b.y) <= slack &&
    Math.abs(a.width - b.width) <= slack && Math.abs(a.height - b.height) <= slack;
}

// Auto reads should not spend on the same overlay, minor antialiasing changes,
// or a small cluster of moving digits within an unchanged graphic.
export function sameGraphic(a: Uint8Array, b: Uint8Array, suppressSmallChanges = true) {
  if (a.length !== WIDTH * HEIGHT || b.length !== a.length) return false;
  let changed = 0, left = WIDTH, right = -1;
  for (let i = 0; i < a.length; i++) {
    if (Math.abs(a[i] - b[i]) <= 40) continue;
    changed++;
    const x = i % WIDTH;
    left = Math.min(left, x);
    right = Math.max(right, x);
  }
  if (!suppressSmallChanges) return changed <= a.length * .004;
  return changed <= a.length * .03 || (changed <= a.length * .16 && right - left < WIDTH * .23);
}

export async function encodeProgrammeGraphic(sample: GraphicSample): Promise<string | undefined> {
  let {canvas} = sample;
  for (const quality of [.9, .78, .65, .58]) {
    const encoded = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (encoded?.type === 'image/jpeg' && encoded.size > 0 && encoded.size <= MAX_BYTES) {
      const bytes = new Uint8Array(await encoded.arrayBuffer());
      let binary = '';
      for (const byte of bytes) binary += String.fromCharCode(byte);
      return btoa(binary);
    }
    if (quality === .65) {
      const shrunk = canvas2d(Math.max(1, Math.floor(canvas.width * .8)), Math.max(1, Math.floor(canvas.height * .8)));
      shrunk.ctx.imageSmoothingQuality = 'high';
      shrunk.ctx.drawImage(canvas, 0, 0, shrunk.canvas.width, shrunk.canvas.height);
      canvas = shrunk.canvas;
    }
  }
}

export function parseGraphicReply(value: unknown): GraphicReply {
  if (!value || typeof value !== 'object') return {status: 'unavailable'};
  const {status, text, retryAtMs} = value as {status?: unknown; text?: unknown; retryAtMs?: unknown};
  if (status === 'day-limited' && isRoomAiResetAt(retryAtMs)) return {status,retryAtMs};
  if (status === 'limited' || status === 'empty') return {status};
  if (status !== 'read' || typeof text !== 'string' || text.length > 1000) return {status: 'unavailable'};
  const line = text.normalize('NFC').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/gu, ' ').trim();
  if (!/[\p{L}\p{N}]/u.test(line)) return {status: 'empty'};
  const bounded = line.length > TEXT_LIMIT ? line.slice(0, TEXT_LIMIT + 1).replace(/\s+\S*$/u, '').trimEnd() : line;
  if (!/[\p{L}\p{N}]/u.test(bounded) || bounded.length > TEXT_LIMIT) return {status: 'empty'};
  return {status: 'read', text: bounded};
}

export function createHostScreenVision(deps: {
  scopeCurrent: (scope: GraphicScope) => boolean;
  autoAllowed: () => boolean;
  knownLocal?: (edge: GraphicEdge) => boolean;
  capture: (track: MediaStreamTrack, signal: AbortSignal) => Promise<ImageBitmap>;
  request: (scope: GraphicScope, image: string, signal: AbortSignal) => Promise<GraphicReply>;
  changed: () => void;
  now?: () => number;
  wallNow?: () => number;
  setTimer?: (run: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
}) {
  const now = deps.now ?? (() => performance.now());
  const wallNow = deps.wallNow ?? Date.now;
  const setTimer = deps.setTimer ?? setTimeout, clearTimer = deps.clearTimer ?? clearTimeout;
  let scope: GraphicScope | undefined, automatic = false, phase: Phase = 'off';
  let operation: AbortController | undefined, timer: ReturnType<typeof setTimeout> | undefined;
  let preview: Preview | undefined, previewTimer: ReturnType<typeof setTimeout> | undefined;
  let result: {text: string; capturedAt: number} | undefined, resultTimer: ReturnType<typeof setTimeout> | undefined;
  let dayLimit: {roomId: string; retryAtMs: number} | undefined;
  const waitForDay = (roomId: string) => dayLimit?.roomId===roomId ? Math.max(0,dayLimit.retryAtMs-wallNow()) : 0;
  let limitedRoom: string | undefined, autoPaused = false, lastSent = -Infinity;
  const previous = new Map<GraphicEdge, Omit<Detection, 'canvas' | 'edge'>>();
  const actedOn: Uint8Array[] = [];

  function show(next: Phase) {
    phase = next;
    deps.changed();
  }

  const fresh = (at: number, max: number) => now() >= at && now() - at < max;
  const current = (expected = scope, controller?: AbortController) => !!expected && expected === scope &&
    !controller?.signal.aborted && deps.scopeCurrent(expected) && supportsGraphicTrack(expected.track);

  function clearPreview() {
    preview = undefined;
    if (previewTimer !== undefined) clearTimer(previewTimer);
    previewTimer = undefined;
  }

  function clearResult() {
    result = undefined;
    if (resultTimer !== undefined) clearTimer(resultTimer);
    resultTimer = undefined;
  }

  function schedule() {
    if (timer !== undefined || !scope || limitedRoom === scope.roomId) return;
    const wait=waitForDay(scope.roomId);
    if(wait>0){
      timer=setTimer(()=>{
        timer=undefined;
        if(scope&&waitForDay(scope.roomId)===0&&phase==='day-limited')show('watching');
        schedule();
      },wait);
      return;
    }
    if(!automatic||autoPaused)return;
    timer = setTimer(() => {
      timer = undefined;
      void scan().finally(schedule);
    }, GRAPHIC_SCAN_MS);
  }

  async function grab(expected: GraphicScope, controller: AbortController) {
    if (!current(expected, controller)) return;
    const frame = await deps.capture(expected.track, controller.signal);
    if (!current(expected, controller)) {
      frame.close();
      return;
    }
    return frame;
  }

  async function send(expected: GraphicScope, sample: Preview, controller: AbortController, auto: boolean) {
    if (!current(expected, controller) || !fresh(sample.capturedAt, PREVIEW_MS) ||
        (auto && !deps.autoAllowed()) || limitedRoom === expected.roomId || waitForDay(expected.roomId)>0) return;
    lastSent = now();
    actedOn.push(sample.fingerprint);
    if (actedOn.length > 20) actedOn.shift();
    clearResult();
    show('sending');
    let reply: GraphicReply;
    try {
      if (!current(expected, controller)) return;
      reply = await deps.request(expected, sample.image, controller.signal);
    } catch {
      reply = {status: 'unavailable'};
    }
    if (!current(expected, controller)) return;
    if (reply.status === 'limited') limitedRoom = expected.roomId;
    if (reply.status === 'day-limited') {
      dayLimit={roomId:expected.roomId,retryAtMs:reply.retryAtMs};
      actedOn.pop(); // No provider call was made for this crop.
      if(waitForDay(expected.roomId)===0){show('watching');return}
    }
    if (reply.status === 'unavailable') autoPaused = true;
    if (reply.status === 'read' && fresh(sample.capturedAt, GRAPHIC_CONTEXT_MS)) {
      result = {text: reply.text, capturedAt: sample.capturedAt};
      resultTimer = setTimer(() => {
        clearResult();
        if (phase === 'read') show('watching');
      }, GRAPHIC_CONTEXT_MS - (now() - sample.capturedAt));
      show('read');
    } else show(reply.status === 'read' ? 'watching' : reply.status);
  }

  async function scan() {
    const expected = scope;
    if (!expected || !current(expected) || operation || preview || !automatic || autoPaused ||
        limitedRoom === expected.roomId || waitForDay(expected.roomId)>0 || !deps.autoAllowed()) {
      previous.clear();
      return;
    }
    const controller = new AbortController();
    operation = controller;
    try {
      const capturedAt = now();
      const frame = await grab(expected, controller);
      if (!frame) return;
      let candidates: DetectedSample[];
      try { candidates = findProgrammeGraphics(frame); }
      finally { frame.close(); }
      const eligible = candidates.find(candidate => {
        const prior = previous.get(candidate.edge);
        return prior && fresh(prior.capturedAt, GRAPHIC_SCAN_MS * 2) && samePlacement(prior.box, candidate.box) &&
          sameGraphic(prior.fingerprint, candidate.fingerprint) && !deps.knownLocal?.(candidate.edge) &&
          !actedOn.some(other => sameGraphic(other, candidate.fingerprint));
      });
      previous.clear();
      for (const {edge, box, fingerprint} of candidates) previous.set(edge, {box, fingerprint, capturedAt});
      if (!eligible || now() - lastSent < AUTO_SPACING_MS) return;
      const image = await encodeProgrammeGraphic(eligible);
      if (image && current(expected, controller) && !deps.knownLocal?.(eligible.edge)) {
        await send(expected, {image, fingerprint: eligible.fingerprint, capturedAt}, controller, true);
      }
    } catch {
      if (current(expected, controller)) previous.clear();
    } finally {
      if (operation === controller) operation = undefined;
      deps.changed();
    }
  }

  function setScope(next: GraphicScope | undefined, auto = false) {
    if (next === scope && automatic === auto) return;
    // A change of mode or scope invalidates even a response already in flight.
    // Keep duplicate history only when the exact capture and room are unchanged.
    if (scope !== next) {
      actedOn.length = 0;
      autoPaused = false;
      lastSent = -Infinity;
    }
    scope = next;
    automatic = auto;
    operation?.abort();
    operation = undefined;
    if (timer !== undefined) clearTimer(timer);
    timer = undefined;
    clearPreview();
    clearResult();
    previous.clear();
    show(next ? limitedRoom === next.roomId ? 'limited' : waitForDay(next.roomId)>0 ? 'day-limited' : 'watching' : 'off');
    schedule();
  }

  async function prepare(region: GraphicRegion) {
    const expected = scope;
    if (!expected || !current(expected) || operation || limitedRoom === expected.roomId || waitForDay(expected.roomId)>0) return;
    clearPreview();
    clearResult();
    const controller = new AbortController();
    operation = controller;
    show('preparing');
    try {
      const capturedAt = now();
      const frame = await grab(expected, controller);
      if (!frame) return;
      let sample: GraphicSample | undefined;
      try { sample = manualProgrammeGraphic(frame, region); }
      finally { frame.close(); }
      if (!sample) {
        show('no-picture');
        return;
      }
      if (actedOn.some(other => sameGraphic(other, sample.fingerprint, false))) {
        show('unchanged');
        return;
      }
      const image = await encodeProgrammeGraphic(sample);
      if (!current(expected, controller)) return;
      if (!image || !fresh(capturedAt, PREVIEW_MS)) {
        show('no-picture');
        return;
      }
      preview = {image, fingerprint: sample.fingerprint, capturedAt};
      previewTimer = setTimer(() => {
        clearPreview();
        show('watching');
      }, PREVIEW_MS - (now() - capturedAt));
      show('preview');
    } catch {
      if (current(expected, controller)) show('no-picture');
    } finally {
      if (operation === controller) operation = undefined;
      deps.changed();
    }
  }

  async function confirm() {
    const expected = scope, sample = preview;
    if (!expected || !sample || !current(expected) || operation) return;
    clearPreview();
    if (!fresh(sample.capturedAt, PREVIEW_MS)) {
      show('watching');
      return;
    }
    const controller = new AbortController();
    operation = controller;
    try {
      await send(expected, sample, controller, false);
      if (current(expected, controller) && (phase === 'read' || phase === 'empty')) autoPaused = false;
    } finally {
      if (operation === controller) operation = undefined;
      schedule();
      deps.changed();
    }
  }

  return {
    setScope, prepare, confirm,
    discard() {
      if (!preview) return;
      clearPreview();
      show('watching');
    },
    snapshot() {
      return {phase, busy: !!operation, image: current() && preview && fresh(preview.capturedAt, PREVIEW_MS) ? preview.image : undefined};
    },
    text(excerptEndMs?: number) {
      if (!scope || !current(scope) || !result || !fresh(result.capturedAt, GRAPHIC_CONTEXT_MS)) return '';
      if (excerptEndMs !== undefined) {
        const offset = excerptEndMs - (result.capturedAt - scope.startedAt);
        if (!Number.isFinite(offset) || offset < -10_000 || offset > 30_000) return '';
      }
      return result.text;
    },
  };
}
