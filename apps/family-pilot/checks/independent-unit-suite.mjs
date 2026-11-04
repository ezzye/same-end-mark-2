// Shared, explicit C3 unit list. Native browser qualification remains a separate gate.
import {spawnSync} from 'node:child_process';
import {statSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

export const independentUnitFiles = [
  'room-feed.test.mjs',
  'room-feed-transport.test.mjs',
  'delivery-health.test.mjs',
  'preview-picture-watchdog.test.mjs',
  'preview-picture-app.test.mjs',
  'signal-queue.test.mjs',
  'signal-ownership.test.mjs',
  'forwarding-default.test.mjs',
  'mobile-leaf-transform.test.mjs',
  'mobile-latejoin-observer.test.mjs',
  'mobile-requester.test.mjs',
  'mobile-wire-observer.test.mjs',
  'picture-presets.test.mjs',
  'picture-presets-gates.test.mjs',
  'picture-presets-frame-observer.test.mjs',
  'picture-presets-host-observer.test.mjs',
  'avc-level.test.mjs',
  'paced-picture-alignment.test.mjs',
  'experimental-receiver-correction-faults.mjs',
  'encoder-preparation-faults.mjs',
  'encoder-profile-guard.test.mjs',
  'avc-lower-level-muxer.test.mjs',
  'streaming-audio.test.mjs',
  'audio-mp4-timing.test.mjs',
  'video-mp4-timing.test.mjs',
  'piece-window.test.mjs',
  'app-welcome-membership.test.mjs',
  'peer-link-identity.test.mjs',
  'chat-room-capability.test.mjs',
  'chat-keepalive.test.mjs',
  'selectable-clips.test.mjs',
  'clip-app-lifecycle.test.mjs',
  'room-timeline.test.mjs',
  'clip-rounds.test.mjs',
  'transcript-room.test.mjs',
  'commentary.test.mjs',
  'ai-request-queue.test.mjs',
  'clip-caption.test.mjs',
  'match-room.test.mjs',
  'match-context-view.test.mjs',
  'room-message-budget.test.mjs',
  'room-message-integration.test.mjs',
  'clip-caption-controller.test.mjs',
  'clip-audio.test.mjs',
  'clip-audio-input.test.mjs',
  'shared-speech-worker.test.mjs',
  'transcript-lifetime.test.mjs',
  'local-transcriber.test.mjs',
  'transcription-worker.test.mjs',
  'clip-disk.test.mjs',
  'clip-storage-unit.test.mjs',
  'clip-peer-loader.test.mjs',
  'peer-ready-supplier.test.mjs',
  'independent-source-faults.mjs',
  'independent-source-ending.test.mjs',
  'independent-timeline.test.mjs',
  'independent-viewer-intent.test.mjs',
  'independent-viewer-latejoin.test.mjs',
  'independent-viewer-order.test.mjs',
  'source-ending.test.mjs',
  'playout-cleanup-faults.mjs',
  'audio-master-playout-faults.mjs',
  'independent-audio-tail.test.mjs',
  'audio-master-native-ended.test.mjs',
  'independent-audio-tail-gates.test.mjs',

  'independent-peer-proof-parser.test.mjs',
  'independent-proof-recovery.test.mjs',
  'independent-proof-errors.test.mjs',
  'owned-browser-safety.test.mjs',
  'owned-process-native-state.test.mjs',
  'owned-process-native-zombie-adoption.test.mjs',
  'terminal-aac-fragment.test.mjs',
  'terminal-audio-guard.test.mjs',
  'terminal-publisher-integration.test.mjs',
  'terminal-publisher-lifetime.test.mjs',
  'terminal-app-lifetime.test.mjs',
];
export function assertIndependentUnitFiles(root = process.cwd()) {
  for (const file of independentUnitFiles)
    if (!statSync(resolve(root, 'checks', file)).isFile()) throw Error('Missing C3 unit file: ' + file);
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  assertIndependentUnitFiles();
  const child = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...independentUnitFiles.map(file => 'checks/' + file)], {stdio: 'inherit', timeout: 120000});
  if (child.error || child.signal || child.status !== 0) process.exitCode = 1;
}
