// Hears a goal in the words of English football commentary (ADR-131). The owner's model: the words place the ball,
// tension builds as it nears the goal, a goal releases it, and the talk that follows (the finish, the scoreline, the
// replay) settles whether it counted. This module scores each moment of the transcript on that shape: what was said
// before it, at it, and in the minute and a half after. It is a hint for choosing footage and can be wrong. It never
// establishes a score. Pure: no audio, no network, no clock of its own. The weights are fitted by
// scripts/goal-tension-bench.mjs on real commentary and are data, in football-goal-tension-weights.mjs.

/** What a commentator says around a goal. No names and no teams, so it does not learn a fixture. */
export const GOAL_TENSION_FAMILIES = {
  scoreVerb: /\b(?:scores|scored|scoring|nets|netted|converts|converted)\b/gi,
  goalWord: /\bgoals?\b(?![ -]?(?:kicks?|keepers?|line|mouth|posts?|area|bound|difference|scorers?|scoring))/gi,
  goalCall: /\b(?:what a goal|great goal|brilliant goal|wonderful goal|super goal|it'?s a goal|gets? (?:his|her|their|the|a) goal|got (?:his|her|their|the) goal|it'?s in\b|he'?s done it|they'?ve done it|that'?s in)\b|\bgoal\s*!/gi,
  net: /\b(?:back of the net|in(?:to)? the (?:back of the )?net|finds? the net|found the net|roof of the net|(?:bottom|top|far|near) corner|(?:fired?|fires|slots?|slotted|tucks?|tucked|heads?|headed|drills?|drilled|strokes?|stroked|sweeps?|swept|steers?|steered|smash(?:es|ed)?|slams?|slammed|pokes?|poked|rolls?|rolled|bundles?|bundled|turns?|turned|stabs?|stabbed|guides?|guided|lash(?:es|ed)?|curls?|curled|bends?|rifles?|rifled|hammers?|hammered|side[- ]?foots?|taps?|tapped|nods?|nodded|prods?|prodded|sticks?|puts?|knocks?|slides?|slid)\b[^.!?]{0,25}\b(?:home|in(?:to)?(?: the net)?)\b|tap[- ]in|over the line)/gi,
  finish: /\b(?:finish(?:es|ed)?|strike|volley|finishing)\b/gi,
  lead: /\b(?:lead|leads|leading|ahead|in front|advantage|breakthrough|deadlock|opener|opening goal|equali[sz](?:er|es|ed|ing)|level(?:led|s)?|pulls? (?:one|a goal) back|doubles?|cushion|comeback|winner|consolation)\b/gi,
  scoreline: /\b\d\s?[-–]\s?\d\b|\b(?:one|two|three|four|five|six|1|2|3|4|5|6)[- ](?:nil|nothing|zero|one|two|three|four|all|apiece)\b|\b(?:makes? it|it'?s now|that'?s) (?:\d|one|two|three|four|five)\b|\b(?:two|three|four|five|2|3|4|5) up\b/gi,
  tally: /\b(?:first|second|third|fourth|fifth|\d+(?:st|nd|rd|th)|another)\b[^.!?]{0,30}\bgoals?\b|\bgoals?\b[^.!?]{0,12}\b(?:of the|this|for the|in (?:his|her|the|\d+|as many|all))\b[^.!?]{0,20}\b(?:season|campaign|club|games?|match(?:es)?|appearances?|competitions?|starts?|year)\b|\b(?:hat[- ]trick|brace|on the score ?sheet|off the mark|his account|top scorer|leading (?:goal ?)?scorer)\b/gi,
  praise: /\b(?:what a|brilliant|wonderful|fantastic|superb|magnificent|terrific|lovely|beautiful|incredible|unbelievable|stunning|sensational|sublime|exquisite|emphatic|clinical|delightful|outstanding|special|magic(?:al)?)\b/gi,
  celebrate: /\b(?:celebrat\w+|delight(?:ed)?|jubilant|mobbed|erupts?|erupted|goes? wild|going wild|pandemonium|ecstatic|roar|bedlam|scenes)\b/gi,
  keeperBeaten: /\b(?:no chance|helpless|stranded|beaten|beats? (?:the )?(?:goal)?keeper|past (?:the )?(?:goal)?keeper|past \w+ (?:and )?in|couldn'?t keep it out|wrong[- ]footed|through (?:his|the) legs|nutmeg\w*|can'?t stop it|couldn'?t stop it|picks? (?:it|the ball) out of)\b/gi,
  assist: /\b(?:assists?|set up by|laid (?:it )?on|great ball|lovely ball|wonderful ball|delivery|unselfish|squares? it|cut[- ]?back|pulled it back|picks? (?:him|her) out)\b/gi,
  defending: /\b(?:defending|marking|unmarked|ball[- ]watching|caught out|at fault|should (?:have )?do(?:ne)? better|too easy|(?:poor|awful|sloppy|shocking|terrible) (?:defending|goal|mistake)|mistake|error|punished|made (?:them|him) pay|deserve[sd]?|deserved)\b/gi,
  miss: /\b(?:saves?|saved|wide|over the (?:cross)?bar|off target|(?:off|against|hits?|hit|struck) the (?:post|bar|crossbar|woodwork|upright)|blocked|just over|inches|should (?:have|be) scor\w+|chance gone|miss(?:es|ed)?|so close|nearly|almost|goal[- ]kick|corner|clear(?:ed|s|ance)|tips?|tipped|parr(?:y|ies|ied)|held|gathers?|claims?)\b/gi,
  ruling: /\b(?:offside|flag|disallowed|ruled out|no goal|won'?t count|doesn'?t count|not going to count|chalked off|var\b|handball|whistle had gone|free[- ]kick)\b/gi,
  restart: /\b(?:kicks? off|kick[- ]off|restarts?|back under ?way|under ?way again|centre circle|center circle|get (?:us|the game) (?:back )?(?:under ?way|going again)|resumes?)\b/gi,
  buildUp: /\b(?:cross(?:es|ed)?|corner|free[- ]kick|box|area|shot|shoots?|chance|through|one[- ]on[- ]one|penalty|edge of|opening|breaks?|counter|in behind|space|forward|danger\w*|attack\w*)\b/gi,
  past: /\b(?:last (?:season|week|year|time|month|game|match)|years? ago|earlier|previously|in \d{4}|back then|career|history|record)\b/gi,
  exclaim: /!|\boh+\b|\bwow\b|\byes\b/gi,
};
const KEYS = Object.keys(GOAL_TENSION_FAMILIES);
/** The families, then the first time a scoreline is spoken in the programme. */
export const GOAL_TENSION_NAMES = [...KEYS, 'novelScore'];
/** Before, at and after the moment, in milliseconds from it. A line counts in the window that holds its start. */
export const GOAL_TENSION_WINDOWS = [['pre', -20_000, -2_000], ['call', -2_000, 14_000], ['after', 14_000, 50_000], ['late', 50_000, 90_000]];
/** A provisional call needs the first fourteen seconds; a confirmed one waits for the talk that follows. */
export const GOAL_TENSION_STAGES = {provisional: ['pre', 'call'], confirmed: ['pre', 'call', 'after', 'late']};
export const GOAL_TENSION_STEP_MS = 2_000, GOAL_TENSION_PEAK_STEPS = 8, GOAL_TENSION_REFRACTORY_MS = 40_000;
const KEEP_MS = 240_000, LEAD_IN_MS = 20_000, MATCH_MS = 40_000;
const stageEnd = stage => GOAL_TENSION_WINDOWS.find(w => w[0] === GOAL_TENSION_STAGES[stage].at(-1))[2];
/** A ruling that takes a goal away. Wording a commentator uses once the decision is known. */
const overturned = /\b(?:no goal|disallowed|ruled (?:it )?out|chalked off|(?:won'?t|will not|doesn'?t|does not|isn'?t going to|not going to) count|(?:flag(?:'s| is| has| was)? (?:gone )?up|flagged)\b[^.!?]{0,40}\b(?:offside|count|goal)|goal\b[^.!?]{0,25}\boffside|offside\b[^.!?]{0,25}\bgoal)\b/i;

const NUM = {nil: 0, nothing: 0, zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7};
const SCORE = /\b(\d|one|two|three|four|five|six|seven)\s?(?:[-–]|\bto\b)?\s?(\d|nil|nothing|zero|one|two|three|four|five|six)\b(?!\s*(?:minutes?|yards?|games?|years?|times?|points?|men|players|seconds|of\b|or\b))/gi;
/** Scorelines spoken in a line, as 'high-low', so that 2-1 and 1-2 are the same state of the match. */
export function spokenScorelines(text) {
  const found = []; SCORE.lastIndex = 0; let m;
  while ((m = SCORE.exec(text))) {
    if (!/[-–]/.test(m[0]) && !/\b(?:nil|nothing|zero|to)\b/i.test(m[0])) continue;
    const a = NUM[m[1].toLowerCase()] ?? +m[1], b = NUM[m[2].toLowerCase()] ?? +m[2];
    found.push(Math.max(a, b) + '-' + Math.min(a, b));
  }
  return found;
}
/** How often each family is heard in one line, and how many words it has. */
export function goalTensionCounts(text) {
  const t = String(text).replace(/[’]/g, "'"), counts = {};
  for (const k of KEYS) { const re = GOAL_TENSION_FAMILIES[k]; re.lastIndex = 0; let n = 0; while (re.exec(t)) n++; if (n) counts[k] = n; }
  counts.words = t.split(/\s+/).filter(Boolean).length;
  return counts;
}
/** Lines in the order heard, each with its counts. Marks the first time a scoreline is spoken. */
export function goalTensionLines(segments) {
  const seen = new Set();
  return segments.map(s => {
    const counts = goalTensionCounts(s.text); let novel = 0;
    for (const k of spokenScorelines(s.text)) if (!seen.has(k)) { seen.add(k); novel++; }
    if (novel) counts.novelScore = novel;
    return {startMs: s.startMs, text: s.text, counts};
  });
}
/** The evidence at one moment: each family heard in each window (0 to 1), how full of speech the window was, and
 * which families were heard together. `from` is an index at or before the first line that can matter. */
export function goalTensionEvidence(lines, atMs, stage, from = 0) {
  const single = [], on = [];
  for (const name of GOAL_TENSION_STAGES[stage]) {
    const [, a, b] = GOAL_TENSION_WINDOWS.find(w => w[0] === name), sum = {}; let words = 0;
    for (let i = from; i < lines.length; i++) {
      const line = lines[i];
      if (line.startMs < atMs + a) continue;
      if (line.startMs >= atMs + b) break;
      words += line.counts.words;
      for (const k of GOAL_TENSION_NAMES) if (line.counts[k]) sum[k] = (sum[k] ?? 0) + line.counts[k];
    }
    for (const k of GOAL_TENSION_NAMES) if (sum[k]) { single.push([name + '.' + k, Math.min(3, sum[k]) / 3]); on.push(name + '.' + k); }
    single.push([name + '.words', Math.min(1, words / ((b - a) / 1000 * 3.5))]);
  }
  const pairs = [];
  for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) pairs.push(on[i] + '&' + on[j]);
  return {single, pairs};
}
/** The score of a moment for a stage: a weighted sum of its evidence. Higher is more like a goal. */
export function goalTensionScore(weights, lines, atMs, stage, from = 0) {
  const w = weights[stage], {single, pairs} = goalTensionEvidence(lines, atMs, stage, from);
  let z = w.bias;
  for (const [k, v] of single) z += (w.single[k] ?? 0) * v;
  for (const k of pairs) z += w.pairs[k] ?? 0;
  return z;
}
/** Which scored moments are reported: at or above the threshold, the highest for sixteen seconds either side (the
 * earlier of two equals), and not within forty seconds after another report. `scores` is [atMs, score] in order. */
export function goalTensionPeaks(scores, threshold) {
  const out = [];
  for (let i = 0; i < scores.length; i++) {
    const [at, z] = scores[i];
    if (z < threshold) continue;
    let peak = true;
    for (let j = Math.max(0, i - GOAL_TENSION_PEAK_STEPS); j < Math.min(scores.length, i + GOAL_TENSION_PEAK_STEPS + 1) && peak; j++)
      if (scores[j][1] > z || (scores[j][1] === z && j < i)) peak = false;
    if (peak && !(out.length && at - out.at(-1).atMs < GOAL_TENSION_REFRACTORY_MS)) out.push({atMs: at, score: z});
  }
  return out;
}

/** One instance per capture. `observe` takes transcript lines on the programme clock; `advance` says how far the
 * transcript is complete. Reports, once each:
 *  - provisional: the words at this moment sound like a goal. About thirty seconds after it. Worth cutting footage for.
 *  - confirmed: the minute and a half that followed sounds like a goal was scored. Carries the provisional it settles, if any.
 *  - overturned: a provisional call followed by a ruling against it (offside, no goal, ruled out).
 *  - unconfirmed: a provisional call that the following talk did not bear out. Often a chance or a save.
 * Every report is a reading of recognised speech. None of them is a score. */
export function createGoalTension(options) {
  const {weights, thresholds, onEvent} = options;
  const pEnd = stageEnd('provisional'), cEnd = stageEnd('confirmed'), wait = GOAL_TENSION_PEAK_STEPS * GOAL_TENSION_STEP_MS;
  let lines = [], seen = new Set(), nowMs = 0, next = {provisional: LEAD_IN_MS, confirmed: LEAD_IN_MS};
  let scores = {provisional: [], confirmed: []}, done = {provisional: 0, confirmed: 0}, last = {provisional: -Infinity, confirmed: -Infinity};
  let open = [], confirmedAt = [];
  const emit = event => { try { onEvent({...event, detectedAtMs: Math.round(nowMs)}); } catch { /* The listener is an observer. */ } };
  function settle(stage) {
    const list = scores[stage], end = stage === 'provisional' ? pEnd : cEnd;
    // A moment can be judged once the sixteen seconds after it have been scored too.
    for (; done[stage] < list.length; done[stage]++) {
      const i = done[stage], [at, z] = list[i];
      if (i + GOAL_TENSION_PEAK_STEPS >= list.length && nowMs < at + end + wait) break;
      if (z < thresholds[stage]) continue;
      let peak = true;
      for (let j = Math.max(0, i - GOAL_TENSION_PEAK_STEPS); j < Math.min(list.length, i + GOAL_TENSION_PEAK_STEPS + 1) && peak; j++)
        if (list[j][1] > z || (list[j][1] === z && j < i)) peak = false;
      if (!peak || at - last[stage] < GOAL_TENSION_REFRACTORY_MS) continue;
      last[stage] = at;
      if (stage === 'provisional') { open.push({atMs: at, score: z}); emit({stage, atMs: at, score: z}); }
      else {
        const call = open.find(c => Math.abs(c.atMs - at) <= MATCH_MS);
        if (call) open = open.filter(c => c !== call);
        confirmedAt.push(at);
        emit({stage, atMs: at, score: z, ...(call ? {provisionalAtMs: call.atMs} : {})});
      }
    }
  }
  function close() {
    // A provisional call is closed once a confirmation near it can no longer arrive.
    const scored = scores.confirmed.length ? scores.confirmed[done.confirmed - 1]?.[0] ?? -Infinity : -Infinity;
    for (const call of [...open]) {
      if (scored < call.atMs + MATCH_MS) continue;
      open = open.filter(c => c !== call);
      if (confirmedAt.some(at => Math.abs(at - call.atMs) <= MATCH_MS)) continue;
      const ruling = lines.find(l => l.startMs >= call.atMs - 2_000 && l.startMs < call.atMs + cEnd && overturned.test(l.text));
      emit({stage: ruling ? 'overturned' : 'unconfirmed', atMs: call.atMs, score: call.score, provisionalAtMs: call.atMs});
    }
  }
  return {
    observe(segment) {
      const {startMs, endMs, text} = segment ?? {};
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs || typeof text !== 'string' || !text.trim() || text.length > 1_000) return;
      const counts = goalTensionCounts(text); let novel = 0;
      for (const k of spokenScorelines(text)) if (!seen.has(k)) { seen.add(k); novel++; }
      if (novel) counts.novelScore = novel;
      const line = {startMs, text, counts};
      let i = lines.length; while (i > 0 && lines[i - 1].startMs > startMs) i--;
      if (lines[i - 1]?.startMs === startMs && lines[i - 1].text === text) return;
      lines.splice(i, 0, line);
    },
    advance(atMs) {
      if (!Number.isFinite(atMs) || atMs < nowMs) return;
      nowMs = atMs;
      for (const stage of ['provisional', 'confirmed']) {
        const end = stage === 'provisional' ? pEnd : cEnd;
        for (; next[stage] + end <= nowMs; next[stage] += GOAL_TENSION_STEP_MS)
          scores[stage].push([next[stage], goalTensionScore(weights, lines, next[stage], stage)]);
        settle(stage);
      }
      close();
      // Keep what a later judgement can still read.
      const floor = nowMs - KEEP_MS;
      if (lines.length && lines[0].startMs < floor - 60_000) lines = lines.filter(l => l.startMs >= floor);
      for (const stage of ['provisional', 'confirmed']) {
        const drop = scores[stage].findIndex(s => s[0] >= floor), cut = Math.min(drop < 0 ? 0 : drop, Math.max(0, done[stage] - GOAL_TENSION_PEAK_STEPS - 1));
        if (cut > 64) { scores[stage] = scores[stage].slice(cut); done[stage] -= cut; }
      }
      confirmedAt = confirmedAt.filter(at => at >= floor);
    },
    stats: () => ({lines: lines.length, open: open.length}),
  };
}
