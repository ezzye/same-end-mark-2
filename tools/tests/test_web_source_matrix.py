import copy
import importlib.util
from pathlib import Path
import unittest
import io
import json
import os
import tempfile
import threading
from contextlib import redirect_stdout
from types import SimpleNamespace
from unittest.mock import MagicMock, patch


DRIVER = Path(__file__).resolve().parents[2] / 'apps/family-pilot/checks/web-source-matrix.py'
spec = importlib.util.spec_from_file_location('web_source_matrix', DRIVER)
matrix = importlib.util.module_from_spec(spec)
spec.loader.exec_module(matrix)


def observation():
    return {
        'startup': 25, 'frozen': 0, 'longest': 0, 'minimumBitrate': 400000, 'meanBitrate': 400000,
        'finalBitrate': 400000, 'uploads': None, 'http': {}, 'hostUplinkBytes': 10000,
        'windows': {'sharer': [0,119], 'viewer-1': [0,119]}, 'hostMediaSequence': 59,
        'viewers': {'viewer-1': {'webBytes': 0, 'appendedWebMediaBytes': 0}},
    }


class ReceiveOnlyBenefitTests(unittest.TestCase):
    def setUp(self):
        self.controls = [observation() for _ in range(3)]
        self.before = self.controls[0]
        self.controls[1].update(hostUplinkBytes=10100, startup=26)
        self.after = copy.deepcopy(self.before)
        self.after.update(uploads={'uploaded':3})
        self.after['viewers']['viewer-1'].update(webBytes=2500, appendedWebMediaBytes=1000)

    def problem(self):
        return matrix.receive_only_problem(self.before, self.after, self.controls)

    def test_positive_freeze_control_still_requires_strict_improvement(self):
        self.before['frozen'] = 7
        self.after.update(frozen=7, hostUplinkBytes=6000, startup=18)
        self.assertIsNotNone(self.problem())
        self.after['frozen'] = 6
        self.assertIsNone(self.problem())

    def test_init_or_download_without_media_appended_cannot_prove_a_benefit(self):
        self.after['hostUplinkBytes'] = 8000
        self.after['viewers']['viewer-1']['appendedWebMediaBytes'] = 0
        self.assertIsNotNone(self.problem())
        self.before['frozen'] = 1
        self.assertIsNotNone(self.problem())
        self.after['viewers']['viewer-1']['appendedWebMediaBytes'] = 1200
        self.after['uploads'] = None
        self.assertIsNotNone(self.problem())

    def test_zero_floor_stays_zero_even_if_other_control_had_freezes(self):
        self.controls[1]['frozen'] = 5
        self.after.update(frozen=1, hostUplinkBytes=5000)
        self.assertIsNotNone(self.problem())

    def test_net_offload_must_exceed_the_full_control_range(self):
        for value in (10000, 9901, 9900):
            with self.subTest(value=value):
                self.after['hostUplinkBytes'] = value
                self.assertIsNotNone(self.problem())
        self.after['hostUplinkBytes'] = 9899
        self.assertIsNone(self.problem())

    def test_earlier_start_is_measured_beyond_spread_on_equivalent_paths(self):
        self.after.update(startup=24, hostUplinkBytes=10100)
        self.assertIsNotNone(self.problem())
        self.after['startup'] = 23
        self.assertIsNone(self.problem())
        self.after['hostUplinkBytes'] = 10101
        self.assertIsNotNone(self.problem())

    def test_shorter_runs_or_lower_quality_cannot_buy_an_efficiency_pass(self):
        self.after.update(hostUplinkBytes=7000)
        for field in ('minimumBitrate', 'meanBitrate', 'finalBitrate', 'hostMediaSequence'):
            with self.subTest(field=field):
                self.after[field] -= 1
                self.assertIsNotNone(self.problem())
                self.after[field] += 1
        self.after['windows']['viewer-1'][1] -= 1
        self.assertIsNotNone(self.problem())
        self.after['windows']['viewer-1'][1] += 1
        self.controls[2]['windows']['sharer'][0] += 1
        self.assertIsNotNone(self.problem())

    def test_metrics_keep_host_put_cost_and_exclude_init_from_appended_media(self):
        def tick(second, **extra):
            return dict(second=second, frames=second+1, paused=False, fromHost=200,
                        fromViewers=0, fromWeb=1218, decodedAudio=4000, **extra)
        host = [tick(i, uplinkSent=1000+i*200, mediaSequence=i,
                     picture={'appliedTargetBitsPerSecond':400000}) for i in range(3)]
        host[-1]['webSource'] = {'upload':{'uploaded':1,'bytes':1100}}
        viewer = [tick(i, appendedWebMediaBytes=0) for i in range(3)]
        run = {'browserClosed':True, 'browser':'test', 'bundleSha256':'test',
               'withSound':True, 'sound':{'additionalDecodedAudioBytes':1001}, 'errors':[],
               'settings':{'viewers':1}, 'people':{'sharer':{'samples':host}, 'viewer-1':{'samples':viewer}}}
        row = matrix.metrics(run)
        self.assertEqual(row['hostUplinkBytes'], 1400, 'total shaped egress already includes Bunny PUTs')
        self.assertEqual(row['windows'], {'sharer':[0,2], 'viewer-1':[0,2]})
        self.assertEqual(row['viewers']['viewer-1']['appendedWebMediaBytes'], 0)
        self.assertEqual(row['viewers']['viewer-1']['webBytes'], 1218)
        host.pop(1)
        with self.assertRaisesRegex(ValueError, 'host'):
            matrix.metrics(run)

    def test_screen_needs_all_three_controls_to_assess_startup_and_traffic(self):
        self.after.update(startup=42, hostUplinkBytes=17000)
        self.assertIsNone(matrix.receive_only_pair_problem(self.before,self.after))
        self.after['viewers']['viewer-1']['appendedWebMediaBytes'] = 0
        self.assertIsNotNone(matrix.receive_only_pair_problem(self.before,self.after))

    def test_first_pair_stops_further_work_and_confirms_immediate_cleanup(self):
        with tempfile.TemporaryDirectory() as directory:
            app = Path(directory)
            (app/'dist').mkdir()
            (app/'checks').mkdir()
            (app/'dist/app.js').write_bytes(b'test')
            (app/'checks/stream-lab.mjs').write_bytes(b'harness')
            browser = app/'test-browser'
            browser.write_bytes(b'test')
            out = app/'output'
            args = SimpleNamespace(error_pull_base=None,phase='live',browser=browser,reference=None,out=out,
                                   room=['receive','connection-refused'], screen_first_pair=True)
            names = []
            def invoke(command, **kwargs):
                if command[1].endswith('stream-lab.mjs'):
                    name = command[command.index('--name')+1]
                    names.append(name)
                    data = copy.deepcopy(self.after if name.endswith('on') else self.before)
                    data['bundleSha256'] = matrix.digest(app/'dist/app.js')
                    data['viewers']['viewer-1']['appendedWebMediaBytes'] = 0
                    (out/('stream-lab-'+name+'.json')).write_text(json.dumps(data))
                    return SimpleNamespace(returncode=0)
                result = {'remaining':0} if command[1].endswith('cleanup.mjs') else {
                    'oldestAgeSeconds':None, 'seen':0, 'failed':0}
                return SimpleNamespace(returncode=0,stdout=json.dumps(result))
            wait = threading.Event.wait
            def no_retention_wait(event,timeout=None):
                self.assertNotEqual(timeout,600,'early hold should clean its prefix immediately')
                return wait(event,timeout)
            with patch.object(matrix,'APP',app), patch.object(matrix.sys,'platform','darwin'), \
                 patch.object(matrix.socket,'socket',return_value=MagicMock()), \
                 patch.object(matrix.subprocess,'check_output',return_value='a'*40), \
                 patch.object(matrix.subprocess,'run',side_effect=invoke), patch.object(matrix,'metrics',side_effect=lambda data:data), \
                 patch.dict(os.environ,{'WEB_SOURCE_SECRET':'synthetic'}), \
                 patch.object(threading.Event,'wait',no_retention_wait), redirect_stdout(io.StringIO()):
                self.assertEqual(matrix.run_matrix(args),1)
            self.assertEqual(names,['receive-1-off','receive-1-on'])
            verdict = json.loads((out/'verdict-connection-refused-receive.json').read_text())
            self.assertFalse(verdict['passed'])
            self.assertTrue(verdict['firstPairStopped'])
            self.assertEqual(len(verdict['rows']),2)
            self.assertTrue(json.loads((out/'interrupted-cleanup.json').read_text())['confirmedEmpty'])

    def test_existing_startup_regression_gate_still_overrides_genuine_offload(self):
        rows = {}
        for i, control in enumerate(self.controls, 1):
            rows['receive', i, 'off'] = control
            rows['receive', i, 'on'] = dict(self.after, hostUplinkBytes=8000, startup=control['startup']+2)
        problems = matrix.compare(rows, 'live', ['receive'])
        self.assertEqual(3, len(problems))
        self.assertTrue(all('startup regression' in problem for problem in problems))


if __name__ == '__main__':
    unittest.main()
