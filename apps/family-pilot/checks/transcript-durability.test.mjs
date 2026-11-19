import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

// Exercise production signing and verification across the previous transcript cap.
// Slower CI hosts verify 64,000 Ed25519 signatures in this case.
test('a day-long room can keep transcribing past the old cap and rejects replays of evicted text',{timeout:10*60_000},async()=>{
 const dir=await mkdtemp(join(tmpdir(),'same-end-transcript-durability-'));
 const originalNow=Date.now;
 try{
  const built=await build({stdin:{contents:"export * from './src/transcript-room';export * from './src/authority'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
  const path=join(dir,'module.mjs');await writeFile(path,built.outputFiles[0].contents);
  const {createTranscriptRoom,createSourceIdentity}=await import(pathToFileURL(path));
  const source=await createSourceIdentity();let time=0,firstRaw,hostAdded=0,viewerAdded=0;
  Date.now=()=>time;
  const host=createTranscriptRoom(()=>hostAdded++),viewer=createTranscriptRoom(()=>viewerAdded++);
  const base={roomId:'durability',sourceKey:source.publicKey,current:()=>true,changed(){},peers:()=>[] ,send:()=>true};
  viewer.attach(base);
  host.attach({...base,privateKey:source.privateKey,peers:()=>['viewer'],send:(_id,raw)=>{firstRaw??=raw;viewer.receive('host',raw);return true}});
  for(let i=0;i<32000;i++){time=i*500;await host.publish('speech '+i,i*500,i*500+450)}
  assert.equal(hostAdded,32000);assert.equal(viewerAdded,32000);
  assert.equal(host.list().length,200);assert.equal(viewer.list().length,200);
  assert.equal(viewer.list()[0].text,'speech 31800');
  assert.equal(viewer.list().at(-1).text,'speech 31999');
  time+=500;
  await host.publish('past the old cap',16000000,16000450);
  time+=10000;viewer.receive('host',firstRaw);host.receive('viewer',firstRaw);
  assert.equal(hostAdded,32001);assert.equal(viewerAdded,32001);
  assert.equal(viewer.list().length,200);
  assert.equal(viewer.list()[0].text,'speech 31801');
  host.detach();host.attach({...base,privateKey:source.privateKey});
  host.receive('viewer',firstRaw);
  assert.equal(hostAdded,32001,'reconnect keeps the replay history');
  host.clear();host.attach({...base,privateKey:source.privateKey});
  await host.publish('new room',0,450);assert.equal(host.list().length,1);
 }finally{Date.now=originalNow;await rm(dir,{recursive:true,force:true})}
});
