import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import Module from 'node:module';
const built=await build({stdin:{contents:"export {createStreamServeGate} from './src/stream-serve-gate'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/gate-test.cjs');mod._compile(built.outputFiles[0].text,mod.id);const {createStreamServeGate}=mod.exports;
test('stream admission bounds uploads and fairly hands a freed slot to another waiting peer',async()=>{
 const gate=createStreamServeGate(1,500);try{
  const a=await gate.acquire('a',()=>true);let granted=false;
  const a2=gate.acquire('a',()=>true).then(x=>(granted=true,x));const b=gate.acquire('b',()=>true);
  await Promise.resolve();assert.equal(granted,false);a();const rb=await b;assert.equal(granted,false);rb();const ra=await a2;assert.equal(granted,true);ra();ra();
 }finally{gate.close()}
});
test('closed or revoked queued requests never acquire a slot',async()=>{
 const gate=createStreamServeGate(1,500);const a=await gate.acquire('a',()=>true);let current=true;
 const pending=gate.acquire('b',()=>current);current=false;a();assert.equal(await pending,null);
 const held=await gate.acquire('c',()=>true),closing=gate.acquire('d',()=>true);gate.close();assert.equal(await closing,null);held();
});
