import test from 'node:test';
import assert from 'node:assert/strict';
import {createControlServer} from '../server.mjs';
import {makeAdapter} from '../infra/aws-control.mjs';
import {renderPagesIndex} from '../scripts/prepare-pages.mjs';
const wikiThumbnails=[
 'https://thumb.wikimedia.org/wikipedia/commons/thumb/',
 'https://thumb.wikimedia.org/wikipedia/en/thumb/',
 'https://upload.wikimedia.org/wikipedia/commons/',
 'https://upload.wikimedia.org/wikipedia/en/',
];
function assertPolicy(value,connect){const directives=new Map(value.split(';').filter(s=>s.trim()).map(s=>{const [name,...sources]=s.trim().split(/\s+/);return [name,sources]}));assert.deepEqual(directives.get('worker-src'),["'self'",'blob:'],'capture library creates its timer and frame workers from owned blobs');assert.deepEqual(directives.get('script-src'),["'self'","'wasm-unsafe-eval'"],'worker support does not permit inline or remote scripts');assert.deepEqual(directives.get('connect-src'),connect);assert.deepEqual(directives.get('img-src'),["'self'",'data:','blob:',...wikiThumbnails]);}
test('local capture permits owned blob workers while retaining script and connection restrictions',async t=>{const c=createControlServer({testMode:true,iceServers:[]});await new Promise(r=>c.server.listen(0,'127.0.0.1',r));t.after(()=>c.close());const response=await fetch('http://127.0.0.1:'+c.server.address().port+'/');assert.equal(response.status,200);assertPolicy(response.headers.get('content-security-policy'),["'self'",'ws:','wss:',...wikiThumbnails]);});
test('cloud app policy permits owned capture workers with the existing connection boundary',async()=>{const run=makeAdapter({store:{get:async()=>null,transact:async()=>true},post:async()=>{},disconnect:async()=>{},secret:'s'.repeat(43),signalUrl:'wss://signal.example',readAsset:async()=>'<html></html>'});const response=await run({rawPath:'/',requestContext:{domainName:'control.example',http:{method:'GET'}},headers:{}});assert.equal(response.statusCode,200);assertPolicy(response.headers['Content-Security-Policy'],["'self'",'wss:',...wikiThumbnails]);});
test('prepared public page carries the same worker support and exact service origins',()=>{const html=renderPagesIndex({template:'<meta name="same-end-control-origin" content=""><link rel="icon" href="/favicon.ico"><script src="/app.js"></script>',controlOrigin:'https://control.example',aiOrigin:'https://ai.example',appPath:'/app-0123456789abcdef.js'});const policy=html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];assertPolicy(policy,["'self'",'wss:','https://control.example','https://ai.example',...wikiThumbnails]);});

test('optional cloud CSP permits only the exact private S3 processing origin',()=>{const base={template:'<meta name="same-end-control-origin" content=""><link rel="icon" href="/favicon.ico"><script src="/app.js"></script>',controlOrigin:'https://control.example',aiOrigin:'https://ai.example',appPath:'/app-0123456789abcdef.js'},origin='https://private-test.s3.eu-west-2.amazonaws.com';assert(renderPagesIndex({...base,mediaLadderOrigin:origin}).includes(origin));assert.throws(()=>renderPagesIndex({...base,mediaLadderOrigin:'https://evil.example'}),/storage origin/);assert(!renderPagesIndex(base).includes('s3.eu-west-2'))});
