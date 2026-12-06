// Measures and fits the commentary goal detector (football-goal-tension.mjs, ADR-131) on real matches.
//
// Data, none of it kept in this repository:
//   - SoccerNet-Echoes: Whisper transcripts of broadcast commentary (github.com/SoccerNet/sn-echoes).
//   - SoccerNet-v2 action labels: the time of every goal, shot and kick-off (huggingface.co/datasets/SoccerNet/SN-Labels).
// Only the halves whose commentary was English in the broadcast are used. Both are published for research and
// education; read their terms before using anything fitted here commercially.
//
//   node scripts/goal-tension-bench.mjs fetch  <data-dir>     clone the transcripts, download the labels, build the corpus
//   node scripts/goal-tension-bench.mjs cv     <data-dir>     three-fold check on the tuning matches, by match
//   node scripts/goal-tension-bench.mjs fit    <data-dir>     fit on the tuning matches and write the weights file
//   node scripts/goal-tension-bench.mjs test   <data-dir>     run the shipped detector over the held-out matches
//   node scripts/goal-tension-bench.mjs current <data-dir>    the same measure for the cues in use before ADR-131
//   node scripts/goal-tension-bench.mjs sound  <data-dir> <videos-dir>
//                                                            the sound cue (src/audio-excitement.ts) on the same matches, alone and with the words.
//                                                            Needs ffmpeg and the SoccerNet broadcast videos, which their owners release under a
//                                                            signed agreement: <videos-dir>/<league>/<season>/<match>/1_224p.mkv and 2_224p.mkv.
// A third of the matches (by a hash of the fixture name) are held out and never read by cv or fit.
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  GOAL_TENSION_STAGES, GOAL_TENSION_STEP_MS, createGoalTension, goalTensionEvidence, goalTensionLines, goalTensionPeaks, goalTensionScore,
} from '../football-goal-tension.mjs';

const [command, dataDir] = process.argv.slice(2);
if (!command || !dataDir) { console.error('Usage: node scripts/goal-tension-bench.mjs <fetch|cv|fit|test|current> <data-dir>'); process.exit(2); }
const here = path.dirname(fileURLToPath(import.meta.url)), weightsFile = path.join(here, '..', 'football-goal-tension-weights.mjs');
const echoes = path.join(dataDir, 'sn-echoes', 'Dataset'), labels = path.join(dataDir, 'sn-labels'), corpusFile = path.join(dataDir, 'corpus.json');
const RECOGNISERS = ['whisper_v1', 'whisper_v2', 'whisper_v3'];
/** A report counts for a goal from twenty seconds before it to a minute after. */
const BEFORE_MS = 20_000, AFTER_MS = 60_000;

function walk(dir, out = []) { for (const e of fs.readdirSync(dir, {withFileTypes: true})) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, out); else if (/_asr\.json$/.test(e.name)) out.push(p); } return out; }
async function fetchData() {
  fs.mkdirSync(dataDir, {recursive: true});
  if (!fs.existsSync(echoes)) { const r = spawnSync('git', ['clone', '--depth', '1', 'https://github.com/SoccerNet/sn-echoes.git', path.join(dataDir, 'sn-echoes')], {stdio: 'inherit'}); if (r.status !== 0) process.exit(1); }
  const rel = dir => walk(path.join(echoes, dir)).map(p => path.relative(path.join(echoes, dir), p));
  // A half with no translated copy was English in the broadcast.
  const translated = new Set(rel('whisper_v1_en')), native = rel('whisper_v1').filter(p => !translated.has(p)).sort();
  const corpus = []; let unlabelled = 0;
  for (const p of native) {
    const game = path.dirname(p), half = +path.basename(p)[0], file = path.join(labels, game, 'Labels-v2.json');
    if (!fs.existsSync(file)) {
      const url = 'https://huggingface.co/datasets/SoccerNet/SN-Labels/resolve/main/' + game.split('/').map(encodeURIComponent).join('/') + '/Labels-v2.json';
      const response = await fetch(url);
      if (!response.ok) { unlabelled++; continue; }
      fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, Buffer.from(await response.arrayBuffer()));
    }
    const events = JSON.parse(fs.readFileSync(file, 'utf8')).annotations.filter(a => a.gameTime.startsWith(half + ' -')).map(a => ({label: a.label, ms: +a.position}));
    const segs = {};
    for (const r of RECOGNISERS) { const f = path.join(echoes, r, p); if (fs.existsSync(f)) { const s = JSON.parse(fs.readFileSync(f, 'utf8')).segments; segs[r] = Object.keys(s).sort((a, b) => a - b).map(k => [Math.round(s[k][0] * 1000), Math.round(s[k][1] * 1000), s[k][2]]); } }
    corpus.push({game, half, split: BigInt('0x' + createHash('sha1').update(game).digest('hex')) % 3n === 0n ? 'test' : 'tune', events, segs});
  }
  fs.writeFileSync(corpusFile, JSON.stringify(corpus));
  console.log(`${native.length} English halves, ${unlabelled} without labels, ${corpus.length} kept, ${new Set(corpus.map(c => c.game)).size} matches`);
}
/** Halves of one split as one recogniser heard them. Drops a half where recognition collapsed: little speech, or one line repeated. */
function halves(split, recogniser = 'whisper_v1') {
  return JSON.parse(fs.readFileSync(corpusFile, 'utf8')).filter(h => h.split === split && h.segs[recogniser]).map(h => ({...h, segs: h.segs[recogniser]}))
    .filter(h => h.segs.length >= 150 && new Set(h.segs.map(s => s[2])).size / h.segs.length > 0.6);
}
const goalsOf = h => h.events.filter(e => e.label === 'Goal').map(e => e.ms);
const linesOf = h => goalTensionLines(h.segs.map(s => ({startMs: s[0], text: s[2]})));
function measure(list, detect) {
  let goals = 0, found = 0, other = 0, chances = 0, hours = 0, reports = 0;
  for (const h of list) {
    const g = goalsOf(h), chance = h.events.filter(e => ['Shots on target', 'Shots off target', 'Penalty'].includes(e.label)).map(e => e.ms), d = detect(h);
    goals += g.length; reports += d.length; hours += (h.segs.at(-1)[1] - h.segs[0][0]) / 3.6e6;
    for (const t of g) if (d.some(x => x >= t - BEFORE_MS && x <= t + AFTER_MS)) found++;
    for (const x of d) if (!g.some(t => x >= t - BEFORE_MS && x <= t + AFTER_MS + 30_000)) { other++; if (chance.some(t => x >= t - BEFORE_MS && x <= t + 45_000)) chances++; }
  }
  const perMatch = n => +(n / hours * 1.5).toFixed(2);
  return {halves: list.length, goals, found, recall: +(found / goals).toFixed(3), reports, notGoals: other, notGoalsPerMatch: perMatch(other), ofWhichAtAShot: chances, nothingPerMatch: perMatch(other - chances), precision: +((reports - other) / Math.max(1, reports)).toFixed(3)};
}

// A sparse logistic model with an L1 penalty, fitted by AdaGrad. Small enough to read, and it leaves most pairs at zero.
function rows(list, stage) {
  const X = [], y = []; let k = 0;
  for (const h of list) {
    const lines = linesOf(h), g = goalsOf(h), end = h.segs.at(-1)[1]; let from = 0;
    for (let t = 20_000; t < end; t += GOAL_TENSION_STEP_MS) {
      while (from < lines.length && lines[from].startMs < t - 25_000) from++;
      const goal = g.some(x => Math.abs(t - x) <= 4_000), near = g.some(x => t > x - 30_000 && t < x + 100_000);
      if (!goal && (near || k++ % 3)) continue;
      X.push(goalTensionEvidence(lines, t, stage, from)); y.push(goal ? 1 : 0);
    }
  }
  return {X, y};
}
function fit(list, stage, {l1 = 1e-2, epochs = 10, rate = 0.15} = {}) {
  const {X, y} = rows(list, stage), index = new Map(), id = k => { let i = index.get(k); if (i === undefined) index.set(k, i = index.size); return i; };
  // Single families come first and are not penalised; only the pairs are thinned.
  for (const e of X) for (const [k] of e.single) id(k);
  const plain = index.size, data = X.map(e => [...e.single.map(([k, v]) => [id(k), v]), ...e.pairs.map(k => [id(k), 1])]);
  const w = new Float64Array(index.size), G = new Float64Array(index.size).fill(1e-6); let bias = 0, Gb = 1e-6;
  const positives = y.reduce((a, c) => a + c, 0), weight = (y.length - positives) / positives / 4, order = data.map((_, i) => i);
  let seed = 7; const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let e = 0; e < epochs; e++) {
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    for (const i of order) {
      let z = bias; for (const [j, v] of data[i]) z += w[j] * v;
      const g = (1 / (1 + Math.exp(-z)) - y[i]) * (y[i] ? weight : 1);
      Gb += g * g; bias -= rate * g / Math.sqrt(Gb);
      for (const [j, v] of data[i]) { const gj = g * v; G[j] += gj * gj; const s = rate / Math.sqrt(G[j]), x = w[j] - s * gj, t = j < plain ? 0 : s * l1 * 40; w[j] = x > t ? x - t : x < -t ? x + t : 0; }
    }
  }
  const single = {}, pairs = {};
  for (const [k, i] of index) if (w[i]) (k.includes('&') ? pairs : single)[k] = +w[i].toFixed(3);
  return {bias: +bias.toFixed(3), single, pairs};
}
function scored(h, weights, stage) {
  const lines = linesOf(h), end = h.segs.at(-1)[1], out = []; let from = 0;
  for (let t = 20_000; t < end; t += GOAL_TENSION_STEP_MS) { while (from < lines.length && lines[from].startMs < t - 25_000) from++; out.push([t, goalTensionScore(weights, lines, t, stage, from)]); }
  return out;
}
/** The most goals found at each allowance of other reports per match. */
function curve(pairs, caps) {
  const out = {};
  for (const cap of caps) {
    let best;
    for (let threshold = -3; threshold <= 6; threshold += 0.25) {
      const r = measure(pairs.map(p => p.h), h => goalTensionPeaks(pairs.find(p => p.h === h).scores, threshold).map(x => x.atMs));
      if (r.notGoalsPerMatch <= cap && (!best || r.recall > best.recall)) best = {threshold, recall: r.recall, precision: r.precision};
    }
    out[cap] = best;
  }
  return out;
}
const tuning = () => RECOGNISERS.flatMap(r => halves('tune', r));
const CAPS = {provisional: 4, confirmed: 1};
function crossValidate() {
  const heard = halves('tune'), games = [...new Set(heard.map(h => h.game))].sort(), all = tuning(), result = {};
  for (const stage of Object.keys(GOAL_TENSION_STAGES)) {
    const pairs = [];
    for (let fold = 0; fold < 3; fold++) {
      const held = new Set(games.filter((_, i) => i % 3 === fold)), weights = {[stage]: fit(all.filter(h => !held.has(h.game)), stage)};
      for (const h of heard.filter(h => held.has(h.game))) pairs.push({h, scores: scored(h, weights, stage)});
    }
    result[stage] = curve(pairs, [0.5, 1, 2, 4, 8, 16]);
    console.log(stage, 'goals found at each allowance of other reports per match:'); console.table(result[stage]);
  }
  return result;
}
function run(h, weights) {
  const events = [], detector = createGoalTension({weights, thresholds: weights.thresholds, onEvent: e => events.push(e)}), end = h.segs.at(-1)[1]; let i = 0;
  for (let t = 0; t <= end + 120_000; t += 1_000) {
    while (i < h.segs.length && h.segs[i][1] <= t) { const s = h.segs[i++]; detector.observe({startMs: s[0], endMs: Math.max(s[1], s[0] + 1), text: s[2]}); }
    detector.advance(t);
  }
  return events;
}

if (command === 'fetch') await fetchData();
else if (command === 'cv') crossValidate();
else if (command === 'fit') {
  const cv = crossValidate(), list = tuning(), weights = {};
  for (const stage of Object.keys(GOAL_TENSION_STAGES)) weights[stage] = fit(list, stage);
  weights.thresholds = {provisional: cv.provisional[CAPS.provisional].threshold, confirmed: cv.confirmed[CAPS.confirmed].threshold};
  const matches = new Set(list.map(h => h.game)).size, goals = halves('tune').reduce((n, h) => n + goalsOf(h).length, 0);
  fs.writeFileSync(weightsFile, `// Generated by scripts/goal-tension-bench.mjs fit. Do not edit by hand: refit and review the benchmark instead (ADR-131).\n// Fitted on ${matches} matches (${goals} goals) of English commentary from SoccerNet-Echoes, as three Whisper models heard them.\n// Thresholds: provisional allows about ${CAPS.provisional} other reports a match and confirmed about ${CAPS.confirmed}, by three-fold check on those matches.\nexport const GOAL_TENSION_WEIGHTS = ${JSON.stringify(weights)};\n`);
  console.log('thresholds', weights.thresholds, 'weights', Object.fromEntries(Object.keys(GOAL_TENSION_STAGES).map(s => [s, Object.keys(weights[s].single).length + ' single, ' + Object.keys(weights[s].pairs).length + ' pairs'])));
} else if (command === 'test') {
  const {GOAL_TENSION_WEIGHTS: weights} = await import(weightsFile);
  for (const split of process.argv.includes('--tune') ? ['tune'] : ['test']) for (const recogniser of RECOGNISERS) {
    const list = halves(split, recogniser), events = new Map(list.map(h => [h, run(h, weights)]));
    console.log(`\n${split} matches as ${recogniser} heard them`);
    console.table(Object.fromEntries(['provisional', 'confirmed', 'overturned', 'unconfirmed'].map(stage => [stage, measure(list, h => events.get(h).filter(e => e.stage === stage).map(e => e.atMs))])));
    const delay = [...events.values()].flat().filter(e => e.stage === 'provisional' || e.stage === 'confirmed');
    for (const stage of ['provisional', 'confirmed']) { const d = delay.filter(e => e.stage === stage).map(e => e.detectedAtMs - e.atMs).sort((a, b) => a - b); console.log(stage, 'reported a median', Math.round(d[d.length >> 1] / 1000), 'seconds after the moment'); }
  }
} else if (command === 'current') {
  const {build} = await import('esbuild');
  const load = async file => { const b = await build({entryPoints: [path.join(here, '..', 'src', file)], bundle: true, format: 'esm', platform: 'node', write: false, logLevel: 'silent'}); return import('data:text/javascript;base64,' + Buffer.from(b.outputFiles[0].contents).toString('base64')); };
  const {isGoalEventCue} = await load('goal-event-cue.ts'), {createProgrammeEventFusion} = await load('programme-event-fusion.ts');
  const apart = times => times.sort((a, b) => a - b).filter((t, i, a) => !i || t - a[i - 1] > 45_000);
  const fused = (h, crowd) => {
    const out = [], f = createProgrammeEventFusion({football: true, onEvent: e => { if (e.kind === 'goal') out.push(e.atMs); }}), end = h.segs.at(-1)[1], g = goalsOf(h); let i = 0;
    for (let t = 0; t <= end + 60_000; t += 1_000) {
      while (i < h.segs.length && h.segs[i][1] <= t) { const s = h.segs[i++]; if (s[1] > s[0]) f.observe({kind: 'asr', startMs: s[0], endMs: Math.min(s[1], s[0] + 29_000), text: s[2]}); }
      // No sound is available here. 'ideal' gives the fusion a crowd surge at every real goal and nowhere else, which is the most the sound could add.
      if (crowd === 'ideal') for (const x of g) if (t === Math.ceil((x + 9_000) / 1_000) * 1_000) f.observe({kind: 'crowd', startMs: x - 1_000, endMs: x + 8_000});
      if (crowd === 'constant' && t % 8_000 === 0 && t >= 8_000) f.observe({kind: 'crowd', startMs: t - 8_000, endMs: t - 1});
      f.advance(t);
    }
    return out;
  };
  for (const split of ['tune', 'test']) {
    const list = halves(split);
    console.log(`\n${split} matches as whisper_v1 heard them`);
    console.table({
      'spoken goal cue (isGoalEventCue)': measure(list, h => apart(h.segs.filter(s => isGoalEventCue(s[2])).map(s => s[0]))),
      'fused goal, a crowd surge at every real goal': measure(list, h => fused(h, 'ideal')),
      'fused goal, crowd always loud': measure(list, h => fused(h, 'constant')),
    });
  }
} else if (command === 'sound') {
  const videos = process.argv[4];
  if (!videos) { console.error('Usage: node scripts/goal-tension-bench.mjs sound <data-dir> <videos-dir>'); process.exit(2); }
  const {build} = await import('esbuild');
  const b = await build({entryPoints: [path.join(here, '..', 'src', 'audio-excitement.ts')], bundle: true, format: 'esm', platform: 'node', write: false, logLevel: 'silent'});
  const {createAudioExcitement} = await import('data:text/javascript;base64,' + Buffer.from(b.outputFiles[0].contents).toString('base64'));
  const {GOAL_TENSION_WEIGHTS: weights} = await import(weightsFile), RATE = 16_000, BLOCK = 2_048;
  const surgesOf = h => {
    const file = ['224p.mkv', '720p.mkv', '224p.mp4'].map(n => path.join(videos, h.game, h.half + '_' + n)).find(f => fs.existsSync(f));
    if (!file) return;
    const decoded = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], {maxBuffer: 2 ** 31 - 1});
    if (decoded.status !== 0) { console.error('ffmpeg could not read ' + file); return; }
    const samples = new Float32Array(decoded.stdout.buffer, decoded.stdout.byteOffset, decoded.stdout.byteLength >> 2), surges = [];
    const listener = createAudioExcitement({rate: RATE, onEvent: e => surges.push(e)});
    for (let i = 0; i + BLOCK <= samples.length; i += BLOCK) listener.push(samples.slice(i, i + BLOCK), i / RATE * 1000);
    return surges;
  };
  for (const split of ['tune', 'test']) {
    const list = halves(split).map(h => ({h, surges: surgesOf(h)})).filter(x => x.surges), heard = list.map(x => x.h);
    if (!list.length) { console.log(`\n${split}: no videos found under ${videos}`); continue; }
    const surges = new Map(list.map(x => [x.h, x.surges])), words = new Map(heard.map(h => [h, run(h, weights)]));
    const near = (h, at) => surges.get(h).some(s => s.startMs <= at + 20_000 && s.endMs >= at - 20_000);
    const stage = (h, name) => words.get(h).filter(e => e.stage === name).map(e => e.atMs);
    console.log(`\n${split} matches with sound: ${heard.length} halves`);
    console.table({
      'sound surge alone': measure(heard, h => surges.get(h).map(s => s.startMs)),
      'words, provisional': measure(heard, h => stage(h, 'provisional')),
      'words, provisional, with a surge within 20 s': measure(heard, h => stage(h, 'provisional').filter(at => near(h, at))),
      'words, confirmed': measure(heard, h => stage(h, 'confirmed')),
      'words, confirmed, with a surge within 20 s': measure(heard, h => stage(h, 'confirmed').filter(at => near(h, at))),
      'words confirmed, or provisional with a surge': measure(heard, h => [...new Set([...stage(h, 'confirmed'), ...stage(h, 'provisional').filter(at => near(h, at))])].sort((a, b) => a - b).filter((t, i, a) => !i || t - a[i - 1] > 40_000)),
    });
  }
} else { console.error('Unknown command ' + command); process.exit(2); }
