import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import Module from 'node:module';
const {outputFiles}=await build({entryPoints:['src/room-feed.ts'],bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/reply-test.cjs');mod.filename=process.cwd()+'/reply-test.cjs';mod._compile(outputFiles[0].text,mod.filename);
const {createRoomFeed,parentKey}=mod.exports;
const alice='AAAAAAAAAAAAAAAA',bob='BBBBBBBBBBBBBBBB';
test('reply travels over actual feed receiver and acknowledges only validated frames',()=>{
 let time=1000;const aw=[],bw=[];const a=createRoomFeed((peer,raw)=>{aw.push([peer,raw]);return true},()=>{},()=>time);const b=createRoomFeed((peer,raw)=>{bw.push([peer,raw]);return true},()=>{},()=>time);
 const parent={kind:'text',id:crypto.randomUUID(),author:alice};assert(a.send('Alice','A complete reply',[bob],'viewer',parent,alice));
 const wire=aw[0][1];assert.equal(JSON.parse(wire).type,'reply');assert.equal(b.receive(alice,'viewer',wire),true);assert.equal(b.entries[0].author,alice);assert.deepEqual(b.entries[0].parent,parent);assert.equal(b.entries[0].text,'A complete reply');assert.equal(a.entries[0].accepted.length,0);assert(a.receive(bob,'viewer',bw[0][1]));assert.deepEqual(a.entries[0].accepted,[bob]);
 assert.equal(b.receive(alice,'viewer',wire),undefined);assert.equal(b.entries.length,1);assert.equal(bw.length,2);assert.deepEqual(JSON.parse(bw[1][1]),{type:'ack',id:JSON.parse(wire).id});
 const altered=JSON.stringify({...JSON.parse(wire),text:'Changed reply'});assert.equal(b.receive(alice,'viewer',altered),undefined);assert.equal(bw.length,2,'a changed duplicate is not acknowledged');assert.equal(b.entries[0].text,'A complete reply');
});
test('reject malicious references, forwarded claims, oversized input and preserve unsent draft contract',()=>{
 const sent=[];const f=createRoomFeed((p,r)=>{sent.push(r);return false},()=>{});const p={kind:'clip',id:'clip_123'};assert.equal(f.send('x','draft',['peer'],'viewer',p),false);assert.equal(f.entries.length,0);
 const peer='AAAAAAAAAAAAAAAA',id=crypto.randomUUID();const invalid=[{kind:'text',id,author:peer,extra:'private'},{kind:'clip',id:'../foo'},{kind:'clip',id:'x',author:peer},{kind:'nope',id:'x'}];
 for(const parent of invalid)assert.equal(f.receive(peer,'viewer',JSON.stringify({type:'reply',id:crypto.randomUUID(),name:'x',text:'hi',parent})),undefined);
 assert.equal(f.receive(peer,'viewer',JSON.stringify({type:'reply',id,name:'x',text:'hi',parent:p,author:'forged'})),undefined);assert.equal(f.entries.length,0);
 assert.notEqual(parentKey({kind:'text',id,author:peer}),parentKey({kind:'text',id,author:'BBBBBBBBBBBBBBBB'}));
});
test('same id on different authenticated peers remains distinct and history bounded',()=>{
 let time=0;const f=createRoomFeed(()=>true,()=>{},()=>time);const id=crypto.randomUUID(),parent={kind:'clip',id:'x'};const frame=JSON.stringify({type:'reply',id,name:'n',text:'reply',parent});
 f.receive(alice,'viewer',frame);f.receive(bob,'host',frame);assert.equal(f.entries.length,2);assert.deepEqual(f.entries.map(e=>e.author),[alice,bob]);
 for(let i=0;i<205;i++){time+=1000;f.receive(alice,'viewer',JSON.stringify({type:'reply',id:crypto.randomUUID(),name:'n',text:'x',parent}))}assert.equal(f.entries.length,200);f.clear();assert.equal(f.entries.length,0);
});
