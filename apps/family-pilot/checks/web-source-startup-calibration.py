#!/usr/bin/env python3
"""Measure four-viewer first picture with matched rooms and two runs of the released player."""
import argparse
import base64
from decimal import Decimal
from functools import cache
import hashlib
import importlib.util
import json
import math
import os
from pathlib import Path
import shutil
import socket
import statistics
import subprocess
import sys

APP = Path(__file__).resolve().parents[1]
ROLES = ('sharer', 'viewer-1', 'viewer-2', 'viewer-3', 'viewer-4')
POLICY = 'paired-under-2s'
MARGIN_MS = 2000
# The first three and the full eight balance where the candidate appears inside its triplet.
ORDERS = (
    ('r1', 'r2', 'candidate'), ('r2', 'candidate', 'r1'), ('candidate', 'r1', 'r2'),
    ('candidate', 'r2', 'r1'), ('r2', 'r1', 'candidate'), ('r1', 'candidate', 'r2'),
    ('r1', 'r2', 'candidate'), ('candidate', 'r1', 'r2'),
)


@cache
def matrix():
    spec = importlib.util.spec_from_file_location('bunny_matrix_metrics', APP/'checks/web-source-matrix.py')
    driver = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(driver)
    return driver


def plan(policy):
    if policy != POLICY:
        raise ValueError('Select the approved startup policy.')
    for number, order in enumerate(ORDERS, 1):
        seed = hashlib.sha256(f'sameend-lab-startup-v1/{number}'.encode()).hexdigest()[:16]
        for arm in order:
            yield dict(number=number, name=f'calibration-{number}-{arm}', seed=seed, arm=arm)


def read(path):
    return json.loads(path.read_text())


def manifest_for(reference, release_sha256, browser, policy, app):
    def source(directory):
        if subprocess.check_output(['git', 'status', '--porcelain', '--untracked-files=all', '--', '.'],
                                   cwd=directory, text=True).strip():
            raise ValueError('The native comparison requires clean application source.')
        tree = subprocess.check_output(['git', 'rev-parse', 'HEAD^{tree}'], cwd=directory, text=True).strip()
        return dict(tree=tree, bundle=matrix().digest(directory/'dist/app.js'))
    app, reference, browser = (Path(p).resolve() for p in (app, reference, browser))
    if app == reference:
        raise ValueError('A separate checkout of the released player is required.')
    release = source(reference)
    if release['bundle'] != release_sha256:
        raise ValueError('The reference bundle does not match the pinned live release.')
    if not browser.is_file():
        raise ValueError('The specified native Chrome executable is missing.')
    root = browser.parents[1]/'Frameworks'
    frameworks = {str(f.relative_to(root)): matrix().digest(f)
                  for f in sorted(root.glob('*.framework/Versions/Current/* Framework')) if f.is_file()}
    if not frameworks:
        raise ValueError('The native Chrome framework could not be verified.')
    node = Path(shutil.which('node') or '').resolve(strict=True)
    require(node.is_file(), 'Node executable missing from the qualification environment.')
    return dict(version=1, policy=policy, cases=list(plan(policy)),
                release=release, candidate=source(app), browser=str(browser),
                browserHash=matrix().digest(browser), frameworks=frameworks,
                labSources={name:matrix().digest(app/'checks'/name) for name in
                            ('stream-lab.mjs','stream-lab-pairing.mjs','stream-lab-first-motion.mjs',
                             'stream-lab-http-fanout.mjs','fresh-invitation-browser.mjs')},
                metricsHash=matrix().digest(APP/'checks/web-source-matrix.py'),
                calibrationHash=matrix().digest(__file__),
                node={'sha256':matrix().digest(node), 'version':subprocess.check_output([node, '--version'], text=True).strip()})


def require(ok, message):
    if not ok:
        raise ValueError(message)


def participant_tag(seed, role, purpose):
    return hashlib.sha256(f'sameend-lab-{purpose}-v1/{seed}/{role}'.encode()).digest()


def validated_observation(report, case, manifest):
    bundle = manifest['candidate' if case['arm'] == 'candidate' else 'release']['bundle']
    require(report.get('name') == case['name'] and report.get('bundleSha256') == bundle,
            'Room name or served bundle differs from the manifest.')
    settings = report['settings']
    expected = {'viewers': 4, 'seconds': 120, 'sharerKbit': 1000, 'viewerKbit': [5000], 'webSource': 'off',
                'receiveOnly': True, 'receiveOnlyLast': 0, 'phoneLast': 0, 'automaticClips':'on',
                'stopDuringTransfer':False, 'late': None, 'cut': None,
                'leave': None, 'refusedPull': False, 'injectedCachedMisses': False, 'primedRealCachedMisses': False}
    require(all(k in settings and settings[k] == v for k, v in expected.items()) and report['cpuRate'] == 1 and report['storageGb'] == 0,
            'The room did not use the prescribed helper-off profile.')
    pairing = report.get('pairing', {})
    require(pairing.get('version') == 1 and pairing.get('seed') == case['seed'], 'Room pairing seed mismatch.')
    require([p['role'] for p in pairing['roles']] == list(ROLES) and set(report['people']) == set(ROLES),
            'The room did not observe the planned participants.')
    require(all(len({p[k] for p in pairing['roles']}) == len(ROLES) for k in ('randomSeed', 'memberId')),
            'The fixture did not observe distinct per-participant identities and random seeds.')
    for p in pairing['roles']:
        role, seed = p['role'], case['seed']
        member = base64.urlsafe_b64encode(participant_tag(seed, role, 'member')[:12]).decode()
        random_seed = participant_tag(seed, role, 'random')[:4].hex()
        require(p['memberId'] == member and p['randomSeed'] == random_seed and
                p['forwarding'] is (role == 'sharer') and type(p['draws']) is int and p['draws'] > 0,
                'The actual participant identity, forwarding flag or random fixture differs from the plan.')
    summary = matrix().metrics(report)
    require(all(window == [0,119] for window in summary['windows'].values()) and
            not summary['uploads'] and not summary['http'] and
            all(v['webBytes'] == 0 and v['appendedWebMediaBytes'] == 0 for v in summary['viewers'].values()),
            'The complete helper-off observation window was not recorded.')
    began = report['pictureBeganEpochMs']
    require(type(began) in (int,float) and math.isfinite(began), 'Missing recorded programme start.')
    clocks = report['pairingClocks']
    require(set(clocks) == set(ROLES), 'A native browser clock check is missing.')
    for role, bounds in clocks.items():
        for when in ('before','after'):
            probe = bounds[when]
            sent, browser_time, received = (probe[k] for k in ('sentEpochMs','rendererEpochMs','receivedEpochMs'))
            require(all(type(t) in (int,float) and math.isfinite(t) for t in (sent,browser_time,received)) and
                    0 <= received-sent <= 100 and sent-2 <= browser_time <= received+2,
                    f'The {role} native browser clock was not verified.')
        require(bounds['before']['receivedEpochMs'] <= began <= bounds['after']['sentEpochMs'],
                'Programme start falls outside the native clock checks.')
    moving = {}
    for role in ROLES[1:]:
        first = report['people'][role].get('firstMotion') or {}
        fields = ('elapsedMs', 'presentationEpochMs', 'firstEpochMs', 'firstMediaTime', 'mediaTime')
        require(all(type(first.get(k)) in (int, float) and math.isfinite(first[k]) for k in fields),
                'Native advancing-frame timestamps are missing.')
        require(0 < first['elapsedMs'] <= 120000 and first['presentationEpochMs'] > first['firstEpochMs']
                and began <= first['firstEpochMs'] < first['presentationEpochMs'] <= clocks[role]['after']['rendererEpochMs']
                and first['mediaTime'] > first['firstMediaTime']
                and type(first['firstPresentedFrames']) is int and type(first['presentedFrames']) is int
                and first['presentedFrames'] > first['firstPresentedFrames'] > 0
                and abs(first['presentationEpochMs'] - began - first['elapsedMs']) <= 0.001,
                'Native advancing-frame timestamps are inconsistent.')
        moving[role] = first['elapsedMs']
    return {'startMs': max(moving.values()), 'viewersMs': moving, 'sampledStartup': summary['startup'],
            'frozen': summary['frozen'], 'longest': summary['longest'], 'browser': summary['browser']}


def paired_bound(values):
    require(len(values) == 8, 'The paired margin check needs all eight triplets.')
    ordered = sorted(values)
    return {'upperMs': ordered[6], 'medianMs': statistics.median(ordered), 'worstMs': ordered[-1]}


def differences(observations, first, second, field):
    return [float(Decimal(str(group[first][field])) - Decimal(str(group[second][field]))) for group in observations]


def score(policy, observations):
    require(policy == POLICY and len(observations) == 8 and
            all(set(group) == {'r1','r2','candidate'} for group in observations), 'Missing matched playback trials.')
    replay = differences(observations, 'r2', 'r1', 'startMs')
    candidate = differences(observations, 'candidate', 'r1', 'startMs')
    cross = differences(observations, 'candidate', 'r2', 'startMs')
    base = {'policy': policy, 'candidateMinusR1Ms': candidate, 'candidateMinusR2Ms': cross,
            'r2MinusR1Ms': replay, 'triplets': observations, 'problems': []}
    margin = MARGIN_MS
    reverse = [-v for v in replay]
    base.update(marginMs=margin, bound=paired_bound(candidate), crosscheck=paired_bound(cross),
                nominalOneSidedMedianCoverage=247/256, orderStatistic='7th smallest of 8',
                worstObservedStartMs={arm:max(group[arm]['startMs'] for group in observations)
                                      for arm in ('r1','r2','candidate')},
                releaseRepeatForward=paired_bound(replay), releaseRepeatReverse=paired_bound(reverse),
                seedsAtOrAboveMargin=[i for i,v in enumerate(candidate,1) if v >= margin])
    if max(base['releaseRepeatForward']['upperMs'], base['releaseRepeatReverse']['upperMs']) >= margin:
        base['status'] = 'INCONCLUSIVE'
        base['problems'].append('The two released-player controls could not establish repeatability within the margin.')
    elif base['bound']['upperMs'] >= margin:
        base['status'] = 'HOLD'
        base['problems'].append('The upper bound on the typical delay is at or above the startup margin.')
    else:
        base['status'] = 'PASS'
    base['passed'] = base['status'] == 'PASS'
    return base


def summarise(directory, manifest, captures):
    groups = {}
    names = [case['name'] for case in manifest['cases']]
    require(set(captures) == set(names), 'The capture index does not match the planned trial set.')
    for case in manifest['cases']:
        name = case['name']
        path = directory/f'stream-lab-{name}.json'
        item = captures[name]
        require(item['state'] == 'finished' and item['exit'] == 0 and
                item['sha256'] == matrix().digest(path), f'Incomplete or changed native capture for {name}.')
        attempt = directory/f"{name}-attempt-{item['attempt']}"
        require(read(attempt/f'programme-start-attempted-{name}.json') == {'name':name,'seed':case['seed']},
                'Native attempt-to-start marker mismatch.')
        for failure in item['preflightFailures']:
            prior = directory/f"{name}-attempt-{failure['attempt']}"
            raw, log = prior/path.name, prior/'room.log'
            require(not (prior/f'programme-start-attempted-{name}.json').exists() and
                    (matrix().digest(log) if log.exists() else None) == failure['logSha256'] and
                    (matrix().digest(raw) if raw.exists() else None) == failure['reportSha256'] and
                    (not raw.exists() or before_programme(read(raw))), 'Retained pre-playback evidence changed.')
        groups.setdefault(case['number'], {})[case['arm']] = validated_observation(read(path), case, manifest)
    require(len({row['browser'] for group in groups.values() for row in group.values()}) == 1,
            'The reported browser version differs across rooms.')
    ordered = [groups[n] for n in sorted(groups)]
    result = score(manifest['policy'], ordered)
    result.update(candidate=manifest['candidate'], release=manifest['release'],
                  seeds=[case['seed'] for case in manifest['cases'] if case['arm'] == 'r1'])
    # Feed the same scoring path an exact-margin regression derived from the actual released observations.
    margin = MARGIN_MS
    delayed = []
    for group in ordered:
        original = group['r1']
        moving = {role: Decimal(str(t)) + margin for role, t in original['viewersMs'].items()}
        delayed.append(dict(r1=original, r2=original,
                            candidate={**original, 'viewersMs':moving, 'startMs':max(moving.values())}))
    test = score(manifest['policy'], delayed)
    require(test['status'] == 'HOLD' and test['bound']['upperMs'] == margin,
            'The startup scorer did not reject the exact-margin positive control.')
    result['sensitivity'] = {'scope':'in-memory delayed release measurements', 'delayMs':margin,
                             'status':test['status'], 'upperMs':test['bound']['upperMs']}
    return result


def verify(directory, *, reference, release_sha256, browser, policy, app=APP):
    directory = Path(directory)
    expected = manifest_for(reference, release_sha256, browser, policy, app)
    require(read(directory/'manifest.json') == expected, 'The calibration inputs differ from the current build.')
    result = summarise(directory, expected, read(directory/'captures.json'))
    require(read(directory/'verdict.json') == result and result['passed'], 'The startup calibration has no verified pass.')
    return result


def before_programme(report):
    return (bool(report.get('failure')) and isinstance(report.get('people'), dict) and
            all(p.get('samples') == [] for p in report['people'].values()) and
            not report.get('pictureBeganEpochMs') and not report.get('pairing') and not report.get('sound'))


def keep_capture(folder, index, captures, case, attempt, code):
    name = case['name']
    raw = attempt/f'stream-lab-{name}.json'
    log = attempt/'room.log'
    report = read(raw) if raw.is_file() else None
    started = (attempt/f'programme-start-attempted-{name}.json').exists()
    if not started and (report is None or before_programme(report)):
        entry = captures[name]
        entry['state'] = 'before-programme'
        entry['preflightFailures'] = entry.get('preflightFailures', []) + [
            {'attempt':entry['attempt'], 'exit':code,
             'reportSha256':matrix().digest(raw) if report else None,
             'logSha256':matrix().digest(log) if log.exists() else None}]
        matrix().save(index, captures)
        cause = report.get('failure') if report else f'no programme or capture (exit {code})'
        raise ValueError(f'{name} stopped before playback: {cause}. Retained attempt: {attempt}. Log: {log}')
    entry = captures[name]
    # Once a programme has run, seal its receipt and outcome before attempting to grade it.
    digest = matrix().digest(raw) if report is not None else None
    if digest:
        target = folder/raw.name
        if target.exists():
            require(matrix().digest(target) == digest, f'Conflicting retained capture for {name}.')
        else:
            os.link(raw, target)
    entry.update(state='finished', exit=code, sha256=digest)
    matrix().save(index, captures)
    cause = (report or {}).get('failure') or f'exit {code}'
    require(code == 0 and report is not None, f'{name} stopped after the attempt to start playback: {cause}. See {log}.')
    return report


def native_observation(folder, index, captures, case, manifest, args, app, env):
    name = case['name']
    entry = captures.get(name)
    path = folder/f'stream-lab-{name}.json'
    if entry and entry['state'] == 'finished':
        require(entry['exit'] == 0 and path.is_file() and entry['sha256'] == matrix().digest(path),
                f'{name} previously failed or its capture changed. See {folder}/{name}-attempt-{entry["attempt"]}/room.log.')
        return validated_observation(read(path), case, manifest)
    if entry and entry['state'] == 'started':
        prior = folder/f'{name}-attempt-{entry["attempt"]}'
        received = prior/path.name
        if received.is_file() or (prior/f'programme-start-attempted-{name}.json').exists():
            code = 0 if received.is_file() and not read(received).get('failure') else 1
            report = keep_capture(folder,index,captures,case,prior,code)
            return validated_observation(report,case,manifest)
    require(not path.exists(), f'Unbound native capture for {name}.')
    number = entry['attempt']+1 if entry else 1
    attempt = folder/f'{name}-attempt-{number}'
    captures[name] = {'state':'started', 'attempt':number, 'preflightFailures':(entry or {}).get('preflightFailures',[])}
    matrix().save(index, captures)
    attempt.mkdir()
    root = app if case['arm'] == 'candidate' else args.reference
    cmd = ['node', str(app/'checks/stream-lab.mjs'), '--app-dir', str(root), '--name', name,
           '--out', str(attempt), '--seconds', '120', '--pair-seed', case['seed'],
           *matrix().ROOMS['receive'], '--viewer-kbit', '5000', '--check-sound']
    print(f"Measuring {name} ({case['seed']}).", flush=True)
    with (attempt/'room.log').open('x') as log:
        try:
            code = subprocess.run(cmd, cwd=app, env=env, timeout=300, stdout=log, stderr=log).returncode
        except subprocess.TimeoutExpired:
            code = 124
        except OSError as error:
            log.write(str(error)+'\n')
            code = 126
    report = keep_capture(folder,index,captures,case,attempt,code)
    return validated_observation(report,case,manifest)


def measure(args, *, app=APP):
    folder = args.out.resolve()
    folder.mkdir(parents=True, exist_ok=True)
    manifest = manifest_for(args.reference, args.release_sha256, args.browser, args.policy, app)
    marker, index = folder/'manifest.json', folder/'captures.json'
    if marker.exists():
        require(read(marker) == manifest, 'Inputs have changed since this native calibration began.')
    else:
        require(not any(folder.glob('stream-lab-*.json')) and not index.exists(),
                'Native captures without their original manifest cannot be used.')
        matrix().save(marker, manifest)
    captures = read(index) if index.exists() else {}
    env = {k:v for k,v in os.environ.items() if not k.startswith(('LAB_', 'WEB_SOURCE_', 'BUNNY_'))}
    env.update(PILOT_BROWSER=manifest['browser'], LAB_KEEP_SOUND='1')
    for case in manifest['cases']:
        try:
            row = native_observation(folder, index, captures, case, manifest, args, app, env)
        except (ValueError, KeyError, TypeError, OSError) as error:
            attempt = captures.get(case['name'], {}).get('attempt', 1)
            location = folder/f"{case['name']}-attempt-{attempt}"
            raise ValueError(f'{error} Native evidence: {location}') from error
        print(f"  {case['name']}: last viewer first moving frame {row['startMs']:.1f} ms.", flush=True)
    result = summarise(folder, manifest, captures)
    matrix().save(folder/'verdict.json', result)
    for i,(seed,group,delta) in enumerate(zip(result['seeds'], result['triplets'], result['candidateMinusR1Ms']), 1):
        times = ' / '.join(format(group[arm]['startMs'], '.1f') for arm in ('r1','r2','candidate'))
        print(f"  Seed {i} ({seed}): R1 / R2 / candidate {times} ms; candidate minus R1 {delta:+.1f} ms.")
    print(f"  Seventh of eight candidate delays {result['bound']['upperMs']:.3f} ms; "
          f"worst {result['bound']['worstMs']:.3f} ms; required upper bound < {MARGIN_MS} ms.")
    print(f"  Released-player repeatability bounds in each direction: "
          f"{result['releaseRepeatForward']['upperMs']:.3f} / {result['releaseRepeatReverse']['upperMs']:.3f} ms.")
    print(f"{result['status']} {folder/'verdict.json'}", flush=True)
    for problem in result['problems']:
        print(' ', problem)
    return 0 if result['passed'] else 1


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--out', type=Path)
    p.add_argument('--reference', type=Path)
    p.add_argument('--browser', type=Path, default=Path(matrix().CHROME))
    p.add_argument('--release-sha256')
    p.add_argument('--policy', choices=[POLICY], required=True)
    p.add_argument('--plan', action='store_true')
    args = p.parse_args()
    if args.plan:
        for n in plan(args.policy):
            print(n['name'], n['seed'])
        return 0
    if not args.out or not args.reference or not args.release_sha256:
        p.error('Native comparison requires --out, --reference and --release-sha256.')
    if sys.platform != 'darwin':
        raise ValueError('The release calibration requires native Mac Chrome with its H.264 encoder.')
    with socket.socket() as trial:
        trial.bind(('127.0.0.1',0))
    os.umask(0o077)
    with matrix().mac_slot():
        return measure(args)


if __name__ == '__main__':
    try:
        sys.exit(main())
    except (ValueError, OSError, KeyError, TypeError, subprocess.SubprocessError) as error:
        sys.exit(f'Startup calibration stopped. {error}')
