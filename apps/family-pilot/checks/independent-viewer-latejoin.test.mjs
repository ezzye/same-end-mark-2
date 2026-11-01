// Real signed metadata and viewer; player and native buffered ranges are controlled fakes.
import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const originalMediaSource = Object.getOwnPropertyDescriptor(globalThis, 'MediaSource');
const originalLatejoin = Object.getOwnPropertyDescriptor(globalThis, '__latejoin');
after(() => {
  if (originalMediaSource) Object.defineProperty(globalThis, 'MediaSource', originalMediaSource);
  else delete globalThis.MediaSource;
  if (originalLatejoin) Object.defineProperty(globalThis, '__latejoin', originalLatejoin);
  else delete globalThis.__latejoin;
});

const viewerBundle = await build({
  entryPoints: ['src/independent-viewer.ts'], bundle: true, write: false, platform: 'node', format: 'esm',
  plugins: [{name: 'fake-player', setup(builder) {
    builder.onResolve({filter: /^\.\/(audio-master-playout|viewing-capability)$/}, args =>
      args.importer.endsWith('/src/independent-viewer.ts') ? {path: args.path, namespace: 'fixture'} : undefined);
    builder.onLoad({filter: /.*/, namespace: 'fixture'}, ({path}) => ({loader: 'js', contents:
      path.endsWith('audio-master-playout') ?
        'export function createAudioMasterPlayout(options){return globalThis.__latejoin(options)}' :
        'export function selectMediaSource(){};export class ViewingUnavailableError extends Error{}',
    }));
  }}],
});
const load = output => import('data:text/javascript;base64,' + Buffer.from(output.outputFiles[0].contents).toString('base64'));
const {createIndependentViewer} = await load(viewerBundle);
const authorityBundle = await build({entryPoints: ['src/authority-v2.ts'], bundle: true, write: false, platform: 'node', format: 'esm'});
const {signHeadV2} = await load(authorityBundle);
const pair = await crypto.subtle.generateKey({name: 'Ed25519'}, true, ['sign', 'verify']);
const key = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString('base64url');
const map = {timescale: 1000, firstPtsTicks: 0, firstCommonTicks: 0, commonTimescale: 1000, editMediaTimeTicks: 0, movieTimescale: 1000};
function descriptor(track, kind, sequence) {
  return {track, kind, sequence, mediaStartMs: kind === 'init' ? 0 : 10000,
    durationMs: kind === 'init' ? 0 : 4000, startTicks: kind === 'init' ? 0 : 10000,
    durationTicks: kind === 'init' ? 0 : 4000,
    mime: track === 'audio' ? 'audio/mp4; codecs="mp4a.40.2"' : 'video/mp4; codecs="avc1.42E01E"',
    codecConfigId: track, lengthBytes: 100, infoHash: 'a'.repeat(40), sha256: 'b'.repeat(64)};
}
function lane(track) {
  const init = descriptor(track, 'init', 0);
  return {state: 'running', error: null, mime: init.mime, codecConfigId: track, map,
    init, media: [descriptor(track, 'media', 10)]};
}
const now = Date.now();
const head = await signHeadV2({version: 'semk2-pilot/2', roomId: 'room', sourceKey: key,
  epochId: 'A'.repeat(43), sequence: 1, issuedAtMs: now, expiresAtMs: now + 45000,
  tracks: {audio: lane('audio'), muxed: lane('muxed')}}, pair.privateKey);
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

async function run(videoTime) {
  let plays = 0, target;
  const ranges = {length: 1, start: () => 10, end: () => 14};
  globalThis.MediaSource = class {static isTypeSupported() {return true;}};
  globalThis.__latejoin = options => {
    target = options.startCommonSeconds;
    return {
      audioElement: {buffered: ranges},
      stats: () => ({intent: false, audioTime: 10, videoTime, audioEnded: false, videoEnded: false, video: {}}),
      readyToPlay: () => target >= 10 && target < 14,
      play: async () => {plays++;}, pause() {}, close: async () => {},
    };
  };
  const viewer = createIndependentViewer({element: {buffered: ranges}, engine: {}, roomId: 'room',
    sourceKey: key, signal: new AbortController().signal, isCurrent: () => true,
    suppliers: () => [], onState() {}, onStats() {}, onError(error) {throw error;}});
  try {
    await viewer.acceptHead(head); await tick(); await viewer.play();
    for (let i = 0; i < 3; i++) {viewer.pump(); await tick();}
    return {target, plays};
  } finally {await viewer.close();}
}

test('signed retained start reaches the coordinator when the video clock precedes the buffer', async () => {
  const before = await run(0), inside = await run(10);
  assert.equal(before.target, 11); assert.ok(before.plays > 0);
  assert.equal(inside.target, 11); assert.ok(inside.plays > 0);
});
