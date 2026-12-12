import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import Module from 'node:module';
import {build} from 'esbuild';

const bundle=await build({stdin:{contents:"export * from './src/web-source'; export * from './src/web-source-demand'; export {createPeerEngine} from './src/peer-engine';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/web-source-client-test.cjs');
mod.filename=mod.id;mod.paths=Module._nodeModulePaths(process.cwd());mod._compile(bundle.outputFiles[0].text,mod.id);
const {createWebSourceFetcher,createWebSourceUploader}=mod.exports;
const place={pullBase:'https://cdn.example.net',prefix:'live',lifetimeSeconds:180};
const fragment=(text,sequence=1)=>{
  const bytes=new TextEncoder().encode(text);
  return {d:{sha256:createHash('sha256').update(bytes).digest('hex'),lengthBytes:bytes.length,kind:sequence?'media':'init',sequence},bytes};
};
const grant=hash=>({url:'https://store.example.net/live/'+hash,contentType:'application/octet-stream',checksumSha256:Buffer.from(hash,'hex').toString('base64')});
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));

test('the optional lab observer sees only accepted bytes after digest verification and cancellation checks',async()=>{
  const {d,bytes}=fragment('live fixture'), verified=[];
  const onVerified=hash=>{verified.push(hash);throw Error('test recorder unavailable');};
  const fetcher=(body, digest)=>createWebSourceFetcher({place,fetchImpl:async()=>new Response(body),digest,onVerified});
  const live=new AbortController();
  const accepted=fetcher(bytes);
  assert.deepEqual(await accepted.get(d,live.signal),bytes);
  assert.equal(accepted.stats().fetched,1);
  await assert.rejects(fetcher(bytes.slice(1)).get(d,live.signal),/other bytes/);
  await assert.rejects(fetcher(new Uint8Array(bytes.length)).get(d,live.signal),/other bytes/);
  const aborting=fetcher(bytes,async()=>{live.abort();return d.sha256;});
  await assert.rejects(aborting.get(d,live.signal),/withdrawn/);
  assert.equal(aborting.stats().fetched,0);
  assert.deepEqual(verified,[d.sha256]);
});

test('one corroborated PUT tells enrolled and late receive-only leaves once and withdraws on failure',async()=>{
  const {createWebDemandSource,WEB_SENDING,WEB_CANCEL,WEB_READY}=mod.exports;
  const init=fragment('init',0).d,{d:part,bytes}=fragment('live');part.infoHash=part.sha256;
  const signed=Promise.withResolvers(),put=Promise.withResolvers(),started=Promise.withResolvers();
  let now=0,putCount=0;
  const upload=createWebSourceUploader({
    sign:()=>signed.promise,
    fetchImpl:()=>{putCount++;started.resolve();return put.promise;},
  });
  const sent=[];
  const source=createWebDemandSource({upload,lifetimeSeconds:180,fragmentMs:2000,now:()=>now,
    epoch:()=>'epoch',current:()=>true,member:()=>true,init:()=>init,receiveOnly:()=>true,
    worthwhile:()=>true,short:()=>true,opening:()=>true,read:()=>bytes,
    send:(id,h)=>{sent.push({id,h});return true;},
  });
  const events=cap=>sent.filter(x=>x.h.capability===cap);
  try{
    for(const id of ['one','two','healthy'])source.join(id,true);
    source.want('one',part,true);source.want('two',part,true);
    assert.equal(upload.stats().offered,1);assert.equal(events(WEB_SENDING).length,0);
    signed.resolve(grant(part.sha256));await started.promise;
    assert.deepEqual(events(WEB_SENDING).map(x=>x.id),['one','two','healthy']);
    now=3300;source.join('late',true);source.want('late',part,true);
    source.join('healthy',true);source.pump();
    assert.deepEqual(events(WEB_SENDING).map(x=>[x.id,x.h.shared,x.h.remainingMs]),[
      ['one',true,4000],['two',true,4000],['healthy',true,4000],['late',true,700],
    ]);
    assert.equal(putCount,1);assert.equal(events(WEB_READY).length,0);
    source.forget('two');put.resolve(new Response(null,{status:503}));await tick();
    assert.deepEqual(events(WEB_CANCEL).map(x=>x.id),['one','healthy','late']);
    assert.ok(events(WEB_CANCEL).every(x=>x.h.shared&&x.h.infoHash===part.infoHash));
    source.join('after-failure',true);source.pump();
    assert.equal(events(WEB_SENDING).length,4);assert.equal(events(WEB_READY).length,0);
    assert.equal(upload.stats().failed,1);
  }finally{upload.close();}
});

test('a helper body cannot exceed the signed size, with or without a useful header',async()=>{
  const {d}=fragment('x');
  for(const headers of [{},{'Content-Length':'2'}]){
    let cancelled=false;
    const web=createWebSourceFetcher({place,fetchImpl:async()=>new Response(new ReadableStream({
      pull(controller){controller.enqueue(new Uint8Array(2));},
      cancel(){cancelled=true;},
    }),{headers})});
    await assert.rejects(web.get(d,new AbortController().signal),/other bytes/);
    assert.equal(cancelled,true);assert.equal(web.stats().rejected,1);
  }
  let called=false;
  const web=createWebSourceFetcher({place,fetchImpl:async()=>{called=true;}});
  await assert.rejects(web.get({...d,lengthBytes:2*1024*1024+1},new AbortController().signal),/Invalid/);
  assert.equal(called,false);
});

test('a provider that never finishes a response cannot occupy a helper request indefinitely',async()=>{
  const {d}=fragment('x');
  let cancelled=false;
  const web=createWebSourceFetcher({place,settings:{waitMs:30},fetchImpl:async(url,options)=>{
    assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');assert.equal(options.referrerPolicy,'no-referrer');
    return new Response(new ReadableStream({cancel(){cancelled=true;}}));
  }});
  await assert.rejects(web.get(d,new AbortController().signal),/does not have/);
  assert.equal(cancelled,true);assert.equal(web.stats().missing,1);
});

test('the browser sends the signed checksum and refuses a mismatched grant before transmitting',async()=>{
  const {d,bytes}=fragment('one'),sent=[];
  for(const valid of [false,true]){
    const up=createWebSourceUploader({sign:async hash=>({...grant(hash),...!valid&&{checksumSha256:'bad'}}),fetchImpl:async(url,init)=>{
      sent.push(init);return new Response(null,{status:201});
    }});
    up.offer(d,bytes);await tick();
    assert.equal(up.stats().uploaded,Number(valid));
    assert.equal(up.stats().failed,Number(!valid));
    up.close();
  }
  assert.equal(sent.length,1);
  assert.equal(sent[0].headers['x-amz-checksum-sha256'],grant(d.sha256).checksumSha256);
  assert.equal(sent[0].redirect,'error');assert.equal(sent[0].credentials,'omit');assert.equal(sent[0].referrerPolicy,'no-referrer');
});

test('a source switch cancels a pending signer and discards earlier media before a new init goes up',async()=>{
  let release,firstSignal;
  const gate=new Promise(resolve=>{release=resolve;});
  const first=fragment('first',0),stale=fragment('stale'),next=fragment('next',0),sent=[];
  const up=createWebSourceUploader({sign:async(hash,bytes,signal)=>{
    if(hash===first.d.sha256){firstSignal=signal;await gate;}
    return grant(hash);
  },fetchImpl:async url=>{sent.push(url);return new Response(null,{status:201});}});
  up.offer(first.d,first.bytes);up.offer(stale.d,stale.bytes);up.reset();
  assert.equal(firstSignal.aborted,true);
  up.offer(next.d,next.bytes);release();await tick();
  assert.deepEqual(sent,[grant(next.d.sha256).url]);
  assert.equal(up.lastUpload(first.d.sha256),undefined);
  assert.equal(up.lastUpload(stale.d.sha256),undefined);
  assert.equal(typeof up.lastUpload(next.d.sha256),'number');
  up.close();
});

test('a stale waiting fragment or newly short uplink cannot start an upload',async()=>{
  let now=0,release;
  const gate=new Promise(resolve=>{release=resolve;});
  const first=fragment('init',0),stale=fragment('stale'),fresh=fragment('fresh'),sent=[];
  const up=createWebSourceUploader({now:()=>now,sign:async hash=>{
    if(hash===first.d.sha256)await gate;
    return grant(hash);
  },fetchImpl:async url=>{sent.push(url);return new Response(null,{status:201});}});
  up.offer(first.d,first.bytes);up.offer(stale.d,stale.bytes);now=10_000;
  up.offer(fresh.d,fresh.bytes,false,()=>false);release();await tick();
  assert.deepEqual(sent,[grant(first.d.sha256).url]);
  assert.equal(up.stats().skipped,2);up.close();
});

test('helper insertion verifies the BitTorrent name and the current room before changing the peer cache',async()=>{
  const engine=mod.exports.createPeerEngine({selfId:'viewer',roomId:'test',iceServers:[],sendSignal(){},onState(){}});
  const input={kind:'media',track:'muxed',sequence:1,mediaStartMs:0,durationMs:2000,mime:'video/mp4',codecConfigId:'v',bytes:new Uint8Array([1,2,3])};
  try{
    const d=await engine.put(input);
    await assert.rejects(engine.put(input,{...d,infoHash:'a'.repeat(40),current:()=>true}),/signed descriptor/);
    assert.equal(engine.has(d.infoHash),true,'an incorrect descriptor cannot evict an earlier verified copy');
    engine.drop(d.infoHash);
    await assert.rejects(engine.put(input,{...d,current:()=>false}));
    assert.equal(engine.has(d.infoHash),false,'a completed digest cannot restore media from a departed room');
    await engine.put(input,{...d,current:()=>true});assert.equal(engine.has(d.infoHash),true);
  }finally{engine.close();}
});
