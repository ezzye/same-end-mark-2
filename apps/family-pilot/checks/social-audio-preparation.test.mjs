import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const out=await build({entryPoints:['src/social-audio-preparation.ts'],bundle:true,platform:'node',format:'esm',write:false});const {createSocialAudioPreparation}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'));
const tick=()=>new Promise(r=>setTimeout(r,10));
test('live picture defers remote automatic sound preparation until delivery is available',async()=>{
 let hold=true,ready=false;
 const card={clipId:'goal',expiresAtMs:Date.now()+60000,audioDescriptor:{lengthBytes:100}};
 const policy={decide:()=>({allowed:true}),begin:()=>true,cancel(){},settle(){}};
 const prep=createSocialAudioPreparation({cards:()=>[card],current:()=>true,has:()=>ready,available:()=>1,busy:()=>false,
  holdRemoteAutomatic:()=>hold,delivery:()=>policy,download:async()=>{ready=true;return new Uint8Array(100)},changed(){}});
 try{
  prep.observe();await tick();assert.equal(ready,false);
  hold=false;prep.observe();await tick();assert.equal(ready,true);
 }finally{prep.close()}
});
test('a held sound retries without a player callback',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 let hold=true,ready=false;
 const card={clipId:'goal',expiresAtMs:Date.now()+60000,audioDescriptor:{lengthBytes:100}};
 const policy={decide:()=>({allowed:true}),begin:()=>true,cancel(){},settle(){}};
 const prep=createSocialAudioPreparation({cards:()=>[card],current:()=>true,has:()=>ready,available:()=>1,busy:()=>false,
  holdRemoteAutomatic:()=>hold,delivery:()=>policy,download:async()=>{ready=true;return new Uint8Array(100)},changed(){}});
 try{
  prep.observe();t.mock.timers.tick(0);assert.equal(ready,false);
  hold=false;t.mock.timers.tick(1000);await Promise.resolve();assert.equal(ready,true);
 }finally{prep.close()}
});
test('background audio preparation is admitted, bounded and never mounts or plays',async()=>{
 let resolve,active=0,peak=0;const local=new Set(),calls=[],pending=new Promise(r=>resolve=r),cards=['a','b'].map(clipId=>({clipId,expiresAtMs:Date.now()+60000,audioDescriptor:{lengthBytes:100}}));
 const policy={decide:x=>(calls.push(['decide',x.kind,x.bytes]),{allowed:true,reservationId:7}),begin:id=>(calls.push(['begin',id]),true),cancel(){assert.fail('unexpected cancellation')},settle:id=>calls.push(['settle',id])};
 const prep=createSocialAudioPreparation({cards:()=>cards,current:()=>true,has:id=>local.has(id),available:()=>1,busy:()=>false,delivery:()=>policy,download:async id=>{calls.push(['fetch',id]);active++;peak=Math.max(peak,active);if(id==='a')await pending;local.add(id);active--;return new Uint8Array(100)},changed(){}});
 try{prep.observe();prep.observe();await tick();assert.equal(prep.isPreparing('a'),true);assert.equal(peak,1);assert.deepEqual(calls.map(x=>x[0]),['decide','begin','fetch']);resolve();await tick();await tick();assert.equal(peak,1);assert(local.has('a')&&local.has('b'));assert.equal(calls.filter(x=>x[0]==='settle').length,2)}finally{resolve();prep.close()}
});
test('closed preparation cannot schedule more work after a delayed fetch settles',async()=>{
 let resolve,fetches=0;const pending=new Promise(r=>resolve=r),policy={decide:()=>({allowed:true}),begin:()=>true,cancel(){},settle(){}};
 const prep=createSocialAudioPreparation({cards:()=>[{clipId:'a',expiresAtMs:Date.now()+60000,audioDescriptor:{lengthBytes:100}}],current:()=>true,has:()=>false,available:()=>1,busy:()=>false,delivery:()=>policy,download:async()=>{fetches++;await pending;return new Uint8Array(100)},changed(){}});
 prep.observe();await tick();prep.close();resolve();await tick();await tick();assert.equal(fetches,1);
});

test('a denied large recording does not block an admissible smaller recording',async()=>{
 const local=new Set(), fetched=[], cards=[{clipId:'large',expiresAtMs:Date.now()+60000,audioDescriptor:{lengthBytes:400000}},{clipId:'small',expiresAtMs:Date.now()+60000,audioDescriptor:{lengthBytes:20000}}];
 const policy={decide:x=>x.bytes>100000?{allowed:false,retryAtMs:performance.now()+10000}:{allowed:true,reservationId:1},begin:()=>true,cancel(){},settle(){}};
 const prep=createSocialAudioPreparation({cards:()=>cards,current:()=>true,has:id=>local.has(id),available:()=>1,busy:()=>false,delivery:()=>policy,download:async id=>{fetched.push(id);local.add(id);return new Uint8Array(1)},changed(){}});
 try{prep.observe();await tick();await tick();assert.deepEqual(fetched,['small']);assert(local.has('small'));}finally{prep.close()}
});
test('new affordable audio wakes a delayed retry without waiting for the older clip',async()=>{
 const local=new Set(),fetched=[],cards=[{clipId:'large',signature:'l',expiresAtMs:Date.now()+60000,audioDescriptor:{lengthBytes:400000}}];
 const policy={decide:x=>x.bytes>100000?{allowed:false,retryAtMs:performance.now()+30000}:{allowed:true},begin:()=>true,cancel(){},settle(){}};
 const prep=createSocialAudioPreparation({cards:()=>cards,current:()=>true,has:id=>local.has(id),available:()=>1,busy:()=>false,delivery:()=>policy,download:async id=>{fetched.push(id);local.add(id);return new Uint8Array(1)},changed(){}});
 try{prep.observe();await tick();cards.push({clipId:'small',signature:'s',expiresAtMs:Date.now()+60000,audioDescriptor:{lengthBytes:20000}});prep.observe();await tick();assert.deepEqual(fetched,['small'])}finally{prep.close()}
});
