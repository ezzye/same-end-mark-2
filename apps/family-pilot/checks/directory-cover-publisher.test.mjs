import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';

const module = await build({entryPoints:[fileURLToPath(new URL('../src/directory-cover-publisher.ts',import.meta.url))],bundle:true,write:false,format:'esm'});
const {createDirectoryCoverPublisher} = await import('data:text/javascript;base64,'+Buffer.from(module.outputFiles[0].text).toString('base64'));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const host={roomId:'match',hostToken:'credential'};
const photo=n=>({roomId:'match',capturedAtMs:n,bytes:Uint8Array.of(n)});
const revision='A'.repeat(22);
test('a private photo is never encoded; withdrawing consent during encoding prevents upload',async()=>{
  let resolve,encodes=0;
  const requests=[];
  const covers=createDirectoryCoverPublisher(async body=>requests.push(body),async()=>{
    encodes++;
    return await new Promise(r=>resolve=r);
  });
  covers.offer(photo(1));
  assert.equal(encodes,0);
  covers.configure(host,{enabled:true,generation:1});
  covers.offer(photo(2));
  assert.equal(encodes,1);
  covers.configure();
  resolve('encoded');
  await tick();
  assert.deepEqual(requests,[]);
});
test('a slower encode cannot overwrite the more recent feed photo; the host token never appears in a GET',async()=>{
  let finish;
  const requests=[];
  const covers=createDirectoryCoverPublisher(async body=>{
    requests.push(body);
    return {enabled:true,generation:2,coverRevision:revision};
  },async bytes=>bytes[0]===1 ? await new Promise(r=>finish=r) : 'latest');
  covers.configure(host,{enabled:true,generation:2});
  covers.offer(photo(1));covers.offer(photo(3));covers.offer(photo(2));
  finish('stale');await tick();
  assert.deepEqual(requests,[{...host,action:'cover-publish',generation:2,previousRevision:null,jpegBase64:'latest'}]);
});
test('a lost publish response reconciles with the server before the next photo',async()=>{
  const sends=[];
  const covers=createDirectoryCoverPublisher(async body=>{
    if(body.action==='cover-status') return {enabled:true,generation:2,coverRevision:revision};
    sends.push(body.previousRevision);
    if(sends.length===1) throw Error('timeout');
    return {enabled:true,generation:2,coverRevision:'B'.repeat(22)};
  },async()=>'jpeg');
  covers.configure(host,{enabled:true,generation:2});
  covers.offer(photo(1));await tick();covers.offer(photo(2));await tick();
  assert.deepEqual(sends,[null,revision]);
});
test('only an opted-in room without a cover can seed it from an already-published host photo',async()=>{
  const sends=[];
  const covers=createDirectoryCoverPublisher(async body=>{sends.push(body);return {enabled:true,generation:1,coverRevision:revision}},async()=>'seed');
  assert.equal(covers.needsFirstPhoto(host.roomId),false);
  covers.configure(host,{enabled:true,generation:1});
  assert.equal(covers.needsFirstPhoto('other'),false);
  assert.equal(covers.needsFirstPhoto(host.roomId),true);
  covers.offer(photo(4));
  assert.equal(covers.needsFirstPhoto(host.roomId),false);
  await tick();assert.equal(sends.length,1);
  covers.configure();covers.configure(host,{enabled:true,generation:1,coverRevision:revision});
  assert.equal(covers.needsFirstPhoto(host.roomId),false);
});

test('the same saved photo can seed an empty listing after a failed first encode',async()=>{
  let online=false;
  const covers=createDirectoryCoverPublisher(async()=>({enabled:true,generation:1,coverRevision:revision}),async()=>online?'jpeg':undefined);
  covers.configure(host,{enabled:true,generation:1});
  covers.offer(photo(1));await tick();
  assert.equal(covers.needsFirstPhoto(host.roomId),true);
  online=true;covers.offer(photo(1));await tick();
  assert.equal(covers.needsFirstPhoto(host.roomId),false);
});
