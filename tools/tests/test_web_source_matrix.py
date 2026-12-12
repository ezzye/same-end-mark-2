import copy
import importlib.util
from pathlib import Path
import unittest
import io
import json
import os
import tempfile
import threading
from contextlib import ExitStack, redirect_stdout
from types import SimpleNamespace
from unittest.mock import MagicMock, patch


DRIVER = Path(__file__).resolve().parents[2] / 'apps/family-pilot/checks/web-source-matrix.py'
spec = importlib.util.spec_from_file_location('web_source_matrix', DRIVER)
matrix = importlib.util.module_from_spec(spec)
spec.loader.exec_module(matrix)


def programme_tone(people):
    """Synthetic PCM evidence, one independent four-window series per measurement."""
    def windows():
        return [dict(endSeconds=n/10, rms=0.014, toneAmplitude=0.02) for n in range(1, 5)]
    return dict(version=1, frequencyHz=440, capture=windows(),
                viewers={name: windows() for name in people if name != 'sharer'})


def observation():
    return {
        'startup': 25, 'frozen': 0, 'longest': 0, 'minimumBitrate': 400000, 'meanBitrate': 400000,
        'finalBitrate': 400000, 'uploads': None, 'http': {}, 'hostUplinkBytes': 10000,
        'windows': {'sharer': [0,119], 'viewer-1': [0,119]}, 'hostMediaSequence': 59,
        'viewers': {'viewer-1': {'webBytes': 0, 'appendedWebMediaBytes': 0}},
    }


class MixedOpeningTests(unittest.TestCase):
    def test_early_fallback_is_independent_of_which_viewer_finishes_first(self):
        people = {'sharer': {'samples': [{'openingOffer': 'waiting'}, {'openingOffer': 'fallback'}]}}
        for n in range(1, 5):
            people[f'viewer-{n}'] = {'openingTransfers': [
                dict(event='fetch-start', seq=1, msAfterPictureStart=1),
                dict(event='fetch-end', seq=1, msAfterPictureStart=3000 + n)]}
        report = {'people': people}
        self.assertIn('fallback. First recorded fragment 1 completion relay', matrix.mixed_opening_observation(report))
        people['viewer-3']['openingTransfers'][1]['msAfterPictureStart'] = 3000
        self.assertIn('completion receive-only', matrix.mixed_opening_observation(report))
        people['viewer-1']['openingTransfers'][1]['msAfterPictureStart'] = 3000
        self.assertIn('completion tie', matrix.mixed_opening_observation(report))
        del people['viewer-4']
        self.assertIn('completion unknown', matrix.mixed_opening_observation(report))
        self.assertIn('none observed', matrix.mixed_opening_observation({}))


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
               'withSound':True, 'sound':{'additionalDecodedAudioBytes':1001,
                                          'programmeTone':programme_tone(['viewer-1'])}, 'errors':[],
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
                                   room=['receive','connection-refused'], screen_first_pair=True, screen_refused_first=False)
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


class MatchedDarkInterruptionTests(unittest.TestCase):
    def test_old_policy_cannot_authorise_the_interruption_comparison(self):
        inputs = matrix.startup_inputs(Path('/results/dark'), Path('/control'), 'release', Path('/chrome'),
                                       'paired-faster-under-2s')
        with self.assertRaisesRegex(ValueError, 'interruption'):
            matrix.verified_startup(**inputs)

    def test_only_verified_receive_startup_and_frozen_time_use_the_matched_captures(self):
        rows = {}
        for room in ('receive', 'early-cut'):
            for repeat in range(1, 4):
                rows[room,repeat,'release'] = observation()
                rows[room,repeat,'candidate-off'] = dict(observation(), startup=28, frozen=4)
        rows['receive',2,'candidate-off'].update(longest=2, minimumBitrate=150000, finalBitrate=220000,
                                                meanBitrate=300000)
        rooms = ['receive','early-cut']
        original = matrix.compare(rows, 'dark', rooms)
        self.assertEqual(len(original), 16)
        inputs = matrix.startup_inputs(Path('/results/dark'), Path('/control'), 'release', Path('/chrome'),
                                       'paired-interruptions-v1')
        seal = {'policy':'paired-interruptions-v1', 'verdictSha256':'sealed'}
        with patch.object(matrix,'verified_startup',return_value=seal) as verify:
            actual = matrix.compare(rows, 'dark', rooms, matched_startup=(inputs,seal))
            verify.assert_called_once_with(**inputs)
            self.assertEqual(actual, [p for p in original if not (
                p.startswith('receive ') and ('startup' in p or 'frozen' in p))])
            self.assertEqual(len(actual), 10)
            for key in ('minimumBitrate','meanBitrate','finalBitrate','longest'):
                self.assertTrue(any(p.startswith('receive ') and key in p for p in actual))
            with self.assertRaisesRegex(ValueError,'differs'):
                matrix.compare(rows, 'dark', rooms, matched_startup=(inputs,{}))
            for phase, selected in [('dark',['early-cut']), ('live',['receive'])]:
                with self.subTest(phase=phase), self.assertRaisesRegex(ValueError,'only to the dark receive'):
                    matrix.compare(rows, phase, selected, matched_startup=(inputs,seal))
        with patch.object(matrix,'verified_startup',side_effect=ValueError('unsealed recorded room')):
            with self.assertRaisesRegex(ValueError,'unsealed recorded room'):
                matrix.compare(rows, 'dark', rooms, matched_startup=(inputs,seal))


class PriorityTests(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        root = Path(stack.enter_context(tempfile.TemporaryDirectory()))
        self.app = root/'app'
        (self.app/'dist').mkdir(parents=True)
        (self.app/'checks').mkdir()
        (self.app/'dist/app.js').write_text('candidate')
        (self.app/'checks/stream-lab.mjs').write_text('lab')
        (self.app/'checks/stream-lab-tone.mjs').write_text('tone')
        browser = root/'Chrome'
        browser.touch()
        self.args = SimpleNamespace(phase='live', browser=browser, out=root/'evidence', reference=None, release_sha256=None,
                                    error_pull_base=None, room=['receive','connection-refused'],
                                    screen_first_pair=True, screen_refused_first=True)
        self.names = []
        self.fail_room = self.regression = self.interrupt_expiry = False
        stack.enter_context(patch.object(matrix,'APP',self.app))
        stack.enter_context(patch.object(matrix.sys,'platform','darwin'))
        stack.enter_context(patch.dict(os.environ,{'WEB_SOURCE_SECRET':'fixture','BUNNY_PULLZONE_UPDATE_KEY':'private-fixture'}))
        stack.enter_context(patch.object(matrix.socket,'socket',return_value=MagicMock()))
        stack.enter_context(patch.object(matrix.subprocess,'check_output',return_value='pinned-tree'))
        stack.enter_context(patch.object(matrix.subprocess,'run',side_effect=self.subprocess))
        stack.enter_context(patch.object(matrix.threading,'Thread'))
        self.expiry_event = MagicMock()
        self.expiry_event.is_set.return_value = False
        self.expiry_event.wait.side_effect = lambda seconds: self.interrupt_expiry
        stack.enter_context(patch.object(matrix.threading,'Event',return_value=self.expiry_event))
        stack.enter_context(patch.object(matrix.time,'sleep'))
        stack.enter_context(redirect_stdout(io.StringIO()))

    def capture(self, name):
        live = name.endswith('-on')
        refused = name.startswith('connection-refused')
        start = 8 if self.regression and name == 'connection-refused-1-on' else 6
        person = [{'second':i, 'frames':max(0,i-start+1), 'paused':i<start, 'decodedAudio':10,
                   'fromHost':100, 'fromViewers':0, 'fromWeb':int(live and not refused),
                   'appendedWebMediaBytes':int(live and not refused)} for i in range(120)]
        host = [{'second':i,'mediaSequence':59, 'uplinkSent':5000-int(live and not refused)*1000,
                 'picture':{'appliedTargetBitsPerSecond':400000}, 'webSource':{'upload':{'uploaded':int(live)}}} for i in range(120)]
        viewers = {f'viewer-{n}':{'samples':person} for n in range(1,5)}
        return {'name':name, 'browserClosed':True, 'browser':'Chrome', 'bundleSha256':matrix.digest(self.app/'dist/app.js'),
                'errors':[], 'withSound':True, 'sound':{'additionalDecodedAudioBytes':4000,
                                                       'programmeTone':programme_tone(viewers)}, 'settings':{'viewers':4},
                'providerHttp':{'viewer-1':{'get':{'failed':1} if live and refused else {}}},
                'people':{'sharer':{'samples':host}, **viewers}}

    def test_tone_proof_requires_capture_and_every_viewer_even_when_bytes_decode(self):
        run = self.capture('receive-1-off')
        matrix.metrics(run)
        for key, value in [('sound', None), ('sound', {'additionalDecodedAudioBytes':1001}), ('withSound', False)]:
            with self.subTest(key=key, value=value), self.assertRaisesRegex(ValueError, 'sound|tone'):
                matrix.metrics(dict(run, **{key:value}))
        for count in (None, '2000', float('nan'), 1000):
            with self.subTest(count=count), self.assertRaisesRegex(ValueError, 'sound'):
                matrix.metrics(dict(run, sound=dict(run['sound'], additionalDecodedAudioBytes=count)))
        for change in (
            lambda t: t.update(version=True),
            lambda t: t.update(frequencyHz=880),
            lambda t: t.pop('capture'),
            lambda t: t.update(viewers=None),
            lambda t: t['viewers'].pop('viewer-4'),
            lambda t: t['viewers'].update(unexpected=t['capture']),
            lambda t: t['viewers']['viewer-2'].pop(),
            lambda t: t['capture'].append(t['capture'][-1]),
            lambda t: t['capture'].__setitem__(0, None),
        ):
            damaged = copy.deepcopy(run)
            change(damaged['sound']['programmeTone'])
            with self.assertRaisesRegex(ValueError, 'tone'):
                matrix.metrics(damaged)

    def test_tone_windows_measure_real_values_and_consecutive_timing_at_both_ends(self):
        run = self.capture('receive-1-on')
        for role in ('capture', 'viewer-4'):
            for change in (dict(endSeconds=0), dict(endSeconds=0.2), dict(endSeconds=0.10002),
                           dict(rms=0.00024), dict(rms=0.00025, toneAmplitude=0.00029),
                           dict(rms=0.01, toneAmplitude=0.00649), dict(rms=0, toneAmplitude=0),
                           dict(rms='0.01'), dict(toneAmplitude=True), dict(toneAmplitude=None),
                           dict(rms=float('nan')), dict(toneAmplitude=float('inf')), dict(endSeconds=float('nan'))):
                damaged = copy.deepcopy(run)
                tone = damaged['sound']['programmeTone']
                windows = tone['capture'] if role == 'capture' else tone['viewers'][role]
                windows[0].update(change)
                with self.subTest(role=role, change=change), self.assertRaisesRegex(ValueError, 'tone'):
                    matrix.metrics(damaged)
        proof = run['sound']['programmeTone']
        proof['capture'][0].update(endSeconds=0.100009, rms=0.00025, toneAmplitude=0.0003)
        proof['viewers']['viewer-4'][1].update(rms=0.01, toneAmplitude=0.01*0.65)
        matrix.metrics(run)

    def test_sound_checks_must_match_each_viewers_advancing_muted_sample(self):
        run = self.capture('receive-1-off')
        checks = run['sound']['checks'] = {}
        for i, role in enumerate(run['sound']['programmeTone']['viewers'], 1):
            samples = run['people'][role]['samples'] = copy.deepcopy(run['people'][role]['samples'])
            for sample in samples:
                sample.update(time=sample['frames']/25, muted=True)
            checks[role] = dict(second=10+i, additionalDecodedAudioBytes=4000)
        # A later pause remains a freeze even when the earlier sound proof was valid.
        run['people']['viewer-3']['samples'][-1]['paused'] = True
        self.assertEqual(matrix.metrics(run)['frozen'], 1)
        for change in (
            lambda r: r['sound'].pop('checks'),
            lambda r: r['sound'].update(checks=None),
            lambda r: r['sound']['checks'].pop('viewer-3'),
            lambda r: r['sound']['checks'].update(extra=checks['viewer-3']),
            lambda r: r['sound']['checks'].update({'viewer-3':None}),
        ):
            damaged = copy.deepcopy(run)
            change(damaged)
            with self.assertRaisesRegex(ValueError, 'sound'):
                matrix.metrics(damaged)
        for change in (dict(second=0), dict(second=120), dict(second=13.0), dict(second=True), dict(error='failed'),
                       dict(additionalDecodedAudioBytes=1000), dict(additionalDecodedAudioBytes='4000')):
            damaged = copy.deepcopy(run)
            damaged['sound']['checks']['viewer-3'].update(change)
            with self.subTest(change=change), self.assertRaisesRegex(ValueError, 'viewer-3'):
                matrix.metrics(damaged)
        previous = run['people']['viewer-3']['samples'][12]
        for change in (dict(muted=False), dict(muted=1), dict(paused=True), dict(paused=0), dict(breakMode='sound'),
                       dict(time=previous['time']), dict(time=float('inf')), dict(frames=previous['frames'])):
            damaged = copy.deepcopy(run)
            damaged['people']['viewer-3']['samples'][13].update(change)
            with self.subTest(change=change), self.assertRaisesRegex(ValueError, 'viewer-3'):
                matrix.metrics(damaged)
        previous['paused'] = True
        with self.assertRaisesRegex(ValueError, 'viewer-3'):
            matrix.metrics(run)

    def test_late_phone_completed_failures_use_the_planned_join_window(self):
        run = self.capture('late-phone-1-on')
        run['settings'].update(seconds=120, late='1@60')
        run['failure'] = 'failed sound check'
        samples = run['people']['viewer-4']['samples'] = run['people']['viewer-4']['samples'][60:]
        self.assertTrue(matrix.completed_capture(run))
        run['people']['viewer-4']['samples'] = samples[:-1]
        self.assertFalse(matrix.completed_capture(run))
        run['people']['viewer-4']['samples'] = run['people']['viewer-1']['samples'][:60]
        self.assertFalse(matrix.completed_capture(run))
        run['people']['viewer-4']['samples'] = samples
        run['people']['viewer-2']['samples'] = samples
        self.assertFalse(matrix.completed_capture(run))

    def subprocess(self, command, **options):
        status, output = 0, ''
        if '--name' in command:
            name = command[command.index('--name')+1]
            self.names.append(name)
            self.assertEqual('--refuse-pull' in command, name.startswith('connection-refused'))
            self.assertEqual('--web-source-real' in command, name.endswith('-on'))
            self.assertEqual('WEB_SOURCE_SECRET' in options['env'],name.endswith('-on'))
            self.assertNotIn('BUNNY_PULLZONE_UPDATE_KEY',options['env'])
            receipt = self.capture(name)
            if self.fail_room and name == 'connection-refused-1-on':
                receipt['failure'] = 'playback assertion failed'
                status = 1
            (self.args.out/f'stream-lab-{name}.json').write_text(json.dumps(receipt))
        elif 'infra/web-source-sweep.mjs' in command:
            output = json.dumps({'failed':0,'seen':0,'oldestAgeSeconds':None})
        elif 'checks/web-source-matrix-cleanup.mjs' in command:
            output = json.dumps({'remaining':0})
        else:
            self.fail(f'Unexpected subprocess: {command[1]}')
        return SimpleNamespace(returncode=status, stdout=output)

    def verdict(self):
        return json.loads((self.args.out/'verdict-connection-refused-receive.json').read_text())

    def test_receive_rates_count_the_same_window_for_four_viewers_and_host(self):
        report = self.capture('receive-1-on')
        # Give each viewer independent samples and nonzero pre-window traffic.
        for name in ('viewer-1', 'viewer-2', 'viewer-3', 'viewer-4'):
            samples = report['people'][name]['samples'] = copy.deepcopy(report['people'][name]['samples'])
            for i, sample in enumerate(samples):
                sample.update(fromHost=500+i*1000, fromViewers=i*500, fromWeb=i*1000,
                              appendedWebMediaBytes=i*500)
        for i, sample in enumerate(report['people']['sharer']['samples']):
            sample['uplinkSent'] = 5000+i*5000
        self.assertEqual(matrix.receive_rates(report),
                         dict(deliveredKbps=80, appendedWebKbps=16, hostUplinkKbps=40))
        # Never print a misleading rate for missing, malformed or reset counters.
        for field, value in [('fromWeb', -1), ('fromViewers', True), ('fromHost', 1),
                             ('appendedWebMediaBytes', 0), ('second', 2)]:
            broken = copy.deepcopy(report)
            broken['people']['viewer-2']['samples'][12][field] = value
            with self.subTest(field=field):
                self.assertIsNone(matrix.receive_rates(broken))
        report['people']['sharer']['samples'].pop()
        self.assertIsNone(matrix.receive_rates(report))

    def test_receive_rate_deltas_logged_in_both_pair_orders_without_altering_receipts(self):
        original = self.capture
        def growing(name):
            report = original(name)
            on = int(name.endswith('-on') and name.startswith('receive-'))
            for i, sample in enumerate(report['people']['sharer']['samples']):
                sample['uplinkSent'] += (2000 - on*500)*i
            for i, sample in enumerate(report['people']['viewer-1']['samples']):
                sample.update(fromHost=500*i, fromWeb=250*i*on, appendedWebMediaBytes=125*i*on)
            return report
        with patch.object(self, 'capture', side_effect=growing), redirect_stdout(io.StringIO()) as log:
            self.assertEqual(matrix.run_matrix(self.args),0)
        lines = [line for line in log.getvalue().splitlines() if 'kbit/s' in line]
        self.assertEqual(len(lines), 3)
        for repeat,line in enumerate(lines, 1):
            self.assertIn(f'receive {repeat}', line)
            self.assertIn('delivered +8.0', line)
            self.assertIn('Bunny appended 4.0', line)
            self.assertIn('host upload -4.0', line)
        self.assertFalse(any('deliveredKbps' in row for row in self.verdict()['rows']))

    def test_all_rows_continue_in_one_sweep_and_reuse_immutable_captures(self):
        self.assertEqual(matrix.run_matrix(self.args),0)
        self.assertEqual(self.names[:6],['connection-refused-'+arm for arm in ['1-off','1-on','2-on','2-off','3-off','3-on']])
        self.assertEqual(len(self.names),12)
        self.assertEqual(len(self.verdict()['rows']),12)
        self.assertEqual(self.expiry_event.wait.call_args_list[0].args,(600,))
        self.expiry_event.wait.assert_called_once()
        self.names.clear()
        self.assertEqual(matrix.run_matrix(self.args),0)
        self.assertFalse(self.names)
        (self.app/'checks/stream-lab-tone.mjs').write_text('changed tone detector')
        with self.assertRaisesRegex(SystemExit, 'Inputs have changed'):
            matrix.run_matrix(self.args)
        self.assertFalse(self.names)

    def test_refusal_hold_retains_six_rows_and_runs_one_final_expiry(self):
        self.regression = True
        self.assertEqual(matrix.run_matrix(self.args),1)
        self.assertTrue(self.verdict()['refusedCheckpointHeld'])
        self.assertIn('startup regression 2 exceeds control spread 0', self.verdict()['problems'][0])
        self.assertEqual(len(self.verdict()['rows']),6)
        self.assertEqual(len(self.names),6)
        self.expiry_event.wait.assert_called_once_with(600)

    def test_first_pair_stops_and_seals_a_partial_control_without_running_on(self):
        self.args.screen_refused_first = False
        original = self.capture
        def partial(name):
            report = original(name)
            report['people']['viewer-4']['samples'] = report['people']['viewer-4']['samples'][:-1]
            return report
        with patch.object(self, 'capture', side_effect=partial):
            self.assertEqual(matrix.run_matrix(self.args), 1)
        self.assertEqual(self.names, ['receive-1-off'])
        self.assertTrue(self.verdict()['firstPairStopped'])
        self.assertEqual(self.verdict()['rows'], [])
        self.assertIn('off', self.verdict()['problems'][0])
        self.assertTrue(json.loads((self.args.out/'interrupted-cleanup.json').read_text())['confirmedEmpty'])
        self.names.clear()
        self.assertEqual(matrix.run_matrix(self.args), 1)
        self.assertFalse(self.names)
        self.assertTrue(self.verdict()['firstPairStopped'])

    def test_failed_off_control_stops_before_helper_delivery(self):
        self.args.screen_refused_first = False
        failed = self.capture('receive-1-off')
        failed['failure'] = 'viewer-3 did not verify sound'
        with patch.object(self, 'capture', return_value=failed):
            self.assertEqual(matrix.run_matrix(self.args), 1)
        self.assertEqual(self.names, ['receive-1-off'])
        self.assertTrue(self.verdict()['firstPairStopped'])
        self.assertIn('off run failed', self.verdict()['problems'][0])

    def test_failed_completed_capture_is_retained_and_removal_is_detected(self):
        self.fail_room = True
        self.assertEqual(matrix.run_matrix(self.args),1)
        bad = self.args.out/'stream-lab-connection-refused-1-on.json'
        original = bad.read_bytes()
        self.fail_room = False
        self.names.clear()
        self.assertEqual(matrix.run_matrix(self.args),1)
        self.assertFalse(self.names)
        self.assertEqual(original,bad.read_bytes())
        bad.unlink()
        with self.assertRaisesRegex(RuntimeError,'missing or changed'):
            matrix.run_matrix(self.args)
        self.assertFalse(self.names)
        self.assertTrue(json.loads((self.args.out/'interrupted-cleanup.json').read_text())['confirmedEmpty'])

    def test_expiry_failure_preserves_the_scored_hold_and_runs_cleanup(self):
        self.regression = self.interrupt_expiry = True
        with self.assertRaisesRegex(RuntimeError,'Expiry failed'):
            matrix.run_matrix(self.args)
        verdict = self.verdict()
        self.assertIn('startup regression',verdict['problems'][0])
        self.assertIn('Matrix interrupted',verdict['problems'][1])
        self.assertEqual(len(verdict['rows']),6)
        self.assertTrue(json.loads((self.args.out/'interrupted-cleanup.json').read_text())['confirmedEmpty'])


if __name__ == '__main__':
    unittest.main()
