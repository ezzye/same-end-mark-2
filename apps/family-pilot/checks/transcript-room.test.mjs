import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
// Build both exports into a single test module so they share the same dependencies.
const mod=await build({stdin:{contents:"export * from './src/transcript-room.ts';export * from './src/authority.ts'",resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false});
const {createTranscriptRoom,createSourceIdentity}=await import('data:text/javascript;base64,'+Buffer.from(mod.outputFiles[0].contents).toString('base64'));
test('source-signed entries deduplicate, correct and reject tampering',async()=>{
 const source=await createSourceIdentity(), received=[],sent=[];let current=true;const context={roomId:'room',sourceKey:source.publicKey,current:()=>current,peers:()=>['viewer'],send:(_id,raw)=>{sent.push(raw);return true},changed:()=>{}};
 const host=createTranscriptRoom(e=>received.push(e)),viewer=createTranscriptRoom(()=>{});host.attach({...context,privateKey:source.privateKey});viewer.attach({...context,peers:()=>[]});
 await host.publish('hello',100,200);assert.equal(viewer.receive('host',sent[0]),true);assert.equal(viewer.list()[0].text,'hello');viewer.receive('host',sent[0]);assert.equal(viewer.list().length,1);
 const id=host.list()[0].id;await host.correct(id,'corrected');viewer.receive('host',sent[1]);assert.equal(viewer.list()[0].revision,1);assert.equal(viewer.list()[0].text,'corrected');viewer.receive('host',sent[0]);assert.equal(viewer.list()[0].text,'corrected');
 const forged=JSON.parse(sent[1]);forged.text='forged';viewer.receive('host',JSON.stringify(forged));assert.equal(viewer.list()[0].text,'corrected');assert.equal(viewer.receive('host','{"type":"text"}'),false);
 host.clear();assert.equal(host.list().length,0);current=false;viewer.receive('host',sent[0]);assert.equal(viewer.list().length,1);
});
test('invalid text is not sent and entry memory is bounded',async()=>{
 const source=await createSourceIdentity(),sent=[];const room=createTranscriptRoom(()=>{});room.attach({roomId:'r',sourceKey:source.publicKey,privateKey:source.privateKey,current:()=>true,peers:()=>['p'],send:(_p,s)=>{sent.push(s);return true},changed:()=>{}});
 await assert.rejects(room.publish(' ',0,1));await assert.rejects(room.publish('x'.repeat(501),0,1));assert.equal(sent.length,0);
 for(let i=0;i<205;i++)await room.publish('word '+i,i,i+1);assert.equal(room.list().length,200);assert.equal(room.list()[0].text,'word 5');room.receive('p',sent[0]);assert.equal(room.list().length,200);assert.equal(room.list()[0].text,'word 5');
});
