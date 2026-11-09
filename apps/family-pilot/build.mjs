import {build} from 'esbuild';
import {readFile, mkdir, writeFile, readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {ASR_MODEL, ASR_RUNTIME, ASR_HTTP_ASSETS} from './asr-assets.mjs';
import {FONT_ASSETS} from './font-assets.mjs';
import {PHOTO_ASSETS} from './photo-assets.mjs';
import {RENDITION_WORKER_VERSION} from './rendition-assets.mjs';
import './scripts/patch-mediabunny.mjs';

// Distribute the complete notices with the bundled verifier, even when the
// upstream module headers contain only an abbreviated license reference.
const notices = await Promise.all(['@noble/curves', '@noble/hashes'].map(async name => {
  const license = await readFile(new URL(`./node_modules/${name}/LICENSE`, import.meta.url), 'utf8');
  if (license.includes('*/')) throw new Error('Dependency notice needs comment-safe review.');
  return `/*!\n${name}\n${license}\n*/`;
}));
// A fingerprinted, cacheable executable prevents a fresh megabyte of code
// from being downloaded every time the bounded encoder worker is replaced.
const rendition=await build({entryPoints:['src/clip-rendition-experiment-worker.ts'],bundle:true,platform:'browser',format:'iife',write:false,target:['chrome120','safari17'],sourcemap:false,banner:{js:notices.join('\n')}});
const renditionBytes=rendition.outputFiles[0].contents,renditionHash=createHash('sha256').update(renditionBytes).digest('hex');
if(renditionBytes.length>2*1024*1024)throw Error('Rendition executable exceeds its asset limit');
const renditionPath='/rendition/small-video-'+renditionHash.slice(0,16)+'.js';
await mkdir('dist/rendition',{recursive:true});await writeFile('dist'+renditionPath,renditionBytes);
await writeFile('dist/rendition/manifest.json',JSON.stringify({version:RENDITION_WORKER_VERSION,path:renditionPath,bytes:renditionBytes.length,sha256:renditionHash,mime:'text/javascript; charset=utf-8'})+'\n');
await build({
  entryPoints:['src/app.ts'], bundle:true, platform:'browser', format:'iife',
  outfile:'dist/app.js', target:['chrome120','safari17'], sourcemap:false,
  banner:{js:notices.join('\n')},
});

// Development builds may omit the model. The app prepares it after selected-tab
// sharing; release packaging separately requires every pinned model part.
await mkdir('dist/asr', {recursive:true});
const licenseRoot=new URL('../../transcription/',import.meta.url);
const licenseFiles=['WHISPER-CPP-LICENSE.txt','OPENAI-WHISPER-LICENSE.txt',...(await readdir(new URL('runtime-licenses/',licenseRoot))).sort().map(name=>'runtime-licenses/'+name)];
const transcriptionNotices=await Promise.all(licenseFiles.map(async name=>name+'\n\n'+await readFile(new URL(name,licenseRoot),'utf8')));
await writeFile('dist/asr/NOTICE.txt',transcriptionNotices.join('\n\n------------------------------\n\n'));
for (const [path, asset] of Object.entries(ASR_HTTP_ASSETS)) {
  if (!asset.vendor) continue;
  const bytes = await readFile(new URL('../../transcription/vendor/' + asset.vendor, import.meta.url));
  if (createHash('sha256').update(bytes).digest('hex') !== asset.sha256) throw Error('Pinned transcription runtime changed.');
  await writeFile('dist' + path, bytes);
}
// Pinned card-stream typefaces (ADR-035), served from this origin only.
await mkdir('dist/fonts', {recursive:true});
for (const [path, asset] of Object.entries(FONT_ASSETS)) {
  const bytes = await readFile(new URL('./assets' + path, import.meta.url));
  if (bytes.length !== asset.bytes || createHash('sha256').update(bytes).digest('hex') !== asset.sha256) throw Error('Pinned font changed.');
  await writeFile('dist' + path, bytes);
}
// Pinned real photographs for the invitation entry (ADR-042).
await mkdir('dist/photos', {recursive:true});
for (const [path, asset] of Object.entries(PHOTO_ASSETS)) {
  const bytes = await readFile(new URL('./assets' + path, import.meta.url));
  if (bytes.length !== asset.bytes || createHash('sha256').update(bytes).digest('hex') !== asset.sha256) throw Error('Pinned photo changed: ' + path);
  await writeFile('dist' + path, bytes);
}
for (const [entry, path] of [['src/transcription-worker.ts', ASR_RUNTIME.worker], ['src/transcription-audio-worklet.ts', ASR_RUNTIME.worklet]]) {
  await build({entryPoints:[entry],bundle:true,platform:'browser',format:'iife',outfile:'dist'+path,target:['chrome120','safari17'],sourcemap:false});
}
let model;
try { model = await readFile('.local/asr/ggml-tiny.en-q5_1.bin'); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
if (model) {
  if (model.length !== ASR_MODEL.bytes || createHash('sha256').update(model).digest('hex') !== ASR_MODEL.sha256) throw Error('Pinned transcription model changed.');
  let offset=0;
  for (const part of ASR_MODEL.parts) { await writeFile('dist'+part.path,model.subarray(offset,offset+part.bytes)); offset+=part.bytes; }
}
