import type { ScreenReading } from './screen-reading';

const MAX_SAMPLE_AGE_MS = 5_000;
const MAX_SAMPLE_GAP_MS = 16_000;
// A text observation can describe the newer board without placing the change in footage.
const MAX_SCREEN_OBSERVATION_GAP_MS = 60_000;
const MAX_CAPTURE_SPAN_MS = 1_000;
const MAX_CAPTURE_MATCHUPS = 8;

export type ScoreChangeReading = {
  home: string;
  away: string;
  fromHome: number;
  fromAway: number;
  toHome: number;
  toAway: number;
};

type Decision = {
  reading?: ScreenReading;
  edge?: 'top' | 'bottom';
  scoreCueLayout?: string;
  blankScoreFrame?: true;
};

type Sample = {
  monoMs: number;
  capturedByMonoMs: number;
  clockMs: number;
  score: NonNullable<ScreenReading['score']>;
  edge: NonNullable<Decision['edge']>;
  layout: string;
};

type Streak = { last: Sample; confirmed: boolean; lastOld?: Sample };
type HighWater = { firstGoals: number; secondGoals: number; total: number };

function continues(previous: Sample, current: Sample, maxGap = MAX_SAMPLE_GAP_MS) {
  const earliestElapsed = current.monoMs - previous.capturedByMonoMs;
  const latestElapsed = current.capturedByMonoMs - previous.monoMs;
  const clockElapsed = current.clockMs - previous.clockMs;
  // Allow display quantisation and some timing variation, while excluding a
  // frozen clock, a backwards clock and jumps to a different match passage.
  return previous.edge === current.edge && previous.layout === current.layout &&
    previous.score.home === current.score.home && previous.score.away === current.score.away &&
    earliestElapsed > 0 && latestElapsed <= maxGap && clockElapsed > 0 &&
    clockElapsed >= 0.65 * earliestElapsed - 1_000 &&
    clockElapsed <= 1.35 * latestElapsed + 1_000;
}

export type ScreenScoreObservation = NonNullable<ScreenReading['score']> & {minute: number; second: number};
export type ReportScreenScore = (score: ScreenScoreObservation, lastOldMs: number, confirmedMs: number) => void;

/** A possible highlight bracket from four consecutive frames in one capture. */
export function createScoreChangeDetector(reportScreenScore?: ReportScreenScore) {
  let lastConfirmed: Sample | undefined;
  let streak: Streak | undefined;
  let lastSampleMonoMs = -Infinity;
  // Preserve confirmed high-water across gaps, scope changes and graphic
  // switches in this capture. Admit no extra matchups once the map fills.
  const highs = new Map<string, HighWater>();

  return {
    awaitingConfirmation() {
      if (streak?.lastOld) return true;
      const sample = streak?.last;
      return !!lastConfirmed && !!sample && !streak?.confirmed &&
        sample.score.homeGoals + sample.score.awayGoals === lastConfirmed.score.homeGoals + lastConfirmed.score.awayGoals + 1;
    },
    hasConfirmedBoard() {
      return lastConfirmed !== undefined;
    },
    resetStreak() {
      lastConfirmed = undefined;
      streak = undefined;
    },
    resetCapture() {
      lastConfirmed = undefined;
      streak = undefined;
      lastSampleMonoMs = -Infinity;
      highs.clear();
    },
    observe(decision: Decision, sampleMonoMs: number, observedMonoMs: number, capturedByMonoMs = sampleMonoMs) {
      const { reading, edge, scoreCueLayout: layout } = decision;
      const score = reading?.score;
      const clock = /^(\d{1,3}):([0-5]\d)$/.exec(reading?.clock ?? '');
      const freshSample = Number.isFinite(sampleMonoMs) && sampleMonoMs >= 0 && sampleMonoMs > lastSampleMonoMs;
      if (!freshSample || !Number.isFinite(observedMonoMs) || observedMonoMs < sampleMonoMs) {
        lastConfirmed = undefined;
        streak = undefined;
        return;
      }
      lastSampleMonoMs = sampleMonoMs;
      if (!Number.isFinite(capturedByMonoMs) || capturedByMonoMs < sampleMonoMs || capturedByMonoMs > observedMonoMs ||
          capturedByMonoMs - sampleMonoMs > MAX_CAPTURE_SPAN_MS || observedMonoMs - sampleMonoMs > MAX_SAMPLE_AGE_MS) {
        lastConfirmed = undefined;
        streak = undefined;
        return;
      }
      if (!score || !edge || !layout || !clock || Number(clock[1]) > 150) {
        if (!decision.blankScoreFrame) lastConfirmed = undefined;
        streak = undefined;
        return;
      }

      const current: Sample = {
        monoMs: sampleMonoMs,
        capturedByMonoMs,
        clockMs: (Number(clock[1]) * 60 + Number(clock[2])) * 1_000,
        score: { ...score },
        edge,
        layout,
      };
      // Only an unreadable frame or a delay may separate the two stable pairs.
      // A new layout, clock discontinuity or incompatible score clears the anchor.
      if (lastConfirmed) {
        const homeDelta = score.homeGoals - lastConfirmed.score.homeGoals;
        const awayDelta = score.awayGoals - lastConfirmed.score.awayGoals;
        if (!continues(lastConfirmed, current, MAX_SCREEN_OBSERVATION_GAP_MS) ||
            homeDelta < 0 || awayDelta < 0 || homeDelta + awayDelta > 1) lastConfirmed = undefined;
      }
      const prior = streak;
      streak = { last: current, confirmed: false };
      if (!prior || !continues(prior.last, current)) return;
      const homeChange = score.homeGoals - prior.last.score.homeGoals;
      const awayChange = score.awayGoals - prior.last.score.awayGoals;
      const total = score.homeGoals + score.awayGoals;
      // Use team order only for the observation streak. A flipped graphic
      // still shares the earlier highs for both teams.
      const homeFirst = score.home < score.away;
      const matchup = homeFirst ? `${score.home}/${score.away}` : `${score.away}/${score.home}`;
      const firstGoals = homeFirst ? score.homeGoals : score.awayGoals;
      const secondGoals = homeFirst ? score.awayGoals : score.homeGoals;
      const high = highs.get(matchup);
      if (homeChange === 0 && awayChange === 0) {
        const anchor = lastConfirmed;
        lastConfirmed = current;
        const newHigh = high && total > high.total && firstGoals >= high.firstGoals && secondGoals >= high.secondGoals;
        if (high) {
          high.firstGoals = Math.max(high.firstGoals, firstGoals);
          high.secondGoals = Math.max(high.secondGoals, secondGoals);
          high.total = Math.max(high.total, total);
        } else if (highs.size < MAX_CAPTURE_MATCHUPS) {
          highs.set(matchup, { firstGoals, secondGoals, total });
        }
        streak.confirmed = true;
        const observation = { ...score, minute: Math.floor(current.clockMs / 60_000), second: current.clockMs / 1_000 % 60 };
        if (prior.lastOld) {
          // The old frame occurred after its request and the changed frame
          // occurred before its return. Keep that full interval in the cue.
          const reading: ScoreChangeReading = {
            home: score.home,
            away: score.away,
            fromHome: prior.lastOld.score.homeGoals,
            fromAway: prior.lastOld.score.awayGoals,
            toHome: score.homeGoals,
            toAway: score.awayGoals,
          };
          return {
            lastOldMonoMs: prior.lastOld.monoMs,
            firstChangedMonoMs: prior.last.capturedByMonoMs,
            confirmedMonoMs: current.capturedByMonoMs,
            score: reading, observation,
          };
        }
        if (anchor && newHigh && total === anchor.score.homeGoals + anchor.score.awayGoals + 1) {
          reportScreenScore?.(observation, anchor.monoMs, current.capturedByMonoMs);
        }
        return;
      }
      if (!prior.confirmed || !high || total <= high.total) return;
      const firstChange = homeFirst ? homeChange : awayChange;
      const secondChange = homeFirst ? awayChange : homeChange;
      if ((firstChange === 1 && secondChange === 0 && firstGoals > high.firstGoals) ||
          (firstChange === 0 && secondChange === 1 && secondGoals > high.secondGoals)) {
        streak.lastOld = prior.last;
      }
    },
  };
}
