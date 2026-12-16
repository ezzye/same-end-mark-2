import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const {
  createScoreChangeDetector,
  createScoreHighlightDelivery,
  createScreenReading,
  readScreenReadingFrame,
} = await import('data:text/javascript;base64,' + Buffer.from((await build({
  stdin: {
    contents: "export * from './src/score-highlight-delivery'; export * from './src/score-change-detector'; export * from './src/screen-reading';",
    resolveDir: process.cwd(),
  },
  bundle: true, format: 'esm', platform: 'node', write: false,
})).outputFiles[0].contents).toString('base64'));

function decision(homeGoals, awayGoals, clock, changes = {}) {
  return {
    edge: 'top', scoreCueLayout: 'line-clock-after',
    reading: { score: { home: 'HAL', away: 'MAR', homeGoals, awayGoals }, clock },
    ...changes,
  };
}

function scoreChange(fromHome, fromAway, toHome, toAway) {
  return { home: 'HAL', away: 'MAR', fromHome, fromAway, toHome, toAway };
}

const oldOne = decision(0, 0, '12:00');
const oldTwo = decision(0, 0, '12:10');
const changedOne = decision(1, 0, '12:20');
const changedTwo = decision(1, 0, '12:30');

test('two old and two changed same-board samples bracket each increment once', () => {
  const detector = createScoreChangeDetector();
  const readings = [
    oldOne, oldTwo, changedOne, changedTwo, decision(1, 0, '12:40'),
    decision(1, 1, '12:50'), decision(1, 1, '13:00'),
  ];
  assert.deepEqual(readings.flatMap((reading, i) => {
    const cue = detector.observe(reading, i * 10_000, i * 10_000 + 400);
    return cue ? [cue] : [];
  }), [
    { lastOldMonoMs: 10_000, firstChangedMonoMs: 20_000, confirmedMonoMs: 30_000, score: scoreChange(0, 0, 1, 0), observation: {home: 'HAL', away: 'MAR', homeGoals: 1, awayGoals: 0, minute: 12, second: 30} },
    { lastOldMonoMs: 40_000, firstChangedMonoMs: 50_000, confirmedMonoMs: 60_000, score: scoreChange(1, 0, 1, 1), observation: {home: 'HAL', away: 'MAR', homeGoals: 1, awayGoals: 1, minute: 13, second: 0} },
  ]);
});

test('the cue score comes from its own observations and is independent of input and output mutations', () => {
  const detector = createScoreChangeDetector();
  const previous = decision(2, 2, '12:10');
  const changed = decision(2, 3, '12:30');
  detector.observe(decision(2, 2, '12:00'), 0, 0);
  detector.observe(previous, 10_000, 10_000);
  detector.observe(decision(2, 3, '12:20'), 20_000, 20_000);
  previous.reading.score.homeGoals = 5;
  const cue = detector.observe(changed, 30_000, 30_000);
  assert.deepEqual(cue.score, scoreChange(2, 2, 2, 3));

  cue.score.toAway = 6;
  changed.reading.score.home = 'XYZ';
  assert.equal(detector.observe(decision(3, 3, '12:40'), 40_000, 40_000), undefined);
  assert.deepEqual(detector.observe(decision(3, 3, '12:50'), 50_000, 50_000).score, scoreChange(2, 3, 3, 3));
});

test('incomplete frames, incompatible boards and implausible clocks clear the cue streak', () => {
  const cases = [
    ['missing frame', {}],
    ['no clock', decision(1, 0, undefined)],
    ['invalid clock', decision(1, 0, '12:72')],
    ['replay behind the old clock', decision(1, 0, '12:01')],
    ['frozen clock', decision(1, 0, '12:20')],
    ['clock crawls', decision(1, 0, '12:21')],
    ['clock leaps', decision(1, 0, '42:30')],
    ['layout changes', { ...changedTwo, scoreCueLayout: 'line-clock-before' }],
    ['edge changes', { ...changedTwo, edge: 'bottom' }],
    ['unclear graphic', { ...changedTwo, scoreCueLayout: undefined }],
    ['team changes', decision(1, 0, '12:30', {
      reading: { score: { home: 'HAL', away: 'BAY', homeGoals: 1, awayGoals: 0 }, clock: '12:30' },
    })],
  ];
  for (const [label, interruption] of cases) {
    const detector = createScoreChangeDetector();
    for (const [i, reading] of [oldOne, oldTwo, changedOne, interruption, decision(1, 0, '12:40')].entries()) {
      assert.equal(detector.observe(reading, i * 10_000, i * 10_000), undefined, label);
    }
  }
});

test('one old reading, a decrease, multiple goals or an unstable change does not cue', () => {
  const cases = [
    [{}, oldTwo, changedOne, changedTwo],
    [changedOne, changedTwo, decision(0, 0, '12:40'), decision(0, 0, '12:50')],
    [oldOne, oldTwo, decision(2, 0, '12:20'), decision(2, 0, '12:30')],
    [oldOne, oldTwo, decision(1, 1, '12:20'), decision(1, 1, '12:30')],
    [oldOne, oldTwo, changedOne, decision(0, 1, '12:30'), decision(0, 1, '12:40')],
    [oldOne, oldTwo, changedOne, decision(0, 0, '12:30'), decision(1, 0, '12:40'), decision(1, 0, '12:50')],
  ];
  for (const readings of cases) {
    const detector = createScoreChangeDetector();
    readings.forEach((reading, i) => assert.equal(detector.observe(reading, i * 10_000, i * 10_000), undefined));
  }
});

test('duplicate, unordered, aged and widely spaced observations cannot complete the cue', () => {
  for (const [sample, observed] of [
    [20_000, 20_300], [15_000, 30_000], [30_000, 35_001], [40_000, 40_500],
    [30_000, 29_000], [30_000, Infinity], [NaN, 30_000],
  ]) {
    const detector = createScoreChangeDetector();
    detector.observe(oldOne, 0, 300);
    detector.observe(oldTwo, 10_000, 10_300);
    detector.observe(changedOne, 20_000, 20_300);
    assert.equal(detector.observe(changedTwo, sample, observed), undefined);
    assert.equal(detector.observe(decision(1, 0, '12:50'), 50_000, 50_300), undefined);
  }
});

test('a stable score establishes a capture high-water that survives a streak reset', () => {
  const detector = createScoreChangeDetector();
  detector.observe(decision(1, 0, '11:40'), 0, 0);
  detector.observe(decision(1, 0, '11:50'), 10_000, 10_000);
  detector.resetStreak();
  for (const [i, reading] of [oldOne, oldTwo, changedOne, changedTwo].entries()) {
    const time = 20_000 + i * 10_000;
    assert.equal(detector.observe(reading, time, time), undefined);
  }
  assert.equal(detector.observe(decision(1, 1, '12:40'), 60_000, 60_000), undefined);
  assert.deepEqual(detector.observe(decision(1, 1, '12:50'), 70_000, 70_000),
    { lastOldMonoMs: 50_000, firstChangedMonoMs: 60_000, confirmedMonoMs: 70_000, score: scoreChange(1, 0, 1, 1), observation: {home: 'HAL', away: 'MAR', homeGoals: 1, awayGoals: 1, minute: 12, second: 50} });
  detector.resetCapture();
  detector.observe(oldOne, 0, 0);
  detector.observe(oldTwo, 10_000, 10_000);
  detector.observe(changedOne, 20_000, 20_000);
  assert.deepEqual(detector.observe(changedTwo, 30_000, 30_000),
    { lastOldMonoMs: 10_000, firstChangedMonoMs: 20_000, confirmedMonoMs: 30_000, score: scoreChange(0, 0, 1, 0), observation: {home: 'HAL', away: 'MAR', homeGoals: 1, awayGoals: 0, minute: 12, second: 30} });
});

test('restoring an earlier team total cannot cue even when the combined total rises', () => {
  const detector = createScoreChangeDetector();
  const readings = [
    decision(2, 1, '12:00'), decision(2, 1, '12:10'),
    decision(1, 2, '12:20'), decision(1, 2, '12:30'),
    decision(2, 2, '12:40'), decision(2, 2, '12:50'),
    decision(2, 3, '13:00'), decision(2, 3, '13:10'),
  ];
  const cues = readings.flatMap((reading, i) => {
    const cue = detector.observe(reading, i * 10_000, i * 10_000);
    return cue ? [cue] : [];
  });
  assert.deepEqual(cues, [
    { lastOldMonoMs: 50_000, firstChangedMonoMs: 60_000, confirmedMonoMs: 70_000, score: scoreChange(2, 2, 2, 3), observation: {home: 'HAL', away: 'MAR', homeGoals: 2, awayGoals: 3, minute: 13, second: 10} },
  ]);
});

test('team-order changes break the streak and preserve both teams’ prior highs', () => {
  const detector = createScoreChangeDetector();
  function reversed(homeGoals, awayGoals, clock) {
    return decision(homeGoals, awayGoals, clock, {
      reading: { score: { home: 'MAR', away: 'HAL', homeGoals, awayGoals }, clock },
    });
  }
  const readings = [
    decision(2, 1, '12:00'), decision(2, 1, '12:10'),
    reversed(2, 1, '12:20'), reversed(2, 1, '12:30'),
    reversed(2, 2, '12:40'), reversed(2, 2, '12:50'),
  ];
  readings.forEach((reading, i) => assert.equal(detector.observe(reading, i * 10_000, i * 10_000), undefined));
});

test('frame evaluation requires clear complete one-edge evidence for a transition', async () => {
  const frame = (text, confidence, reliable) => ({ text, confidence, reliable });
  const qualified = 'HAL 1-0 MAR 12:30';
  const cases = [
    [frame(qualified, 80), frame('', 0), 'line-clock-after'],
    [frame('', 0), frame('12:30 HAL 1-0 MAR', 80), 'line-clock-before'],
    [frame(qualified, 30, qualified), frame('', 0), 'line-clock-after'],
    [frame(qualified, 30, 'HAL 1-0 MAR'), frame('', 0), undefined],
    [frame(qualified, 80), frame('HAL 1-0 MAR', 80), undefined],
    [frame(qualified, 80), frame('HAL 2-0 MAR 12:30', 80), undefined],
    [frame(qualified, 80), frame('ACTION REPLAY', 80), undefined],
    [frame(qualified, 80), frame('ROUND 3', 80), undefined],
  ];
  for (const [top, bottom, layout] of cases) {
    const result = await readScreenReadingFrame({ top, bottom }, { recognise: async crop => crop });
    assert.equal(result.scoreCueLayout, layout, JSON.stringify({ top, bottom }));
  }
});

test('a conflicting adjacent clock preserves only a uniquely grounded legacy score', async t => {
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const previousBitmap = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap');
  t.after(() => {
    if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument);
    else delete globalThis.document;
    if (previousBitmap) Object.defineProperty(globalThis, 'createImageBitmap', previousBitmap);
    else delete globalThis.createImageBitmap;
  });
  globalThis.createImageBitmap = async blob => ({ blob, width: 64, height: 16, close() {} });
  globalThis.document = {
    createElement() {
      let source;
      return {
        getContext: () => ({
          fillRect() {}, drawImage(image) { source = image.blob; }, putImageData() {},
          getImageData: (_x, _y, width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
        }),
        toBlob: ready => ready(source),
      };
    },
  };

  const ocr = (text, confidence = 95) => ({ text, confidence });
  const region = { edge: 'top', frameWidth: 1280, frameHeight: 628, box: { x: 20, y: 20, width: 64, height: 16 } };
  const adjacentClock = { side: 'before', blob: ocr('37:06', 93) };
  const read = (top, bottom = '', clocks = [adjacentClock]) => readScreenReadingFrame({
    top: ocr(top, 17), bottom: ocr(bottom),
    strips: [{ region, blob: ocr('ESP 0-0 ENG'), clocks }],
  }, { recognise: async crop => crop });

  const fallback = await read('7:00');
  assert.deepEqual(fallback.reading, { score: { home: 'ESP', homeGoals: 0, away: 'ENG', awayGoals: 0 } });
  assert.equal(fallback.scoreCueLayout, undefined);
  assert.equal((await read('37:06')).scoreCueLayout, 'line-clock-before');
  for (const [top, bottom] of [
    ['7:00', '8:00'],
    ['7:00', 'ESP 0-0 ENG'],
    ['7:00', 'ESP 0-1 ENG'],
    ['7:00', 'ROUND 3'],
    ['7:00\nACTION REPLAY', ''],
    ['7:00\nESP 0-0 ENG\nITA 1-0 FRA', ''],
  ]) {
    // Nothing is shown or cued. What the located ribbon read is still carried for the score watch (ADR-131).
    const { ribbons, ...shown } = await read(top, bottom);
    assert.deepEqual(shown, {}, `${top} / ${bottom}`);
    assert.deepEqual(ribbons, [{ home: 'ESP', homeGoals: 0, away: 'ENG', awayGoals: 0 }], `${top} / ${bottom}`);
  }
  const { ribbons, ...shown } = await read('7:00', '', [
    adjacentClock, { side: 'after', blob: ocr('20:13') },
  ]);
  assert.deepEqual(shown, {});
  assert.deepEqual(ribbons, [{ home: 'ESP', homeGoals: 0, away: 'ENG', awayGoals: 0 }]);
});

function producer({ enabled = true, onCue, onScreenScore, relaxedPolling, ribbonWatch, recentPlayBreak, onRibbons, onProgrammeFrame } = {}) {
  const cues = [], observations = [];
  let monoMs = -10_000, frame, timer, nextDelay, capture = {}, gate = enabled;
  const reader = createScreenReading({
    captureIdentity: () => capture,
    relaxedPolling,
    ribbonWatch, recentPlayBreak, onRibbons, onProgrammeFrame,
    scoreCueEnabled: () => gate,
    onScreenScore,
    onScoreChange: (old, first, confirmed, score, observation) => { cues.push([old, first, confirmed, score]); observations.push(observation); return onCue?.(); },
    now: () => monoMs,
    changed() {},
    setTimer: (fn,ms) => { timer = fn; nextDelay=ms; return fn; },
    clearTimer: () => { timer = undefined; },
    grab: async (_hint, frameCaptured) => {
      monoMs += frame.grabMs ?? 0;
      if (frame.captureMissing) return;
      if (frame.prepareMs !== undefined) {
        frameCaptured();
        monoMs += frame.prepareMs;
        frame.whilePreparing?.();
      }
      return {
        top: { text: frame.top, recognise: frame.recognise, ocrMs: frame.ocrMs },
        bottom: { text: frame.bottom ?? '' },
      };
    },
    load: async () => ({
      loadMs: 0,
      close: async () => {},
      recognise: async crop => {
        await crop.recognise?.();
        monoMs += crop.ocrMs ?? 0;
        return { text: crop.text, confidence: 95 };
      },
    }),
  });
  async function sample(top, options) {
    frame = { top, ...options };
    monoMs = (Math.floor(monoMs / 10_000) + 1) * 10_000;
    if (reader.state().enabled) {
      const next = timer;
      timer = undefined;
      next();
    } else reader.enable(true);
    for (let i = 0; i < 30; i++) await Promise.resolve();
  }
  return {
    reader, cues, observations, sample, delay:()=>nextDelay,
    replaceTrack() { capture = {}; },
    gate(on) { gate = on; },
  };
}

test('the running producer reports capture times and isolates a failing cue consumer', async () => {
  for (const onCue of [
    () => { throw Error('consumer'); },
    async () => { throw Error('consumer'); },
  ]) {
    const h = producer({ onCue });
    await h.sample('HAL 0-0 MAR 12:00', { ocrMs: 400 });
    await h.sample('HAL 0-0 MAR 12:10', { ocrMs: 400 });
    await h.sample('HAL 1-0 MAR 12:20', { ocrMs: 400 });
    assert.deepEqual(h.cues, []);
    await h.sample('HAL 1-0 MAR 12:30', { ocrMs: 400 });
    assert.deepEqual(h.cues, [[10_000, 20_000, 30_000, scoreChange(0, 0, 1, 0)]]);
    assert.deepEqual(h.observations, [{home:'HAL',away:'MAR',homeGoals:1,awayGoals:0,minute:12,second:30}]);
    assert.equal(h.reader.state().reading.sampleMonoMs, 30_000);
    await h.sample('HAL 1-0 MAR 12:40');
    assert.equal(h.reader.state().metrics.reads, 5);
    assert.equal(h.reader.state().reading.clock, '12:40');
    assert.deepEqual(h.cues, [[10_000, 20_000, 30_000, scoreChange(0, 0, 1, 0)]]);
    h.reader.enable(false);
  }
});

test('the producer brackets bounded acquisition and clears the streak if a grab is too slow', async () => {
  const h = producer();
  await h.sample('HAL 0-0 MAR 12:00', { grabMs: 50 });
  await h.sample('HAL 0-0 MAR 12:10', { grabMs: 250 });
  await h.sample('HAL 1-0 MAR 12:20', { grabMs: 500 });
  await h.sample('HAL 1-0 MAR 12:30', { grabMs: 1_000 });
  assert.deepEqual(h.cues, [[10_000, 20_500, 31_000, scoreChange(0, 0, 1, 0)]]);

  await h.sample('HAL 1-1 MAR 12:40', { grabMs: 1_001 });
  await h.sample('HAL 1-1 MAR 12:50', { grabMs: 400 });
  assert.deepEqual(h.cues, [[10_000, 20_500, 31_000, scoreChange(0, 0, 1, 0)]]);
  assert.equal(h.reader.state().reading.clock, '12:50');
  h.reader.enable(false);
});

test('a fast frame prepared in a hidden tab retains its original score timing and full processing cost', async () => {
  const votes = [], frames = [];
  const h = producer({
    onRibbons: at => votes.push(at), onProgrammeFrame: at => frames.push(at),
    ribbonWatch: () => true,
  });
  for (const line of ['HAL 0-0 MAR 12:00', 'HAL 0-0 MAR 12:10', 'HAL 1-0 MAR 12:20', 'HAL 1-0 MAR 12:30']) {
    await h.sample(line, { grabMs: 8, prepareMs: 3_092, ocrMs: 1_400 });
  }
  assert.deepEqual(votes, [0, 10_000, 20_000, 30_000]);
  assert.deepEqual(frames, votes);
  assert.deepEqual(h.cues, [[10_000, 20_008, 30_008, scoreChange(0, 0, 1, 0)]]);
  assert.equal(h.reader.state().metrics.lastGrabMs, 3_100);
  assert.equal(h.delay(), 5_500, 'preparation and OCR still count against the polling budget');
  h.reader.enable(false);
});

test('acquisition, age, a replaced source and a reset separately fence delayed picture processing', async () => {
  for (const scenario of [
    { grabMs: 1_001, prepareMs: 200 },
    { grabMs: 8, prepareMs: 5_108, ocrMs: 10_000 },
    { grabMs: 8, prepareMs: 3_091, change: h => h.replaceTrack() },
    { grabMs: 8, prepareMs: 3_091, change: h => h.reader.resetScoreCue() },
    { grabMs: 8, prepareMs: 3_091, change: h => h.reader.enable(false) },
    { grabMs: 3_100 }, // A source with no explicit acquisition mark stays conservative.
  ]) {
    const observed = [];
    const h = producer({ onRibbons: at => observed.push(at), onProgrammeFrame: at => observed.push(at) });
    await h.sample('HAL 0-0 MAR 12:00', { ...scenario, whilePreparing: () => scenario.change?.(h) });
    assert.deepEqual(observed, []);
    h.reader.enable(false);
  }
});

test('a delayed vote can select footage without reviving a stale match-clock observation', async () => {
  const votes = [];
  const h = producer({ onRibbons: at => votes.push(at) });
  await h.sample('HAL 0-0 MAR 12:00');
  await h.sample('HAL 0-0 MAR 12:10');
  await h.sample('HAL 1-0 MAR 12:20');
  await h.sample('HAL 1-0 MAR 12:30', { grabMs: 7, prepareMs: 5_101, ocrMs: 1_912 });
  assert.deepEqual(votes, [0, 10_000, 20_000, 30_000]);
  assert.deepEqual(h.cues, []);
  h.reader.enable(false);
});

test('scope, track identity and aged OCR fence the producer while preview keeps its cadence', async () => {
  const cases = [
    { name: 'disabled gate', change: h => h.gate(false), reading: true },
    { name: 'disabled gate during OCR', during: h => h.gate(false), reading: true },
    { name: 'profile reset between samples', change: h => h.reader.resetScoreCue(), reading: true },
    { name: 'profile reset during OCR', during: h => h.reader.resetScoreCue(), reading: true },
    { name: 'track replacement before sample', change: h => h.replaceTrack() },
    { name: 'track replacement during OCR', during: h => h.replaceTrack() },
    { name: 'aged OCR', ocrMs: 6_000, reading: true },
    { name: 'no capture', captureMissing: true },
  ];
  for (const item of cases) {
    const h = producer();
    await h.sample('HAL 0-0 MAR 12:00');
    await h.sample('HAL 0-0 MAR 12:10');
    await h.sample('HAL 1-0 MAR 12:20');
    item.change?.(h);
    await h.sample('HAL 1-0 MAR 12:30', {
      recognise: () => item.during?.(h),
      ocrMs: item.ocrMs, captureMissing: item.captureMissing,
    });
    assert.deepEqual(h.cues, [], item.name);
    assert.equal(!!h.reader.state().reading, !!item.reading, item.name);
    await h.sample('HAL 1-0 MAR 12:40');
    assert.deepEqual(h.cues, [], item.name);
    h.reader.enable(false);
  }
});

test('a disabled gate cannot arm the producer and a new track cannot inherit prior high-water', async () => {
  const h = producer({ enabled: false });
  await h.sample('HAL 0-0 MAR 12:00');
  await h.sample('HAL 0-0 MAR 12:10');
  h.gate(true);
  await h.sample('HAL 1-0 MAR 12:20');
  await h.sample('HAL 1-0 MAR 12:30');
  assert.deepEqual(h.cues, []);
  h.reader.enable(false);
  await h.sample('HAL 0-0 MAR 12:00');
  await h.sample('HAL 0-0 MAR 12:10');
  await h.sample('HAL 1-0 MAR 12:20');
  await h.sample('HAL 1-0 MAR 12:30');
  assert.deepEqual(h.cues, []);
  h.replaceTrack();
  await h.sample('HAL 0-0 MAR 12:00');
  await h.sample('HAL 0-0 MAR 12:10');
  await h.sample('HAL 1-0 MAR 12:20');
  await h.sample('HAL 1-0 MAR 12:30');
  assert.deepEqual(h.cues, [[90_000, 100_000, 110_000, scoreChange(0, 0, 1, 0)]]);
  h.reader.enable(false);
});

test('the neighbouring clock crop excludes distant signage and uses a complete legible field', async () => {
 const source=await build({entryPoints:['src/score-clock-field.ts'],bundle:true,format:'esm',write:false});
 const {adjacentClockBox,recognisedClockField}=await import('data:text/javascript;base64,'+Buffer.from(source.outputFiles[0].contents).toString('base64'));
 const width=260,height=80,pixels={width,height,data:new Uint8ClampedArray(width*height*4)};
 const ribbon={x:110,y:24,width:64,height:24};
 const stripe=(x,y,w,h)=>{for(let yy=y;yy<y+h;yy++)for(let xx=x;xx<x+w;xx++)pixels.data.fill(255,(yy*width+xx)*4,(yy*width+xx+1)*4)};
 for(const side of ['before','after']){
  pixels.data.fill(0);
  const start=side==='before'?61:190;
  for(const x of [0,7,14,20,26])stripe(start+x,32,3,8);
  stripe(side==='before'?37:235,30,5,9);
  const box=adjacentClockBox(pixels,ribbon,side);
  assert(box && box.x<=start && box.x+box.width>=start+28);
  assert(box.width<38,'the separated text beyond the clock is excluded');
  pixels.data.fill(255);
  assert.equal(adjacentClockBox(pixels,ribbon,side),undefined);
 }
 for(const text of ['44:1','44:67','TEAM 44:12','151:00','L4:02'])assert.equal(recognisedClockField({text,confidence:99}),undefined);
 assert.equal(recognisedClockField({text:'44:12',confidence:40}),undefined);
 assert.equal(recognisedClockField({text:'044:12',confidence:96}),'44:12');
});


test('football scoreboard polling accelerates clear reads, yields to slow OCR, and respects the setting', async () => {
 const h=producer();
 await h.sample('HAL 0-0 MAR 11:00',{ocrMs:500});
 assert.equal(h.delay(),3000);
 await h.sample('HAL 0-0 MAR 11:10',{ocrMs:1600});
 assert.equal(h.delay(),6400);
 await h.sample('HAL 0-0 MAR 11:20',{ocrMs:3000});
 assert.equal(h.delay(),10000);
 h.gate(false);
 await h.sample('HAL 0-0 MAR 11:30',{ocrMs:300});
 assert.equal(h.delay(),10000);
});

test('speech-covered polls preserve the two-frame score check and rest when the board disappears',async()=>{
 const h=producer({relaxedPolling:()=>true});
 await h.sample('HAL 0-0 MAR 12:00');assert.equal(h.delay(),12_000);
 await h.sample('HAL 0-0 MAR 12:10');assert.equal(h.delay(),12_000);
 await h.sample('HAL 0-1 MAR 12:20');assert.equal(h.delay(),1_400);
 await h.sample('HAL 0-1 MAR 12:30');assert.equal(h.delay(),12_000);
 assert.equal(h.cues.length,1);
 await h.sample('');assert.equal(h.delay(),20_000);
});

test('while the score watch follows the ribbon, healthy speech does not rest the samples',async()=>{
 let watching=true;
 const watched=producer({relaxedPolling:()=>true,ribbonWatch:()=>watching}),ordinary=producer();
 for(const frame of ['HAL 0-0 MAR 12:00','HAL 0-0 MAR 12:10','HAL 0-0 MAR 12:20','','']){
  await watched.sample(frame);await ordinary.sample(frame);
  assert.equal(watched.delay(),ordinary.delay(),frame||'an unread board');
  assert(watched.delay()<=10_000);
 }
 watching=false;
 await watched.sample('');assert.equal(watched.delay(),20_000,'without the watch the rest returns');
});

test('football polling counts OCR work once and gives a slow laptop time between reads', async () => {
 const h=producer({relaxedPolling:()=>true,ribbonWatch:()=>true});
 await h.sample('HAL 0-0 MAR 12:00',{ocrMs:1_500});
 assert.equal(h.delay(),4_500,'six seconds from the start of the previous frame');
 await h.sample('HAL 0-0 MAR 12:10',{ocrMs:3_000});
 assert.equal(h.delay(),7_000,'ten seconds from the start of the previous frame');
 await h.sample('',{ocrMs:9_000});
 assert.equal(h.delay(),7_000,'a slow read still leaves idle time for streaming');
 h.reader.enable(false);
});

test('a plausible first change earns one faster confirmation sample', async () => {
  const h = producer();
  await h.sample('HAL 0-0 MAR 12:00');
  assert.equal(h.delay(), 3_000);
  await h.sample('HAL 0-0 MAR 12:10');
  assert.equal(h.delay(), 3_000);
  await h.sample('HAL 1-0 MAR 12:20', { ocrMs: 850 });
  assert.equal(h.delay(), 1_700);
  assert.deepEqual(h.cues, []);
  await h.sample('');
  assert.equal(h.delay(), 3_000);
  await h.sample('HAL 1-0 MAR 12:40');
  await h.sample('HAL 1-0 MAR 12:50');
  assert.deepEqual(h.cues, []);

  await h.sample('HAL 1-1 MAR 12:50');
  assert.equal(h.delay(), 3_000, 'a frozen clock does not earn a faster read');
  await h.sample('HAL 1-1 MAR 13:00');
  await h.sample('HAL 1-2 MAR 13:10');
  assert.equal(h.delay(), 1_400);
  await h.sample('HAL 1-2 MAR 13:20');
  assert.equal(h.delay(), 3_000);
  assert.deepEqual(h.cues, [[70_000, 80_000, 90_000, scoreChange(1, 1, 1, 2)]]);
  h.reader.enable(false);
});


test('a neutral gap can report the independently confirmed screen score without claiming a video', async () => {
  const readings = [];
  const h = producer({ onScreenScore: (...args) => readings.push(args) });
  for (const line of ['HAL 0-0 MAR 44:00', 'HAL 0-0 MAR 44:10', '', 'HAL 0-1 MAR 44:30', 'HAL 0-1 MAR 44:40', 'HAL 0-1 MAR 44:50']) await h.sample(line);
  assert.deepEqual(h.cues, []);
  assert.deepEqual(readings, [[{ home: 'HAL', away: 'MAR', homeGoals: 0, awayGoals: 1, minute: 44, second: 40 }, 10_000, 40_000]]);
  h.reader.enable(false);
});

test('a strict video transition has priority and never adds a score-only post', async () => {
  const readings = [];
  const h = producer({ onScreenScore: score => readings.push(score) });
  for (const line of ['HAL 0-0 MAR 44:00', 'HAL 0-0 MAR 44:10', 'HAL 0-1 MAR 44:20', 'HAL 0-1 MAR 44:30']) await h.sample(line);
  assert.equal(h.cues.length, 1);
  assert.deepEqual(readings, []);
  h.reader.enable(false);
});

test('a score-only post still requires trustworthy pairs in one source passage', async () => {
  const old = ['HAL 0-0 MAR 44:00', 'HAL 0-0 MAR 44:10'];
  for (const [label, middle, end] of [
    ['replay', ['ACTION REPLAY'], ['HAL 0-1 MAR 44:30','HAL 0-1 MAR 44:40']],
    ['conflicting teams', ['BAY 0-1 ROM 44:20'], ['HAL 0-1 MAR 44:30','HAL 0-1 MAR 44:40']],
    ['conflicting clock', ['HAL 0-0 MAR 77:20'], ['HAL 0-1 MAR 44:30','HAL 0-1 MAR 44:40']],
    ['metrics board', ['CORNERS HAL 0-1 MAR 44:20'], ['HAL 0-1 MAR 44:30','HAL 0-1 MAR 44:40']],
    ['score jump', [''], ['HAL 0-2 MAR 44:30','HAL 0-2 MAR 44:40']],
    ['frozen changed pair', [''], ['HAL 0-1 MAR 44:30','HAL 0-1 MAR 44:30']],
    ['long break', Array(7).fill(''), ['HAL 0-1 MAR 45:30','HAL 0-1 MAR 45:40']],
  ]) {
    const readings = [];
    const h = producer({onScreenScore: score => readings.push(score)});
    for(const line of [...old,...middle,...end]) await h.sample(line);
    assert.deepEqual(readings, [], label);
    h.reader.enable(false);
  }
});


test('an established board keeps its low-duty poll through a brief blank and rechecks a changed score promptly',async()=>{
  const seen = [];
  const h=producer({onScreenScore:score=>seen.push(score)});
  await h.sample('HAL 0-0 MAR 44:00');
  await h.sample('HAL 0-0 MAR 44:10');
  await h.sample('');
  await h.sample('');
  assert.equal(h.delay(),3000,'a 20-second blank formerly fell back to a ten-second poll');
  await h.sample('HAL 0-1 MAR 44:40');
  assert.equal(h.delay(),1400,'first returning changed reading gets an early check');
  await h.sample('HAL 0-1 MAR 44:50');
  assert.equal(seen.length,1);assert.equal(h.cues.length,0);assert.equal(h.delay(),3000);
  for(let n=0;n<4;n++)await h.sample('');
  assert.equal(h.delay(),10000,'longer gaps rest the laptop');
  h.reader.enable(false);
});


function deliveryHarness() {
  let now = 0;
  const timers = new Set(), offers = [], posts = [];
  const delivery = createScoreHighlightDelivery(() => now,
    fn => { timers.add(fn); return fn; }, timer => timers.delete(timer));
  const tick = () => new Promise(resolve => setImmediate(resolve));
  const start = (name, {eligible = () => true, write = () => posts.push(name), admit = true} = {}) =>
    delivery.start(eligible, now + 30_000, write, (current, outcome) => {
      offers.push({name, current, ...outcome}); return admit;
    });
  return {start, offers, posts, tick, delivery, expire() { now += 30_000; for (const timer of [...timers]) timer(); }};
}

test('only a committed caption suppresses score text, and a timed-out export can never also publish', async () => {
  for (const result of ['refused', 'unavailable', 'timeout', 'committed']) {
    const h = deliveryHarness();
    h.start('0–1', {admit:result !== 'refused'});
    const clip = h.offers[0];
    if (result === 'timeout') h.expire();
    if (result === 'committed') clip.committed();
    clip.unavailable(); clip.committed(); h.expire();
    await h.tick();
    assert.equal(clip.current(), false);
    assert.deepEqual(h.posts, result === 'committed' ? [] : ['0–1'], result);
  }
});

test('rapid distinct scores keep both offers valid until each clip commits or expires', async () => {
  for(const firstResult of ['committed','unavailable']){
    const h = deliveryHarness();
    h.start('0–1');
    h.start('1–1');
    const [first,second]=h.offers;
    assert.equal(first.current(),true);
    assert.equal(second.current(),true);
    first[firstResult]();
    assert.equal(first.current(),false);
    assert.equal(second.current(),true);
    second.committed();
    h.expire(); await h.tick();
    assert.deepEqual(h.posts,firstResult==='committed'?[]:['0–1']);
  }
});

test('retired capture, consent and a newly detected ad fence both late video and score text', async () => {
  for (const reason of ['reset','ineligible']) {
    const h = deliveryHarness(); let valid = true;
    h.start('0–1', {eligible:() => valid});
    if (reason === 'reset') h.delivery.reset(); else valid = false;
    assert.equal(h.offers[0].current(), false);
    h.offers[0].unavailable(); h.expire(); await h.tick();
    assert.deepEqual(h.posts, []);
  }
});

test('after play cuts away a watched ribbon can be checked sooner, bounded by measured OCR work',async()=>{
  let recent=false;
  const h=producer({ribbonWatch:()=>true,recentPlayBreak:()=>recent});
  await h.sample('',{ocrMs:900});assert.equal(h.delay(),9100);
  recent=true;
  await h.sample('',{ocrMs:900});assert.equal(h.delay(),3100);
  await h.sample('',{ocrMs:1500});assert.equal(h.delay(),4500);
  await h.sample('',{ocrMs:3000});assert.equal(h.delay(),7000);
  recent=false;
  await h.sample('',{ocrMs:900});assert.equal(h.delay(),9100);
  h.reader.enable(false);
  const inactive=producer({ribbonWatch:()=>false,recentPlayBreak:()=>true});
  await inactive.sample('');assert.equal(inactive.delay(),10_000);
  inactive.reader.enable(false);
});
