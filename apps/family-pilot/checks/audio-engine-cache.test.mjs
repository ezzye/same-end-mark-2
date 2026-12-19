import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {build} from 'esbuild';
import Module from 'node:module';
Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
const built=await build({entryPoints:['src/peer-engine.ts'],bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/audio-cache-test.cjs');mod.filename=process.cwd()+'/audio-cache-test.cjs';mod.paths=Module._nodeModulePaths(process.cwd());mod._compile(built.outputFiles[0].text,mod.filename);
const {createObjectPeerEngine}=mod.exports;
const options={selfId:'self',roomId:'room',iceServers:[],sendSignal(){},onState(){},maxCacheBytes:6,maxObjectBytes:100,expireInit:true,cacheTtlMs:1000};
const object=(kind,value)=>({kind,track:'muxed',sequence:kind==='init'?0:1,mediaStartMs:0,durationMs:kind==='init'?0:2000,mime:'test',codecConfigId:'test',bytes:Uint8Array.of(value,value,value)});

test('chat LRU evicts the oldest object, while legacy default retains init first',async()=>{
 for(const [mode,expectInit] of [['lru',false],['media-first',true]]){
  const e=createObjectPeerEngine({...options,cacheEviction:mode},'muxed');
  const init=await e.put(object('init',1)),media=await e.put(object('media',2));await e.put(object('init',3));
  assert.equal(e.peek(init.infoHash),expectInit);assert.equal(e.peek(media.infoHash),!expectInit);
  assert.equal(e.stats().cacheBytes,6);e.close();
 }
});

test('the active live init survives a full chat cache and release by a saved clip, within the same byte limit',async()=>{
 let active;
 const engine=createObjectPeerEngine({...options,cacheEviction:'lru',liveInitHash:()=>active},'muxed');
 try{
  const first=await engine.put(object('init',1));active=first.infoHash;
  const saved=await engine.put(object('init',2));
  const media=await engine.put(object('media',3));
  assert.ok(engine.inspectCache(active),'the oldest entry still starts the live stream');
  assert.ok(!engine.peek(saved.infoHash),'unrelated clip init is still ordinary LRU data');
  assert.ok(engine.peek(media.infoHash));
  engine.drop(active);
  assert.deepEqual(engine.readCached(first),object('init',1).bytes,'a different owner released the same bytes');
  await engine.put({...object('media',4),bytes:new Uint8Array(5)});
  assert.ok(engine.peek(active));
  assert.ok(engine.stats().cacheBytes<=options.maxCacheBytes);
  const next=await engine.put(object('init',5));active=next.infoHash;
  await engine.put(object('media',6));
  assert.equal(engine.peek(first.infoHash),false,'the old stream no longer owns an exception');
  assert.ok(engine.peek(active));
  assert.equal(engine.stats().cacheBytes,6);
  active=undefined;engine.drop(next.infoHash);
  assert.equal(engine.peek(next.infoHash),false);
 }finally{engine.close()}
});

test('non-touching peek does not extend expiry or change LRU order',async()=>{
 const original=Date.now;let now=100000;Date.now=()=>now;
 try{
  let live;
  const e=createObjectPeerEngine({...options,cacheEviction:'lru',liveInitHash:()=>live},'muxed');
  const first=await e.put(object('init',1));live=first.infoHash;
  now+=500;assert(e.peek(first.infoHash));
  now+=501;assert.equal(e.peek(first.infoHash),false,'protecting a live header never extends expiry');
  live=undefined;
  const a=await e.put(object('init',2)),b=await e.put(object('media',3));assert(e.peek(a.infoHash));
  await e.put(object('init',4));assert.equal(e.peek(a.infoHash),false);assert(e.peek(b.infoHash));e.close();
 }finally{Date.now=original}
});
