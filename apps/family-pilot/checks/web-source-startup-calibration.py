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
POLICY = 'paired-faster-under-2s'
MANIFEST_VERSION = 3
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
        # Predeclare a fresh set for this policy. Every candidate gets the same eight seeds.
        seed = hashlib.sha256(f'sameend-lab-startup/{policy}/{number}'.encode()).hexdigest()[:16]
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
    return dict(version=MANIFEST_VERSION, policy=policy, cases=list(plan(policy)),
                release=release, candidate=source(app), browser=str(browser),
                browserHash=matrix().digest(browser), frameworks=frameworks,
                labSources={name:matrix().digest(app/'checks'/name) for name in
                            ('stream-lab.mjs','stream-lab-tone.mjs','stream-lab-pairing.mjs','stream-lab-first-motion.mjs',
                             'stream-lab-http-fanout.mjs','fresh-invitation-browser.mjs')},
                metricsHash=matrix().digest(APP/'checks/web-source-matrix.py'),
                calibrationHash=matrix().digest(__file__),
                node={'sha256':matrix().digest(node), 'version':subprocess.check_output([node, '--version'], text=True).strip()})


def require(ok, message):
    if not ok:
        raise ValueError(message)


def participant_tag(seed, role, purpose):
    return hashlib.sha256(f'sameend-lab-{purpose}-v1/{seed}/{role}'.encode()).digest()


def finite(value):
    return type(value) in (int, float) and math.isfinite(value)


def viewer_start(role, probes, frame):
    require(isinstance(probes, list) and 1 <= len(probes) <= 3,
            f'Missing native timing probes for {role}.')
    last_received = last_renderer = 0
    for index, probe in enumerate(probes):
        sent, received, renderer = (probe.get(k) for k in ('hostSendMs', 'hostReceiveMs', 'rendererMs'))
        require(all(finite(value) for value in (sent, received, renderer)) and
                last_received <= sent <= received and last_renderer <= renderer,
                f'The {role} timing probes are inconsistent.')
        require((received - sent <= 100) == (index == len(probes) - 1),
                f'The {role} timing probe lacks a verified round trip of 100 ms or less.')
        last_received, last_renderer = received, renderer

    first, presented = (frame.get(k) for k in ('firstPresentationMs', 'presentationMs'))
    media_first, media = (frame.get(k) for k in ('firstMediaTime', 'mediaTime'))
    first_count, count = (frame.get(k) for k in ('firstPresentedFrames', 'presentedFrames'))
    require(all(finite(value) for value in (first, presented, media_first, media)) and
            0 <= first < presented and media_first < media and
            type(first_count) is int and type(count) is int and 0 < first_count < count,
            f'Missing or inconsistent native advancing frames for {role}.')

    # During the host round trip, the tab sampled its own monotonic clock.
    # Subtract that sample from the tab's frame timestamp, then bound delivery
    # of the sample by the host's send and receive times since publication.
    lower = sent + (presented - renderer)
    upper = received + (presented - renderer)
    require(sent + (first - renderer) >= 0 and 0 < lower <= upper <= 120000,
            f'The {role} advancing frames are outside the observation window.')
    return lower, (lower + upper) / 2, upper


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
    clocks = report.get('pairingClocks', {})
    require(set(clocks) == set(ROLES[1:]), 'The four viewer clock receipts are required.')
    starts = {role: viewer_start(role, probes, report['people'][role].get('firstMotion') or {})
              for role, probes in clocks.items()}
    # Either endpoint of the slowest viewer's interval may come from another viewer.
    return {'startMs': max(v[1] for v in starts.values()),
            'startLowerMs': max(v[0] for v in starts.values()),
            'startUpperMs': max(v[2] for v in starts.values()),
            'viewersMs': {role:v[1] for role,v in starts.items()},
            'viewerRangesMs': {role:[v[0],v[2]] for role,v in starts.items()},
            'sampledStartup': summary['startup'], 'frozen': summary['frozen'],
            'pausedAtEnd': [role for role in ROLES[1:] if report['people'][role]['samples'][-1]['paused']],
            'longest': summary['longest'], 'browser': summary['browser']}


def comparison(observations, first, *references):
    # Take the faster reference within each triplet before ranking the eight
    # differences. Overlapping clock intervals can switch which run is faster.
    def differences(a, b):
        return [float(Decimal(str(group[first][a])) - min(Decimal(str(group[ref][b])) for ref in references))
                for group in observations]
    midpoint = differences('startMs', 'startMs')
    lower = differences('startLowerMs', 'startUpperMs')
    upper = differences('startUpperMs', 'startLowerMs')
    return {'deltasMs':midpoint, 'intervalsMs':list(map(list, zip(lower, upper))),
            'lowerMs':sorted(lower)[6], 'midpointMs':sorted(midpoint)[6], 'upperMs':sorted(upper)[6],
            'medianMs':statistics.median(midpoint), 'worstMs':max(midpoint)}


def score(policy, observations):
    require(policy == POLICY and len(observations) == 8 and
            all(set(group) == {'r1','r2','candidate'} for group in observations), 'Missing matched playback trials.')
    candidate = comparison(observations, 'candidate', 'r1', 'r2')
    against_r1 = comparison(observations, 'candidate', 'r1')
    against_r2 = comparison(observations, 'candidate', 'r2')
    replay = comparison(observations, 'r2', 'r1')
    reverse = comparison(observations, 'r1', 'r2')
    margin = MARGIN_MS
    base = {'policy':policy, 'marginMs':margin, 'triplets':observations, 'problems':[],
            'candidateMinusR1Ms':against_r1['deltasMs'], 'candidateMinusR2Ms':against_r2['deltasMs'],
            'candidateMinusFasterMs':candidate['deltasMs'], 'bound':candidate,
            'r2MinusR1Ms':replay['deltasMs'],
            'nominalOneSidedMedianCoverage':247/256, 'orderStatistic':'7th smallest of 8',
            'worstObservedStartMs':{arm:max(group[arm]['startMs'] for group in observations)
                                    for arm in ('r1','r2','candidate')},
            'releaseRepeatForward':replay, 'releaseRepeatReverse':reverse,
            'seedsUnderMargin':[i for i,(_,high) in enumerate(candidate['intervalsMs'],1) if high < margin],
            'seedsAtOrAboveMargin':[i for i,(low,_) in enumerate(candidate['intervalsMs'],1) if low >= margin],
            'seedsUncertain':[i for i,(low,high) in enumerate(candidate['intervalsMs'],1) if low < margin <= high]}
    if candidate['lowerMs'] >= margin:
        base['status'] = 'HOLD'
        base['problems'].append('The matched differences establish a startup delay at or above the margin.')
    elif candidate['upperMs'] >= margin:
        base['status'] = 'INCONCLUSIVE'
        base['problems'].append('Measurement uncertainty crosses the startup margin.')
    else:
        base['status'] = 'PASS'
    base['passed'] = base['status'] == 'PASS'
    return base


def summarise(directory, manifest, captures):
    require(manifest['version'] == MANIFEST_VERSION and manifest['policy'] == POLICY
            and manifest['cases'] == list(plan(POLICY)), 'The recorded startup plan differs from the approved plan.')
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
    # Shifting copies of measured release starts preserves their actual precision.
    # At exactly the margin an uncertain comparison may be inconclusive; it must never pass.
    delayed = []
    for group in ordered:
        original = min((group['r1'], group['r2']), key=lambda row: row['startMs'])
        timing = {k:Decimal(str(original[k])) + MARGIN_MS for k in ('startMs', 'startLowerMs', 'startUpperMs')}
        delayed.append(dict(group, candidate=timing))
    test = score(manifest['policy'], delayed)
    require(not test['passed'] and test['bound']['midpointMs'] == MARGIN_MS and
            test['bound']['lowerMs'] <= MARGIN_MS <= test['bound']['upperMs'],
            'The startup scorer did not block the exact-margin positive control.')
    result['sensitivity'] = {'scope':'in-memory delayed release measurements', 'delayMs':MARGIN_MS,
                             'status':test['status'], 'midpointMs':test['bound']['midpointMs'],
                             'lowerMs':test['bound']['lowerMs'], 'upperMs':test['bound']['upperMs']}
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
        print(f"  {case['name']}: last viewer first moving frame {row['startMs']:.1f} ms. "
              f"Tone verified on the host and all four viewers. Frozen viewer-seconds {row['frozen']}. "
              f"Paused at the end – {', '.join(row['pausedAtEnd']) or 'none'}.", flush=True)
    result = summarise(folder, manifest, captures)
    matrix().save(folder/'verdict.json', result)
    for i,(seed,group,delta) in enumerate(zip(result['seeds'], result['triplets'], result['candidateMinusFasterMs']), 1):
        times = ' / '.join(format(group[arm]['startMs'], '.1f') for arm in ('r1','r2','candidate'))
        low, high = result['bound']['intervalsMs'][i - 1]
        print(f"  Seed {i} ({seed}) R1 / R2 / candidate {times} ms. "
              f"R2 minus R1 {result['r2MinusR1Ms'][i - 1]:+.1f} ms, "
              f"candidate minus faster release {delta:+.1f} ms (range {low:+.1f} to {high:+.1f} ms).")
    print(f"  {len(result['seedsUnderMargin'])} of 8 groups clearly under {MARGIN_MS} ms extra. At least 7 required.")
    print(f"  Seventh delay {result['bound']['midpointMs']:.3f} ms "
          f"(range {result['bound']['lowerMs']:.3f} to {result['bound']['upperMs']:.3f} ms). "
          f"Worst extra delay {result['bound']['worstMs']:.3f} ms.")
    print(f"  Release repeatability bounds in each direction (diagnostic only) "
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
