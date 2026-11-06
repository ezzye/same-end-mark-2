// Card-stream typefaces (ADR-035): pinned bytes, same-origin routes only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {makeAdapter} from '../infra/aws-control.mjs';
import {createControlServer} from '../server.mjs';
import {FONT_ASSETS} from '../font-assets.mjs';
const domain='example.lambda-url.eu-west-1.on.aws';
const source=path=>readFile(new URL('../assets'+path,import.meta.url));
function adapter(reader){let reads=0;const run=makeAdapter({store:{get:async()=>null,transact:async()=>true},post:async()=>{},disconnect:async()=>{},secret:'S'.repeat(43),signalUrl:'wss://example.execute-api.eu-west-1.amazonaws.com/pilot',readAsset:async()=>'',...(reader?{readFontAsset:async path=>{reads++;return reader(path)}}:{})});return {reads:()=>reads,get:path=>run({rawPath:path,requestContext:{domainName:domain,http:{method:'GET'}},headers:{}})}}

test('every pinned font matches its source file and stays small',async()=>{
 let total=0;
 for(const [path,asset] of Object.entries(FONT_ASSETS)){
  assert.match(path,/^\/fonts\/[a-z0-9-]+\.woff2$/);assert.equal(asset.mime,'font/woff2');
  const bytes=await source(path);total+=bytes.length;
  assert.equal(bytes.length,asset.bytes,path);assert.equal(createHash('sha256').update(bytes).digest('hex'),asset.sha256,path);
 }
 assert(total<=120*1024,'fonts must stay a small one-off download');
});

test('cloud handler serves fonts as binary with the page security headers, and nothing else under /fonts',async()=>{
 const [path,asset]=Object.entries(FONT_ASSETS)[0],bytes=await source(path),f=adapter(()=>bytes),r=await f.get(path);
 assert.equal(r.statusCode,200);assert.equal(r.isBase64Encoded,true);assert.deepEqual(Buffer.from(r.body,'base64'),bytes);
 assert.equal(r.headers['Content-Type'],asset.mime);assert(r.headers['Content-Security-Policy'].includes("default-src 'self'"));
 const short=adapter(()=>bytes.subarray(1));assert.equal((await short.get(path)).statusCode,503);
 const guard=adapter(()=>{throw Error('must not read')});
 for(const p of ['/fonts/../index.html','/fonts/%2e%2e/private','/fonts/other.woff2','/fonts/'])assert.equal((await guard.get(p)).statusCode,404);
 assert.equal(guard.reads(),0);
 assert.equal((await adapter().get(path)).statusCode,404,'no reader configured means no font route');
});

test('local server serves the built fonts with their pinned size and type',async t=>{
 const control=createControlServer({testMode:true,iceServers:[]});await new Promise(r=>control.server.listen(0,'127.0.0.1',r));t.after(()=>control.close());
 const base=`http://127.0.0.1:${control.server.address().port}`;
 for(const [path,asset] of Object.entries(FONT_ASSETS)){
  let response;try{response=await fetch(base+path)}catch(e){throw Error('server unreachable: '+e.message)}
  if(response.status===400){t.skip('build first: dist/fonts is created by npm run build');return}
  assert.equal(response.status,200,path);assert.equal(response.headers.get('content-type'),asset.mime);
  assert.equal(Buffer.from(await response.arrayBuffer()).length,asset.bytes);
 }
 assert.equal((await fetch(base+'/fonts/not-pinned.woff2')).status,404);
});
