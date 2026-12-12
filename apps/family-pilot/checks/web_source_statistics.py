"""Predeclared four-receiver playback comparison for ADR-140.

One sample is a pair of rooms. Viewers share the uplink and measurements in
successive seconds are correlated. Neither is an independent replicate.
"""
from itertools import combinations
from math import comb, fsum, isfinite, sqrt
from statistics import mean, median, stdev

PAIRS = 8
INTERVALS = 119  # 120 observations, starting at sample zero
VIEWERS = tuple(f'viewer-{i}' for i in range(1, 5))
HARM_METRICS = ('frozenPercent', 'withoutPicturePercent')
ALPHA = 0.05 / len(HARM_METRICS)
T975_DF7 = 2.364624251593


def require(ok, message):
    if not ok:
        raise ValueError(message)


def playback(room):
    """Centred on time visibly interrupted. Count opening time only in the guard."""
    people = room['viewers']
    require(set(people) == set(VIEWERS) and set(room['windows']) == {'sharer', *VIEWERS}
            and all(v == [0, INTERVALS] for v in room['windows'].values()),
            'Expected four viewers and a complete common window')
    starts, freezes, longest = [], [], []
    for name in VIEWERS:
        v = people[name]
        start, frozen, peak = v['startup'], v['frozen'], v['longest']
        require(all(type(x) is int for x in (start, frozen, peak, v['withoutPicture']))
                and 0 < start < INTERVALS and 0 <= peak <= frozen <= INTERVALS - start
                and (peak == 0) == (frozen == 0) and v['withoutPicture'] == start + frozen,
                'Incomplete or inconsistent movement measurements')
        starts.append(start)
        freezes.append(frozen)
        longest.append(peak)
    require((room['startup'], room['frozen'], room['longest']) == (max(starts), sum(freezes), max(longest)),
            'Room totals disagree with the viewers')
    possible = INTERVALS * len(people)
    after_start = possible - sum(starts)
    lost = sum(starts) + sum(freezes)
    return dict(frozenPercent=100 * sum(freezes) / after_start,
                withoutPicturePercent=100 * lost / possible,
                movingSecondsPerViewer=(possible - lost) / len(people),
                frozenSecondsPerViewer=mean(freezes), longestSeconds=max(longest),
                worstViewerLostSeconds=max(v['withoutPicture'] for v in people.values()),
                sampledLastStartSeconds=max(starts))


def estimate(differences):
    """Paired t intervals are descriptive. The decision uses assigned run order."""
    require(len(differences) == PAIRS and all(type(x) in (float, int) and isfinite(x) for x in differences),
            'Expected eight finite paired differences')
    avg, sd = mean(differences), stdev(differences)
    radius = T975_DF7 * sd / sqrt(PAIRS)
    return dict(differences=differences, mean=avg, median=median(differences), sd=sd,
                ci95=[avg - radius, avg + radius])


def exact_increase(differences, first):
    """One-sided randomisation p under no effect, including observed assignment and ties.

    Reconstruct the fixed second-minus-first time-slot contrasts. Under the
    sharp null each of the 70 balanced assignments of treatment has equal
    probability. Permuting eight signs independently would use the wrong design.
    """
    require(len(first) == PAIRS and all(type(x) is bool for x in first) and sum(first) == PAIRS // 2
            and len(differences) == PAIRS and all(isfinite(x) for x in differences),
            'Expected four candidate-first and four release-first pairs')
    slots = [-d if early else d for d, early in zip(differences, first)]
    observed = fsum(differences)
    extreme = 0
    for early in combinations(range(PAIRS), PAIRS // 2):
        trial = fsum(-d if i in early else d for i, d in enumerate(slots))
        if trial >= observed - 1e-10:
            extreme += 1
    return extreme / comb(PAIRS, PAIRS // 2)


def judge_pairs(rows):
    require(len(rows) == PAIRS and [r['number'] for r in rows] == list(range(1, PAIRS + 1)),
            'Missing, duplicate or out-of-order room pair')
    require(len({r[arm]['browser'] for r in rows for arm in ('control', 'treatment')}) == 1,
            'Browser changed during measurement')
    first = [r['treatmentFirst'] for r in rows]
    pairs = [(playback(r['control']), playback(r['treatment'])) for r in rows]
    problems, metrics = [], {}
    for key in pairs[0][0]:
        result = estimate([after[key] - before[key] for before, after in pairs])
        result.update(controlMean=mean(before[key] for before, _ in pairs),
                      treatmentMean=mean(after[key] for _, after in pairs))
        if key in HARM_METRICS:
            p = exact_increase(result['differences'], first)
            result['oneSidedHarmP'] = p
            if result['mean'] > 0 and p <= ALPHA:
                reason = ('More playback time frozen after startup' if key == 'frozenPercent'
                          else 'More time without moving picture including startup')
                problems.append(f"{reason} (+{result['mean']:.3f} percentage points, p={p:.5f})")
        metrics[key] = result
    return dict(passed=not problems, status='HOLD' if problems else 'PASS',
                problems=problems, metrics=metrics, oneSidedAlphaPerMetric=ALPHA,
                interpretation='Regression detected' if problems else
                'No regression detected in this screen. This does not establish equivalence.')
