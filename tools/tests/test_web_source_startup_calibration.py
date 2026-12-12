import copy
from contextlib import redirect_stdout
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import runpy
import subprocess
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

ENTRY = Path(__file__).resolve().parents[2]/'apps/family-pilot/checks/web-source-startup-calibration.py'
spec = importlib.util.spec_from_file_location('calibration', ENTRY)
cal = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cal)
programme_tone = runpy.run_path(str(Path(__file__).with_name('test_web_source_matrix.py')))['programme_tone']
POLICY = 'paired-interruptions-v1'


def manifest():
    return {'version':4, 'policy':POLICY, 'cases':list(cal.plan(POLICY)), 'browser':'/test/native-chrome',
            'release':{'bundle':'release','tree':'baseTree'}, 'candidate':{'bundle':'candidate','tree':'prTree'}}


def fixture(case):
    seed = case['seed']
    roles = []
    import base64
    for role in cal.ROLES:
        def tag(key): return hashlib.sha256(f'sameend-lab-{key}-v1/{seed}/{role}'.encode()).digest()
        roles.append({'role':role, 'memberId':base64.urlsafe_b64encode(tag('member')[:12]).decode(),
                      'randomSeed':tag('random')[:4].hex(), 'forwarding':role=='sharer', 'draws':7})
    people = {}
    start = 1000000
    for i,role in enumerate(cal.ROLES):
        samples = [{'second':n,'paused':n<24,'frames':max(0,n-23),'fromHost':1000,'fromViewers':0,
                    'decodedAudio':1300,'uplinkSent':n*10,'mediaSequence':n//2,
                    'muted':True, 'time':max(0,n-23)/25, 'breakMode':'picture',
                    'picture':{'appliedTargetBitsPerSecond':400000}} for n in range(120)]
        people[role] = {'samples':samples}
        if role != 'sharer':
            t = 5000*i+24000+i*5
            people[role]['firstMotion'] = dict(firstPresentationMs=t-30, presentationMs=t,
                                                firstMediaTime=0.04, mediaTime=0.074,
                                                firstPresentedFrames=9, presentedFrames=10)
    return {'name':case['name'], 'bundleSha256': 'candidate' if case['arm']=='candidate' else 'release',
            'cpuRate':1, 'storageGb':0, 'withSound':True, 'browserClosed':True,'browser':'test Chrome','errors':[],
            'people':people, 'pictureBeganEpochMs':start,'pairingTimingProblems':[],
            'pairingClocks':{role:[{'hostSendMs':2, 'hostReceiveMs':6, 'rendererMs':5000*i+4}]
                             for i,role in enumerate(cal.ROLES) if role != 'sharer'},
            'sound':{'additionalDecodedAudioBytes':5000, 'programmeTone':programme_tone(people),
                     'checks':{role:{'second':48,'additionalDecodedAudioBytes':5000} for role in cal.ROLES[1:]}},
            'settings':dict(viewers=4,seconds=120,sharerKbit=1000,viewerKbit=[5000],webSource='off',
                            receiveOnly=True,receiveOnlyLast=0,automaticClips='on',stopDuringTransfer=False,phoneLast=0,late=None,cut=None,leave=None,
                            refusedPull=False,injectedCachedMisses=False,primedRealCachedMisses=False),
            'pairing':{'version':1,'seed':seed,'roles':roles}}


class Scoring(unittest.TestCase):
    def test_fixed_distinct_seeds_are_balanced_and_reproducible(self):
        cases = list(cal.plan(POLICY))
        self.assertEqual(cases, list(cal.plan(POLICY)))
        self.assertEqual(len(cases), 16)
        self.assertEqual(len({c['seed'] for c in cases}), 8)
        for previous in ('paired-under-2s', 'paired-faster-under-2s'):
            old_seeds = {hashlib.sha256(f'sameend-lab-startup/{previous}/{i}'.encode()).hexdigest()[:16]
                         for i in range(1, 9)}
            self.assertTrue({c['seed'] for c in cases}.isdisjoint(old_seeds))
            with self.assertRaises(ValueError):
                list(cal.plan(previous))
        for number, (first, second) in enumerate(zip(cases[::2], cases[1::2]), 1):
            expected = hashlib.sha256(f'sameend-lab-startup/{POLICY}/{number}'.encode()).hexdigest()[:16]
            self.assertEqual((first['number'], second['number']), (number, number))
            self.assertEqual((first['seed'], second['seed']), (expected, expected))
            self.assertEqual({first['arm'], second['arm']}, {'release', 'candidate'})
        self.assertEqual([c['number'] for c in cases[::2] if c['arm']=='candidate'], [2, 3, 5, 8])

    def test_synthetic_severe_control_challenges_the_same_scorer_without_changing_native_metrics(self):
        m = manifest()
        rows = []
        for i, first in enumerate(m['cases'][::2], 1):
            actual = cal.matrix().metrics(fixture(first))
            rows.append(dict(number=i, treatmentFirst=first['arm']=='candidate',
                             control=actual, treatment=copy.deepcopy(actual)))
        saved = copy.deepcopy(rows)
        self.assertEqual(cal.positive_control(rows)['status'], 'HOLD')
        self.assertEqual(saved, rows)
        with patch.object(cal.statistics_driver(), 'judge_pairs', return_value={'status':'PASS','passed':True}):
            with self.assertRaisesRegex(ValueError, 'missed'):
                cal.positive_control(rows)


class NativeCaptures(unittest.TestCase):
    def test_reject_previously_scored_plan_before_reading_or_regrading_any_capture(self):
        for change in [lambda m: m.update(version=3), lambda m: m.update(policy='paired-faster-under-2s'),
                       lambda m: m['cases'].reverse(),
                       lambda m: m['cases'][0].update(seed='423f0cccff0bfc97')]:
            old = manifest()
            change(old)
            with self.assertRaisesRegex(ValueError, 'plan'):
                cal.summarise(Path('unused'), old, {})

    def test_require_real_pairing_and_native_first_motion(self):
        m=manifest();case=m['cases'][0]; good=fixture(case)
        self.assertEqual(cal.validated_observation(good,case,m)['startMs'],24020)
        for change in (
            lambda r:r['pairing']['roles'][2].update(memberId='wrong'),
            lambda r:r['pairing']['roles'][2].update(randomSeed='00000000'),
            lambda r:r['people']['viewer-4']['firstMotion'].update(presentationMs=0),
            lambda r:r['people']['viewer-4']['firstMotion'].update(presentedFrames=9),
            lambda r:r['people']['viewer-4']['firstMotion'].update(mediaTime=0.01),
            lambda r:r['settings'].update(webSource='provider'),
            lambda r:r['settings'].update(stopDuringTransfer=True),
            lambda r:r['pairingClocks']['viewer-4'][0].update(rendererMs=float('nan')),
            lambda r:r['pairingClocks']['viewer-1'][0].update(hostReceiveMs=9999999),
            lambda r:r['pairingClocks']['viewer-1'].append(dict(hostSendMs=20,hostReceiveMs=21,rendererMs=5100)),
            lambda r:r['pairingClocks'].pop('viewer-2'),
            lambda r:r['sound'].pop('programmeTone'),
            lambda r:r['sound'].pop('checks'),
            lambda r:r['pairingTimingProblems'].append('No clock'),
            lambda r:r['people']['viewer-2']['samples'][37].update(fromViewers=110),
            lambda r:r['people']['viewer-2']['samples'][37].update(webSource={'fetch':{}}),
            lambda r:r['sound']['programmeTone']['viewers']['viewer-3'][2].update(toneAmplitude=0),
            lambda r:r['people']['viewer-2']['samples'][-1].update(fromWeb=100),
            lambda r:r['people']['viewer-1']['samples'].pop(64),
        ):
            invalid=copy.deepcopy(good); change(invalid)
            with self.assertRaises(ValueError): cal.validated_observation(invalid,case,m)

    def test_late_stalls_remain_visible_after_early_tone_verification(self):
        m = manifest()
        case = m['cases'][0]
        r = fixture(case)
        checks = r['sound']['checks'] = {}
        for role in cal.ROLES[1:]:
            samples = r['people'][role]['samples']
            for s in samples:
                s.update(muted=True, time=s['frames'] / 25, breakMode='picture')
            checks[role] = {'second':48, 'additionalDecodedAudioBytes':5000}
        for role, windows in [('viewer-1', [(113,120)]), ('viewer-2', [(113,120)]),
                              ('viewer-3', [(99,106),(118,120)])]:
            for start, end in windows:
                for s in r['people'][role]['samples'][start:end]:
                    s.update(paused=True, breakMode='choosing')
        row = cal.validated_observation(r, case, m)
        self.assertEqual(row['startMs'], 24020)
        self.assertEqual((row['frozen'], row['longest']), (23, 7))
        self.assertEqual(row['pausedAtEnd'], ['viewer-1', 'viewer-2', 'viewer-3'])
        checks['viewer-3']['second'] = 119
        with self.assertRaises(ValueError):
            cal.validated_observation(r, case, m)

    def test_extent_of_slowest_viewer_and_same_renderer_clock(self):
        m=manifest(); case=m['cases'][0]; r=fixture(case)
        # Viewer 4 has the latest midpoint, but viewer 3 sets the latest possible onset.
        r['pairingClocks']['viewer-3'] = [dict(hostSendMs=0, hostReceiveMs=120, rendererMs=15060),
                                         dict(hostSendMs=121, hostReceiveMs=141, rendererMs=15131)]
        row=cal.validated_observation(r,case,m)
        self.assertEqual((row['startLowerMs'],row['startMs'],row['startUpperMs']),(24018,24020,24025))
        # Epoch and tab origin can move independently; only differences inside a single clock matter.
        r['pictureBeganEpochMs'] += 170000
        r['pairingClocks']['viewer-3'][0]['rendererMs'] += 190000
        r['pairingClocks']['viewer-3'][1]['rendererMs'] += 190000
        for key in ('presentationMs','firstPresentationMs'):
            r['people']['viewer-3']['firstMotion'][key] += 190000
        self.assertEqual(cal.validated_observation(r,case,m),row)
        r['pairingClocks']['viewer-3'][1]['hostSendMs'] = 119
        with self.assertRaises(ValueError): cal.validated_observation(r,case,m)

    def test_resume_rehash_and_verify_every_observation(self):
        m=manifest()
        with tempfile.TemporaryDirectory() as tmp, patch.object(cal,'manifest_for',return_value=m), redirect_stdout(io.StringIO()) as output:
            d=Path(tmp); args=SimpleNamespace(out=d,reference=d/'ref',release_sha256='release',browser=d/'chrome',policy=POLICY)
            executed=[]
            def simulate(cmd,**kwargs):
                name=cmd[cmd.index('--name')+1]
                case=next(c for c in m['cases'] if c['name']==name)
                self.assertEqual(cmd[cmd.index('--pair-seed')+1],case['seed'])
                self.assertEqual(cmd[cmd.index('--seconds')+1], '120')
                self.assertEqual(cmd[cmd.index('--app-dir')+1], str(cal.APP if case['arm']=='candidate' else args.reference))
                self.assertIn('--check-sound',cmd)
                self.assertNotIn('--web-source-real',cmd)
                self.assertNotIn('WEB_SOURCE_SECRET',kwargs['env'])
                if len(executed)==5 and not (d/'interrupted').exists():
                    (d/'interrupted').touch()
                    raise subprocess.TimeoutExpired(cmd,300)
                executed.append(name)
                attempt=Path(cmd[cmd.index('--out')+1])
                (attempt/f'programme-start-attempted-{name}.json').write_text(json.dumps({'name': name,'seed':case['seed']}))
                (attempt/f'stream-lab-{name}.json').write_text(json.dumps(fixture(case)))
                return SimpleNamespace(returncode=0)
            with patch.dict('os.environ',WEB_SOURCE_SECRET='unused-test-placeholder'), patch.object(cal.subprocess,'run',side_effect=simulate):
                with self.assertRaisesRegex(ValueError,'before playback'):cal.measure(args)
                self.assertEqual(cal.measure(args),0)
                self.assertEqual(cal.measure(args),0)
            self.assertEqual(executed,[c['name'] for c in m['cases']])
            for i in range(1, 9):
                self.assertIn(f'Pair {i} (', output.getvalue())
            self.assertIn('Startup times are diagnostic', output.getvalue())
            self.assertIn('frozen viewer-seconds', output.getvalue())
            self.assertIn('Time frozen after startup',output.getvalue())
            self.assertIn('Time without moving picture including startup',output.getvalue())
            self.assertIn('95% CI',output.getvalue())
            self.assertIn('one-sided harm p=',output.getvalue())
            verify_args=dict(reference=args.reference,release_sha256='release',browser=args.browser,policy=POLICY)
            result=cal.verify(d,**verify_args)
            self.assertEqual(result['policy'], POLICY)
            self.assertEqual(result['sensitivity']['status'],'HOLD')
            self.assertEqual(result['sensitivity']['extraFrozenSecondsPerViewer'],40)
            self.assertEqual([p['number'] for p in result['pairs'] if p['treatmentFirst']], [2,3,5,8])
            self.assertTrue(all(p[a]['startMs']==24020 for p in result['pairs'] for a in ['release','candidate']))
            saved=(d/'verdict.json').read_bytes()
            changed=cal.read(d/'verdict.json')
            changed['pairs'][0]['candidate']['frozen']=47
            cal.matrix().save(d/'verdict.json',changed)
            with self.assertRaises(ValueError):cal.verify(d,**verify_args)
            (d/'verdict.json').write_bytes(saved)
            index=cal.read(d/'captures.json')
            name=m['cases'][0]['name']
            attempted=d/f'{name}-attempt-1'/f'stream-lab-{name}.json'
            # Replace the original attempt without altering its retained hard link.
            attempted.unlink()
            attempted.write_text('{}')
            with self.assertRaisesRegex(ValueError, 'Original native attempt'):
                cal.verify(d,**verify_args)
            attempted.write_bytes((d/attempted.name).read_bytes())
            with self.assertRaisesRegex(ValueError, 'order'):
                cal.summarise(d,m,dict(reversed(list(index.items()))))
            changed=copy.deepcopy(index)
            changed[m['cases'][5]['name']]['preflightFailures']=[]
            with self.assertRaisesRegex(ValueError, 'attempt history'):
                cal.summarise(d,m,changed)
            changed=copy.deepcopy(index)
            changed[m['cases'][5]['name']]['preflightFailures'][0]['logSha256']='changed'
            with self.assertRaisesRegex(ValueError, 'pre-playback'):
                cal.summarise(d,m,changed)
            with patch.object(cal.statistics_driver(), 'judge_pairs', return_value={'status':'PASS','passed':True}):
                with self.assertRaisesRegex(ValueError, 'missed'):
                    cal.verify(d,**verify_args)
            path=d/f"stream-lab-{m['cases'][3]['name']}.json"
            path.write_bytes(path.read_bytes()+b' ')
            with self.assertRaises(ValueError):cal.verify(d,**verify_args)
            with patch.object(cal.subprocess,'run',side_effect=AssertionError('must never remeasure a completed trial')):
                with self.assertRaises(ValueError):cal.measure(args)

    def test_diagnostic_start_time_and_real_interruptions_are_separate(self):
        m=manifest()
        with tempfile.TemporaryDirectory() as tmp:
            d=Path(tmp)
            def run(stalls, delay_all=False):
                index={}
                for case in m['cases']:
                    name=case['name']
                    report=fixture(case)
                    if case['arm']=='candidate':
                        # One unusually late start cannot veto the study. A repeatable loss of
                        # opening time across every room can trip the no-picture guard.
                        delay=10 if delay_all or case['number']==1 else 0
                        for role in cal.ROLES[1:]:
                            person=report['people'][role]
                            for key in ('presentationMs','firstPresentationMs'):
                                person['firstMotion'][key]+=delay*1000
                            for sample in person['samples']:
                                sample['frames']=max(0, sample['second']-23-delay)
                                sample['time']=sample['frames']/25
                                sample['paused']=sample['second']<24+delay or (stalls and sample['second']>=80)
                    attempt=d/f'{name}-attempt-1'
                    attempt.mkdir(exist_ok=True)
                    cal.matrix().save(attempt/f'programme-start-attempted-{name}.json', {'name':name,'seed':case['seed']})
                    capture=d/f'stream-lab-{name}.json'
                    cal.matrix().save(capture,report)
                    cal.matrix().save(attempt/capture.name,report)
                    index[name]=dict(state='finished',attempt=1,preflightFailures=[],exit=0,sha256=cal.matrix().digest(capture))
                return cal.summarise(d,m,index)
            clean=run(False)
            self.assertEqual(clean['pairs'][0]['candidate']['startMs'],34020)
            self.assertEqual(clean['status'],'PASS')
            late=run(False,delay_all=True)
            self.assertEqual(late['status'],'HOLD')
            self.assertGreater(late['metrics']['withoutPicturePercent']['mean'],0)
            self.assertEqual(late['metrics']['frozenPercent']['mean'],0)
            slow=run(True)
            self.assertEqual(slow['pairs'][0]['candidate']['frozen'],160)
            self.assertEqual(slow['status'],'HOLD')
            self.assertFalse(slow['passed'])

    def test_browser_launch_failure_retained_and_measured_playback_failure_is_final(self):
        m=manifest(); first=m['cases'][0]
        with tempfile.TemporaryDirectory() as tmp, patch.object(cal,'manifest_for',return_value=m), redirect_stdout(io.StringIO()):
            d=Path(tmp); args=SimpleNamespace(out=d,reference=d/'ref',release_sha256='release',browser=d/'chrome',policy=POLICY)
            attempted=[]
            def simulate(cmd,**kwargs):
                dest=Path(cmd[cmd.index('--out')+1]); name=cmd[cmd.index('--name')+1]
                attempted.append(name)
                if len(attempted)==1:
                    report={'name':name,'people':{},'failure':'Native Chrome could not start'}
                else:
                    (dest/f'programme-start-attempted-{name}.json').write_text(json.dumps({'name':name,'seed':first['seed']}))
                    report=fixture(first); report.update(failure='Programme sound did not pass')
                (dest/f'stream-lab-{name}.json').write_text(json.dumps(report))
                return SimpleNamespace(returncode=1)
            with patch.object(cal.subprocess,'run',side_effect=simulate):
                with self.assertRaisesRegex(ValueError,'Native Chrome could not start'):cal.measure(args)
                with self.assertRaisesRegex(ValueError,'Programme sound did not pass'):cal.measure(args)
                with self.assertRaisesRegex(ValueError,'previously failed'):cal.measure(args)
            self.assertEqual(attempted,[first['name'],first['name']])
            entry=cal.read(d/'captures.json')[first['name']]
            self.assertEqual(entry['exit'],1)
            self.assertEqual(entry['attempt'],2)
            self.assertEqual(len(entry['preflightFailures']),1)
            self.assertEqual(entry['preflightFailures'][0]['reportSha256'],
                             cal.matrix().digest(d/f"{first['name']}-attempt-1"/f"stream-lab-{first['name']}.json"))
