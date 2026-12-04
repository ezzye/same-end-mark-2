import test from 'node:test';
import assert from 'node:assert/strict';
import {makeAdapter} from '../infra/aws-control.mjs';
import {ASR_HTTP_ASSETS,ASR_MODEL} from '../asr-assets.mjs';
const domain='example.lambda-url.eu-west-1.on.aws';
function fixture(reader){let reads=0;const run=makeAdapter({store:{get:async()=>null,transact:async()=>true},post:async()=>{},disconnect:async()=>{},secret:'S'.repeat(43),signalUrl:'wss://example.execute-api.eu-west-1.amazonaws.com/pilot',readAsset:async()=>'',readTranscriptionAsset:async path=>{reads++;return reader(path)}});return {reads:()=>reads,get:path=>run({rawPath:path,requestContext:{domainName:domain,http:{method:'GET'}},headers:{}}),post:(path,body)=>run({rawPath:path,requestContext:{domainName:domain,http:{method:'POST'}},headers:{origin:'https://'+domain},body})}}
test('largest model part is binary-safe and below Function URL response limit',async()=>{
 const part=ASR_MODEL.parts[0],data=Buffer.alloc(part.bytes,0xa7),f=fixture(()=>data),r=await f.get(part.path);
 assert.equal(r.statusCode,200);assert.equal(r.isBase64Encoded,true);assert.deepEqual(Buffer.from(r.body,'base64'),data);assert(r.body.length<6*1024*1024);assert.equal(r.headers['Content-Type'],'application/octet-stream');assert.equal(r.headers['Permissions-Policy'].includes('microphone=(self)'),true);assert(r.headers['Content-Security-Policy'].includes("'wasm-unsafe-eval'"));
});
test('model routes reject incomplete/oversized assets and do not expose arbitrary paths',async()=>{
 for(const size of [1,4*1024*1024+1]){const f=fixture(()=>Buffer.alloc(size));assert.equal((await f.get(ASR_MODEL.parts[0].path)).statusCode,503)}
 const f=fixture(()=>{throw Error('must not read')});for(const path of ['/asr/../index.html','/asr/%2e%2e/private','/asr/not-a-model.bin'])assert.equal((await f.get(path)).statusCode,404);assert.equal(f.reads(),0);
});
test('public asset endpoint accepts no programme upload and every allowlisted payload is bounded',async()=>{
 const f=fixture(()=>Buffer.alloc(0));assert.equal((await f.post(ASR_MODEL.parts[0].path,'x'.repeat(2049))).statusCode,413);assert.equal(f.reads(),0);for(const asset of Object.values(ASR_HTTP_ASSETS))if(asset.bytes)assert(asset.bytes<=4*1024*1024);
});
