import {readApplicationNotices} from '../dependency-notices.mjs';
import {FOOTBALL_PATH,validDay} from '../football-fixture.mjs';
// Public-gate adapter: locally verify a prepared static variant against source,
// then use only these exact paths and origins for remote/browser checks.
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {ASR_HTTP_ASSETS} from '../asr-assets.mjs';
import {OCR_HTTP_ASSETS} from '../ocr-assets.mjs';
import {PAGE_ASSETS} from '../photo-assets.mjs';
import {validOrigin} from '../infra/frontend-origins.mjs';
import {pagesIconPath,pagesRetirementWorkerPath,renderPagesIndex,searchAssets} from '../scripts/prepare-pages.mjs';
import {readRenditionAssets} from '../scripts/read-rendition-assets.mjs';
import {buildProvenancePath,isSourceCommit} from '../scripts/build-provenance.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
export async function publicAppAssets({base,pagesDir}={}) {
 const template=await readFile('index.html'),app=await readFile('dist/app.js');
 const rendition=await readRenditionAssets(new URL('../dist/',import.meta.url));
 const renditionProof={renditionPath:rendition.asset.path,renditionSha256:rendition.asset.sha256};
 if(!pagesDir){const origin=new URL(base).origin;return {base,frontendOrigin:origin,controlOrigin:origin,aiOrigin:null,appPath:'/app.js',index:template,app,...renditionProof,assetPaths:['/', '/app.js','/rooms/','/room-search.js',rendition.asset.path,...Object.keys(PAGE_ASSETS),...Object.keys(ASR_HTTP_ASSETS),...Object.keys(OCR_HTTP_ASSETS)],staticMode:false};}
 const manifest=JSON.parse(await readFile(join(pagesDir,'manifest.json'),'utf8'));
 assert.deepEqual(Object.keys(manifest).sort(),['aiOrigin','appPath','assets','controlOrigin','domain','version',...(manifest.mediaLadderOrigin?['mediaLadderOrigin']:[]),...(Object.hasOwn(manifest,'sourceCommit')?['sourceCommit']:[]),...(manifest.webSourcePullBase?['webSourcePullBase']:[])].sort());
 const {domain,controlOrigin,aiOrigin,appPath,assets,mediaLadderOrigin,sourceCommit,webSourcePullBase}=manifest;
 assert.equal(manifest.version,1);assert(typeof domain==='string'&&validOrigin('https://'+domain)&&!domain.includes(':'));
 assert(validOrigin(controlOrigin)&&validOrigin(aiOrigin));
 assert.equal(controlOrigin,new URL(base).origin,'Control origin differs from deployment');
 assert.equal('https://'+domain,process.env.PILOT_PAGES_ORIGIN||'https://www.sameend.com','Frontend origin differs from expected domain');
 assert.equal(appPath,'/app-'+hash(app).slice(0,16)+'.js');
 assert.equal(await readFile(join(pagesDir,'CNAME'),'utf8'),domain+'\n');assert.equal((await readFile(join(pagesDir,'.nojekyll'))).length,0);
 if(sourceCommit!==undefined&&sourceCommit!==null){
  assert(isSourceCommit(sourceCommit),'Invalid source commit in Pages manifest');
  const built=JSON.parse(await readFile(buildProvenancePath,'utf8'));
  assert.equal(sourceCommit,built.sourceCommit,'Prepared source commit differs from the local build');
 }
 const index=Buffer.from(renderPagesIndex({template:template.toString('utf8'),controlOrigin,aiOrigin,appPath,mediaLadderOrigin,sourceCommit,webSourcePullBase}));
 const pagePaths=Object.keys(PAGE_ASSETS).flatMap(path=>path==='/favicon.ico'?[path,pagesIconPath]:[path]);
 const search=searchAssets({template:await readFile('rooms.html','utf8'),script:await readFile('dist/room-search.js'),controlOrigin,domain});
 const expectedPaths=['/index.html',appPath,pagesRetirementWorkerPath,...search.keys(),rendition.asset.path,...pagePaths,...Object.keys(ASR_HTTP_ASSETS),...Object.keys(OCR_HTTP_ASSETS)];
 assert(Array.isArray(assets));assert.deepEqual(assets.map(x=>x.path),expectedPaths);
 for(const entry of assets){
  assert.deepEqual(Object.keys(entry).sort(),['bytes','path','sha256']);
  const sourcePath=entry.path===pagesIconPath?'/favicon.ico':entry.path;
  const bytes=await readFile(join(pagesDir,entry.path));const source=search.has(entry.path)?search.get(entry.path):entry.path==='/index.html'?index:entry.path===appPath?app:entry.path===pagesRetirementWorkerPath?await readFile('pages-retirement-sw.js'):await readFile(join('dist',sourcePath));
  assert(bytes.equals(source)&&entry.bytes===bytes.length&&entry.sha256===hash(bytes),'Prepared static asset mismatch');
  const pin=entry.path===rendition.asset.path?rendition.asset:PAGE_ASSETS[sourcePath]||ASR_HTTP_ASSETS[entry.path]||OCR_HTTP_ASSETS[entry.path];if(pin?.bytes!==undefined)assert.equal(bytes.length,pin.bytes);if(pin?.sha256)assert.equal(hash(bytes),pin.sha256);
 }
 return {base:'https://'+domain+'/',frontendOrigin:'https://'+domain,controlOrigin,aiOrigin,appPath,index,app,sourceCommit,...renditionProof,assetPaths:['/','/rooms/',...expectedPaths.filter(p=>p!=='/index.html')],staticMode:true};
}
export function allowedPublicRequest(spec,url,method,headers={}){
 const u=new URL(url);if(u.hash)return false;
 if(u.pathname===FOOTBALL_PATH)return u.origin===spec.controlOrigin&&method==='GET'&&
  !u.username&&!u.password&&/^\?date=\d{4}-\d{2}-\d{2}$/.test(u.search)&&validDay(u.search.slice(6),Date.now());
 if(u.origin===spec.controlOrigin&&u.pathname==='/api/directory'&&u.search==='?includeAway=1'&&method==='GET')return true;
 const cover=u.origin===spec.controlOrigin&&u.pathname==='/api/directory-cover';
 if(cover&&u.search){
  const params=u.searchParams;
  if(params.size!==2||!/^[-_A-Za-z0-9]{22}$/.test(params.get('roomId')??'')||!/^[-_A-Za-z0-9]{22}$/.test(params.get('revision')??''))return false;
  if(method==='GET')return true;
 }else if(u.search)return false;
 if(u.origin===spec.frontendOrigin&&method==='GET'&&spec.assetPaths.includes(u.pathname))return true;
 if(u.origin===spec.controlOrigin&&method==='OPTIONS'){const h=Object.fromEntries(Object.entries(headers).map(([k,v])=>[k.toLowerCase(),v]));const requested=String(h['access-control-request-headers']||'').toLowerCase().split(',').map(x=>x.trim()).filter(Boolean);const m=h['access-control-request-method'];if((cover||['/api/config','/api/directory'].includes(u.pathname))&&m==='GET')return requested.length===0;if(u.search||m!=='POST'||!(cover||['/api/rooms','/api/socket-ticket','/api/directory','/api/programme-listing'].includes(u.pathname)))return false;return requested.every(x=>['content-type','x-create-key'].includes(x))&&(u.pathname==='/api/rooms'||!requested.includes('x-create-key'));}
 if(u.origin===spec.controlOrigin&&((method==='GET'&&['/api/config','/api/directory'].includes(u.pathname))||(method==='POST'&&!u.search&&(cover||['/api/rooms','/api/socket-ticket','/api/directory','/api/programme-listing'].includes(u.pathname)))))return true;
 return false;
}
export async function cleanAppHash(){
 const notices = await readApplicationNotices();
 const result=await build({entryPoints:['src/app.ts'],bundle:true,platform:'browser',format:'iife',write:false,target:['chrome120','safari17'],sourcemap:false,banner:{js:notices.join('\n')}});
 return hash(result.outputFiles[0].contents);
}
// The actual navigation response and parsed DOM must both match the locally
// reconstructed static policy. Lambda deployments retain their header check.
export function verifyEditorPolicy({staticMode,expectedIndex,deliveredIndex,domPolicy,headerPolicy}) {
 let policy;
 if(staticMode){
  assert(Buffer.from(deliveredIndex).equals(Buffer.from(expectedIndex)),'Viewer page differs from reconstructed static index');
  const matches=[...Buffer.from(expectedIndex).toString('utf8').matchAll(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/g)];
  assert.equal(matches.length,1,'Expected one static CSP meta policy');policy=matches[0][1];
  assert.equal(domPolicy,policy,'Delivered CSP meta policy differs from reconstructed index');
 } else policy=headerPolicy||'';
 assert(/(?:^|;)\s*style-src\s+[^;]*'unsafe-inline'/.test(policy),'viewer CSP does not permit mask style');
 return {stylePolicyVerified:true,policyModified:false,source:staticMode?'meta':'header'};
}
