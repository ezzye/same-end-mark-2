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

type BandRibbons = { ribbon?: ScoreStripBox; splitGraphic: boolean };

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
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * stride * width + x * stride) * 4,
        r = data[i],
        g = data[i + 1],
        b = data[i + 2],
        lo = Math.min(r, g, b);
      if (lo >= 151 && r + g + b >= 535 && Math.max(r, g, b) - lo < 62)
        mask[y * w + x] = 1;
    }
  const queue = new Int32Array(mask.length);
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
  return {
    ribbon: multiple
      ? undefined
      : (candidate ?? (multipleBridged ? undefined : bridged)),
    splitGraphic: hasSplitGraphic(plaques, image, stride),
  };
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

export async function readScoreStrip(blob: Blob, engine: StripReader) {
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
    const cleaned = await new Promise<Blob | null>((ready) =>
      canvas.toBlob(ready, 'image/png'),
    );
    if (!cleaned) return;
    const { text, confidence } = await engine.recognise(cleaned, {
      tessedit_pageseg_mode: '7',
    });
    return confidence >= 62 ? parseScoreStrip(text) : undefined;
  } finally {
    bitmap.close();
  }
}
