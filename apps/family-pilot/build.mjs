import {build} from 'esbuild';
import {copyFile, readFile, mkdir, writeFile, readdir, rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {ASR_MODEL, ASR_RUNTIME, ASR_HTTP_ASSETS} from './asr-assets.mjs';
import {PAGE_ASSETS} from './photo-assets.mjs';
import {LEGACY_OCR_ENGINE, OCR_RUNTIME, OCR_HTTP_ASSETS} from './ocr-assets.mjs';
import {RENDITION_WORKER_VERSION} from './rendition-assets.mjs';
import './scripts/patch-mediabunny.mjs';
import {buildProvenancePath, cleanSourceCommit, sha256} from './scripts/build-provenance.mjs';
import {readApplicationNotices} from './dependency-notices.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
process.chdir(root);
const initialCommit = cleanSourceCommit(root);
await rm('dist', {recursive:true, force:true});
const notices = await readApplicationNotices();
const workerNotices = await readApplicationNotices({ includePeerTransport: false });
// A fingerprinted, cacheable executable prevents a fresh megabyte of code
// from being downloaded every time the bounded encoder worker is replaced.
const rendition=await build({entryPoints:['src/clip-rendition-experiment-worker.ts'],bundle:true,platform:'browser',format:'iife',write:false,target:['chrome120','safari17'],sourcemap:false,banner:{js:workerNotices.join('\n')}});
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

// A separately fingerprinted entry point keeps private room and account logic off public search.
await build({entryPoints:['src/room-search.ts'],bundle:true,platform:'browser',format:'iife',
 outfile:'dist/room-search.js',target:['chrome120','safari17'],sourcemap:false});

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
// On-screen text trial: the pinned recogniser is copied from the installed packages and the small engine is its own
// bundle, so none of it is in app.js and none of it is fetched until the sharer turns the trial on.
await mkdir('dist/ocr/core',{recursive:true});await mkdir('dist/ocr/lang',{recursive:true});
for (const [path, asset] of Object.entries(OCR_HTTP_ASSETS)) {
  if (!asset.module) continue;
  const bytes = await readFile(new URL('./node_modules/' + asset.module, import.meta.url));
  if (bytes.length !== asset.bytes || createHash('sha256').update(bytes).digest('hex') !== asset.sha256) throw Error('Pinned screen-reading asset changed: ' + path);
  await writeFile('dist' + path, bytes);
}
await build({entryPoints:['src/screen-reading-engine.ts'],bundle:true,platform:'browser',format:'esm',outfile:'dist'+OCR_RUNTIME.engine,target:['chrome120','safari17'],sourcemap:false,minify:true});
// A tab opened on the preceding release can turn the reader on later.
await copyFile('dist' + OCR_RUNTIME.engine, 'dist' + LEGACY_OCR_ENGINE);
await writeFile('dist/ocr/NOTICE.txt',(await Promise.all([['tesseract.js','LICENSE.md'],['tesseract.js-core','LICENSE'],['@tesseract.js-data/eng','README.md']].map(async([name,file])=>name+'\n\n'+await readFile(new URL(`./node_modules/${name}/${file}`,import.meta.url),'utf8')))).join('\n\n------------------------------\n\n'));
// The public page and local server also carry the fixed sample-room film.
await mkdir('dist/sample', {recursive:true});
await mkdir('dist/fonts', {recursive:true});
await mkdir('dist/photos', {recursive:true});
await mkdir('dist/icons', {recursive:true});
await mkdir('dist/notify', {recursive:true});
for (const [path, asset] of Object.entries(PAGE_ASSETS)) {
  const bytes = await readFile(new URL('./assets' + path, import.meta.url));
  if (bytes.length !== asset.bytes || createHash('sha256').update(bytes).digest('hex') !== asset.sha256) throw Error('Pinned page asset changed: ' + path);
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

const publicPaths = ['/app.js', '/room-search.js', renditionPath, ...Object.keys(PAGE_ASSETS),
  ...Object.keys(ASR_HTTP_ASSETS), ...Object.keys(OCR_HTTP_ASSETS)];
const absentModelParts = new Set(model ? [] : ASR_MODEL.parts.map(part => part.path));
const assets = Object.fromEntries(await Promise.all(publicPaths
  .filter(path => !absentModelParts.has(path))
  .map(async path => [path, sha256(await readFile('dist' + path))])));
const sources = Object.fromEntries(await Promise.all(['index.html', 'rooms.html', 'pages-retirement-sw.js', 'package-lock.json']
  .map(async path => [path, sha256(await readFile(path))])));
const sourceCommit = initialCommit === cleanSourceCommit(root) ? initialCommit : null;
await writeFile(buildProvenancePath, JSON.stringify({sourceCommit, sources, assets}, null, 2) + '\n');
