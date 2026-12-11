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
POLICY = 'paired-under-2s'


def seed_triples(candidate, duplicate):
    def obs(ms):
        return {'startMs':26000+ms, 'startLowerMs':26000+ms, 'startUpperMs':26000+ms}
    return [dict(r1=obs(0), r2=obs(r), candidate=obs(c)) for c,r in zip(candidate,duplicate)]


def manifest():
    return {'version':2, 'policy':POLICY, 'cases':list(cal.plan(POLICY)), 'browser':'/test/native-chrome',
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
                    'picture':{'appliedTargetBitsPerSecond':400000}} for n in range(120)]
        people[role] = {'samples':samples}
        if role != 'sharer':
            t = 5000*i+24000+i*5
            people[role]['firstMotion'] = dict(firstPresentationMs=t-30, presentationMs=t,
                                                firstMediaTime=0.04, mediaTime=0.074,
                                                firstPresentedFrames=9, presentedFrames=10)
    return {'name':case['name'], 'bundleSha256': 'candidate' if case['arm']=='candidate' else 'release',
            'cpuRate':1, 'storageGb':0, 'withSound':True, 'browserClosed':True,'browser':'test Chrome','errors':[],
            'people':people, 'pictureBeganEpochMs':start,
            'pairingClocks':{role:[{'hostSendMs':2, 'hostReceiveMs':6, 'rendererMs':5000*i+4}]
                             for i,role in enumerate(cal.ROLES) if role != 'sharer'},
            'sound':{'additionalDecodedAudioBytes':5000, 'programmeTone':programme_tone(people)},
            'settings':dict(viewers=4,seconds=120,sharerKbit=1000,viewerKbit=[5000],webSource='off',
                            receiveOnly=True,receiveOnlyLast=0,automaticClips='on',stopDuringTransfer=False,phoneLast=0,late=None,cut=None,leave=None,
                            refusedPull=False,injectedCachedMisses=False,primedRealCachedMisses=False),
            'pairing':{'version':1,'seed':seed,'roles':roles}}


class Scoring(unittest.TestCase):
    def test_fixed_distinct_seeds_are_balanced_and_reproducible(self):
        cases = list(cal.plan(POLICY))
        self.assertEqual(cases,list(cal.plan(POLICY)))
        self.assertEqual(len(cases),24)
        self.assertEqual(len({case['seed'] for case in cases}),8)
        for index in range(0,24,3):
            block = cases[index:index+3]
            self.assertEqual(len({c['seed'] for c in block}),1)
            self.assertEqual({c['arm'] for c in block},{'r1','r2','candidate'})
        for arm in ('candidate','r1','r2'):
            counts = [sum(c['arm']==arm for c in cases[offset::3]) for offset in range(3)]
            self.assertLessEqual(max(counts)-min(counts),1)

    def test_strict_upper_order_stat_and_visible_late_tail(self):
        one = cal.score(POLICY,seed_triples([1999.999]*7+[9210],[0]*8))
        self.assertTrue(one['passed'])
        self.assertEqual(one['bound']['worstMs'],9210)
        self.assertEqual(one['seedsAtOrAboveMargin'],[8])
        boundary = cal.score(POLICY,seed_triples([1999]*6+[2000,2000],[0]*8))
        self.assertEqual(boundary['status'],'HOLD')
        self.assertEqual(boundary['bound']['upperMs'],2000)

    def test_duplicate_controls_fail_inconclusively_in_either_direction_without_pooling(self):
        for direction in (1,-1):
            result = cal.score(POLICY,seed_triples([0]*8,[0]*6+[direction*2100]*2))
            self.assertEqual(result['status'],'INCONCLUSIVE')
            self.assertFalse(result['passed'])
        result = cal.score(POLICY,seed_triples([2080]*8,[900]*8))
        self.assertEqual(result['bound']['upperMs'],2080)
        self.assertEqual(result['crosscheck']['upperMs'],1180)
        self.assertEqual(result['status'],'HOLD')

    def test_measurement_intervals_govern_candidate_and_release_comparisons(self):
        groups = seed_triples([1997]*8,[0]*8)
        for group in groups:
            for row in group.values():
                row['startLowerMs'] -= 2
                row['startUpperMs'] += 2
        near = cal.score(POLICY,groups)
        self.assertEqual((near['bound']['lowerMs'], near['bound']['midpointMs'], near['bound']['upperMs']),
                         (1993,1997,2001))
        self.assertEqual(near['status'],'INCONCLUSIVE')
        for group in groups:
            group['candidate'].update(startLowerMs=28002,startMs=28004,startUpperMs=28006)
        self.assertEqual(cal.score(POLICY,groups)['status'],'HOLD')
        for group in groups:
            group['candidate'].update(startLowerMs=27991,startMs=27993,startUpperMs=27995)
        self.assertEqual(cal.score(POLICY,groups)['status'],'PASS')
        for group in groups[:2]:
            group['r2'].update(startLowerMs=24003,startMs=24005,startUpperMs=24007)
            group['r1']['startUpperMs'] = 26003
        self.assertEqual(cal.score(POLICY,groups)['status'],'INCONCLUSIVE')

    def test_sub_millisecond_boundary_is_preserved(self):
        just_inside=cal.score(POLICY,seed_triples([1999.9998]*8,[0]*8))
        self.assertTrue(just_inside['passed'])
        self.assertFalse(cal.score(POLICY,seed_triples([2000.0001]*8,[0]*8))['passed'])


class NativeCaptures(unittest.TestCase):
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
        with tempfile.TemporaryDirectory() as tmp, patch.object(cal,'manifest_for',return_value=m), redirect_stdout(io.StringIO()):
            d=Path(tmp); args=SimpleNamespace(out=d,reference=d/'ref',release_sha256='release',browser=d/'chrome',policy=POLICY)
            executed=[]
            def simulate(cmd,**kwargs):
                name=cmd[cmd.index('--name')+1]
                case=next(c for c in m['cases'] if c['name']==name)
                self.assertEqual(cmd[cmd.index('--pair-seed')+1],case['seed'])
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
            verify_args=dict(reference=args.reference,release_sha256='release',browser=args.browser,policy=POLICY)
            result=cal.verify(d,**verify_args)
            self.assertEqual(result['sensitivity']['status'],'INCONCLUSIVE')
            self.assertEqual(result['sensitivity']['midpointMs'],2000)
            self.assertEqual(result['sensitivity']['lowerMs'],1996)
            self.assertEqual(result['sensitivity']['upperMs'],2004)
            saved=(d/'verdict.json').read_bytes()
            changed=cal.read(d/'verdict.json');changed['bound']['upperMs']=-1
            cal.matrix().save(d/'verdict.json',changed)
            with self.assertRaises(ValueError):cal.verify(d,**verify_args)
            (d/'verdict.json').write_bytes(saved)
            path=d/f"stream-lab-{m['cases'][3]['name']}.json"
            path.write_bytes(path.read_bytes()+b' ')
            with self.assertRaises(ValueError):cal.verify(d,**verify_args)
            with patch.object(cal.subprocess,'run',side_effect=AssertionError('must never remeasure a completed trial')):
                with self.assertRaises(ValueError):cal.measure(args)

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
