import assert from 'node:assert/strict';
import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {build} from 'esbuild';

const bundle=await build({entryPoints:['src/programme-still-viewer.ts'],bundle:true,format:'esm',platform:'node',write:false});
const {createProgrammeStillViewer}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

// A bounded JPEG envelope. The fixture decoder isolates readiness/cancellation
// from the real browser's image decoder, covered by the native journey.
const segment=(marker,data)=>[255,marker,0,data.length+2,...data];
const table=[0,1,...Array(15).fill(0),0];
const jpeg=Uint8Array.from([255,216,...segment(0xdb,[0,...Array(64).fill(1)]),...segment(0xc4,[...table,16,...table.slice(1)]),
  ...segment(0xc0,[8,0,18,0,32,1,1,17,0]),...segment(0xda,[1,1,0,0,63,0]),1,255,217]);
const photo=(name,time)=>({stillId:name.repeat(43),sourceKey:'S'.repeat(43),capturedAtMs:time,issuedAtMs:time,
  expiresAtMs:Date.now()+60_000,width:32,height:18,imageDescriptor:{lengthBytes:jpeg.length}});

function fixture(t,{bulkClock,read,holdRemoteAutomatic}={}) {
  let list=[], current=true, decoder=async()=>({width:32,height:18,close(){}});
  const downloads=[], offers=new Map();
  const previous=Object.getOwnPropertyDescriptor(globalThis,'createImageBitmap');
  Object.defineProperty(globalThis,'createImageBitmap',{configurable:true,value:blob=>decoder(blob)});
  t.after(()=>{if(previous)Object.defineProperty(globalThis,'createImageBitmap',previous);else delete globalThis.createImageBitmap});
  const viewer=createProgrammeStillViewer({list:()=>list,has:()=>false,available:id=>offers.get(id)??0,current:()=>current,bulkClock,holdRemoteAutomatic,
    async download(id,signal,localOnly){downloads.push({id,signal,localOnly});return read?read(signal):jpeg.slice()},changed(){}});
  t.after(()=>viewer.clear());
  return {viewer,downloads,offer(...photos){for(const card of photos)offers.set(card.stillId,1);list=photos;viewer.refresh()},decoder:fn=>{decoder=fn},leave(){current=false;viewer.suspend()}};
}

test('live picture delays automatic photo downloads and permits a deliberate request',async t=>{
  let hold=true;
  const f=fixture(t,{holdRemoteAutomatic:()=>hold}),now=Date.now();
  const older=photo('A',now-1000),latest=photo('B',now);
  f.offer(latest,older);
  f.viewer.enableAuto(true);
  await delay(250);
  assert.equal(f.downloads.length,0);
  f.viewer.request(older.stillId);
  await waitFor(()=>f.viewer.get(older.stillId));
  assert.deepEqual(f.downloads.map(job=>job.id),[older.stillId]);
  hold=false;
  f.viewer.refresh();
  await waitFor(()=>f.viewer.get(latest.stillId));
});

async function waitFor(check, timeout=1500){
  const until=Date.now()+timeout;
  while(!check()&&Date.now()<until)await delay(15);
  assert(check(),'Timed out waiting for programme picture state');
}

test('auto pictures off issues no work; enabling catches up one photo and leaves history for a deliberate request',async t=>{
  const f=fixture(t),now=Date.now();
  const older=photo('A',now-2000),latest=photo('B',now-1000),future=photo('C',now);
  f.offer(latest);
  await delay(200);
  assert.equal(f.viewer.state(latest.stillId),'offered');
  assert.equal(f.downloads.length,0);
  f.viewer.enableAuto(true);
  await waitFor(()=>f.viewer.state(latest.stillId)==='ready');
  assert.deepEqual(f.downloads.map(job=>job.id),[latest.stillId]);
  const loaded=f.viewer.get(latest.stillId);
  assert.deepEqual(new Uint8Array(await loaded.blob.arrayBuffer()),jpeg);
  f.offer(latest,older);
  await delay(200);
  assert.deepEqual(f.downloads.map(job=>job.id),[latest.stillId]);
  f.offer(future,latest,older);
  await waitFor(()=>f.viewer.state(future.stillId)==='ready');
  assert.deepEqual(f.downloads.map(job=>job.id),[latest.stillId,future.stillId]);
  f.viewer.request(older.stillId);
  await waitFor(()=>f.viewer.state(older.stillId)==='ready');
  assert.deepEqual(f.downloads.map(job=>job.id),[latest.stillId,future.stillId,older.stillId]);
  f.offer(future,older);
  assert.equal(f.viewer.get(latest.stillId),undefined);
});

test('an exact signed link prioritizes its older photo and subsequently accepts new captures',async t=>{
  const f=fixture(t),now=Date.now();
  const target=photo('T',now-2000),latest=photo('L',now-1000),future=photo('F',now);
  f.viewer.setTarget(`still:${target.stillId}:${target.sourceKey}`);
  f.offer(latest,target);
  f.viewer.enableAuto(true);
  await waitFor(()=>f.viewer.state(target.stillId)==='ready');
  assert.equal(f.downloads[0].id,target.stillId);
  f.offer(future,latest,target);
  await waitFor(()=>f.viewer.state(future.stillId)==='ready');
});

test('an absent or wrong-source link does not starve the live edge',async t=>{
  const f=fixture(t),now=Date.now();
  const older=photo('A',now-2000),latest=photo('B',now-1000);
  f.viewer.setTarget(`still:${older.stillId}:${'W'.repeat(43)}`);
  f.offer(latest,older);
  f.viewer.enableAuto(true);
  assert.equal(f.viewer.get(older.stillId),undefined);
  await waitFor(()=>f.viewer.get(latest.stillId),4500);
  assert.deepEqual(f.downloads.map(job=>job.id),[latest.stillId]);
});

test('decode mismatch is actionable; late decoder results after a disconnect never become visible',async t=>{
  const f=fixture(t),card=photo('M',Date.now());
  let closed=0, finish;
  f.decoder(async()=>({width:31,height:18,close(){closed++}}));
  f.offer(card);
  f.viewer.request(card.stillId);
  await waitFor(()=>f.viewer.state(card.stillId)==='failed');
  assert.equal(f.viewer.get(card.stillId),undefined);
  assert.equal(closed,1);
  const decoding=new Promise(resolve=>{finish=resolve});
  f.decoder(()=>decoding);
  f.viewer.request(card.stillId);
  await waitFor(()=>f.downloads.length===2);
  f.leave();
  assert(f.downloads[1].signal.aborted);
  finish({width:32,height:18,close(){closed++}});
  await waitFor(()=>closed===2);
  assert.equal(f.viewer.get(card.stillId),undefined);
});


test('a signed-live priority wait does not spend a selected photo deadline, but idle capacity does',async t=>{
 const realSet=globalThis.setTimeout,realClear=globalThis.clearTimeout;
 const deadlines=[];
 let now=1000,finish;
 globalThis.setTimeout=(callback,ms,...args)=>{
  if(ms===10000){const timer=realSet(()=>{},ms);deadlines.push(()=>{realClear(timer);callback();});return timer;}
  return realSet(callback,ms,...args);
 };
 t.after(()=>{globalThis.setTimeout=realSet;});
 const f=fixture(t,{bulkClock:()=>()=>now,read:()=>new Promise(resolve=>{finish=resolve;})});
 const first=photo('P',Date.now()),second=photo('Q',Date.now()+1);
 f.offer(first,second);f.viewer.request(first.stillId);
 await waitFor(()=>f.downloads.length===1);
 deadlines[0](); // The wall timer fired; the bulk clock has made no progress.
 assert.equal(f.downloads[0].signal.aborted,false);
 assert.equal(f.viewer.state(first.stillId),'loading');
 now+=100;
 finish(jpeg.slice());
 await waitFor(()=>f.viewer.state(first.stillId)==='ready');
 f.viewer.request(second.stillId);
 await waitFor(()=>f.downloads.length===2);
 now+=10000;deadlines.at(-1)();
 assert.equal(f.downloads[1].signal.aborted,true);
 assert.equal(f.viewer.state(second.stillId),'failed');
 finish(jpeg.slice());
});
