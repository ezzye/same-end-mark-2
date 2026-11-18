import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundle = await build({
  entryPoints: ['src/score-strip.ts'],
  bundle: true,
  format: 'esm',
  write: false,
});
const { parseScoreStrip, inspectScoreStrips } = await import(
  'data:text/javascript;base64,' +
    Buffer.from(bundle.outputFiles[0].contents).toString('base64')
);

test('a score ribbon preserves the printed order and requires the full paired score', () => {
  assert.deepEqual(parseScoreStrip(' QXZ 0 – 12 NVR '), {
    score: { home: 'QXZ', homeGoals: 0, away: 'NVR', awayGoals: 12 },
  });
  for (const line of [
    'LATEST QXZ 0-1 NVR',
    'QXZ 0-1 NVR CORNERS',
    'QXZ 0-1 NVR\nREPLAY',
    'QXZ 0-1 NVR   HJK 0-0 XAB',
    'QXZ 20-1 NVR',
    'QXZ 1-0 QXZ',
    'QXZ -1-0 NVR',
    'QXZ 0.5-1 NVR',
    'QXZ 0 1 NVR',
  ]) {
    assert.equal(parseScoreStrip(line), undefined, line);
  }
});

test('the locator keeps the whole light ribbon and abstains when two ribbons compete', () => {
  const width = 540,
    height = 140,
    data = new Uint8ClampedArray(width * height * 4);
  function ribbon(left, top) {
    for (let y = 0; y < 22; y++)
      for (let x = 0; x < 125; x++) {
        // Mimic dark ink enclosed within a light graphic.
        const light = !(y > 4 && y < 17 && x % 9 < 3 && x > 8 && x < 116);
        const offset = ((top + y) * width + left + x) * 4;
        data.fill(light ? 238 : 32, offset, offset + 3);
        data[offset + 3] = 255;
      }
  }
  ribbon(25, 30);
  const box = inspectScoreStrips({ width, height, data }).ribbon;
  assert.ok(box && box.x <= 25 && box.x + box.width >= 150);
  ribbon(310, 72);
  assert.deepEqual(inspectScoreStrips({ width, height, data }), {
    splitGraphic: false,
    ambiguous: true,
  });
  assert.equal(
    inspectScoreStrips({ width: 6000, height, data }).ribbon,
    undefined,
  );
});

test('straight edges recover the whole ribbon across narrow interruptions and discard competitors', () => {
  const width = 540,
    height = 130,
    data = new Uint8ClampedArray(width * height * 4);
  const image = { width, height, data };
  function put(x, y, value) {
    const offset = (y * width + x) * 4;
    data.fill(value, offset, offset + 3);
    data[offset + 3] = 255;
  }
  function brokenRibbon(left, top) {
    for (let y = 0; y < 22; y++) {
      for (let x = 0; x < 125; x++) {
        // No single light component spans the ribbon. The end glyphs
        // are part of the same crop as the marks in the centre.
        const split = x === 41 || x === 42 || x === 83 || x === 84;
        const ink = y > 3 && y < 18 && x % 12 >= 3 && x % 12 <= 6;
        put(left + x, top + y, split || ink ? 25 : 238);
      }
    }
    // A narrow connected pole reaches the edge of the analysis band.
    for (let y = 0; y < top; y++) put(left + 7, y, 238);
  }
  brokenRibbon(28, 30);
  const { ribbon, splitGraphic } = inspectScoreStrips(image);
  assert.ok(ribbon && ribbon.x <= 28 && ribbon.x + ribbon.width >= 153);
  assert.ok(ribbon.y >= 28 && ribbon.y <= 30 && ribbon.y + ribbon.height >= 52);
  assert.equal(splitGraphic, false);
  brokenRibbon(309, 76);
  assert.deepEqual(inspectScoreStrips(image), { splitGraphic: false, ambiguous: true });

  data.fill(0);
  brokenRibbon(28, 30);
  for (let y = 30; y < 52; y++) {
    for (let x = 158; x < 175; x++) put(x, y, y > 34 && y < 48 && x % 5 < 2 ? 25 : 238);
  }
  assert.deepEqual(inspectScoreStrips(image), { splitGraphic: false }, 'a nearby continuation could contain qualifying words');

  data.fill(0);
  for (const y of [30, 51]) {
    for (let x = 28; x < 153; x++) put(x, y, 238);
  }
  assert.deepEqual(inspectScoreStrips(image), { splitGraphic: false });
});

test('a contrasting pair of lower score labels and its inked dark cell can veto a replay', () => {
  const width = 480,
    height = 80,
    data = new Uint8ClampedArray(width * height * 4);
  function dot(x, y, value) {
    const at = (y * width + x) * 4;
    data.fill(value, at, at + 3);
    data[at + 3] = 255;
  }
  for (const left of [70, 120])
    for (let y = 43; y < 52; y++)
      for (let x = left; x < left + 25; x++) {
        dot(x, y, y > 44 && y < 50 && x % 9 < 3 ? 32 : 240);
      }
  assert.equal(inspectScoreStrips({ width, height, data }).splitGraphic, false);
  for (let y = 45; y < 51; y++) for (const x of [101, 105, 110]) dot(x, y, 240);
  const result = inspectScoreStrips({ width, height, data });
  assert.equal(result.splitGraphic, true);
  assert.equal(result.ribbon, undefined);
});

test('a complete dark panel with light lettering can be inverted in the full band', () => {
  const width = 800, height = 123;
  const data = new Uint8ClampedArray(width * height * 4);
  function paint(x, y, rgb) { data.set([...rgb, 255], (y * width + x) * 4); }
  function board(left, top, background, lettering) {
    for (let y = 0; y < 30; y++) {
      for (let x = 0; x < 285; x++) {
        const ink = y >= 6 && y < 24 && x > 9 && x < 268 && x % 14 < 4;
        paint(left + x, top + y, ink ? lettering : background);
      }
    }
  }
  const dark = [17, 25, 33], white = [245, 245, 245];
  const read = () => inspectScoreStrips({ width, height, data });
  const clear = () => {
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) paint(x, y, [20, 115, 70]);
  };
  clear();
  board(24, 22, dark, white);
  const { darkPanel, ribbon } = read();
  assert.equal(ribbon, undefined);
  assert.ok(darkPanel && darkPanel.x <= 24 && darkPanel.x + darkPanel.width >= 309);
  assert.ok(darkPanel.y <= 22 && darkPanel.y + darkPanel.height >= 52);
  board(460, 62, dark, white);
  assert.equal(read().ambiguous, true, 'two complete dark plates');
  for (const [left, background, ink] of [[0, dark, white], [24, dark, dark], [24, dark, [65,70,74]], [24, [95,20,15], white]]) {
    clear();
    board(left, 22, background, ink);
    assert.equal(read().darkPanel, undefined);
  }
});
