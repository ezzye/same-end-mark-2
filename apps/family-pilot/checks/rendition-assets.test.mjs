import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {renditionWorkerAsset,RENDITION_WORKER_VERSION} from '../rendition-assets.mjs';
import {readRenditionAssets,readPreviousRenditionAsset} from '../scripts/read-rendition-assets.mjs';
import {makeAdapter} from '../infra/aws-control.mjs';
const bytes=Buffer.from('self.onmessage=()=>{};'),sha256=createHash('sha256').update(bytes).digest('hex');
const asset={version:RENDITION_WORKER_VERSION,path:'/rendition/small-video-'+sha256.slice(0,16)+'.js',bytes:bytes.length,sha256,mime:'text/javascript; charset=utf-8'};
test('only bounded fingerprinted same-origin executable metadata is accepted',()=>{
 assert.deepEqual(renditionWorkerAsset(asset),asset);assert(Object.isFrozen(renditionWorkerAsset(asset)));
 for(const bad of [{...asset,path:'https://elsewhere.example/worker.js'},{...asset,path:'//elsewhere.example/worker.js'},{...asset,path:asset.path+'?x=1'},{...asset,path:'/rendition/movie.mp4'},{...asset,mime:'video/mp4'},{...asset,bytes:2*1024*1024+1},{...asset,version:2},{...asset,extra:true}])assert.equal(renditionWorkerAsset(bad),undefined);
 let called=false;assert.equal(renditionWorkerAsset({...asset,get path(){called=true;return asset.path}}),undefined);assert.equal(called,false);
});
test('packaging and coordinator use verified executable bytes and expose no media fallback',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'same-end-rendition-code-'));
 try{
  await mkdir(join(dir,'rendition'));await writeFile(join(dir,'rendition/manifest.json'),JSON.stringify(asset));await writeFile(join(dir,asset.path),bytes);
  const root=pathToFileURL(dir+'/');
  const built=await readRenditionAssets(root);
  const previous=await readPreviousRenditionAsset(new URL('../assets/',import.meta.url),{compressed:true});
  await writeFile(join(dir,previous.asset.path),previous.bytes);
  const previousRenditionAsset=await readPreviousRenditionAsset(root);
  const adapter=makeAdapter({store:{get:async()=>null,transact:async()=>true},post:async()=>{},disconnect:async()=>{},secret:'x'.repeat(64),signalUrl:'wss://signal.example',readAsset:async()=>'',renditionAssets:built,previousRenditionAsset});
  const event=(path,method='GET')=>({rawPath:path,headers:{origin:'https://unit.example'},requestContext:{domainName:'unit.example',http:{method}}});
  assert.deepEqual(JSON.parse((await adapter(event('/api/config'))).body).renditionWorker,asset);
  const code=await adapter(event(asset.path));assert.equal(code.statusCode,200);assert.equal(code.isBase64Encoded,true);assert.deepEqual(Buffer.from(code.body,'base64'),bytes);assert.match(code.headers['Cache-Control'],/immutable/);
  const cached=await adapter(event(previous.asset.path));assert.equal(cached.statusCode,200);assert.equal(cached.isBase64Encoded,true);
  assert.deepEqual(Buffer.from(cached.body,'base64'),previous.bytes);assert.match(cached.headers['Cache-Control'],/immutable/);
  assert.equal((await adapter(event('/rendition/movie.mp4'))).statusCode,404);
  assert.equal((await adapter({...event(previous.asset.path,'POST'),body:'{}'})).statusCode,404);
  await writeFile(join(dir,previous.asset.path),Buffer.alloc(previous.bytes.length,1));
  await assert.rejects(readPreviousRenditionAsset(root),/integrity/);
  assert.equal((await adapter({...event(asset.path,'POST'),body:'{}'})).statusCode,404);
  await writeFile(join(dir,asset.path),Buffer.alloc(bytes.length,1));await assert.rejects(readRenditionAssets(pathToFileURL(dir+'/')),/integrity/);
  await writeFile(join(dir,'rendition/manifest.json'),'x'.repeat(2049));await assert.rejects(readRenditionAssets(pathToFileURL(dir+'/')),/limit/);
 }finally{await rm(dir,{recursive:true,force:true})}
});
