import {PAGE_ASSETS} from '../photo-assets.mjs';import {ASR_HTTP_ASSETS} from '../asr-assets.mjs';import {OCR_HTTP_ASSETS} from '../ocr-assets.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {preparePages,renderPagesIndex} from '../scripts/prepare-pages.mjs';import {publicAppAssets,allowedPublicRequest,cleanAppHash,verifyEditorPolicy} from './public-app-assets.mjs';
const control='https://control.example',ai='https://ai.example',domain='www.sameend.com';
test('public HTML distinguishes release, local preview and legacy pages',async()=>{
 const options={template:await readFile('index.html','utf8'),controlOrigin:control,aiOrigin:ai,appPath:'/app-0123456789abcdef.js'};
 const sourceCommit='a'.repeat(40);
 const head=renderPagesIndex({...options,sourceCommit}).split('</head>')[0];
 assert.deepEqual(head.match(/<meta\b[^>]*\bname=["']robots["'][^>]*>/gi),['<meta name="robots" content="noindex">']);
 assert(renderPagesIndex({...options,sourceCommit}).includes(`name="same-end-source-commit" content="${sourceCommit}"`));
 assert(renderPagesIndex({...options,sourceCommit:null}).includes('name="same-end-source-commit" content="local-preview"'));
 assert(!renderPagesIndex(options).includes('same-end-source-commit'));
 assert.throws(()=>renderPagesIndex({...options,sourceCommit:'<unsafe>'}),/Invalid source commit/);
});
test('public checks allow only a single near-term football date on the coordinator',()=>{
 const spec={frontendOrigin:'https://www.sameend.com',controlOrigin:control,assetPaths:['/']};
 const path='/api/football-guide?date='+new Date().toISOString().slice(0,10);
 assert(allowedPublicRequest(spec,control+path,'GET'));
 assert(!allowedPublicRequest(spec,control+path,'POST'));
 assert(!allowedPublicRequest(spec,spec.frontendOrigin+path,'GET'));
 assert(!allowedPublicRequest(spec,control+path+'&q=team','GET'));
 assert(!allowedPublicRequest(spec,control+'/api/football-guide?date=2000-01-01','GET'));
});
test('directory metadata stays on the coordinator with a narrow preflight',()=>{
 const spec={frontendOrigin:'https://www.sameend.com',controlOrigin:control,assetPaths:['/']};
 assert.equal(allowedPublicRequest(spec,control+'/api/screen-reading','POST'),false);
 assert.equal(allowedPublicRequest(spec,control+'/api/screen-reading','GET'),false);
 assert.equal(allowedPublicRequest(spec,spec.frontendOrigin+'/api/screen-reading','POST'),false);
 const cover=control+'/api/directory-cover?roomId='+'A'.repeat(22)+'&revision='+'B'.repeat(22);
 assert(allowedPublicRequest(spec,cover,'GET'));
 assert(!allowedPublicRequest(spec,cover+'&unexpected=1','GET'));
 assert(allowedPublicRequest(spec,control+'/api/directory?includeAway=1','GET'));
 assert(!allowedPublicRequest(spec,control+'/api/directory?includeAway=1','POST'));
 for(const method of ['GET','POST'])assert(allowedPublicRequest(spec,control+'/api/directory',method));
 assert(allowedPublicRequest(spec,control+'/api/directory','OPTIONS',{'access-control-request-method':'POST','access-control-request-headers':'content-type'}));
 assert(allowedPublicRequest(spec,control+'/api/directory','OPTIONS',{'access-control-request-method':'GET'}));
 for(const [url,method,headers] of [
  [control+'/api/directory','OPTIONS',{'access-control-request-method':'POST','access-control-request-headers':'x-create-key'}],
  [control+'/api/directory','OPTIONS',{'access-control-request-method':'PUT'}],
  [control+'/api/directory','DELETE',{}],
  [control+'/api/directory?token=secret','POST',{}],
  [spec.frontendOrigin+'/api/directory','POST',{}],
  [control+'/api/directory/clip.mp4','GET',{}],
  [control+'/video.mp4','GET',{}]
 ])assert.equal(allowedPublicRequest(spec,url,method,headers),false);
});
test('default adapter retains original same-origin paths',async()=>{const p=await publicAppAssets({base:control+'/'});assert.equal(p.base,control+'/');assert.equal(p.appPath,'/app.js');assert.equal(p.controlOrigin,control);assert(!p.assetPaths.includes('/sw.js'),'retirement worker belongs only to Pages');assert(p.index.equals(await readFile('index.html')));assert(allowedPublicRequest(p,control+'/api/config','GET'));assert(!allowedPublicRequest(p,control+'/api/rooms','GET'));assert(!allowedPublicRequest(p,'https://evil.example/api/config','GET'))});
test('static adapter verifies canonical render, pinned assets and distinct request origins',async()=>{const dir=await mkdtemp(join(tmpdir(),'sem-pages-check-'));try{await preparePages({output:dir,controlOrigin:control,aiOrigin:ai,domain});const p=await publicAppAssets({base:control+'/',pagesDir:dir});assert.equal(p.base,'https://'+domain+'/');assert.equal(p.aiOrigin,ai);assert(p.assetPaths.includes('/sw.js'));assert((await readFile(join(dir,'sw.js'))).equals(await readFile('pages-retirement-sw.js')));assert(p.assetPaths.includes('/rooms/'));assert(p.assetPaths.includes('/rooms/index.html'));assert.equal(p.assetPaths.length,10+Object.keys(PAGE_ASSETS).length+Object.keys(ASR_HTTP_ASSETS).length+Object.keys(OCR_HTTP_ASSETS).length);assert.equal(await cleanAppHash(),(await import('node:crypto')).createHash('sha256').update(p.app).digest('hex'));assert(allowedPublicRequest(p,p.base,'GET'));assert(allowedPublicRequest(p,p.base+p.appPath.slice(1),'GET'));assert(allowedPublicRequest(p,p.base+p.renditionPath.slice(1),'GET'));assert(!allowedPublicRequest(p,control+p.renditionPath,'GET'));assert(!allowedPublicRequest(p,p.base+p.renditionPath.slice(1),'POST'));assert(!allowedPublicRequest(p,p.base+'rendition/small-video-'+ '0'.repeat(16)+'.js','GET'));assert(allowedPublicRequest(p,control+'/api/rooms','POST'));assert(!allowedPublicRequest(p,p.base+'api/rooms','POST'));assert(!allowedPublicRequest(p,control+'/video.mp4','GET'));assert(!allowedPublicRequest(p,p.base+'api/config','GET'));assert(!allowedPublicRequest(p,control+'/api/config?x=1','GET'));assert(allowedPublicRequest(p,control+'/api/rooms','OPTIONS',{'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'content-type, x-create-key'}));assert(!allowedPublicRequest(p,control+'/api/socket-ticket','OPTIONS',{'access-control-request-method':'POST','access-control-request-headers':'authorization'}));
 const manifestPath=join(dir,'manifest.json'),original=await readFile(manifestPath,'utf8');const manifest=JSON.parse(original);manifest.assets[0].sha256='0'.repeat(64);await writeFile(manifestPath,JSON.stringify(manifest));await assert.rejects(publicAppAssets({base:control,pagesDir:dir}));await writeFile(manifestPath,original);
 const indexPath=join(dir,'index.html'),index=await readFile(indexPath);await writeFile(indexPath,Buffer.concat([index,Buffer.from('tamper')]));await assert.rejects(publicAppAssets({base:control,pagesDir:dir}));await writeFile(indexPath,index);
 manifest.controlOrigin='https://evil.example';await writeFile(manifestPath,JSON.stringify(manifest));await assert.rejects(publicAppAssets({base:control,pagesDir:dir}));
 }finally{await rm(dir,{recursive:true,force:true})}});

test('editor policy verifies delivered static meta or legacy HTTP header',async()=>{const dir=await mkdtemp(join(tmpdir(),'sem-csp-'));try{await preparePages({output:dir,controlOrigin:control,aiOrigin:ai,domain});const p=await publicAppAssets({base:control,pagesDir:dir});const policy=p.index.toString().match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/)[1];assert.equal(verifyEditorPolicy({staticMode:true,expectedIndex:p.index,deliveredIndex:p.index,domPolicy:policy}).source,'meta');assert.throws(()=>verifyEditorPolicy({staticMode:true,expectedIndex:p.index,deliveredIndex:Buffer.from('changed'),domPolicy:policy}));assert.throws(()=>verifyEditorPolicy({staticMode:true,expectedIndex:p.index,deliveredIndex:p.index,domPolicy:policy+' changed'}));assert.equal(verifyEditorPolicy({staticMode:false,headerPolicy:"default-src 'self'; style-src 'self' 'unsafe-inline'"}).source,'header');assert.throws(()=>verifyEditorPolicy({staticMode:false,headerPolicy:"style-src 'self'"}));}finally{await rm(dir,{recursive:true,force:true})}});
