import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {installEditorBlobRegistry} from './editor-blob-registry.mjs';

test('Editor registry tracks only bounded, live Blob URLs and drops references on pagehide',async()=>{
 const oldURL=globalThis.URL,oldWindow=globalThis.window,oldAdd=globalThis.addEventListener;
 let next=0,hide;const revoked=[];
 globalThis.URL={createObjectURL:()=>`blob:test-${++next}`,revokeObjectURL:url=>revoked.push(url)};
 globalThis.window={};globalThis.addEventListener=(type,fn)=>{if(type==='pagehide')hide=fn};
 try{
  installEditorBlobRegistry();const registry=window.editorBlobRegistry,blob=new Blob(['selected']);const url=URL.createObjectURL(blob);
  assert.equal(registry.get(url),blob);assert(registry.isActive(url,blob));assert.equal(new TextDecoder().decode(await registry.get(url).arrayBuffer()),'selected');
  URL.revokeObjectURL(url);assert.deepEqual(revoked,[url]);assert.throws(()=>registry.get(url),/unavailable or revoked/);assert.equal(registry.isActive(url,blob),false);
  const nonBlob=URL.createObjectURL({});assert.throws(()=>registry.get(nonBlob));
  const oversized=URL.createObjectURL(new Blob([new Uint8Array(16*1024*1024+1)]));assert.throws(()=>registry.get(oversized));
  const urls=Array.from({length:17},()=>URL.createObjectURL(new Blob(['x'])));assert(registry.get(urls[15]));assert.throws(()=>registry.get(urls[16]));
  hide();assert.throws(()=>registry.get(urls[0]));
  const almostFull=new Blob([new Uint8Array(16*1024*1024-1)]),fullUrl=URL.createObjectURL(almostFull);
  const extra=new Blob(['xy']),overflowUrl=URL.createObjectURL(extra);
  assert.equal(registry.get(fullUrl),almostFull);assert.throws(()=>registry.get(overflowUrl),/unavailable or revoked/);
  URL.revokeObjectURL(fullUrl);assert.throws(()=>registry.get(fullUrl),/unavailable or revoked/);
  const reclaimedUrl=URL.createObjectURL(extra);assert.equal(registry.get(reclaimedUrl),extra);assert.equal(registry.isActive(reclaimedUrl,extra),true);
  assert.throws(()=>registry.get(overflowUrl),/unavailable or revoked/); // Previously refused URLs are never admitted retroactively.
  hide();assert.throws(()=>registry.get(reclaimedUrl));
 }finally{globalThis.URL=oldURL;globalThis.window=oldWindow;globalThis.addEventListener=oldAdd}
});
test('registry is installed only for the Editor viewer',async()=>{
 const source=await readFile(new URL('./archived-football-browser.mjs',import.meta.url),'utf8');
 assert.match(source,/if\(editorMode&&!host2\)await context\.addInitScript\(installEditorBlobRegistry\)/);
 assert(!source.includes('fetch(url)).blob()'));
});
