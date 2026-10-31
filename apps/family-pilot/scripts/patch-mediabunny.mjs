// Temporary cancellation fix for the pinned MPL-2.0 Mediabunny release.
// Both the browser ESM runtime and corresponding readable source are patched.
// See docs/mediabunny-cancellation.md before upgrading or removing this patch.
import {readFile, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

const root = new URL('../node_modules/mediabunny/', import.meta.url);
const metadata = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
if (metadata.version !== '1.65.0')
  throw Error('Review the Mediabunny cancellation patch before changing its pinned version.');

function edits(indent, typed) {
  const tab = (depth) => indent.repeat(depth);
  const block = (depth, action) =>
    `${tab(depth)}if (this.closed) {\n${tab(depth + 1)}${action};\n${tab(depth)}}`;
  const clause = typed ? ' ' : `\n${tab(2)}`;
  const probeCatch = `${tab(2)}}${clause}catch (error) {\n${tab(3)}throw codecError ?? error;\n${tab(2)}}${clause}finally {`;
  return [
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
  ];
}

const targets = [
  {
    path: 'src/media-source.ts',
    hash: 'cd2e6276e8af6ec06a21eff61874ec5af0a010c1c5914267360e8273982819ab',
    changes: edits('\t', true),
  },
  {
    path: 'dist/modules/src/media-source.js',
    hash: 'a709d5ae29baedbf1410c0b58aaa88093030d366a0463164ce7454b9da66568a',
    changes: edits('    ', false),
  },
];
const count = (text, needle) => text.split(needle).length - 1;
const staged = [];
for (const target of targets) {
  const url = new URL(target.path, root),
    installed = await readFile(url, 'utf8');
  let original = installed;
  // Reconstruct the exact upstream file when this patch has already run.
  for (const [before, after] of [...target.changes].reverse()) {
    if (count(original, after) === 1) original = original.replace(after, before);
  }
  if (createHash('sha256').update(original).digest('hex') !== target.hash)
    throw Error(`Unexpected Mediabunny source at ${target.path}; review the cancellation patch.`);
  let patched = original;
  for (const [before, after] of target.changes) {
    if (count(patched, before) !== 1)
      throw Error(`Mediabunny cancellation patch context changed in ${target.path}.`);
    patched = patched.replace(before, after);
  }
  staged.push({url, installed, patched});
}
// Validate every target before changing any installed file.
for (const {url, installed, patched} of staged)
  if (installed !== patched) await writeFile(url, patched);
console.log('Mediabunny 1.65.0 cancellation guards verified.');
