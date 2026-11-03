import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import Module from 'node:module';
import {webcrypto} from 'node:crypto';
const {outputFiles}=await build({entryPoints:['src/room-feed.ts'],bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/feed-test.cjs');mod.filename=process.cwd()+'/feed-test.cjs';mod._compile(outputFiles[0].text,mod.filename);const {createRoomFeed}=mod.exports;
if(!globalThis.crypto)globalThis.crypto=webcrypto;
test('receipts report queued and accepted recipients, ignoring duplicates and strangers',()=>{
 let now=0;const wires=[];const f=createRoomFeed((id,raw)=>{wires.push([id,raw]);return id!=='b'},()=>{},()=>now);
 assert(f.send('name','hello',['a','b'],'viewer'));const e=f.entries[0];assert.deepEqual(e.recipients,['a','b']);assert.deepEqual(e.queued,['a']);
 const ack=JSON.stringify({type:'ack',id:e.id});f.receive('b','viewer',ack);f.receive('a','viewer',ack);f.receive('a','viewer',ack);assert.deepEqual(e.accepted,['a']);
});
test('incoming text is bounded, deduplicated and attributed to its link',()=>{
 let now=0;const sent=[];const f=createRoomFeed((id,raw)=>{sent.push([id,raw]);return true},()=>{},()=>now);const id=crypto.randomUUID();const raw=JSON.stringify({type:'text',id,name:'<b>',text:'<img>'});
 f.receive('peer','host',raw);f.receive('peer','host',raw);assert.equal(f.entries.length,1);assert.equal(f.entries[0].role,'host');assert.equal(f.entries[0].text,'<img>');assert.equal(sent.length,1);
 f.receive('peer','viewer',JSON.stringify({type:'text',id:crypto.randomUUID(),name:'',text:'x'.repeat(1001)}));assert.equal(f.entries.length,1);
});
test('send rate and storage stay bounded; empty destinations preserve draft',()=>{
 let now=0;const f=createRoomFeed(()=>true,()=>{},()=>now);assert.equal(f.send('','hello',[],'viewer'),false);
 for(let i=0;i<205;i++){now+=1000;assert(f.send('','text',['a'],'viewer'))}assert.equal(f.entries.length,200);
 let successes=0;for(let i=0;i<20;i++)successes+=Number(f.send('','text',['a'],'viewer'));assert(successes<=9);f.clear();assert.equal(f.entries.length,0);
});
test('UTF-8 and wire size limits are enforced',()=>{
 const f=createRoomFeed(()=>true,()=>{});assert.equal(f.send('','😀'.repeat(500),['a'],'viewer'),true);assert.equal(f.send('','\u0001'.repeat(1000),['a'],'viewer'),false);
});

test('oversized input is rejected before UTF-8 allocation',()=>{const f=createRoomFeed(()=>true,()=>{}),old=globalThis.TextEncoder;globalThis.TextEncoder=class{encode(){throw Error('unexpected allocation')}};try{assert.doesNotThrow(()=>f.receive('peer','viewer','x'.repeat(4097)))}finally{globalThis.TextEncoder=old}});
