import importlib.util
from pathlib import Path
import unittest

MODULE = Path(__file__).resolve().parents[2]/'apps/family-pilot/checks/web_source_statistics.py'
spec = importlib.util.spec_from_file_location('web_source_statistics', MODULE)
stats = importlib.util.module_from_spec(spec)
spec.loader.exec_module(stats)


def room(start, frozen):
    v = dict(startup=start, frozen=frozen, longest=frozen, withoutPicture=start + frozen)
    return dict(startup=start, frozen=4 * frozen, longest=frozen, browser='same',
                windows={k:[0,119] for k in ('sharer', *stats.VIEWERS)},
                viewers={k:v.copy() for k in stats.VIEWERS})


def experiment(start=40, frozen=5):
    return [dict(number=i, treatmentFirst=i in (2,3,5,8),
                 control=room(40,5), treatment=room(start,frozen)) for i in range(1,9)]


class Playback(unittest.TestCase):
    def test_equal_and_isolated_variation(self):
        rows = experiment()
        result = stats.judge_pairs(rows)
        self.assertTrue(result['passed'])
        self.assertEqual(result['metrics']['frozenPercent']['oneSidedHarmP'], 1)
        rows[2]['treatment'] = room(40,60)
        isolated = stats.judge_pairs(rows)
        self.assertTrue(isolated['passed'])
        self.assertEqual(isolated['metrics']['longestSeconds']['differences'][2], 55)

    def test_trials_are_whole_rooms(self):
        self.assertAlmostEqual(stats.playback(room(39,8))['frozenPercent'], 10)
        s = stats.estimate([1,2,3,4,5,6,7,8])
        self.assertAlmostEqual(s['sd'], 6**.5)
        self.assertAlmostEqual(s['ci95'][1], 6.54782467)
        with self.assertRaises(ValueError):
            stats.estimate([0]*32)

    def test_earlier_start_does_not_hide_more_interruptions(self):
        result = stats.judge_pairs(experiment(25,12))
        self.assertFalse(result['passed'])
        self.assertEqual(len(result['problems']), 1)
        self.assertIn('frozen', result['problems'][0])
        self.assertEqual(result['metrics']['frozenPercent']['oneSidedHarmP'], 1/70)
        self.assertGreater(result['metrics']['movingSecondsPerViewer']['mean'], 0)

    def test_later_start_cannot_buy_a_pass(self):
        self.assertTrue(stats.judge_pairs(experiment(43,1))['passed'])
        hidden = stats.judge_pairs(experiment(60,0))
        self.assertFalse(hidden['passed'])
        self.assertEqual(len(hidden['problems']), 1)
        self.assertIn('including startup', hidden['problems'][0])

    def test_order_effect_is_not_regression(self):
        rows = experiment()
        for row in rows:
            row['treatment' if row['treatmentFirst'] else 'control'] = room(45,18)
        self.assertTrue(stats.judge_pairs(rows)['passed'])

    def test_bad_evidence(self):
        for corrupt in (lambda r:r.pop(), lambda r:r[0].update(number=3),
                        lambda r:r[0].update(treatmentFirst=True),
                        lambda r:r[0]['control'].update(browser='different'),
                        lambda r:r[0]['control']['viewers'].pop('viewer-1'),
                        lambda r:r[0]['control']['viewers']['viewer-2'].update(frozen=-1),
                        lambda r:r[0]['treatment']['windows'].update(sharer=[0,89])):
            rows = experiment()
            corrupt(rows)
            with self.assertRaises(ValueError):
                stats.judge_pairs(rows)
