// Invitation entry photographs (ADR-042): real photos, pinned bytes, same-origin routes only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {makeAdapter} from '../infra/aws-control.mjs';
import {createControlServer} from '../server.mjs';
import {FONT_ASSETS} from '../font-assets.mjs';
import {APP_ASSETS,PHOTO_ASSETS,PAGE_ASSETS,SAMPLE_ASSETS} from '../photo-assets.mjs';
const domain='example.lambda-url.eu-west-1.on.aws';
const source=path=>readFile(new URL('../assets'+path,import.meta.url));
function adapter(reader){const run=makeAdapter({store:{get:async()=>null,transact:async()=>true},post:async()=>{},disconnect:async()=>{},secret:'S'.repeat(43),signalUrl:'wss://example.execute-api.eu-west-1.amazonaws.com/pilot',readAsset:async()=>'',...(reader?{readFontAsset:async path=>reader(path)}:{})});return {get:path=>run({rawPath:path,requestContext:{domainName:domain,http:{method:'GET'}},headers:{}})}}

test('every pinned photo matches its source, is credited and stays a bounded download',async()=>{
 const credits=await readFile(new URL('../assets/photos/CREDITS.md',import.meta.url),'utf8');
 let phone=0;
 for(const [path,asset] of Object.entries(PHOTO_ASSETS)){
  assert.match(path,/^\/photos\/[a-z0-9-]+-(960|1600)\.webp$/);assert.equal(asset.mime,'image/webp');
  const bytes=await source(path);
  assert.equal(bytes.length,asset.bytes,path);assert.equal(createHash('sha256').update(bytes).digest('hex'),asset.sha256,path);
  assert(bytes.length<=220*1024,path+' must stay under 220 KiB');
  assert(credits.includes('`'+path.split('/').pop().replace(/-(960|1600)\.webp$/,'-*.webp')+'`'),path+' needs a credit');
  if(path.endsWith('-960.webp'))phone+=bytes.length;
 }
 assert(phone<=200*1024,'phone-sized photos together stay under 200 KiB');
});

test('page assets are fonts, photos, the fixed sample, the site icon and the installable app',()=>{
 assert.deepEqual(Object.keys(PAGE_ASSETS).sort(),[...Object.keys(FONT_ASSETS),...Object.keys(PHOTO_ASSETS),...Object.keys(APP_ASSETS),...Object.keys(SAMPLE_ASSETS),'/favicon.ico'].sort());
 assert.deepEqual(Object.keys(APP_ASSETS),['/app.webmanifest','/icons/app-180.png','/icons/app-192.png','/icons/app-512.png','/notify/sw.js']);
});
test('the installable app names icons that exist and the page links to it',async()=>{
 const manifest=JSON.parse(await source('/app.webmanifest')),page=await readFile(new URL('../index.html',import.meta.url),'utf8');
 assert.equal(manifest.display,'standalone');assert.equal(manifest.start_url,'/');
 for(const icon of manifest.icons){
  const bytes=await source(icon.src),size=Number(icon.sizes.split('x')[0]);
  assert.equal(bytes.subarray(1,4).toString(),'PNG');
  assert.deepEqual([bytes.readUInt32BE(16),bytes.readUInt32BE(20)],[size,size],icon.src);
 }
 assert(manifest.icons.some(icon=>icon.sizes==='192x192')&&manifest.icons.some(icon=>icon.sizes==='512x512'&&icon.purpose==='maskable'));
 assert.equal(page.split('<link rel="manifest" href="/app.webmanifest">').length,2);
 assert.equal(page.split('<link rel="apple-touch-icon" href="/icons/app-180.png">').length,2);
 const worker=(await source('/notify/sw.js')).toString();
 assert.equal(/addEventListener\('fetch'|caches\.|skipWaiting|clients\.claim/.test(worker),false,'the notification worker serves and caches nothing');
});

test('browser tab icon includes desktop pixel sizes and is served intact by the coordinator', async () => {
 const path='/favicon.ico', bytes=await source(path), asset=PAGE_ASSETS[path];
 assert.equal(bytes.readUInt16LE(2),1);
 const sizes=Array.from({length:bytes.readUInt16LE(4)},(_,i)=>[bytes[6+i*16],bytes[7+i*16]]);
 assert.deepEqual(sizes,[[16,16],[32,32],[48,48]]);
 const response=await adapter(()=>bytes).get(path);
 assert.equal(response.statusCode,200);
 assert.equal(response.headers['Content-Type'],asset.mime);
 assert.equal(createHash('sha256').update(Buffer.from(response.body,'base64')).digest('hex'),asset.sha256);
});

test('cloud handler serves photos as binary with the page security headers, and nothing else under /photos',async()=>{
 const [path,asset]=Object.entries(PHOTO_ASSETS)[0],bytes=await source(path),r=await adapter(()=>bytes).get(path);
 assert.equal(r.statusCode,200);assert.equal(r.isBase64Encoded,true);assert.deepEqual(Buffer.from(r.body,'base64'),bytes);
 assert.equal(r.headers['Content-Type'],asset.mime);assert(r.headers['Content-Security-Policy'].includes("default-src 'self'"));
 const guard=adapter(()=>{throw Error('must not read')});
 for(const p of ['/photos/../index.html','/photos/other.webp','/photos/','/photos/floodlit-stadium.jpg'])assert.equal((await guard.get(p)).statusCode,404);
});

test('local server serves the built photos with their pinned size and type',async t=>{
 const control=createControlServer({testMode:true,iceServers:[]});await new Promise(r=>control.server.listen(0,'127.0.0.1',r));t.after(()=>control.close());
 const base=`http://127.0.0.1:${control.server.address().port}`;
 for(const [path,asset] of Object.entries(PHOTO_ASSETS)){
  const response=await fetch(base+path);
  if(response.status===400){t.skip('build first: dist/photos is created by npm run build');return}
  assert.equal(response.status,200,path);assert.equal(response.headers.get('content-type'),asset.mime);
  assert.equal(Buffer.from(await response.arrayBuffer()).length,asset.bytes);
 }
 assert.equal((await fetch(base+'/photos/not-pinned.webp')).status,404);
});

test('sample footage has pinned bytes and cannot be served by the coordinator',async()=>{
 const gateway=adapter(()=>{throw Error('No sample at the coordinator');});
 assert.deepEqual(Object.keys(SAMPLE_ASSETS),['/sample/wattens-v1.jpg','/sample/whistle-v1.mp4','/sample/last-kick-v1.mp4']);
 for(const [path,pin] of Object.entries(SAMPLE_ASSETS)){
  const bytes=await source(path);
  assert.equal(bytes.length,pin.bytes);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),pin.sha256);
  assert.equal((await gateway.get(path)).statusCode,404);
 }
});
