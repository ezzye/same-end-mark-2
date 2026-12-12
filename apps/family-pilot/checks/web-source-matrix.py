#!/usr/bin/env python3
"""Compare the released and candidate players on one Mac, then compare Bunny on and off.

Run with --help. Build both checkouts before starting. Measurements use the same browser,
harness, synthetic programme sound and upload shaping for either build. Only synthetic media
goes to Bunny. A dedicated second pull zone can exercise real cached errors without modifying
the normal pull zone. Without a fault zone the viewer sees a locally injected twelve-second
cached miss based on the London measurements; reports identify the source of the fault.
"""
import argparse
from contextlib import contextmanager
import fcntl
import getpass
import hashlib
import importlib.util
import json
import math
import os
import re
import signal
import stat
from pathlib import Path
import secrets
import socket
import statistics
import subprocess
import sys
import threading
import time

APP = Path(__file__).resolve().parents[1]
ROOMS = {
    'receive': ['--viewers', '4', '--sharer-kbit', '1000', '--receive-only'],
    'early-cut': ['--viewers', '3', '--sharer-kbit', '450', '--cut', 'sharer@25-45'],
    'slow-relays': ['--viewers', '3', '--sharer-kbit', '300'],
    'fast-relays': ['--viewers', '3', '--sharer-kbit', '2000'],
    'late-phone': ['--viewers', '4', '--sharer-kbit', '2000', '--late', '1@60',
                   '--receive-only-last', '1', '--phone-last', '1'],
    'mixed-one': ['--viewers', '3', '--sharer-kbit', '450', '--receive-only-last', '1'],
    'mixed-two': ['--viewers', '4', '--sharer-kbit', '450', '--receive-only-last', '2'],
}
FAULTS = ('connection-refused', 'cached-errors')
MATCHED_POLICY = 'paired-interruptions-v1'
CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def save(path, data):
    tmp = path.with_suffix('.tmp')
    tmp.write_text(json.dumps(data, indent=2) + '\n')
    tmp.replace(path)


def plan(phase, selected=(), refused_first=False):
    cases = [(name, config) for name, config in ROOMS.items()]
    modes = ['release', 'candidate-off'] if phase == 'dark' else ['off', 'on']
    if phase == 'live':
        cases.extend((name, ROOMS['receive']) for name in FAULTS)
    cases = [(room, config) for room, config in cases if not selected or room in selected]
    groups = [[case for case in cases if case[0] == 'connection-refused'],
              [case for case in cases if case[0] != 'connection-refused']] if refused_first else [cases]
    for group in groups:
        for repeat in range(1, 4):
            for room, config in group:
                for mode in (modes if repeat % 2 else modes[::-1]):
                    yield room, config, repeat, mode


def mixed_opening_observation(report):
    """Diagnostic only. An offer and a completed download are different events."""
    people = report.get('people', {})
    offers = [sample.get('openingOffer') for sample in people.get('sharer', {}).get('samples', [])
              if sample.get('openingOffer') in ('waiting', 'holder', 'fallback')]
    completions = []
    for number in range(1, 5):
        events = people.get(f'viewer-{number}', {}).get('openingTransfers') or []
        times = [e['msAfterPictureStart'] for e in events if e.get('event') == 'fetch-end'
                 and e.get('seq') == 1 and type(e.get('msAfterPictureStart')) in (int, float)]
        if times:
            completions.append((min(times), 'relay' if number <= 2 else 'receive-only'))
    first = 'unknown'
    if len(completions) == 4:
        earliest = min(t for t, _ in completions)
        roles = {role for t, role in completions if t == earliest}
        first = roles.pop() if len(roles) == 1 else 'tie'
    return f"Opening offer {offers[-1] if offers else 'none observed'}. First recorded fragment 1 completion {first}."


def completed_capture(report):
    """Keep completed playback failures, including the shorter scheduled late joins."""
    settings = report.get('settings', {})
    viewers = {k: v.get('samples', []) for k, v in report.get('people', {}).items() if k != 'sharer'}
    if not report.get('browserClosed') or not viewers or len(viewers) != settings.get('viewers'):
        return False
    if settings.get('late') is not None:
        late = re.fullmatch(r'(\d+)@(\d+)', str(settings['late']))
        if not late:
            return False
        count, start = map(int, late.groups())
        if not 0 < count <= len(viewers) or settings.get('seconds', 120) != 120 or not 0 <= start < 120:
            return False
        # stream-lab joins the last N viewers at the start of the specified tick.
        for i in range(len(viewers) - count + 1, len(viewers) + 1):
            samples = viewers.pop(f'viewer-{i}', [])
            if [s.get('second') for s in samples] != list(range(start, 120)):
                return False
    return all(len(samples) >= 100 for samples in viewers.values())


def verify_programme_tone(run):
    """Require measured 440 Hz PCM at the captured tab and every viewer. Silent AAC still decodes."""
    sound = run.get('sound')
    decoded = sound.get('additionalDecodedAudioBytes') if isinstance(sound, dict) else None
    if run.get('withSound') is not True or type(decoded) is not int or decoded <= 1000:
        raise ValueError('Programme sound did not pass the viewer playback check')
    tone = sound.get('programmeTone')
    if (not isinstance(tone, dict) or type(tone.get('version')) is not int or tone['version'] != 1
            or tone.get('frequencyHz') != 440):
        raise ValueError('Missing or unsupported 440 Hz programme tone evidence')
    people, viewers = run.get('people'), tone.get('viewers')
    if (not isinstance(people, dict) or 'sharer' not in people or not isinstance(viewers, dict)
            or not viewers or set(viewers) != set(people) - {'sharer'}):
        raise ValueError('Programme tone measurements must cover every viewer')

    def finite_number(x):
        return (type(x) is int and abs(x) <= 2**53-1) or (type(x) is float and math.isfinite(x))

    def check_windows(role, windows):
        if not isinstance(windows, list) or len(windows) != 4:
            raise ValueError(f'{role}: expected four programme tone windows')
        previous = None
        for window in windows:
            if not isinstance(window, dict):
                raise ValueError(f'{role}: invalid programme tone window')
            end, rms, amplitude = (window.get(key) for key in ('endSeconds', 'rms', 'toneAmplitude'))
            if (not all(map(finite_number, (end, rms, amplitude))) or end <= 0 or rms < 0.00025
                    or amplitude < max(0.0003, rms * 0.65)):
                raise ValueError(f'{role}: programme tone missing or invalid')
            if previous is not None and not math.isclose(end - previous, 0.1, rel_tol=0, abs_tol=1e-5):
                raise ValueError(f'{role}: programme tone windows must be consecutive at 100 ms')
            previous = end

    check_windows('capture', tone.get('capture'))
    for role, windows in viewers.items():
        check_windows(role, windows)

    # Older recordings did not sample mute state. Once recorded, require the
    # sound click to be tied to a moving picture in each viewer's own timeline.
    if 'checks' not in sound and not any('muted' in s for p in people.values() for s in p['samples']):
        return
    checks = sound.get('checks')
    if not isinstance(checks, dict) or set(checks) != set(viewers):
        raise ValueError('Programme sound checks must cover every viewer')
    for role, check in checks.items():
        if not isinstance(check, dict) or 'error' in check:
            raise ValueError(f'{role}: missing programme sound check')
        second, decoded = check.get('second'), check.get('additionalDecodedAudioBytes')
        if type(second) is not int or second <= 0 or type(decoded) is not int or decoded <= 1000:
            raise ValueError(f'{role}: invalid programme sound check')
        samples = {s['second']: s for s in people[role]['samples']}
        prior, now = samples.get(second - 1), samples.get(second)
        if (not prior or not now or prior.get('paused') is not False or now.get('paused') is not False
                or now.get('muted') is not True or now.get('breakMode', 'picture') != 'picture'
                or not all(finite_number(prior.get(k)) and finite_number(now.get(k))
                           and now[k] > prior[k] for k in ('time', 'frames'))):
            raise ValueError(f'{role}: sound check requires a muted, advancing picture')


def metrics(run):
    if run.get('failure') or run['errors'] or not run.get('browserClosed'):
        raise ValueError('Browser run failed or had missing samples')
    verify_programme_tone(run)
    viewers = {}
    for name, person in run['people'].items():
        if name == 'sharer':
            continue
        samples = person['samples']
        if len(samples) < 2 or any(b['second'] != a['second'] + 1 for a, b in zip(samples, samples[1:])):
            raise ValueError(f'Incomplete sampling for {name}')
        first = None
        frozen = longest = streak = 0
        for prior, now in zip(samples, samples[1:]):
            if now['frames'] > prior['frames'] and not now['paused']:
                first = first or now
                streak = 0
            elif first is not None:
                frozen += 1
                streak += 1
                longest = max(streak, longest)
        if first is None:
            raise ValueError(f'{name} never saw a moving picture')
        last = samples[-1]
        if not last.get('decodedAudio') or not last['decodedAudio'] > 0:
            raise ValueError(f'{name} decoded no programme audio')
        viewers[name] = {
            'startup': first['second'] - samples[0]['second'], 'frozen': frozen,
            'longest': longest, 'withoutPicture': first['second'] - samples[0]['second'] + frozen,
            'hostBytes': last['fromHost'], 'peerBytes': last['fromViewers'], 'webBytes': last.get('fromWeb', 0),
            'appendedWebMediaBytes': last.get('appendedWebMediaBytes', 0),
            'firstPictureBytes': {k: first.get(k, 0) for k in ('fromHost', 'fromViewers', 'fromWeb')},
        }
    if len(viewers) != run['settings']['viewers']:
        raise ValueError('Not all requested viewers were measured')
    samples = run['people']['sharer']['samples']
    if len(samples) < 2 or any(b['second'] != a['second'] + 1 for a, b in zip(samples, samples[1:])):
        raise ValueError('Incomplete sampling for the host')
    windows = {name: [person['samples'][0]['second'], person['samples'][-1]['second']]
               for name, person in run['people'].items()}
    levels = [(x['second'], x['picture']['appliedTargetBitsPerSecond'])
              for x in samples if (x.get('picture') or {}).get('appliedTargetBitsPerSecond')]
    if not levels:
        raise ValueError('No applied host picture bitrate was recorded')
    host = samples[-1].get('webSource') or {}
    return {
        'startup': max(v['startup'] for v in viewers.values()),
        'frozen': sum(v['frozen'] for v in viewers.values()), 'longest': max(v['longest'] for v in viewers.values()),
        # The shared uplink shaper charges both RTC data and the host's Bunny PUTs.
        'hostUplinkBytes': samples[-1]['uplinkSent'], 'windows': windows,
        'hostMediaSequence': samples[-1]['mediaSequence'],
        'minimumBitrate': min(b for _, b in levels), 'finalBitrate': levels[-1][1],
        'meanBitrate': round(statistics.mean(b for _, b in levels)),
        'hostPictureChanges': [(t, b) for i, (t, b) in enumerate(levels) if i == 0 or b != levels[i-1][1]],
        'viewers': viewers, 'uploads': host.get('upload'), 'http': run.get('providerHttp', {}),
        'browser': run['browser'], 'bundleSha256': run['bundleSha256'],
        'injectedCachedMisses': run['settings'].get('injectedCachedMisses', False),
    }


def receive_rates(report):
    """Diagnostic after metrics(). Four viewers, samples 0 to 119, no setup bytes.

    Aggregate delivery includes buffered data. Appending media from Bunny is
    distinct from rendering it. The host shaper charges HTTP PUTs and peer data.
    These application rates do not measure maximum network capacity.
    """
    people = report.get('people', {})
    if len(people) != 5 or 'sharer' not in people:
        return None
    host = delivered = appended = 0
    ticks = 120
    for name, person in people.items():
        samples = person['samples']
        if len(samples) != ticks or any(s['second'] != i for i, s in enumerate(samples)):
            return None
        keys = ('uplinkSent',) if name == 'sharer' else ('fromHost', 'fromViewers', 'fromWeb', 'appendedWebMediaBytes')
        for key in keys:
            values = [sample.get(key) for sample in samples]
            if (any(type(v) is not int or v < 0 or v >= 2**53 for v in values)
                    or any(b < a for a, b in zip(values, values[1:]))):
                return None
            delta = values[-1] - values[0]
            if key == 'uplinkSent':
                host = delta
            elif key == 'appendedWebMediaBytes':
                appended += delta
            else:
                delivered += delta
    # One-second samples provide one fewer elapsed interval than ticks.
    divisor = (ticks - 1) * 1000
    return dict(deliveredKbps=delivered * 8 / divisor, appendedWebKbps=appended * 8 / divisor,
                hostUplinkKbps=host * 8 / divisor)


def receive_only_pair_problem(before, after):
    """Only conditions that cannot be repaired by a wider control spread."""
    if not (after['uploads'] or {}).get('uploaded') or not any(
            viewer['appendedWebMediaBytes'] > 0 for viewer in after['viewers'].values()):
        return 'no verified Bunny media was appended to a viewer player'
    if before['frozen'] > 0:
        return None if after['frozen'] < before['frozen'] else 'frozen viewer-seconds did not decrease'
    if after['frozen'] != 0:
        return 'playback froze with a zero-freeze control'
    # At the floor, compare equal observation windows. A shorter or lower-quality
    # source can artificially reduce host bytes and the time a viewer takes to start.
    if before['windows'] != after['windows']:
        return 'the observation windows differ'
    if (after['hostMediaSequence'] < before['hostMediaSequence'] or
            any(after[key] < before[key] for key in ('minimumBitrate', 'meanBitrate', 'finalBitrate'))):
        return 'less source material or a lower picture level could account for the result'
    return None


def receive_only_problem(before, after, controls):
    problem = receive_only_pair_problem(before, after)
    if problem or before['frozen'] > 0:
        return problem
    if any(row['windows'] != after['windows'] for row in controls):
        return 'the observation windows differ'

    def control_spread(key):
        values = [row[key] for row in controls]
        return max(values) - min(values)

    saved_bytes = before['hostUplinkBytes'] - after['hostUplinkBytes']
    uplink_spread = control_spread('hostUplinkBytes')
    earlier_start = before['startup'] - after['startup']
    if saved_bytes > uplink_spread:
        return None
    if earlier_start > control_spread('startup') and saved_bytes >= -uplink_spread:
        return None
    return 'neither net host upload savings nor earlier startup exceeded control variability at zero freezes'


def startup_inputs(matrix_directory, reference, release_sha256, browser, policy):
    return dict(directory=matrix_directory.parent / 'matched-receive-startup',
                reference=reference, release_sha256=release_sha256, browser=browser, policy=policy)


def verified_startup(directory, *, reference, release_sha256, browser, policy):
    if policy != MATCHED_POLICY:
        raise ValueError('The dark receive comparison requires the paired interruption policy.')
    path = APP / 'checks/web-source-startup-calibration.py'
    spec = importlib.util.spec_from_file_location('web_source_startup_calibration', path)
    calibration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(calibration)
    verdict = calibration.verify(directory, reference=reference, release_sha256=release_sha256,
                                 browser=browser, policy=policy, app=APP)
    if verdict['passed'] is not True or verdict['policy'] != policy:
        raise ValueError('The paired interruption policy has no passing recording.')
    return dict(policy=policy, manifestSha256=digest(directory/'manifest.json'),
                capturesSha256=digest(directory/'captures.json'), verdictSha256=digest(directory/'verdict.json'))


def compare(rows, phase, selected=(), *, matched_startup=None):
    if matched_startup is not None:
        if phase != 'dark' or (selected and 'receive' not in selected):
            raise ValueError('Matched interruption evidence applies only to the dark receive room.')
        inputs, expected = matched_startup
        if verified_startup(**inputs) != expected:
            raise ValueError('The matched receive interruption evidence differs from the dark matrix manifest.')
    problems = []
    rooms = list(ROOMS) + (list(FAULTS) if phase == 'live' else [])
    control, treatment = ('release', 'candidate-off') if phase == 'dark' else ('off', 'on')
    for room in rooms:
        if selected and room not in selected:
            continue
        controls = [rows.get((room, i, control)) for i in range(1, 4)]
        treatment_rows = [rows.get((room, i, treatment)) for i in range(1, 4)]
        if not all(controls + treatment_rows):
            problems.append(room + ': missing repeats')
            continue
        for key in ('startup', 'frozen', 'longest', 'minimumBitrate', 'finalBitrate', 'meanBitrate'):
            # The verified paired study replaces these two noisy comparisons
            # only for dark receive. Keep longest freeze and all picture checks.
            if matched_startup is not None and room == 'receive' and key in ('startup', 'frozen'):
                continue
            values = [x[key] for x in controls]
            spread = max(values) - min(values)
            for i, (before, after) in enumerate(zip(values, treatment_rows), 1):
                regression = before - after[key] if 'Bitrate' in key else after[key] - before
                if regression > spread:
                    problems.append(f'{room} repeat {i}: {key} regression {regression} exceeds control spread {spread}')
        if phase == 'live':
            for i, (before, after) in enumerate(zip(controls, treatment_rows), 1):
                web = sum(v['webBytes'] for v in after['viewers'].values())
                pushes = (after['uploads'] or {}).get('uploaded', 0)
                gets = [traffic['get'] for traffic in after['http'].values()]
                if room == 'receive':
                    problem = receive_only_problem(before, after, controls)
                    if problem:
                        problems.append(f'{room} repeat {i}: {problem}')
                if room in ('early-cut', 'slow-relays', 'mixed-one') and (pushes or web):
                    problems.append(f'{room} repeat {i}: tight host uploaded or viewer used helper')
                if room in FAULTS and (not pushes or any(
                    v['hostBytes'] + v['peerBytes'] <= 0 for v in after['viewers'].values()
                )):
                    problems.append(f'{room} repeat {i}: uploads and peer playback must both be demonstrated')
                if room == 'connection-refused' and (web or not any(x.get('failed') for x in gets)):
                    problems.append(f'{room} repeat {i}: refused requests and peer fallback not demonstrated')
                if room == 'cached-errors':
                    key = '404' if after['injectedCachedMisses'] else 'cached404'
                    if not any(x.get(key) for x in gets):
                        problems.append(f'{room} repeat {i}: the expected negative-cache response was not observed')
    return problems


@contextmanager
def mac_slot():
    path = Path('/private/tmp') / f'same-end-mac-qualification-{os.getuid()}.lock'
    with os.fdopen(os.open(path, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600), 'r+') as lock:
        info = os.fstat(lock.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o600:
            raise RuntimeError('The Mac qualification lock is not a private owned regular file.')
        print('Waiting for the shared Mac qualification slot.', flush=True)
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield


class FirstPairFailed(Exception):
    """Carries only the fixed messages returned by the pair acceptance checks."""


def run_matrix(args):
    if args.error_pull_base and (
        not re.fullmatch(r'https://[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.b-cdn\.net', args.error_pull_base)
        or args.error_pull_base == 'https://sameend-test-london.b-cdn.net'
    ):
        raise SystemExit('Expected the HTTPS origin of a separate Bunny test pull zone.')
    if sys.platform != 'darwin':
        raise SystemExit('This qualification uses the Mac hardware encoder.')
    # Discover a denied listener before prompting for a secret or spending time on the matrix.
    with socket.socket() as probe:
        probe.bind(('127.0.0.1', 0))
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    if not args.browser.is_file():
        raise SystemExit('Chrome executable missing.')
    framework_root = args.browser.resolve().parents[1] / 'Frameworks'
    framework_hashes = {str(f.relative_to(framework_root)): digest(f)
                        for f in framework_root.glob('*.framework/Versions/Current/* Framework') if f.is_file()}
    base_env = {k: v for k, v in os.environ.items() if not k.startswith(('WEB_SOURCE_', 'BUNNY_', 'LAB_'))}
    base_env.update(PILOT_BROWSER=str(args.browser.resolve()), LAB_KEEP_SOUND='1')
    ref = args.reference.resolve() if args.reference else APP
    if args.phase == 'dark' and (not args.reference or ref == APP or not args.release_sha256):
        raise SystemExit('Dark comparisons require a separate built release and its verified --release-sha256.')
    release_hash = digest(ref / 'dist/app.js')
    if args.phase == 'dark' and release_hash != args.release_sha256:
        raise SystemExit('Release bundle differs from the supplied verified digest.')
    dark_hash = digest(APP / 'dist/app.js')
    prefix = 'ws-lab-' + secrets.token_hex(6)
    manifest_path = out / 'manifest.json'
    if manifest_path.exists():
        prefix = json.loads(manifest_path.read_text())['prefix']
    if not re.fullmatch(r'ws-lab-[0-9a-f]{12}', prefix):
        raise ValueError('Invalid test prefix in the saved manifest.')
    source_files = ('server.mjs', 'index.html', 'streaming-config.json', 'infra/web-source.mjs',
                    'infra/web-source-sweep.mjs', 'package-lock.json', 'checks/web-source-matrix-cleanup.mjs',
                    'checks/stream-lab-tone.mjs')
    def source_hashes(root):
        return {name: digest(root / name) for name in source_files if (root / name).is_file()}
    manifest = dict(candidateSource=source_hashes(APP), releaseSource=source_hashes(ref), phase=args.phase, candidate=dark_hash, release=release_hash,
                    harness=digest(APP / 'checks/stream-lab.mjs'), driver=digest(__file__),
                    candidateTree=subprocess.check_output(['git', 'rev-parse', 'HEAD^{tree}'], cwd=APP, text=True).strip(),
                    releaseTree=subprocess.check_output(['git', 'rev-parse', 'HEAD^{tree}'], cwd=ref, text=True).strip(),
                    browser=str(args.browser.resolve()), browserSha256=digest(args.browser), frameworks=framework_hashes,
                    prefix=prefix, errorZone=args.error_pull_base)
    matched = None
    if getattr(args, 'matched_startup_policy', None):
        if args.phase != 'dark' or (args.room and 'receive' not in args.room):
            raise ValueError('Matched interruption evidence applies only to the dark receive room.')
        inputs = startup_inputs(out, ref, args.release_sha256, args.browser, args.matched_startup_policy)
        manifest['matchedReceiveStartup'] = verified_startup(**inputs)
        matched = (inputs, manifest['matchedReceiveStartup'])
    # This folder is a resumable run for one immutable set of inputs.
    if manifest_path.exists() and json.loads(manifest_path.read_text()) != manifest:
        raise SystemExit('Inputs have changed. Use a new result directory.')
    save(manifest_path, manifest)
    verdict_path = out / ('verdict-' + '-'.join(sorted(args.room)) + '.json' if args.room else 'verdict.json')
    save(verdict_path, {'passed': False, 'problems': ['Measurement in progress']})
    provider_env = {}
    if args.phase == 'live':
        zone = 'sameend-test-london'
        password = os.environ.get('WEB_SOURCE_SECRET') or getpass.getpass('London test zone HTTP write password (hidden): ')
        if not password:
            raise SystemExit('A London zone write password is needed for the real-provider tests.')
        provider_env = dict(WEB_SOURCE_PULL_BASE='https://sameend-test-london.b-cdn.net',
                            WEB_SOURCE_S3_ENDPOINT='https://uk-s3.storage.bunnycdn.com',
                            WEB_SOURCE_REGION='uk', WEB_SOURCE_BUCKET=zone, WEB_SOURCE_ACCESS_KEY_ID=zone,
                            WEB_SOURCE_SECRET=password, WEB_SOURCE_STORAGE_HOST='uk.storage.bunnycdn.com',
                            WEB_SOURCE_STORAGE_PASSWORD=password, WEB_SOURCE_PREFIX=prefix,
                            WEB_SOURCE_LIFETIME_SECONDS='180')
    sweep_log = out / 'sweeps.jsonl'
    stop = threading.Event()
    sweep_error = threading.Event()

    def sweep():
        run = subprocess.run(['node', 'infra/web-source-sweep.mjs'], cwd=APP,
                             env={**base_env, **provider_env}, capture_output=True, timeout=55)
        if not run.stdout:
            raise RuntimeError('Could not read the London test prefix.')
        row = json.loads(run.stdout)
        with sweep_log.open('a') as f:
            f.write(json.dumps(row) + '\n')
        age = row['oldestAgeSeconds']
        if run.returncode or row['failed'] or (row['seen'] and age is None) or (age is not None and age > 300):
            raise RuntimeError('Provider expiry or five-minute age check failed; see sweeps.jsonl.')
        return row

    def sweep_loop():
        while not stop.wait(60):
            try:
                sweep()
            except Exception:
                sweep_error.set()
                return

    thread = None
    rows = {}
    rates = {}
    failed_cases = []
    refused_problems = []
    hashes_file = out/'completed-room-hashes.json'
    completed_hashes = json.loads(hashes_file.read_text()) if hashes_file.is_file() else {}

    def retain(name, path, failed=False):
        if name not in completed_hashes:
            completed_hashes[name] = {'sha256': digest(path), 'playbackFailed': failed}
            save(hashes_file, completed_hashes)

    def recorded_rows():
        return [dict(room=k[0], repeat=k[1], mode=k[2], **v) for k, v in rows.items()]

    def record_failure(name, path, room, repeat, mode, reason='failed its playback check'):
        retain(name, path, failed=True)
        failed_cases.append(f'{name}: completed room {reason}; see room result')
        if args.screen_first_pair and room == 'receive' and repeat == 1:
            raise FirstPairFailed(f'First receive-only {mode} run {reason}')

    try:
        if provider_env:
            sweep()
            thread = threading.Thread(target=sweep_loop, daemon=True)
            thread.start()
        checkpoint_pending = args.screen_refused_first
        for room, flags, repeat, mode in plan(args.phase, args.room, args.screen_refused_first):
            if sweep_error.is_set():
                raise RuntimeError('Scheduled expiry failed during the measurement.')
            if checkpoint_pending and room != 'connection-refused':
                checkpoint_pending = False
                refused_problems = failed_cases + compare(rows, 'live', ('connection-refused',))
                if refused_problems:
                    save(verdict_path, {'passed': False, 'scope': args.room, 'refusedCheckpointHeld': True,
                                        'cleanupPending': True, 'problems': refused_problems, 'rows': recorded_rows()})
                    print('Refused CDN fallback held. ' + ' '.join(refused_problems), flush=True)
                    for n in (1, 2, 3):
                        off, on = rows.get(('connection-refused', n, 'off')), rows.get(('connection-refused', n, 'on'))
                        if off and on:
                            print(f"  Refused repeat {n}, last viewer started {off['startup']} → {on['startup']} s (off → on).", flush=True)
                    break
                print('All three refused CDN comparisons passed. Continuing with healthy playback.', flush=True)
            name = f'{room}-{repeat}-{mode}'
            source = ref if mode == 'release' else APP
            live = mode == 'on'
            env = dict(base_env)
            if live:
                env.update(provider_env)
                if room == 'cached-errors' and args.error_pull_base:
                    env['WEB_SOURCE_PULL_BASE'] = args.error_pull_base
            path = out / ('stream-lab-' + name + '.json')
            if name in completed_hashes:
                locked = completed_hashes[name]
                if not path.is_file() or digest(path) != locked['sha256']:
                    raise RuntimeError(f'Completed room {name} is missing or changed. Restore its original capture.')
                if locked['playbackFailed']:
                    record_failure(name, path, room, repeat, mode)
                    continue
            if path.exists():
                prior = json.loads(path.read_text())
                report = prior
                try:
                    summary = metrics(prior)
                except (ValueError, KeyError, IndexError):
                    if completed_capture(prior):
                        # A completed failure is evidence on this pinned tree. Keep the original room report.
                        record_failure(name, path, room, repeat, mode)
                        continue
                    summary = None
            else:
                summary = None
            if not summary:
                print('Measuring ' + name, flush=True)
                command = ['node', str(APP / 'checks/stream-lab.mjs'), '--name', name,
                           '--app-dir', str(source), '--out', str(out), '--seconds', '120',
                           '--viewer-kbit', '5000', '--check-sound', *flags]
                if room == 'connection-refused':
                    command.append('--refuse-pull')
                if live:
                    command.append('--web-source-real')
                    if room == 'cached-errors' and not args.error_pull_base:
                        command.append('--cache-pull-misses')
                    if room == 'cached-errors' and args.error_pull_base:
                        command.append('--prime-pull-misses')
                with (out / (name + '.log')).open('w') as log:
                    run = subprocess.run(command, env=env, cwd=APP, stdout=log, stderr=log, timeout=300)
                report = json.loads(path.read_text()) if path.is_file() else {}
                if run.returncode:
                    # A complete room with a failing end-of-run playback assertion
                    # is evidence for that case. Continue measuring unrelated rooms.
                    # Infrastructure failures still abort and clean the prefix.
                    if completed_capture(report):
                        record_failure(name, path, room, repeat, mode)
                        print('Playback check failed in ' + name + '; continuing independent room comparisons.', flush=True)
                        continue
                    run.check_returncode()
                try:
                    summary = metrics(report)
                except (ValueError, KeyError, IndexError):
                    if not completed_capture(report):
                        raise
                    record_failure(name, path, room, repeat, mode)
                    continue
            if summary['bundleSha256'] != (release_hash if mode == 'release' else dark_hash):
                raise ValueError('The browser lab tested an unexpected bundle.')
            if args.phase == 'dark' and room == 'mixed-two':
                print(f'  {name} · {mixed_opening_observation(report)}', flush=True)
            screen = args.screen_first_pair and (room, repeat) == ('receive', 1)
            if screen and any(window != [0, 119] for window in summary['windows'].values()):
                record_failure(name, path, room, repeat, mode, 'had an incomplete 120-second recording')
            retain(name, path)
            rows[room, repeat, mode] = summary
            if args.phase == 'live' and room == 'receive':
                rates[repeat, mode] = receive_rates(report)
                off, on = rates.get((repeat, 'off')), rates.get((repeat, 'on'))
                if off and on:
                    print(f"  receive {repeat} · kbit/s, on minus off · "
                          f"delivered {on['deliveredKbps'] - off['deliveredKbps']:+.1f}, "
                          f"host upload {on['hostUplinkKbps'] - off['hostUplinkKbps']:+.1f}. "
                          f"Bunny appended {on['appendedWebKbps']:.1f} kbit/s across four viewers.", flush=True)
            if screen and mode == 'on':
                before = rows.get(('receive', 1, 'off'))
                if not before:
                    raise FirstPairFailed('First receive-only off control is missing')
                problem = receive_only_pair_problem(before, summary)
                if problem:
                    raise FirstPairFailed(problem)
                print('First pair shows useful media and meets the single-pair checks. Continuing the full comparisons.', flush=True)
        if provider_env:
            print('Checking expiry for ten minutes after the last browser run.', flush=True)
            if sweep_error.wait(600):
                raise RuntimeError('Expiry failed during the ten-minute readback.')
            stop.set()
            thread.join()
            if sweep()['seen'] != 0:
                raise RuntimeError('Ten-minute readback found residual objects in the matrix prefix.')
    except BaseException as exc:
        # The raw provider exception can contain an address. Store no exception text here.
        if isinstance(exc, FirstPairFailed):
            save(verdict_path, {'passed': False, 'scope': args.room or 'all rooms', 'firstPairStopped': True,
                                'problems': [str(exc)], 'rows': recorded_rows()})
            print('Stopping before the remaining playback runs: ' + str(exc), flush=True)
        else:
            save(verdict_path, {'passed': False, 'scope': args.room or 'all rooms', 'rows': recorded_rows(),
                                'problems': (refused_problems or failed_cases) + ['Matrix interrupted or failed: ' + type(exc).__name__]})
        if provider_env:
            stop.set()
            if thread:
                thread.join()
            # This helper can touch only the fixed test zone and this run's synthetic prefix.
            receipt = {'prefix': prefix, 'confirmedEmpty': False}
            save(out / 'interrupted-cleanup.json', receipt)
            for delay in (0, 2, 8):
                time.sleep(delay)
                try:
                    attempt = subprocess.run(['node', 'checks/web-source-matrix-cleanup.mjs'], cwd=APP,
                                             env={**base_env, **provider_env}, capture_output=True, timeout=55)
                    if attempt.returncode == 0:
                        receipt.update(json.loads(attempt.stdout))
                        receipt['confirmedEmpty'] = receipt['remaining'] == 0
                        if receipt['confirmedEmpty']:
                            break
                except (ValueError, subprocess.TimeoutExpired):
                    pass
            save(out / 'interrupted-cleanup.json', receipt)
            print('Interrupted run cleanup:', receipt, flush=True)
        if isinstance(exc, FirstPairFailed):
            return 1
        raise
    finally:
        stop.set()
        if thread:
            thread.join()
    problems = refused_problems or failed_cases + compare(rows, args.phase, args.room, matched_startup=matched)
    fault_evidence = ('real separate pull zone' if args.error_pull_base else
                      '12-second cached 404 injected only in the viewer; real London signed uploads')
    verdict = {'passed': not problems, 'scope': args.room or 'all rooms',
               'cachedErrorCoverage': fault_evidence if provider_env and (not args.room or 'cached-errors' in args.room) else None,
               'problems': problems, 'rows': recorded_rows()}
    if refused_problems:
        verdict['refusedCheckpointHeld'] = True
    save(verdict_path, verdict)
    print('PASS' if verdict['passed'] else 'HOLD', verdict_path)
    return 0 if verdict['passed'] else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('phase', choices=['dark', 'live'])
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--reference', type=Path, help='Built release apps/family-pilot directory')
    parser.add_argument('--release-sha256', help='Expected public app.js hash for the released reference')
    parser.add_argument('--matched-startup-policy', choices=(MATCHED_POLICY,),
                        help='Verify the sibling matched-receive-startup interruption study for dark receive playback.')
    parser.add_argument('--browser', type=Path, default=Path(os.getenv('PILOT_BROWSER', CHROME)))
    parser.add_argument('--error-pull-base', help='Dedicated test pull zone for the same London objects with cached errors enabled')
    parser.add_argument('--room', action='append', default=[], choices=[*ROOMS, *FAULTS],
                        help='Run and judge the three matched repeats of one room; may be repeated. Full qualification reuses matching rows.')
    parser.add_argument('--screen-first-pair', action='store_true',
                        help='Stop a live comparison early if its first receive-only pair cannot meet a non-statistical requirement.')
    parser.add_argument('--screen-refused-first', action='store_true',
                        help='Judge all three refused-CDN pairs before measuring the healthy receive-only pairs in the same sweep.')
    parser.add_argument('--plan', action='store_true', help='List runs without touching the browser or provider')
    args = parser.parse_args()
    if args.screen_refused_first and (args.phase != 'live' or set(args.room or ()) != {'connection-refused', 'receive'}):
        parser.error('--screen-refused-first requires the two live priority rooms: connection-refused and receive.')
    if args.screen_first_pair and (args.phase != 'live' or args.room and 'receive' not in args.room):
        parser.error('--screen-first-pair requires live mode including the receive-only room.')
    if args.phase == 'dark' and any(room in FAULTS for room in args.room):
        parser.error('Provider-failure rooms are exercised in the live phase.')
    if args.plan:
        for room, _, repeat, mode in plan(args.phase, args.room, args.screen_refused_first):
            print(room, repeat, mode)
        return 0
    os.umask(0o077)
    def stop_on_term(signum, frame):
        raise KeyboardInterrupt('Interrupted')
    signal.signal(signal.SIGTERM, stop_on_term)
    with mac_slot():
        return run_matrix(args)


if __name__ == '__main__':
    sys.exit(main())
