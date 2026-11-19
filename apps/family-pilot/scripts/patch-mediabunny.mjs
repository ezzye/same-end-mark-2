// Temporary cancellation fix for the pinned MPL-2.0 Mediabunny release.
// Both the browser ESM runtime and corresponding readable source are patched.
// See docs/mediabunny-cancellation.md before upgrading or removing this patch.
import {readFile, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

const root = new URL('../node_modules/mediabunny/', import.meta.url);
const metadata = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
if (metadata.version !== '1.65.0')
  throw Error('Review the Mediabunny cancellation patch before changing its pinned version.');

function edits(indent, typed, bufferSize = 256, boundVideo = false) {
  const tab = (depth) => indent.repeat(depth);
  const block = (depth, action) =>
    `${tab(depth)}if (this.closed) {\n${tab(depth + 1)}${action};\n${tab(depth)}}`;
  const clause = typed ? ' ' : `\n${tab(2)}`;
  const probeCatch = `${tab(2)}}${clause}catch (error) {\n${tab(3)}throw codecError ?? error;\n${tab(2)}}${clause}finally {`;
  const videoEdits = [
    [
      `${tab(3)}const now = performance.now();\n${typed ? '\n' : ''}${tab(3)}// Add as many frames as warranted by the elapsed time.`,
      `${tab(3)}const now = performance.now();\n${tab(3)}if (now - lastFrameTime > 5000) {\n${tab(4)}errored = true;\n${tab(4)}this._abortController?.abort();\n${tab(4)}this._promiseWithResolvers.reject(new Error('Video capture fell more than 5 seconds behind.'));\n${tab(4)}return;\n${tab(3)}}\n${typed ? '\n' : ''}${tab(3)}// Add as many frames as warranted by the elapsed time.`,
    ],
    [
      `${tab(5)}tick();\n${tab(5)}this._lastVideoFrame?.close();`,
      `${tab(5)}tick();\n${tab(5)}// A newer native picture must never be assigned an older catch-up timestamp.\n${tab(5)}if (captureSignal.aborted || now - lastFrameTime! > 1000 / frameRate) { videoFrame.close(); return; }\n${tab(5)}this._lastVideoFrame?.close();`.replace('lastFrameTime!', typed ? 'lastFrameTime!' : 'lastFrameTime'),
    ],
    [
      `${tab(3)}if (this._encoder.getQueueSize() >= 8) {\n${tab(4)}// Drop frames if the encoder is overloaded`,
      `${tab(3)}if (pendingVideoAdds >= 1 || this._encoder.getQueueSize() >= 8) {\n${tab(4)}// Drop frames if the encoder is overloaded`,
    ],
    [
      `${tab(2)}let firstVideoFrameTimestamp${typed ? ': number | null' : ''} = null;`,
      `${tab(2)}const captureSignal = this._abortController.signal;\n${tab(2)}let pendingVideoAdds = 0; // Same End: includes transforms and muxer waits, before native encodeQueueSize.\n${tab(2)}let firstVideoFrameTimestamp${typed ? ': number | null' : ''} = null;`,
    ],
    [
      `${tab(3)}if (!this._lastVideoFrame) {\n${tab(4)}return;\n${tab(3)}}`,
      `${tab(3)}if (captureSignal.aborted || !this._lastVideoFrame) {\n${tab(4)}return;\n${tab(3)}}`,
    ],
    [
      `${tab(3)}while (now - lastFrameTime > 1000 / frameRate) {`,
      `${tab(3)}while (now - lastFrameTime > 1000 / frameRate) {\n${tab(4)}// Preserve elapsed timestamp slots; resume catch-up after bounded work settles.\n${tab(4)}if (pendingVideoAdds >= 1 || this._encoder.getQueueSize() >= 8) break;`,
    ],
    [
      `${tab(2)}const onVideoFrame = (videoFrame${typed ? ': VideoFrame' : ''}) => {`,
      `${tab(2)}const onVideoFrame = (videoFrame${typed ? ': VideoFrame' : ''}) => {\n${tab(3)}if (captureSignal.aborted) { videoFrame.close(); return; }`,
    ],
    [
      `${tab(3)}if (errored) {\n${tab(4)}videoFrame.close();`,
      `${tab(3)}if (errored || captureSignal.aborted) {\n${tab(4)}videoFrame.close();`,
    ],
    [
      `${tab(3)}void this._encoder.add(sample, true)`,
      `${tab(3)}pendingVideoAdds++;\n${tab(3)}void this._encoder.add(sample, true)`,
    ],
    [
      `${tab(typed ? 7 : 6)}trackId: this._workerTrackId,\n${tab(typed ? 6 : 5)}});\n${tab(typed ? 5 : 4)}}\n${tab(typed ? 4 : 3)}});\n${tab(2)}};`,
      `${tab(typed ? 7 : 6)}trackId: this._workerTrackId,\n${tab(typed ? 6 : 5)}});\n${tab(typed ? 5 : 4)}}\n${tab(typed ? 4 : 3)}}).finally(() => { pendingVideoAdds--; });\n${tab(2)}};`,
    ],
  ];
  return [
    ...(boundVideo ? videoEdits : []),
    ...[
      [4, 'break'],
      [3, 'return'],
    ].map(([depth, action]) => {
      const assert = `${tab(depth)}assert(this.encoderInitialized);`;
      const separator = typed ? '\n\n' : '\n';
      return [assert + separator + block(depth, action), block(depth, action) + separator + assert];
    }),
    [
      `${tab(1)}${typed ? 'private ' : ''}createWebCodecsEncoders() {`,
      `${tab(1)}${typed ? 'private ' : ''}createWebCodecsEncoders() {\n${tab(2)}if (this.closed) return; // Same End: late capability results cannot recreate a closed encoder.`,
    ],
    [
      `${tab(4)}const primingShiftInSamples = await detectAudioEncoderPrimingShift(`,
      `${tab(4)}if (this.closed) return; // Same End: do not begin priming after cancellation.\n${tab(4)}const primingShiftInSamples = await detectAudioEncoderPrimingShift(`,
    ],
    [
      `${tab(4)}this.encoder = new AudioEncoder({`,
      `${tab(4)}if (this.closed) return; // Same End: cancellation may precede capability/priming completion.\n${tab(4)}this.encoder = new AudioEncoder({`,
    ],
    [
      `${tab(2)}const decoder = new AudioDecoder({`,
      `${tab(2)}const createPrimingDecoder = (init${typed ? ': AudioDecoderInit' : ''}) => {\n${tab(3)}try { return new AudioDecoder(init); }\n${tab(3)}catch (error) {\n${tab(4)}if (encoder.state !== 'closed') encoder.close();\n${tab(4)}throw error;\n${tab(3)}}\n${tab(2)}}; // Same End: decoder construction failure must release the encoder too.\n${tab(2)}const decoder = createPrimingDecoder({`,
    ],
    [
      `${tab(2)}try {\n${tab(3)}encoder.configure(encoderConfig);`,
      `${tab(2)}let primingTimer${typed ? ': ReturnType<typeof setTimeout> | undefined' : ''};\n${tab(2)}const primingTimeout = new Promise${typed ? '<never>' : ''}((_, reject) => {\n${tab(3)}primingTimer = setTimeout(() => reject(new Error('Audio codec preparation timed out. Please try again.')), 10000);\n${tab(2)}});\n${tab(2)}void primingTimeout.catch(() => {}); // Same End: one shared probe has one resource deadline.\n${tab(2)}try {\n${tab(3)}encoder.configure(encoderConfig);`,
    ],
    [
      `${tab(3)}await encoder.flush();${typed ? '\n\n' : '\n'}${tab(3)}assert(decoderConfig);`,
      `${tab(3)}await Promise.race([encoder.flush(), primingTimeout]);${typed ? '\n\n' : '\n'}${tab(3)}assert(decoderConfig);`,
    ],
    [
      `${tab(3)}await decoder.flush();`,
      `${tab(3)}await Promise.race([decoder.flush(), primingTimeout]);`,
    ],
    [probeCatch, `${probeCatch}\n${tab(3)}clearTimeout(primingTimer);`],
    [
      `${tab(3)}void this._encoder.add(audioSample, true)`,
      `${tab(3)}return this._encoder.add(audioSample, true)`,
    ],
    [
      `${tab(3)}// Great, MediaStreamTrackProcessor is supported, this is the preferred way of doing things\n${tab(3)}const processor = new MediaStreamTrackProcessor({ track: this._track });`,
      `${tab(3)}// Great, MediaStreamTrackProcessor is supported, this is the preferred way of doing things\n${tab(3)}const processor = new MediaStreamTrackProcessor({ track: this._track, maxBufferSize: ${bufferSize} });`,
    ],
  ];
}

// How many captured sound buffers (about 10 ms each) may wait while the page is busy. At 256 a page held for more
// than about 2.5 seconds lost sound, which the encoder then replaced with silence. 3000 is about 30 seconds.
const AUDIO_QUEUE = 3000;
const targets = [
  {
    path: 'src/media-source.ts',
    hash: 'cd2e6276e8af6ec06a21eff61874ec5af0a010c1c5914267360e8273982819ab',
    priorHash: '8e64f8885b984f032550a75f5a70adedfc318a7c1eefeec7743a454e090c3e56',
    previousHash: 'c08e5d326342eb646ac8c70db9c665ae852d567dab81b379e3cdcc44e4d9bf56',
    previousChanges: edits('\t', true),
    formerHash: '51df1391a5d060610d24f6ef8ceb1947c247b2a99c9b8683939ceb655362309f',
    formerChanges: edits('\t', true, 256, true),
    patchedHash: '654419549714c2d4c3012aeb19ba3f6c419ab14c93a9d9b4c25125d671d046be',
    priorChanges: edits('\t', true, 64),
    changes: edits('\t', true, AUDIO_QUEUE, true),
  },
  {
    path: 'dist/modules/src/media-source.js',
    hash: 'a709d5ae29baedbf1410c0b58aaa88093030d366a0463164ce7454b9da66568a',
    priorHash: 'c10471ad7ac265d34e5a5b467d3b23f7d3cbf11eb6cb36da13ed325946bc0411',
    previousHash: '71a3dc03152d9dfffefdf283c3e327a74901bd17642b3ebff97c11a47a5b37cb',
    previousChanges: edits('    ', false),
    formerHash: '5729f03cf599859cd070de06a9f41d75cb128a9b88275f019c76473e12e088db',
    formerChanges: edits('    ', false, 256, true),
    patchedHash: '75e583dbf19e872d169024a63a6114e4c916b42b892a7ddc0cc5dc15a5c8404e',
    priorChanges: edits('    ', false, 64),
    changes: edits('    ', false, AUDIO_QUEUE, true),
  },
];
// The profile adapter intentionally calls one pinned internal pure configuration builder.
// Verify both readable source and shipped modules before any dependency patch is applied.
const profileInputs = {
  'src/encode.ts': '36829c15c0ce79dc5bebcafde2f48bff41f48a19443448b81e237f09e7640c52',
  'src/codec.ts': 'e1605c6fb2aef6d5ff04fbdade76ddb5391d31f8371ec6375498833feb486cb1',
  'src/sample.ts': '0379cb0775df1ddba3620482da04c313f99991ab73741aafa545040ee82a76b1',
  'src/misc.ts': '1e02075d0bc8a9c5c191e43f29b74e7fef972ca1b80e29ca9aafbcf8f830daa0',
  'dist/modules/src/encode.js': '2337f3a7d176ac7f12663922b0201fff54f77d15bd0cce2348662eb9b63112ee',
  'dist/modules/src/encode.d.ts': '660d16d0d35cfa1534a999dd6daf1f2030a78d330377d251cac2810fb789e94b',
  'dist/modules/src/codec.js': '254dd424376e8ba95904319c2434ae878d4e009037fafb1071bb536b200898a8',
  'dist/modules/src/sample.js': '07c719b7b5bd45d57baa7dd49e99e1bb7df84a49125a3de532c394f7221d4c14',
  'dist/modules/src/misc.js': '2e9e518687b692a227e3220a8aa096079f314599e57c6582440ecce5c7a6a3d3',
};
for (const [path, expected] of Object.entries(profileInputs)) {
  const bytes = await readFile(new URL(path, root));
  if (createHash('sha256').update(bytes).digest('hex') !== expected)
    throw Error(`Unexpected Mediabunny profile dependency at ${path}; review the encoder adapter.`);
}
const count = (text, needle) => text.split(needle).length - 1;
const staged = [];
const installedStates = new Set();
for (const target of targets) {
  const url = new URL(target.path, root), installed = await readFile(url, 'utf8');
  const installedHash = createHash('sha256').update(installed).digest('hex');
  const state = installedHash === target.hash ? 'upstream' :
    installedHash === target.priorHash ? 'prior' :
    installedHash === target.previousHash ? 'previous' : installedHash === target.formerHash ? 'former' :
    installedHash === target.patchedHash ? 'current' : null;
  if (!state) throw Error(`Unexpected Mediabunny source at ${target.path}; review the patch.`);
  installedStates.add(state);
  let original = installed;
  const applied = state === 'prior' ? target.priorChanges : state === 'previous' ? target.previousChanges :
    state === 'former' ? target.formerChanges : state === 'current' ? target.changes : [];
  for (const [before, after] of [...applied].reverse()) {
    if (count(original, after) !== 1) throw Error(`Mediabunny patch reversal failed in ${target.path}.`);
    original = original.replace(after, before);
  }
  if (createHash('sha256').update(original).digest('hex') !== target.hash)
    throw Error(`Unexpected Mediabunny upstream source at ${target.path}.`);
  let patched = original;
  for (const [before, after] of target.changes) {
    if (count(patched, before) !== 1) throw Error(`Mediabunny patch context changed in ${target.path}.`);
    patched = patched.replace(before, after);
  }
  if (createHash('sha256').update(patched).digest('hex') !== target.patchedHash)
    throw Error(`Unexpected Mediabunny patched output at ${target.path}.`);
  staged.push({url, installed, patched});
}
if (installedStates.size !== 1) throw Error('Mixed Mediabunny source states; review the dependency installation.');
// Validate every target before changing any installed file.
for (const {url, installed, patched} of staged)
  if (installed !== patched) await writeFile(url, patched);
console.log('Mediabunny 1.65.0 cancellation guards verified.');
