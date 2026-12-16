import {corroborateDigits} from './score-digits';

// Locate a self-contained, light scoreboard ribbon. The recogniser sees the
// complete connected panel, including any surrounding words on that panel.
export type ScoreStripBox = {
  x: number;
  y: number;
  width: number;
  height: number;
};
type Pixels = Pick<ImageData, 'data' | 'width' | 'height'>;
type StripReader = {
  recognise: (
    blob: Blob,
    parameters?: Record<string, string>,
  ) => Promise<{ text: string; confidence: number }>;
};

type BandRibbons = {
  ribbon?: ScoreStripBox;
  darkPanel?: ScoreStripBox;
  splitGraphic: boolean;
  ambiguous?: true;
};

// A light label on each side of a dark, inked cell is a second possible score
// graphic. Its totals are unknown. It can veto a conflicting edge but never
// establishes a score or supplies a team name.
function hasSplitGraphic(
  boxes: ScoreStripBox[],
  image: Pixels,
  stride: number,
): boolean {
  const { width, data } = image;
  for (const right of boxes)
    for (const left of boxes) {
      const gapStart = left.x + left.width,
        gap = right.x - gapStart,
        height = left.height;
      if (
        gap < height ||
        gap > height * 5 ||
        Math.abs(left.y - right.y) > height * 0.2 ||
        Math.abs(height - right.height) > height * 0.2 ||
        Math.min(left.width, right.width) <
          Math.max(left.width, right.width) * 0.65
      )
        continue;
      let dark = 0,
        light = 0,
        total = 0;
      const inset = Math.max(1, Math.floor(height * 0.15));
      for (let y = left.y + inset; y < left.y + height - inset; y++)
        for (let x = gapStart + 1; x < right.x - 1; x++) {
          const i = (y * stride * width + x * stride) * 4,
            r = data[i],
            g = data[i + 1],
            b = data[i + 2];
          if (Math.max(r, g, b) < 125) dark++;
          if (Math.min(r, g, b) > 150) light++;
          total++;
        }
      if (total >= 20 && dark / total >= 0.54 && light / total >= 0.035)
        return true;
    }
  return false;
}

type Span = { start: number; end: number };

function straightRibbon(
  mask: Uint8Array,
  width: number,
  height: number,
): ScoreStripBox | 'ambiguous' | undefined {
  const topEdges: Span[][] = Array.from({ length: height }, () => []);
  const bottomEdges: Span[][] = Array.from({ length: height }, () => []);
  const gapLimit = Math.max(1, Math.round(width * 0.004));
  const minWidth = Math.ceil(width * 0.08),
    maxWidth = Math.floor(width * 0.52);
  for (let y = 2; y < height - 2; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1;) {
      if (!mask[row + x]) {
        x++;
        continue;
      }
      const start = x;
      let end = x + 1,
        lit = 1;
      for (x++; x < width && x - end <= gapLimit; x++) {
        if (!mask[row + x]) continue;
        end = x + 1;
        lit++;
      }
      const length = end - start;
      if (
        start === 1 ||
        end >= width - 1 ||
        length < minWidth ||
        length > maxWidth ||
        lit < length * 0.85
      )
        continue;
      let above = 0,
        below = 0;
      for (let col = start; col < end; col++) {
        if (!mask[row + col]) continue;
        if (!mask[row - width + col] && !mask[row - 2 * width + col]) above++;
        if (!mask[row + width + col] && !mask[row + 2 * width + col]) below++;
      }
      if (above >= length * 0.62) topEdges[y].push({ start, end });
      if (below >= length * 0.62) bottomEdges[y].push({ start, end });
    }
  }
  const minHeight = Math.max(4, Math.ceil(width * 0.009));
  const maxHeight = Math.floor(width * 0.075);
  let selected: ScoreStripBox | undefined;

  function panel(top: Span, bottom: Span, y: number, h: number) {
    const tolerance = Math.max(2, Math.round(h * 0.38));
    const leftShift = Math.abs(top.start - bottom.start),
      rightShift = Math.abs(top.end - bottom.end);
    const shared =
      Math.min(top.end, bottom.end) - Math.max(top.start, bottom.start);
    if (
      Math.min(leftShift, rightShift) > tolerance ||
      Math.max(leftShift, rightShift) > h ||
      shared < Math.max(top.end - top.start, bottom.end - bottom.start) * 0.8
    )
      return;
    let left = Math.min(top.start, bottom.start),
      right = Math.max(top.end, bottom.end);
    const extent = (edge: number, direction: number) => {
      let last = edge;
      for (let x = edge + direction; x > 0 && x < width - 1; x += direction) {
        if (Math.abs(x - last) > gapLimit + 1) break;
        let count = 0;
        for (let row = y; row < y + h; row++) count += mask[row * width + x];
        if (count >= Math.max(2, h * 0.25)) last = x;
        if (Math.abs(last - edge) > h) return;
      }
      // Two aligned edges continuing just across a wider gap could enclose
      // another word on the ribbon. The crop must contain it or abstain.
      let aligned = 0;
      for (let step = gapLimit + 2; step <= Math.ceil(h * 0.5); step++) {
        const x = last + direction * step;
        if (x < 1 || x >= width - 1) break;
        aligned =
          mask[y * width + x] && mask[(y + h - 1) * width + x]
            ? aligned + 1
            : 0;
        if (aligned >= 3) return;
      }
      return last;
    };
    // The lit rows delimit the graphic, and the intervening columns
    // retain its fringes and any words outside the narrowest edge.
    const extendedLeft = extent(left, -1),
      extendedRight = extent(right - 1, 1);
    if (extendedLeft === undefined || extendedRight === undefined) return;
    left = extendedLeft;
    right = extendedRight + 1;
    const w = right - left;
    if (w < minWidth || w > maxWidth || w / h < 3.4 || w / h > 24) return;
    let area = 0,
      sustained = 0;
    for (let row = y; row < y + h; row++) {
      let count = 0;
      for (let x = left; x < right; x++) count += mask[row * width + x];
      area += count;
      if (count >= w * 0.3) sustained++;
    }
    if (sustained < h * 0.8 || area < w * h * 0.43 || area > w * h * 0.97)
      return;
    return { x: left, y, width: w, height: h };
  }

  for (let y = 2; y < height - minHeight; y++) {
    for (const top of topEdges[y]) {
      for (let h = minHeight; h <= maxHeight && y + h <= height - 2; h++) {
        for (const bottom of bottomEdges[y + h - 1]) {
          const box = panel(top, bottom, y, h);
          if (!box) continue;
          if (!selected) {
            selected = box;
            continue;
          }
          const x = Math.min(selected.x, box.x),
            start = Math.min(selected.y, box.y);
          const right = Math.max(
            selected.x + selected.width,
            box.x + box.width,
          );
          const end = Math.max(
            selected.y + selected.height,
            box.y + box.height,
          );
          // Multiple edge rows on the same surface use their whole union.
          // Different surfaces provide no safe choice of ribbon.
          if (
            right - x > Math.max(selected.width, box.width) + 3 ||
            end - start > Math.max(selected.height, box.height) + 2
          )
            return 'ambiguous';
          selected = { x, y: start, width: right - x, height: end - start };
        }
      }
    }
  }
  return selected;
}

export function inspectScoreStrips(image: Pixels): BandRibbons {
  const { width, height, data } = image;
  if (
    width < 200 ||
    height < 12 ||
    width > 2560 ||
    height > 1024 ||
    data.length !== width * height * 4
  )
    return { splitGraphic: false };
  const stride = Math.max(1, Math.ceil(width / 540)),
    w = Math.ceil(width / stride),
    h = Math.ceil(height / stride);
  const mask = new Uint8Array(w * h);
  const dark = new Uint8Array(mask.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * stride * width + x * stride) * 4,
        r = data[i],
        g = data[i + 1],
        b = data[i + 2],
        lo = Math.min(r, g, b);
      const hi = Math.max(r, g, b);
      if (hi < 68 && hi - lo < 32) dark[y * w + x] = 1;
      if (lo >= 151 && r + g + b >= 535 && hi - lo < 62)
        mask[y * w + x] = 1;
    }
  const queue = new Int32Array(mask.length);
  const light = mask.slice();
  let candidate: ScoreStripBox | undefined;
  let multiple = false;
  let bridged: ScoreStripBox | undefined;
  let multipleBridged = false;
  const plaques: ScoreStripBox[] = [];
  for (let seed = 0; seed < mask.length; seed++) {
    if (!mask[seed]) continue;
    let head = 0,
      tail = 0,
      left = w,
      right = 0,
      top = h,
      bottom = 0;
    const visit = (index: number) => {
      if (mask[index]) {
        mask[index] = 0;
        queue[tail++] = index;
      }
    };
    visit(seed);
    while (head < tail) {
      const index = queue[head++],
        x = index % w,
        y = Math.floor(index / w);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      if (x > 0) visit(index - 1);
      if (x + 1 < w) visit(index + 1);
      if (y > 0) visit(index - w);
      if (y + 1 < h) visit(index + w);
    }
    const sw = right - left + 1,
      sh = bottom - top + 1;
    const fill = tail / (sw * sh);
    if (
      sh >= Math.max(4, w * 0.01) &&
      sh <= w * 0.05 &&
      sw >= sh * 1.4 &&
      sw <= sh * 5 &&
      fill >= 0.48 &&
      fill <= 0.96 &&
      plaques.length < 32
    )
      plaques.push({ x: left, y: top, width: sw, height: sh });
    // A sloping advert or crowd detail can touch the ribbon and enlarge
    // the bounding box. Test the sustained horizontal rows themselves.
    if (
      sw < w * 0.08 ||
      sw > w * 0.52 ||
      sh < w * 0.009 ||
      sh > w * 0.14 ||
      sw / sh < 1.35 ||
      fill < 0.15 ||
      fill > 0.97 ||
      left === 0 ||
      right === w - 1 ||
      top === 0 ||
      bottom === h - 1
    )
      continue;
    const rows = new Uint16Array(sh);
    for (let k = 0; k < tail; k++) rows[Math.floor(queue[k] / w) - top]++;
    const compact =
      sh <= w * 0.075 && sw / sh >= 3.4 && sw / sh <= 24 && fill >= 0.38;
    let first = 0,
      last = sh - 1;
    if (compact) {
      while (first < last && rows[first] < sw * 0.41) first++;
      while (last > first && rows[last] < sw * 0.41) last--;
    } else {
      let runStart = 0;
      last = -1;
      for (let row = 0; row <= sh; row++) {
        if (row < sh && rows[row] >= sw * 0.41) continue;
        if (row - runStart > last - first + 1) {
          first = runStart;
          last = row - 1;
        }
        runStart = row + 1;
      }
    }
    const rh = last - first + 1;
    if (rh < Math.max(4, w * 0.009) || sw / rh < 3.4 || sw / rh > 24) continue;
    const x = Math.max(0, (left - 1) * stride),
      y = Math.max(0, (top + first - 1) * stride);
    const box = {
      x,
      y,
      width: Math.min(width, (right + 2) * stride) - x,
      height: Math.min(height, (top + last + 2) * stride) - y,
    };
    if (compact) {
      if (candidate) multiple = true;
      else candidate = box;
    } else {
      if (bridged) multipleBridged = true;
      else bridged = box;
    }
  }
  const splitGraphic = hasSplitGraphic(plaques, image, stride);
  if (multiple || (!candidate && multipleBridged))
    return { splitGraphic, ambiguous: true };
  if (candidate || bridged)
    return { ribbon: candidate ?? bridged, splitGraphic };
  if (splitGraphic) return { splitGraphic };
  const straight = straightRibbon(light, w, h);
  if (straight === 'ambiguous') return { splitGraphic, ambiguous: true };
  const panel = straight ?? straightRibbon(dark, w, h);
  if (panel === 'ambiguous') return { splitGraphic, ambiguous: true };
  if (!panel) return { splitGraphic };
  if (!straight) {
    // Only invert a dark plate with visible light lettering. Both the full
    // plate and the rest of the band still go through the usual OCR checks.
    let darkPixels = 0, lightPixels = 0;
    for (let y = panel.y; y < panel.y + panel.height; y++) {
      for (let x = panel.x; x < panel.x + panel.width; x++) {
        darkPixels += dark[y * w + x];
        lightPixels += light[y * w + x];
      }
    }
    const area = panel.width * panel.height;
    if (darkPixels < area * 0.65 || lightPixels < area * 0.035) return { splitGraphic };
  }
  const x = Math.max(0, (panel.x - 1) * stride);
  const y = Math.max(0, (panel.y - 1) * stride);
  const box = {
    x,
    y,
    width: Math.min(width, (panel.x + panel.width + 1) * stride) - x,
    height: Math.min(height, (panel.y + panel.height + 1) * stride) - y,
  };
  return straight ? { ribbon: box, splitGraphic } : { darkPanel: box, splitGraphic };
}

export function parseScoreStrip(text: string) {
  if (typeof text !== 'string' || text.length > 100) return;
  const line = text.trim();
  // Punctuation separates the two totals. Digits in advertising, clocks,
  // subtitles and adjacent labels cannot by themselves establish a score.
  const match =
    /^([A-Z]{2,4})[ \t]*(\d{1,2})[ \t]*[-–][ \t]*(\d{1,2})[ \t]*([A-Z]{2,4})$/.exec(
      line,
    );
  if (
    !match ||
    match[1] === match[4] ||
    Number(match[2]) > 19 ||
    Number(match[3]) > 19
  )
    return;
  return {
    score: {
      home: match[1],
      homeGoals: Number(match[2]),
      away: match[4],
      awayGoals: Number(match[3]),
    },
  };
}

/** Some broadcasters print the two totals in separate boxes with nothing between them (ADR-131). Only single
 * digits are read that way. Where a total must stand, a letter O is a zero. The caller accepts such a ribbon only
 * when a second reading of the uncleaned ribbon gives the same totals and a programme clock stands beside it. */
export function parseSpacedScoreStrip(text: string) {
  if (typeof text !== 'string' || text.length > 100) return;
  const match = /^([A-Z]{2,4})[ \t]*([0-9O])[ \t]+([0-9O])[ \t]*([A-Z]{2,4})$/.exec(
    text.trim(),
  );
  if (!match || match[1] === match[4]) return;
  const total = (field: string) => (field === 'O' ? 0 : Number(field));
  return {
    score: {
      home: match[1],
      homeGoals: total(match[2]),
      away: match[4],
      awayGoals: total(match[3]),
    },
  };
}

// Remove cut-off border decoration and the picture outside the ribbon. All
// fully enclosed glyphs remain, including words before or after a score.
function cleanRibbon(pixels: ImageData) {
  const { width: w, height: h, data } = pixels;
  const ink = new Uint8Array(w * h);
  for (let i = 0; i < ink.length; i++) {
    const r = data[i * 4],
      g = data[i * 4 + 1],
      b = data[i * 4 + 2],
      hi = Math.max(r, g, b);
    ink[i] = hi < 167 && hi - Math.min(r, g, b) < 59 ? 1 : 0;
  }
  const q = new Int32Array(ink.length);
  let used = 0;
  const clear = (i: number) => {
    if (ink[i]) {
      ink[i] = 0;
      q[used++] = i;
    }
  };
  for (let x = 0; x < w; x++) {
    clear(x);
    clear((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    clear(y * w);
    clear(y * w + w - 1);
  }
  for (let k = 0; k < used; k++) {
    const i = q[k],
      x = i % w;
    if (x > 0) clear(i - 1);
    if (x + 1 < w) clear(i + 1);
    if (i >= w) clear(i - w);
    if (i + w < ink.length) clear(i + w);
  }
  for (let i = 0; i < ink.length; i++) {
    const value = ink[i] ? 0 : 255;
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = value;
    data[i * 4 + 3] = 255;
  }
}

// In a hidden tab each toBlob callback can take another second. Encode
// only a small cleaned field synchronously. Full bands remain asynchronous.
function panelPng(canvas: HTMLCanvasElement): Promise<Blob | null> {
  if (document.hidden && canvas.width * canvas.height <= 120_000) {
    try {
      const png = canvas.toDataURL('image/png');
      const prefix = 'data:image/png;base64,';
      if (png.startsWith(prefix) && png.length > prefix.length) {
        const bytes = atob(png.slice(prefix.length));
        const data = new Uint8Array(bytes.length);
        for (let i = 0; i < bytes.length; i++) data[i] = bytes.charCodeAt(i);
        return Promise.resolve(new Blob([data], { type: 'image/png' }));
      }
    } catch { /* Use the ordinary asynchronous encoder below. */ }
  }
  return new Promise((ready) => canvas.toBlob(ready, 'image/png'));
}

// With a small board the background can swallow the initial of a
// three-letter team. Only repair an exact two-letter suffix in a firm,
// complete cleaned read, after the original passes the usual checks.
// This affects fixture matching for footage only, never the score report.
function watchLabels(
  colour: NonNullable<ReturnType<typeof parseSpacedScoreStrip>>,
  cleaned: ReturnType<typeof parseSpacedScoreStrip>,
) {
  if (!cleaned) return;
  const a = colour.score, b = cleaned.score;
  if (a.homeGoals !== b.homeGoals || a.awayGoals !== b.awayGoals) return;
  const initial = (short: string, full: string) =>
    short.length === 2 && full.length === 3 && full.endsWith(short);
  const agrees = (short: string, full: string) =>
    short === full || (short.length === 2 && full.length === 3 &&
      short[0] === full[0] && short[1] === full[2]);
  if (initial(a.home, b.home) && agrees(a.away, b.away))
    return { ...a, home: b.home };
  if (initial(a.away, b.away) && agrees(a.home, b.home))
    return { ...a, away: b.away };
}

function extraVote(whole:string,colour:string,pixels:ImageData,confidence:number) {
  if(!Number.isFinite(confidence)||confidence<80||!/^([A-Z]{3}) +[0-9O] +[0-9O] +([A-Z]{3})$/.test(whole.trim()))return;
  const clean=parseSpacedScoreStrip(whole)?.score;
  if(!clean)return;
  // Only the outer team letters may have dropped out. Do not recover
  // a conflicting digit, a different label, a caption or a second line.
  if(typeof colour!=='string'||colour.length>100)return;
  const raw=colour.replace(/[ \t]/g,'').trim(),full=whole.replace(/\s/g,'');
  if(raw&&(!/^[A-Z]{1,3}[0-9O]{2}[A-Z]{1,3}$/.test(raw)||raw.length<5||!full.includes(raw)))return;
  return corroborateDigits(pixels,clean.homeGoals,clean.awayGoals)?{watch:clean,score:undefined}:undefined;
}

export async function readScoreStrip(blob: Blob, engine: StripReader, allowVote=false) {
  const bitmap = await createImageBitmap(blob);
  try {
    const w = bitmap.width,
      h = bitmap.height;
    if (w < 32 || h < 8 || w * h > 512000) return;
    const canvas = document.createElement('canvas');
    canvas.width = w + 24;
    canvas.height = h + 20;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 12, 10);
    const pixels = ctx.getImageData(12, 10, w, h);
    cleanRibbon(pixels);
    ctx.putImageData(pixels, 12, 10);
    const cleaned = await panelPng(canvas);
    if (!cleaned) return;
    const { text, confidence } = await engine.recognise(cleaned, {
      tessedit_pageseg_mode: '7',
    });
    const first = parseScoreStrip(text);
    if (!first) {
      // No punctuation between the totals. The uncleaned ribbon supplies the reading, because cleaning can thin
      // small lettering (LIV read as LW). A cleaned ribbon that reads as a score must give the same totals; one that
      // does not read as a score at all leaves the decision to a firmer uncleaned reading.
      const cleaned = confidence >= 40 ? parseSpacedScoreStrip(text) : undefined;
      const other = await engine.recognise(blob, {
        tessedit_pageseg_mode: '7',
        tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789- ',
      });
      const punctuated = parseScoreStrip(other.text);
      const second = punctuated ?? parseSpacedScoreStrip(other.text);
      if(allowVote&&!second&&cleaned&&confidence>=80&&w*h<=120_000){
        ctx.drawImage(bitmap,12,10);
        return extraVote(text,other.text,ctx.getImageData(12,10,w,h),confidence);
      }
      if (
        !second ||
        other.confidence < (cleaned ? 30 : 45) ||
        (cleaned &&
          (second.score.homeGoals !== cleaned.score.homeGoals ||
            second.score.awayGoals !== cleaned.score.awayGoals))
      )
        return;
      const watch = !punctuated && confidence >= 60 && confidence > other.confidence
        ? watchLabels(second, cleaned) : undefined;
      return punctuated ? second : { ...second, spaced: true as const, watch };
    }
    if (confidence < 50) return;
    if (confidence >= 62) return first;
    // Binarisation sometimes joins a digit to a letter. Require a second
    // complete, higher-confidence reading from the original colour pixels.
    ctx.drawImage(bitmap, 12, 10);
    const original = await panelPng(canvas);
    if (!original) return;
    const other = await engine.recognise(original, {
      tessedit_pageseg_mode: '7',
      tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789- ',
    });
    const second = parseScoreStrip(other.text);
    if (
      other.confidence >= 70 &&
      second &&
      second.score.home === first.score.home &&
      second.score.away === first.score.away &&
      second.score.homeGoals === first.score.homeGoals &&
      second.score.awayGoals === first.score.awayGoals
    )
      return first;
  } finally {
    bitmap.close();
  }
}
