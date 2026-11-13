import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['src/prime-programme-elements.ts'],bundle:true,write:false,platform:'node',format:'esm'});
const {primeProgrammeElements}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
function media(name, log, changes={}) {
 return {paused:true,currentSrc:'',srcObject:null,muted:true,currentTime:42,getAttribute:()=>null,querySelector:()=>null,
  play(){log.push(name+':play');return Promise.reject(Error('empty'));},pause(){log.push(name+':pause');},...changes};
}
test('one synchronous gesture primes each empty element and leaves properties unchanged',async()=>{
 const log=[],elements=['primary','alternate','video','audio'].map(n=>media(n,log));
 primeProgrammeElements(elements);
 assert.deepEqual(log,['primary:play','primary:pause','alternate:play','alternate:pause','video:play','video:pause','audio:play','audio:pause']);
 assert(elements.every(e=>e.muted&&e.currentTime===42));await new Promise(r=>setImmediate(r));
});
test('active, sourced and source-child elements are never touched; exceptions do not stop others',()=>{
 const log=[],items=[media('active',log,{paused:false}),media('attr',log,{getAttribute:()=>''}),media('loaded',log,{currentSrc:'blob:x'}),media('stream',log,{srcObject:{}}),media('child',log,{querySelector:()=>({})}),media('throws',log,{play(){throw Error('unsupported')}}),media('safe',log)];
 primeProgrammeElements(items);assert.deepEqual(log,['safe:play','safe:pause']);
});

test('feed sound control never primes players or starts loaded media',async()=>{
 const {fixture}=await import('./clip-app-fixture.mjs');const f=await fixture();f.api.setRole('viewer');const log=[];
 for(const id of ['programme-live-audio','programme-live-audio-alternate','clip-player','clip-audio-player']) {
  const el=f.elements(id);el.paused=true;el.currentSrc='';el.srcObject=null;el.getAttribute=()=>null;el.querySelector=()=>null;
  el.play=()=>{log.push(id+':play');return Promise.reject(Error('empty'));};el.pause=()=>{log.push(id+':pause');};
 }
 f.elements('clip-player').getAttribute=()=> 'blob:existing';
 f.elements('stream-sound').onclick();
 assert.deepEqual(log.filter(x=>x.endsWith(':play')),[]);
 await new Promise(r=>setImmediate(r));
});

test('actual feed join never primes media elements',async()=>{
 const {fixture}=await import('./clip-app-fixture.mjs');const f=await fixture(),log=[];
 f.api.setConfig({testMode:false,maxPeers:4,signalPath:'/signal',roomChatVersion:1,chatRoomProfile:'semk2-room/1'});
 for(const id of ['programme-live-audio','programme-live-audio-alternate','clip-player','clip-audio-player'])f.elements(id).play=()=>{log.push(id);return Promise.resolve()};
 const previous=globalThis.WebSocket;globalThis.WebSocket=class{constructor(){throw Error('socket unavailable')}};
 try{
  const invite='http://localhost/#'+new URLSearchParams({room:'room',source:'B'.repeat(43),join:'J'.repeat(43),mode:'semk2-room/1'});
  await assert.rejects(f.api.joinInvitation(invite));assert.deepEqual(log,[]);
 }finally{globalThis.WebSocket=previous}
});

test('shared app fixture exposes source descendants like a media DOM element',async()=>{
 const {Element}=await import('./clip-app-fixture.mjs');const parent=new Element(),wrapper=new Element(),source=new Element();source.tagName='SOURCE';wrapper.append(source);parent.append(wrapper);
 assert.equal(parent.querySelector('source'),source);assert.equal(new Element().querySelector('source'),null);
});
