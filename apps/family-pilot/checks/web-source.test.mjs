import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
import Module from 'node:module';
import {bunnyStorage,makeWebSourceHandler,presignPut,publicWebSource,sweepWebSource,webSourceKey,webSourceOrigins,webSourceSettings} from '../infra/web-source.mjs';
const built=await build({stdin:{contents:"export * from './src/web-source'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/web-source-test.cjs');mod._compile(built.outputFiles[0].text,mod.id);
const {createWebSourceFetcher,createWebSourceUploader,validWebSourcePlace,webSourceUrl,WEB_SOURCE_PEER}=mod.exports;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const place={pullBase:'https://cdn.example.net',prefix:'live',lifetimeSeconds:180};
const fragment=(text,sequence=1,kind='media')=>{const bytes=new TextEncoder().encode(text);return {d:{sha256:sha(bytes),lengthBytes:bytes.length,sequence,kind},bytes};};
const answer=(status,bytes)=>new Response(bytes,{status});
const settle=()=>new Promise(resolve=>setTimeout(resolve,5));

test('a refused media connection releases immediately while an init check can survive a transient connection failure',async()=>{
  for(const kind of ['media','init']){
    const {d,bytes}=fragment('stream',kind==='init'?0:1,kind);
    let clock=0,calls=0;
    const web=createWebSourceFetcher({place,now:()=>clock,sleep:async ms=>{clock+=ms;},fetchImpl:async()=>{
      if(++calls===1)throw new TypeError('connection refused');
      return answer(200,bytes);
    }});
    const read=web.get(d,new AbortController().signal);
    if(kind==='media'){
      await assert.rejects(read,/does not have/);
      assert.equal(calls,1);assert.equal(clock,0);
    }else{
      assert.deepEqual(await read,bytes);
      assert.equal(calls,2);assert.ok(clock>0);
    }
  }
});

test('browser and server agree on where a fragment lives',()=>{
  const hash='ab'.repeat(32);
  assert.equal(webSourceUrl(place,hash),`https://cdn.example.net/${webSourceKey('live',hash)}`);
  assert.equal(WEB_SOURCE_PEER.length<40,true,'never mistaken for a peer key');
});
test('a place is accepted only as https with no path, or a bench on this computer',()=>{
  assert.equal(validWebSourcePlace(place),true);
  assert.equal(validWebSourcePlace({...place,pullBase:'http://127.0.0.1:8123'}),true);
  for(const pullBase of ['http://cdn.example.net','https://cdn.example.net/x','https://user@cdn.example.net','javascript:alert(1)',''])assert.equal(validWebSourcePlace({...place,pullBase}),false,pullBase);
  assert.equal(validWebSourcePlace({...place,prefix:'../x'}),false);
  assert.equal(validWebSourcePlace({...place,lifetimeSeconds:5}),false);
  assert.equal(validWebSourcePlace(null),false);
});
test('a viewer waits out "not found" while the upload is on its way, then takes verified bytes',async()=>{
  const {d,bytes}=fragment('picture'),asked=[];let time=0,calls=0;
  const web=createWebSourceFetcher({place,now:()=>time,sleep:async ms=>{time+=ms;},fetchImpl:async url=>{asked.push(url);return ++calls<3?answer(404,new Uint8Array()):answer(200,bytes);}});
  assert.deepEqual([...await web.get(d,new AbortController().signal)],[...bytes]);
  assert.equal(calls,3);assert.equal(asked[0],webSourceUrl(place,d.sha256));
  assert.deepEqual(web.stats(),{asked:1,fetched:1,missing:0,rejected:0,bytes:bytes.length});
});
test('a viewer gives up after the wait and leaves the fragment to the peers',async()=>{
  const {d}=fragment('never uploaded');let time=0,calls=0;
  const web=createWebSourceFetcher({place,settings:{waitMs:1000,retryMs:400},now:()=>time,sleep:async ms=>{time+=ms;},fetchImpl:async()=>{calls++;return answer(404,new Uint8Array());}});
  await assert.rejects(web.get(d,new AbortController().signal),/does not have/);
  assert.equal(calls,3);assert.equal(web.stats().missing,1);
});
test('bytes that are not the signed fragment are refused',async()=>{
  const {d}=fragment('the real thing'),other=new TextEncoder().encode('the wrong thing');
  const web=createWebSourceFetcher({place,fetchImpl:async()=>answer(200,other)});
  await assert.rejects(web.get(d,new AbortController().signal),/other bytes/);
  const short=createWebSourceFetcher({place,fetchImpl:async()=>answer(200,new Uint8Array(3))});
  await assert.rejects(short.get(d,new AbortController().signal),/other bytes/);
  assert.equal(web.stats().rejected,1);
});
test('a withdrawn request stops asking',async()=>{
  const {d}=fragment('x'),stop=new AbortController();let calls=0;
  const web=createWebSourceFetcher({place,settings:{retryMs:5,waitMs:10_000},fetchImpl:async()=>{if(++calls===2)stop.abort();return answer(404,new Uint8Array());}});
  await assert.rejects(web.get(d,stop.signal));assert.equal(calls<=3,true);
});
test('the host uploads one at a time, in order, to the address it was given',async()=>{
  const puts=[];let running=0,most=0;
  const up=createWebSourceUploader({sign:async sha256=>({url:'https://store.example.net/z/live/'+sha256+'.m4s?sig=1',contentType:'application/octet-stream',checksumSha256:Buffer.from(sha256,'hex').toString('base64')}),
    fetchImpl:async(url,init)=>{running++;most=Math.max(most,running);await settle();running--;puts.push({url,type:init.headers['Content-Type'],method:init.method,bytes:init.body.length});return answer(201,new Uint8Array());}});
  const a=fragment('init',0,'init'),b=fragment('one',1),c=fragment('two',2);
  up.offer(a.d,a.bytes);up.offer(b.d,b.bytes);up.offer(c.d,c.bytes);up.offer(c.d,c.bytes);
  await new Promise(resolve=>setTimeout(resolve,60));
  assert.equal(most,1);assert.deepEqual(puts.map(p=>p.url.includes(a.d.sha256)?'a':p.url.includes(b.d.sha256)?'b':'c'),['a','b','c']);
  assert.equal(puts.every(p=>p.method==='PUT'&&p.type==='application/octet-stream'),true);
  assert.deepEqual({...up.stats(),lastMs:null},{offered:3,uploaded:3,skipped:0,failed:0,bytes:a.bytes.length+b.bytes.length+c.bytes.length,waiting:0,lastMs:null});
});
test('a fragment already sent goes again only when asked to, as for the init fragment',async()=>{
  let puts=0;
  const up=createWebSourceUploader({sign:async sha256=>({url:'https://store.example.net/'+sha256,contentType:'application/octet-stream',checksumSha256:Buffer.from(sha256,'hex').toString('base64')}),fetchImpl:async()=>{puts++;return answer(201,new Uint8Array());}});
  const init=fragment('init',0,'init');
  up.offer(init.d,init.bytes);await settle();up.offer(init.d,init.bytes);await settle();assert.equal(puts,1);
  up.offer(init.d,init.bytes,true);await settle();assert.equal(puts,2);
});
test('a slow store costs the oldest waiting picture, never the init fragment',async()=>{
  let release;const gate=new Promise(resolve=>{release=resolve;}),sent=[];
  const up=createWebSourceUploader({settings:{uploadQueue:2},sign:async sha256=>({url:'https://store.example.net/'+sha256,contentType:'application/octet-stream',checksumSha256:Buffer.from(sha256,'hex').toString('base64')}),
    fetchImpl:async url=>{await gate;sent.push(url.split('/').pop());return answer(201,new Uint8Array());}});
  const first=fragment('f1',1),init=fragment('init',0,'init'),parts=[2,3,4,5].map(n=>fragment('f'+n,n));
  up.offer(first.d,first.bytes);await settle();
  up.offer(init.d,init.bytes);for(const part of parts)up.offer(part.d,part.bytes);
  assert.equal(up.stats().waiting,2);assert.equal(up.stats().skipped,3);
  release();await new Promise(resolve=>setTimeout(resolve,30));
  assert.deepEqual(sent,[first.d.sha256,init.d.sha256,parts[3].d.sha256]);
});
test('uploads held back while the host is short of upload, and an unsafe address is never used',async()=>{
  let allowed=false,puts=0;
  const held=createWebSourceUploader({mayUpload:()=>allowed,sign:async sha256=>({url:'https://store.example.net/x',contentType:'application/octet-stream',checksumSha256:Buffer.from(sha256,'hex').toString('base64')}),fetchImpl:async()=>{puts++;return answer(201,new Uint8Array());}});
  const a=fragment('a',1),b=fragment('b',2);
  held.offer(a.d,a.bytes);await settle();assert.equal(puts,0);assert.equal(held.stats().skipped,1);
  allowed=true;held.offer(b.d,b.bytes);await settle();assert.equal(puts,1);
  const plain=createWebSourceUploader({sign:async sha256=>({url:'http://store.example.net/x',contentType:'application/octet-stream',checksumSha256:Buffer.from(sha256,'hex').toString('base64')}),fetchImpl:async()=>{puts++;return answer(201,new Uint8Array());}});
  plain.offer(a.d,a.bytes);await settle();assert.equal(puts,1);assert.equal(plain.stats().failed,1);
});

const env={WEB_SOURCE_PULL_BASE:'https://cdn.example.net',WEB_SOURCE_S3_ENDPOINT:'https://uk.storage.example.net',WEB_SOURCE_BUCKET:'zone',WEB_SOURCE_ACCESS_KEY_ID:'zone',WEB_SOURCE_SECRET:'secret',WEB_SOURCE_REGION:'uk'};
test('the web source is off unless every setting is present, and a browser is told only where to read',()=>{
  assert.equal(webSourceSettings({}),null);
  assert.equal(webSourceSettings({...env,WEB_SOURCE_SECRET:''}),null);
  assert.throws(()=>webSourceSettings({...env,WEB_SOURCE_PULL_BASE:'http://cdn.example.net'}));
  assert.throws(()=>webSourceSettings({...env,WEB_SOURCE_LIFETIME_SECONDS:'5'}));
  const settings=webSourceSettings(env);
  assert.deepEqual(publicWebSource(settings),{webSource:{pullBase:'https://cdn.example.net',prefix:'live',lifetimeSeconds:180}});
  assert.equal(JSON.stringify(publicWebSource(settings)).includes('secret'),false);
  assert.deepEqual(publicWebSource(null),{});
  assert.equal(webSourceOrigins(settings),'https://cdn.example.net https://uk.storage.example.net');
});
test('SigV4 signs the byte count, fragment checksum and MIME type exactly as the independent SDK signer does', async () => {
  const { SignatureV4 } = await import('@smithy/signature-v4');
  const { createHmac } = await import('node:crypto');
  class Sha {
    constructor(secret) { this.h = secret ? createHmac('sha256', Buffer.from(secret)) : createHash('sha256'); }
    update(data) { this.h.update(data); }
    async digest() { return this.h.digest(); }
  }
  const hash = 'ab'.repeat(32), key = webSourceKey('live', hash);
  const now = Date.UTC(2026, 11, 9, 17, 30), secretAccessKey = 'secret/with+odd=chars';
  const host = 'uk-s3.storage.bunnycdn.com';
  const signer = new SignatureV4({ service: 's3', region: 'uk', credentials: { accessKeyId: 'zone', secretAccessKey },
    sha256: Sha, uriEscapePath: false, applyChecksum: false });
  const expected = await signer.presign({
    method: 'PUT', protocol: 'https:', hostname: host, path: '/zone/' + key, query: {}, body: {},
    headers: { host, 'content-length': '120000', 'content-type': 'application/octet-stream',
      'x-amz-checksum-sha256': Buffer.from(hash, 'hex').toString('base64') },
  }, { expiresIn: 60, signingDate: new Date(now), unhoistableHeaders: new Set(['x-amz-checksum-sha256']) });
  const grant = { endpoint: 'https://' + host, bucket: 'zone', region: 'uk', accessKeyId: 'zone', secretAccessKey,
    prefix: 'live', sha256: hash, bytes: 120000, now };
  const url = new URL(presignPut(grant));
  assert.equal(url.searchParams.get('X-Amz-Signature'), expected.query['X-Amz-Signature']);
  assert.equal(url.searchParams.get('X-Amz-Expires'), '60');
  assert.equal(url.pathname, '/zone/' + key);
  assert.equal(url.searchParams.get('X-Amz-SignedHeaders'), 'content-length;content-type;host;x-amz-checksum-sha256');
  assert.equal(url.searchParams.has('x-amz-content-sha256'), false);
  assert.equal(url.href.includes(secretAccessKey), false);
  assert.notEqual(url.searchParams.get('X-Amz-Signature'), new URL(presignPut({ ...grant, bytes: 120001 })).searchParams.get('X-Amz-Signature'));
  assert.throws(() => presignPut({ ...grant, endpoint: 'http://' + host }));
  assert.throws(() => presignPut({ ...grant, bytes: 2097153 }));
});
test('only the host of an open room is given an upload address, for one fragment of a sensible size',async()=>{
  const settings=webSourceSettings(env),asked=[];
  const sign=makeWebSourceHandler(async(id,token)=>{asked.push(id);return id==='room-0123456789abcdef'&&token==='host-token-0123456789abcdef';},settings);
  const good={roomId:'room-0123456789abcdef',hostToken:'host-token-0123456789abcdef',sha256:'cd'.repeat(32),bytes:120000};
  const ok=await sign(good);assert.equal(ok.status,200);assert.match(ok.data.url,/^https:\/\/uk\.storage\.example\.net\/zone\/live\/(cd){32}\.m4s\?/);assert.equal(ok.data.contentType,'application/octet-stream');
  assert.equal((await sign({...good,hostToken:'viewer-token-0123456789abcdef'})).status,403);
  assert.equal((await sign({...good,bytes:settings.maxBytes+1})).status,413);
  for(const bad of [{...good,sha256:'../../etc/passwd'},{...good,sha256:'CD'.repeat(32)},{...good,bytes:0},{...good,bytes:1.5},{...good,roomId:'x'},null,'text'])assert.equal((await sign(bad)).status,400);
  assert.equal(asked.length,2,'the room is looked up only for a well-formed request');
  assert.equal((await makeWebSourceHandler(async()=>true,null)(good)).status,404);
});
test('signing requires a fresh cleanup lease, authorised host and working secret store', async () => {
  const good = { roomId: 'room-0123456789abcdef', hostToken: 'host-token-0123456789abcdef', sha256: 'cd'.repeat(32), bytes: 120000 };
  const fail = async () => { throw Error('concealed secret detail'); };
  const unavailable = { status: 503, data: { error: 'Web source unavailable' } };
  for (const settings of [{ ready: async () => false, sign: fail }, { ready: fail, sign: fail }, { ready: async () => true, sign: fail }]) {
    assert.deepEqual(await makeWebSourceHandler(async () => true, { ...settings, maxBytes: 200000 })(good), unavailable);
  }
  let checks = 0;
  const handler = makeWebSourceHandler(async () => false, { maxBytes: 200000, ready: () => { checks++; return true; }, sign: fail });
  assert.equal((await handler(good)).status, 403);
  assert.equal(checks, 0);
  const accepted = await makeWebSourceHandler(async () => true, webSourceSettings(env))(good);
  assert.equal(accepted.data.checksumSha256, Buffer.from(good.sha256, 'hex').toString('base64'));
});

test('the sweep reports only successful conditional deletes, and fails closed on unknown ages', async () => {
  const now = 1_000_000_000;
  const items = [{key:'a',changedAtMs:now-181_000},{key:'b',changedAtMs:now-180_000},
    {key:'c',changedAtMs:now-600_000},{key:'d',changedAtMs:NaN},{key:'e',changedAtMs:now+120_000}];
  const removeExpired = async batch => { assert.deepEqual(batch, [items[0], items[2]]); return ['c']; };
  assert.deepEqual(await sweepWebSource({list:async()=>items,removeExpired,lifetimeSeconds:180,now}), {
    seen: 5, old: 2, removed: 1, failed: ['d','e','c'], oldestAgeSeconds: 600,
  });
  await assert.rejects(sweepWebSource({list:async()=>[],removeExpired,lifetimeSeconds:5,now}));
  await assert.rejects(sweepWebSource({list:async()=>[],removeExpired,lifetimeSeconds:181,now}));
  const many = Array.from({length:1002}, (_,i) => ({key:String(i),changedAtMs:now-181_000})), sizes=[];
  const result = await sweepWebSource({list:async()=>many,removeExpired:async batch=>{
    sizes.push(batch.length);
    if (batch.length === 2) throw Error();
    return [];
  },lifetimeSeconds:180,now});
  assert.deepEqual(sizes,[1000,2]);
  assert.deepEqual(result,{seen:1002,old:1002,removed:1000,failed:['1000','1001'],oldestAgeSeconds:181});
});

test('Bunny listing follows continuation tokens, accepts only direct helper hashes, and interprets UTC', async () => {
  const name = 'ef'.repeat(32) + '.m4s', nextName = '01'.repeat(32) + '.m4s', requests=[];
  const pages = [
    { IsTruncated:true, NextContinuationToken:'page-two', Contents:[
      {Key:'live/'+name,LastModified:'2026-12-09T17:00:00.000'}, {Key:'live/other.txt'}, {Key:'other/'+name},
      {Key:'live/sub/'+name},{Key:'live/'}] },
    { IsTruncated:false, Contents:[{Key:'live/'+nextName,LastModified:'2026-12-09T18:00:00+01:00'}] },
  ];
  const opts={host:'uk.storage.bunnycdn.com',zone:'zone',password:'pw',prefix:'live'};
  const store=bunnyStorage({...opts,client:{send:async cmd=>{requests.push(cmd);return pages.shift();}}});
  assert.deepEqual(await store.list(),[name,nextName].map(key=>({key,changedAtMs:Date.UTC(2026,11,9,17)})));
  assert.deepEqual(requests.map(cmd=>cmd.input.ContinuationToken),[undefined,'page-two']);
  assert.ok(requests.every(cmd=>cmd.input.Prefix==='live/' && cmd.input.Bucket==='zone' && cmd.input.Delimiter==='/'));
  assert.throws(()=>bunnyStorage({...opts,host:'uk.storage.bunnycdn.com/other'}));
  assert.throws(()=>bunnyStorage({...opts,prefix:'../other'}));
  await assert.rejects(store.remove('../other-zone/file'));
  for (const page of [{IsTruncated:true}, {IsTruncated:true,NextContinuationToken:'repeated'}, {}]) {
    const broken=bunnyStorage({...opts,client:{send:async()=>page}});
    await assert.rejects(broken.list(),/listing/);
  }
});

test('missing or failed delete acknowledgements exclude the object from successful cleanup', async () => {
  const keys = ['01','02','03'].map(pair => pair.repeat(32)+'.m4s');
  const changedAtMs=Date.UTC(2026,11,9,17), expired=keys.map(key=>({key,changedAtMs}));
  let sent;
  const store=bunnyStorage({host:'uk.storage.bunnycdn.com',zone:'zone',password:'pw',prefix:'live',client:{
    send:async command=>{sent=command;return {Deleted:[{Key:'live/'+keys[0]}],Errors:[{Key:'live/'+keys[1],Code:'PreconditionFailed'}]};},
  }});
  assert.deepEqual(await store.removeExpired(expired),keys.slice(1));
  assert.equal(sent.constructor.name,'DeleteObjectsCommand');
  assert.deepEqual(sent.input.Delete,{Quiet:false,Objects:keys.map(key=>({Key:'live/'+key,LastModifiedTime:new Date(changedAtMs)}))});
  await assert.rejects(store.removeExpired([{key:'../x',changedAtMs}]));
});

test('the packaged S3 SDK parses the listing XML and emits a checksummed, timestamp-conditional delete', async () => {
  const { S3Client } = await import('@aws-sdk/client-s3');
  const { Readable } = await import('node:stream');
  const zone = 'test-zone', name = 'cd'.repeat(32) + '.m4s', key = 'live/' + name;
  const xmlTime = '2026-12-09T16:00:00.000Z';
  const requests = [];
  const client = new S3Client({
    region: 'uk', endpoint: 'https://uk-s3.storage.bunnycdn.com', forcePathStyle: true,
    credentials: {accessKeyId:zone,secretAccessKey:'fixture-password'}, maxAttempts: 1,
    requestHandler: {handle: async request => {
      requests.push(request);
      const ns = 'xmlns="http://s3.amazonaws.com/doc/2006-03-01/"';
      const xml = request.method === 'GET'
        ? `<ListBucketResult ${ns}><IsTruncated>false</IsTruncated><Contents><Key>${key}</Key><LastModified>${xmlTime}</LastModified><Size>17</Size></Contents></ListBucketResult>`
        : `<DeleteResult ${ns}><Deleted><Key>${key}</Key></Deleted></DeleteResult>`;
      return { response: {statusCode:200,headers:{'content-type':'application/xml'},body:Readable.from([Buffer.from(xml)])} };
    }},
  });
  const store = bunnyStorage({host:'uk.storage.bunnycdn.com',zone,password:'fixture-password',prefix:'live',client});
  const result = await sweepWebSource({...store,lifetimeSeconds:180,now:Date.parse(xmlTime)+190_000});
  assert.deepEqual(result,{seen:1,old:1,removed:1,failed:[],oldestAgeSeconds:190});
  const [list, remove] = requests;
  assert.deepEqual([list.method, list.hostname, list.path, list.query.prefix, list.query['list-type']],
    ['GET', 'uk-s3.storage.bunnycdn.com', '/test-zone/', 'live/', '2']);
  assert.equal(remove.method, 'POST');
  assert.equal(remove.headers['x-amz-checksum-sha256'], createHash('sha256').update(remove.body).digest('base64'));
  assert.ok(remove.body.includes('<Key>'+key+'</Key>'));
  assert.ok(remove.body.includes('<LastModifiedTime>'+new Date(xmlTime).toUTCString()+'</LastModifiedTime>'));
});
