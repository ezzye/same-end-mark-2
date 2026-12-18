// Deterministic offline preparation only. Never publishes or changes DNS.
import {readFile,mkdir,writeFile,readdir} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {ASR_HTTP_ASSETS,ASR_MODEL} from '../asr-assets.mjs';
import {OCR_HTTP_ASSETS} from '../ocr-assets.mjs';
import {PAGE_ASSETS} from '../photo-assets.mjs';
import {WIKIMEDIA_PICTURE_CSP} from '../background-card.mjs';
import {validOrigin, checkBunnyPullOrigin, londonUploadOrigin} from '../infra/frontend-origins.mjs';
import {readRenditionAssets} from './read-rendition-assets.mjs';
import {buildProvenancePath, cleanSourceCommit, isSourceCommit, sha256} from './build-provenance.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
// Give the public tab icon its own cache identity, including for browsers that
// visited before the standard /favicon.ico route held an icon.
export const pagesIconPath = '/favicon-' + PAGE_ASSETS['/favicon.ico'].sha256.slice(0, 16) + '.ico';
export const pagesRetirementWorkerPath = '/sw.js';

export function renderPagesIndex({template,controlOrigin,aiOrigin,appPath,mediaLadderOrigin,webSourcePullBase,sourceCommit}) {
 if(!validOrigin(controlOrigin)||!validOrigin(aiOrigin)||!/^\/app-[a-f0-9]{16}\.js$/.test(appPath))throw Error('Invalid static page configuration');
 if(mediaLadderOrigin!==undefined&&(!validOrigin(mediaLadderOrigin)||!/^https:\/\/[-a-z0-9]+\.s3\.[a-z0-9-]+\.amazonaws\.com$/.test(mediaLadderOrigin)))throw Error('Invalid media ladder storage origin');
 if(sourceCommit!==undefined&&sourceCommit!==null&&!isSourceCommit(sourceCommit))throw Error('Invalid source commit');
 const bunnyOrigins = webSourcePullBase === undefined ? [] : [checkBunnyPullOrigin(webSourcePullBase), londonUploadOrigin];
 const policy="default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; connect-src 'self' wss: "+[...new Set([controlOrigin,aiOrigin,...bunnyOrigins,...mediaLadderOrigin?[mediaLadderOrigin]:[]])].join(' ')+" "+WIKIMEDIA_PICTURE_CSP+"; img-src 'self' data: blob: "+WIKIMEDIA_PICTURE_CSP+"; base-uri 'none'; form-action 'self'";
 const escape=s=>s.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
 const marker='<meta name="same-end-control-origin" content="">';if(template.split(marker).length!==2)throw Error('Control origin marker missing or duplicated');
 const sourceMeta=sourceCommit===undefined?'':`<meta name="same-end-source-commit" content="${sourceCommit??'local-preview'}">`;
 let html=template.replace(marker,`<meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="${escape(policy)}"><meta name="same-end-control-origin" content="${escape(controlOrigin)}">${sourceMeta}`);
 const iconMarker = 'href="/favicon.ico"';
 if (html.split(iconMarker).length !== 2) throw Error('Favicon marker missing or duplicated');
 html = html.replace(iconMarker, `href="${pagesIconPath}"`);
 if(html.split('src="/app.js"').length!==2)throw Error('App script marker missing or duplicated');return html.replace('src="/app.js"',`src="${appPath}"`);
}
// Publish only the public viewer and a single directory sitemap URL.
// No room, search text or per-room snapshot ever enters the deployment.
export function searchAssets({template,script,controlOrigin,domain}){
 if(!validOrigin(controlOrigin)||!validOrigin('https://'+domain)||!/^[a-z0-9.-]+$/.test(domain)||
    !/^https:\/\/[a-z0-9.-]+(?::[0-9]+)?$/.test(controlOrigin))throw Error('Invalid room search configuration');
 const path='/rooms/search-'+sha256(script).slice(0,16)+'.js';
 const marker='<meta name="same-end-control-origin" content="">',src='src="/room-search.js"';
 if(template.split(marker).length!==2||template.split(src).length!==2)throw Error('Invalid room search template');
 const policy="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self'; connect-src "+controlOrigin+"; base-uri 'none'; form-action 'none'";
 const html=template.replace(marker,'<meta http-equiv="Content-Security-Policy" content="'+policy+'"><meta name="same-end-control-origin" content="'+controlOrigin+'">').replace(src,'src="'+path+'"');
 const sitemap='<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://'+domain+'/rooms/</loc></url></urlset>\n';
 return new Map([['/rooms/index.html',Buffer.from(html)],[path,script],['/robots.txt',Buffer.from('Sitemap: https://'+domain+'/sitemap.xml\n')],['/sitemap.xml',Buffer.from(sitemap)]]);
}
export async function preparePages({output,controlOrigin,aiOrigin,domain,mediaLadderOrigin,webSourcePullBase,release=false}) {
 if(typeof domain!=='string'||!validOrigin('https://'+domain)||domain.includes(':'))throw Error('Expected exact frontend domain');
 if(!validOrigin(controlOrigin)||!validOrigin(aiOrigin))throw Error('Expected exact HTTPS control and AI origins');
 const target=resolve(output);if(target===root||target.startsWith(root+'/dist')||root.startsWith(target+'/'))throw Error('Unsafe output directory');
 const currentCommit=cleanSourceCommit(root);
 const provenanceText=await readFile(join(root,buildProvenancePath),'utf8').catch(error=>{
  if(error.code!=='ENOENT')throw error;
  throw Error('Run npm run build before preparing static Pages.');
 });
 const provenance=JSON.parse(provenanceText);
 const sourceCommit=isSourceCommit(provenance.sourceCommit)&&provenance.sourceCommit===currentCommit?currentCommit:null;
 if(release&&!sourceCommit)throw Error('Release preparation requires a build from the current clean Git checkout. Run npm ci and npm run build there.');
 if(ASR_MODEL.parts.some(({path})=>!provenance.assets?.[path])){
  throw Error('Run npm run prepare:transcription, then npm run build, to include the pinned model in static Pages.');
 }

 function verifyBuildFile(hashes,path,data){
  if(hashes?.[path]!==sha256(data))throw Error('Build input or output changed: '+path+'. Run npm run build again.');
 }
 const template=await readFile(join(root,'index.html'),'utf8');
 verifyBuildFile(provenance.sources,'index.html',template);
 verifyBuildFile(provenance.sources,'package-lock.json',await readFile(join(root,'package-lock.json')));
 const app=await readFile(join(root,'dist/app.js'));const appPath='/app-'+sha256(app).slice(0,16)+'.js';
 verifyBuildFile(provenance.assets,'/app.js',app);
 const html=renderPagesIndex({template,controlOrigin,aiOrigin,appPath,mediaLadderOrigin,webSourcePullBase,sourceCommit});
 const retirementWorker=await readFile(join(root,'pages-retirement-sw.js'));
 verifyBuildFile(provenance.sources,'pages-retirement-sw.js',retirementWorker);
 const entries=[['/index.html',Buffer.from(html)],[appPath,app],[pagesRetirementWorkerPath,retirementWorker]];
 const searchTemplate=await readFile(join(root,'rooms.html'),'utf8'),script=await readFile(join(root,'dist/room-search.js'));
 verifyBuildFile(provenance.sources,'rooms.html',searchTemplate);
 verifyBuildFile(provenance.assets,'/room-search.js',script);
 entries.push(...searchAssets({template:searchTemplate,script,controlOrigin,domain}));
 const rendition=await readRenditionAssets(new URL('../dist/',import.meta.url));
 verifyBuildFile(provenance.assets,rendition.asset.path,rendition.bytes);
 entries.push([rendition.asset.path,rendition.bytes]);
 for(const [path,asset] of Object.entries({...PAGE_ASSETS,...ASR_HTTP_ASSETS,...OCR_HTTP_ASSETS})){
  const data=await readFile(join(root,'dist',path));const digest=sha256(data);
  if((asset.bytes!==undefined&&data.length!==asset.bytes)||(asset.sha256&&digest!==asset.sha256))throw Error('Asset integrity failed: '+path);
  if(provenance.assets?.[path]!==digest)throw Error('Build output changed: '+path+'. Run npm run build again.');
  entries.push([path,data]);
  if (path === '/favicon.ico') entries.push([pagesIconPath, data]);
 }
 if(sourceCommit&&cleanSourceCommit(root)!==sourceCommit)throw Error('Git checkout changed during release preparation. Run npm run build again.');
 await mkdir(target,{recursive:true});if((await readdir(target)).length)throw Error('Output directory must be empty');
 const manifest=[];for(const [path,data] of entries){await mkdir(dirname(join(target,path)),{recursive:true});await writeFile(join(target,path),data);manifest.push({path,bytes:data.length,sha256:sha256(data)});}
 await writeFile(join(target,'CNAME'),domain+'\n');await writeFile(join(target,'.nojekyll'),'');await writeFile(join(target,'manifest.json'),JSON.stringify({version:1,domain,controlOrigin,aiOrigin,appPath,sourceCommit,...(mediaLadderOrigin?{mediaLadderOrigin}:{}),...(webSourcePullBase?{webSourcePullBase}:{}),assets:manifest},null,2)+'\n');
 return manifest;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [, ,output,controlOrigin,aiOrigin,domain,mediaLadderOrigin]=process.argv;if(!output||!controlOrigin||!aiOrigin||!domain)throw Error('Usage: node scripts/prepare-pages.mjs OUTPUT CONTROL_ORIGIN AI_ORIGIN DOMAIN [MEDIA_LADDER_STORAGE_ORIGIN]');
 await preparePages({output,controlOrigin,aiOrigin,domain,mediaLadderOrigin,webSourcePullBase:process.env.WEB_SOURCE_PULL_BASE || undefined,release:true});console.log('Prepared static Pages assets locally; nothing was published.');
}
