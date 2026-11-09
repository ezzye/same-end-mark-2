import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {readBrowserRenditionCode,allowedRenditionCodeRequest} from './rendition-browser-assets.mjs';
const bytes=Buffer.from('self.onmessage=()=>{};');
const sha256=createHash('sha256').update(bytes).digest('hex');
const asset={version:'small-video-worker/1',path:'/rendition/small-video-'+sha256.slice(0,16)+'.js',
 bytes:bytes.length,sha256,mime:'text/javascript; charset=utf-8'};

test('native checks allow only the verified executable GET at the expected origin',()=>{
 const code={asset},origin='http://127.0.0.1:1245',url=origin+asset.path;
 assert.equal(allowedRenditionCodeRequest(code,origin,url,'GET'),true);
 assert.equal(allowedRenditionCodeRequest(code,origin,url,'GET','private payload'),false);
 for(const [candidate,method] of [
  [url,'POST'],[url,'OPTIONS'],[url+'?movie=1','GET'],[url+'#media','GET'],
  [url.replace('1245','1246'),'GET'],[url.replace('/small-video-','/unknown-'),'GET'],
  [origin+'/rendition/movie.mp4','GET'],[origin+'/media/clip.mp4','GET'],
  [url.replace('http://','http://user:password@'),'GET'],['invalid','GET'],
 ])assert.equal(allowedRenditionCodeRequest(code,origin,candidate,method),false);
 assert.equal(allowedRenditionCodeRequest({asset:{...asset,sha256:'0'.repeat(64)}},origin,url,'GET'),false);
});

test('native code admission verifies complete bytes and supplies its freeze inputs',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'same-end-native-code-'));
 try {
  await mkdir(join(dir,'rendition'));
  await writeFile(join(dir,'rendition/manifest.json'),JSON.stringify(asset));
  await writeFile(join(dir,asset.path),bytes);
  const base=pathToFileURL(dir+'/'),code=await readBrowserRenditionCode(base);
  assert.deepEqual(code.asset,asset);assert(Object.isFrozen(code.inputPaths));
  assert(code.inputPaths.includes('dist'+asset.path));
  assert(code.inputPaths.includes('scripts/read-rendition-assets.mjs'));
  await writeFile(join(dir,asset.path),Buffer.alloc(bytes.length,1));
  await assert.rejects(readBrowserRenditionCode(base),/integrity/);
  await writeFile(join(dir,'rendition/manifest.json'),JSON.stringify({...asset,path:'/media/movie.mp4'}));
  await assert.rejects(readBrowserRenditionCode(base),/manifest/);
 }finally{await rm(dir,{recursive:true,force:true})}
});
