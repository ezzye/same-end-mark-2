// Sequential synthetic-browser regression gate; no paid nodes or personal capture.
import {spawnSync} from 'node:child_process';
import {independentUnitFiles, assertIndependentUnitFiles} from './independent-unit-suite.mjs';
import {mkdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

// The C2 and soundless-capture checks use the explicitly selected operator browser; other browser checks keep their defaults.
// C3 peer, real-capture and rolling-resource browser qualifications are separate.
const c2Args=process.argv.slice(2);
if(c2Args.length!==10 || !['--browser','--version','--label','--manifest','--digest'].every(name=>c2Args.includes(name)))throw Error('Require --browser PATH --version VERSION --label LABEL --manifest PATH --digest SHA256 for the C2 gate');
assertIndependentUnitFiles();
const directory = resolve('.local/improvements/suite-' + new Date().toISOString().replace(/[:.]/g, '-'));
const checks = [
  ...independentUnitFiles.map(file => [file]),
  ['local-transcription-browser.mjs', {PILOT_BROWSER:c2Args[c2Args.indexOf('--browser')+1], PILOT_VERSION:c2Args[c2Args.indexOf('--version')+1], PILOT_REPORT:directory+'/local-transcription.json', PILOT_PUBLIC:'0', PILOT_LEGACY_ROOT:'', PILOT_AI_CHECK:'0'}],
  ...(process.env.PILOT_AI_CHECK==='1' ? [['ai-commentary-browser.mjs', {PILOT_BROWSER:c2Args[c2Args.indexOf('--browser')+1], PILOT_VERSION:c2Args[c2Args.indexOf('--version')+1], PILOT_REPORT:directory+'/ai-commentary.json', PILOT_PUBLIC:'0', PILOT_LEGACY_ROOT:''}]] : []),
  ['room-capture-lifecycle-browser.mjs', {PILOT_BROWSER:c2Args[c2Args.indexOf('--browser')+1], PILOT_VERSION:c2Args[c2Args.indexOf('--version')+1], PILOT_REPORT:directory+'/room-capture-lifecycle.json', PILOT_PUBLIC:'0'}],
  ['room-timeline-browser.mjs', {PILOT_BROWSER:c2Args[c2Args.indexOf('--browser')+1], PILOT_VERSION:c2Args[c2Args.indexOf('--version')+1], PILOT_REPORT:directory+'/room-timeline.json', PILOT_PUBLIC:'0', PILOT_CLIP_SOUNDLESS:'0'}],
  ['temporary-clip-storage-browser.mjs', {PILOT_BROWSER:c2Args[c2Args.indexOf('--browser')+1], PILOT_VERSION:c2Args[c2Args.indexOf('--version')+1], PILOT_REPORT:directory+'/temporary-clip-storage.json', PILOT_PUBLIC:'0', PILOT_LEGACY_ROOT:''}],
  ['clip-storage-browser.mjs', {PILOT_BROWSER:c2Args[c2Args.indexOf('--browser')+1], PILOT_VERSION:c2Args[c2Args.indexOf('--version')+1], PILOT_REPORT:directory+'/clip-storage.json'}],
  ['selectable-clips-browser.mjs', {PILOT_CLIP_SOUNDLESS:'0', PILOT_BROWSER:c2Args[c2Args.indexOf('--browser')+1], PILOT_VERSION:c2Args[c2Args.indexOf('--version')+1], PILOT_REPORT:directory+'/selectable-clips.json', PILOT_PUBLIC:'0', PILOT_LEGACY_ROOT:''}],
  ['experimental-audio-faults.mjs'],
  ['experimental-timeline-browser.mjs'],
  ['experimental-audio-browser.mjs'],
  ['experimental-audio-isolation-browser.mjs'],
  ['device-guidance-browser.mjs'],
  ['device-guidance-adversarial.mjs'],
  ['portable-receiver-browser.mjs'],
  ['fragment-boundary-browser.mjs'],
  ['capture-lifetime-browser.mjs'],
  ['soundless-browser-options.test.mjs'],
  ['soundless-cleanup-ledger.test.mjs'],
  ['soundless-capture-browser.mjs', {}, ['--browser', c2Args[c2Args.indexOf('--browser')+1], '--version', c2Args[c2Args.indexOf('--version')+1]]],
  ['soundless-adversarial-browser.mjs'],
  ['soundless-mp4-adversarial.mjs'],
  ['soundless-profile-adversarial.mjs'],
  ['join-failure-browser.mjs'],
  ['publisher-startup-browser.mjs'],
  ['encoder-preparation-browser.mjs'],
  ['encoder-capability-late-browser.mjs'],
  ['live-encoder-late-browser.mjs'],
  ['audio-priming-cancel-browser.mjs', {PRIMING_CASE: 'encoder'}],
  ['audio-priming-cancel-browser.mjs', {PRIMING_CASE: 'decoder'}],
  ['audio-priming-shared-browser.mjs'],
  ['audio-priming-constructor-browser.mjs'],
  ['encoder-failure-browser.mjs'],
  ['publisher-format-change-browser.mjs'],
  ['playout-intent-browser.mjs'],
  ['audio-native-browser.mjs'],
  ['playback-stability-browser.mjs'],
  ['experimental-native-audio-faults.test.mjs'],
  ['experimental-mp4-map.test.mjs'],
  ['experimental-paced-evidence.test.mjs'],
  ['experimental-tone-spectrum.test.mjs'],
  ['native-marker-math.test.mjs'],
  ['experimental-paced-acceptance.mjs', {}, c2Args],
];
await mkdir(directory, {recursive: true});
const reports = {
  PORTABLE_RECEIVER_REPORT: directory + '/portable-receiver.json',
  FRAGMENT_REPORT: directory + '/fragment-boundary.json',
  AUDIO_NATIVE_REPORT: directory + '/audio-native.json',
  PLAYBACK_STABILITY_REPORT: directory + '/playback-stability.json',
  CAPTURE_LIFETIME_REPORT: directory + '/capture-lifetime.json',
  SOUNDLESS_REPORT: directory + '/soundless-capture.json',
};
const environment = {...process.env};
// Diagnostic selectors must never silently narrow the release gate.
for (const key of [
  'PUBLISHER_START_CASE',
  'PREP_CASE',
  'LIVE_CASE',
  'AUDIO_MONO_REVERSED',
  'PRIMING_CASE',
  'FRAGMENT_REPLAY_ONLY',
  'FRAGMENT_EXPECT_BASELINE',
  'RECEIVER_BASELINE_BUNDLE',
  'RECEIVER_ENGINE',
  'GUIDANCE_CASE',
  'VIDEO_ONLY',
  'EXPERIMENTAL_ISOLATION_CASE',
  'EXPERIMENTAL_CLEANUP_ORDER',
])
  delete environment[key];
for(const key of Object.keys(environment))if(key.startsWith('PACED_')||key.startsWith('C2_'))delete environment[key];
const results = [];
for (const [file, variables = {}, argumentsForCheck = []] of checks) {
  const started = Date.now();
  console.log(
    `Stability check: ${file}${variables.PRIMING_CASE ? ' (' + variables.PRIMING_CASE + ')' : ''}`,
  );
  const child = spawnSync(process.execPath, ['checks/' + file, ...argumentsForCheck], {
    stdio: 'inherit',
    env: {...environment, ...reports, ...variables},
    timeout: 360000,
  });
  const passed = child.status === 0 && !child.error;
  results.push({
    file,
    variables,
    argumentsForCheck,
    elapsedMs: Date.now() - started,
    passed,
    signal: child.signal,
    error: child.error?.message,
  });
  if (!passed) {
    process.exitCode = 1;
    break;
  }
}
await writeFile(
  directory + '/result.json',
  JSON.stringify(
    {
      scope: 'Local generated browser media only',
      passed: results.length === checks.length && results.every((r) => r.passed),
      results,
    },
    null,
    2,
  ) + '\n',
  {mode: 0o600},
);
console.log('Stability evidence: ' + directory + '/result.json');
