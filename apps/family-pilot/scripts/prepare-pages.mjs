// Deterministic offline preparation only. Never publishes or changes DNS.
import {readFile,mkdir,writeFile,readdir} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {ASR_HTTP_ASSETS} from '../asr-assets.mjs';
import {OCR_HTTP_ASSETS} from '../ocr-assets.mjs';
import {PAGE_ASSETS} from '../photo-assets.mjs';
import {validOrigin} from '../infra/frontend-origins.mjs';
import {readRenditionAssets} from './read-rendition-assets.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
// Give the public tab icon its own cache identity, including for browsers that
// visited before the standard /favicon.ico route held an icon.
export const pagesIconPath = '/favicon-' + PAGE_ASSETS['/favicon.ico'].sha256.slice(0, 16) + '.ico';
export const pagesRetirementWorkerPath = '/sw.js';

export function renderPagesIndex({template,controlOrigin,aiOrigin,appPath,mediaLadderOrigin}) {
 if(!validOrigin(controlOrigin)||!validOrigin(aiOrigin)||!/^\/app-[a-f0-9]{16}\.js$/.test(appPath))throw Error('Invalid static page configuration');
 if(mediaLadderOrigin!==undefined&&(!validOrigin(mediaLadderOrigin)||!/^https:\/\/[-a-z0-9]+\.s3\.[a-z0-9-]+\.amazonaws\.com$/.test(mediaLadderOrigin)))throw Error('Invalid media ladder storage origin');
 const policy="default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; connect-src 'self' wss: "+[...new Set([controlOrigin,aiOrigin,...mediaLadderOrigin?[mediaLadderOrigin]:[]])].join(' ')+"; img-src 'self' data: blob:; base-uri 'none'; form-action 'self'";
 const escape=s=>s.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
 const marker='<meta name="same-end-control-origin" content="">';if(template.split(marker).length!==2)throw Error('Control origin marker missing or duplicated');
 let html=template.replace(marker,`<meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="${escape(policy)}"><meta name="same-end-control-origin" content="${escape(controlOrigin)}">`);
 const iconMarker = 'href="/favicon.ico"';
 if (html.split(iconMarker).length !== 2) throw Error('Favicon marker missing or duplicated');
 html = html.replace(iconMarker, `href="${pagesIconPath}"`);
 if(html.split('src="/app.js"').length!==2)throw Error('App script marker missing or duplicated');return html.replace('src="/app.js"',`src="${appPath}"`);
}
export async function preparePages({output,controlOrigin,aiOrigin,domain,mediaLadderOrigin}) {
 if(typeof domain!=='string'||!validOrigin('https://'+domain)||domain.includes(':'))throw Error('Expected exact frontend domain');
 if(!validOrigin(controlOrigin)||!validOrigin(aiOrigin))throw Error('Expected exact HTTPS control and AI origins');
 const target=resolve(output);if(target===root||target.startsWith(root+'/dist')||root.startsWith(target+'/'))throw Error('Unsafe output directory');
 await mkdir(target,{recursive:true});if((await readdir(target)).length)throw Error('Output directory must be empty');
 const template=await readFile(join(root,'index.html'),'utf8');
 const app=await readFile(join(root,'dist/app.js'));const appPath='/app-'+createHash('sha256').update(app).digest('hex').slice(0,16)+'.js';
 const html=renderPagesIndex({template,controlOrigin,aiOrigin,appPath,mediaLadderOrigin});
 const retirementWorker=await readFile(join(root,'pages-retirement-sw.js'));
 const entries=[['/index.html',Buffer.from(html)],[appPath,app],[pagesRetirementWorkerPath,retirementWorker]];
 const rendition=await readRenditionAssets(new URL('../dist/',import.meta.url));entries.push([rendition.asset.path,rendition.bytes]);
 for(const [path,asset] of Object.entries({...PAGE_ASSETS,...ASR_HTTP_ASSETS,...OCR_HTTP_ASSETS})){
  const data=await readFile(join(root,'dist',path));const digest=createHash('sha256').update(data).digest('hex');
  if((asset.bytes!==undefined&&data.length!==asset.bytes)||(asset.sha256&&digest!==asset.sha256))throw Error('Asset integrity failed: '+path);
  entries.push([path,data]);
  if (path === '/favicon.ico') entries.push([pagesIconPath, data]);
 }
 const manifest=[];for(const [path,data] of entries){await mkdir(dirname(join(target,path)),{recursive:true});await writeFile(join(target,path),data);manifest.push({path,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')});}
 await writeFile(join(target,'CNAME'),domain+'\n');await writeFile(join(target,'.nojekyll'),'');await writeFile(join(target,'manifest.json'),JSON.stringify({version:1,domain,controlOrigin,aiOrigin,appPath,...(mediaLadderOrigin?{mediaLadderOrigin}:{}),assets:manifest},null,2)+'\n');
 return manifest;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [, ,output,controlOrigin,aiOrigin,domain,mediaLadderOrigin]=process.argv;if(!output||!controlOrigin||!aiOrigin||!domain)throw Error('Usage: node scripts/prepare-pages.mjs OUTPUT CONTROL_ORIGIN AI_ORIGIN DOMAIN [MEDIA_LADDER_STORAGE_ORIGIN]');
 await preparePages({output,controlOrigin,aiOrigin,domain,mediaLadderOrigin});console.log('Prepared static Pages assets locally; nothing was published.');
}
