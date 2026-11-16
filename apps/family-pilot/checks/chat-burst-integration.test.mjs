import test from 'node:test';
import assert from 'node:assert/strict';
import Module from 'node:module';
import {webcrypto} from 'node:crypto';
import {build} from 'esbuild';

globalThis.crypto??=webcrypto;
const {outputFiles}=await build({stdin:{contents:"export {createPeerEngine} from './src/peer-engine';export {createRoomMessageBudget} from './src/room-message-budget';export {createRoomFeed} from './src/room-feed';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/chat-burst-integration.cjs');mod.filename=process.cwd()+'/chat-burst-integration.cjs';mod.paths=Module._nodeModulePaths(process.cwd());mod._compile(outputFiles[0].text,mod.filename);
const {createPeerEngine,createRoomMessageBudget,createRoomFeed}=mod.exports;

let pcs=[];
class PC {
 constructor(){this.signalingState='stable';this.channels=[];pcs.push(this)}
 createDataChannel(label){const ch={label,ordered:true,maxRetransmits:null,maxPacketLifeTime:null,readyState:'open',bufferedAmount:0,send(){},close(){this.readyState='closed';this.onclose?.()}};this.channels.push(ch);return ch}
 async createOffer(){return {type:'offer',sdp:'x'}}
 async setLocalDescription(d){this.localDescription={...d,toJSON:()=>d}}
 close(){this.closed=true}
}
async function receiver(){pcs=[];let received=0;const engine=createPeerEngine({selfId:'a',roomId:'r',iceServers:[],sendSignal(){},onState(){},chatAllowed:()=>true,onChatMessage:()=>received++});await engine.connect('b',true);const pc=pcs[0],chat=pc.channels.find(ch=>ch.label==='room-chat-1');chat.onopen();return {engine,pc,chat,count:()=>received}}
function fixture(send=()=>true){let time=0,next=0,valid=true,feed;const timers=new Map(),discarded=[],attempts=[];const budget=createRoomMessageBudget((peer,raw)=>{attempts.push({peer,raw,time});return send(peer,raw)},()=>time,{valid:()=>valid,onDiscardedText:(peer,id)=>{discarded.push({peer,id});feed?.markNotSent(peer,id)},setTimeout(fn,ms){const id=++next;timers.set(id,{at:time+ms,fn});return id},clearTimeout(id){timers.delete(id)}});feed=createRoomFeed((peer,raw)=>budget.send(peer,raw),()=>{},()=>1000+time);return {budget,feed,discarded,attempts,timers,invalidate(){valid=false},advance(ms){const end=time+ms;for(;;){const e=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];if(!e||e[1].at>end)break;timers.delete(e[0]);time=e[1].at;e[1].fn()}time=end}}}

test('paced legitimate frames coalesced in transit are accepted by the updated receiver',async()=>{
 const oldPC=globalThis.RTCPeerConnection,oldPerformance=globalThis.performance;globalThis.RTCPeerConnection=PC;globalThis.performance={now:()=>0};
 const f=fixture();try{for(let i=0;i<26;i++)assert(f.budget.send('peer',JSON.stringify({type:'clip-card',i})));f.advance(2000);assert.equal(f.attempts.length,26);for(let i=1;i<f.attempts.length;i++)assert(f.attempts[i].time-f.attempts[i-1].time>=65);const r=await receiver();try{for(const frame of f.attempts)r.chat.onmessage({data:frame.raw});assert.equal(r.count(),26);assert.equal(r.chat.readyState,'open');assert.equal(r.pc.closed,undefined)}finally{r.engine.close()}}finally{f.budget.clear();globalThis.RTCPeerConnection=oldPC;globalThis.performance=oldPerformance}
});

test('receiver closes chat on flood or invalid wire frames without closing its peer connection',async()=>{
 const oldPC=globalThis.RTCPeerConnection,oldPerformance=globalThis.performance;globalThis.RTCPeerConnection=PC;globalThis.performance={now:()=>0};
 try{for(const bad of [new Uint8Array([1]),'é'.repeat(2049)]){const r=await receiver();try{r.chat.onmessage({data:bad});assert.equal(r.chat.readyState,'closed');assert.equal(r.pc.closed,undefined);assert.equal(r.count(),0)}finally{r.engine.close()}}const r=await receiver();try{for(let i=0;i<161;i++)r.chat.onmessage({data:'ok'});assert.equal(r.count(),32);assert.equal(r.chat.readyState,'closed');assert.equal(r.pc.closed,undefined)}finally{r.engine.close()}}finally{globalThis.RTCPeerConnection=oldPC;globalThis.performance=oldPerformance}
});

test('peer loss marks only queued text unsent and respects existing and late acknowledgements',()=>{
 const f=fixture(peer=>peer==='b');assert(f.feed.send('name','hello',['a','b'],'viewer'));const entry=f.feed.entries[0];f.feed.receive('b','host',JSON.stringify({type:'ack',id:entry.id}));f.budget.forget('a');assert.deepEqual(entry.accepted,['b']);assert.deepEqual(entry.notSent,['a']);assert.deepEqual(f.discarded,[{peer:'a',id:entry.id}]);f.feed.markNotSent('b',entry.id);assert.deepEqual(entry.notSent,['a']);f.feed.receive('a','host',JSON.stringify({type:'ack',id:entry.id}));assert.deepEqual(entry.notSent,[]);assert.deepEqual(entry.accepted,['b','a']);f.budget.clear();
});

test('recovery clear and invalidation mark queued text unsent; explicit clear is silent',()=>{
 for(const mode of ['recovery','invalid','explicit']){const f=fixture(()=>false);assert(f.feed.send('name','hello',['a'],'viewer'));const entry=f.feed.entries[0];if(mode==='recovery')f.budget.clear(true);else if(mode==='invalid'){f.invalidate();f.advance(100)}else f.budget.clear();assert.equal(entry.notSent?.includes('a')??false,mode!=='explicit',mode);f.budget.clear()}
});


test('a normal 84-frame recovery burst is delivered in order without closing chat',async()=>{
 const oldPC=globalThis.RTCPeerConnection;globalThis.RTCPeerConnection=PC;pcs=[];let received=[];
 const engine=createPeerEngine({selfId:'a',roomId:'r',iceServers:[],sendSignal(){},onState(){},chatAllowed:()=>true,onChatMessage:(_id,raw)=>received.push(JSON.parse(raw).i)});
 try{await engine.connect('b',true);const pc=pcs[0],chat=pc.channels.find(ch=>ch.label==='room-chat-1');chat.onopen();for(let i=0;i<84;i++)chat.onmessage({data:JSON.stringify({type:i%2?'clip-card':'programme-position',i})});assert.equal(received.length,32);assert.equal(chat.readyState,'open');for(let i=0;i<100&&received.length<84;i++)await new Promise(r=>setTimeout(r,50));assert.deepEqual(received,Array.from({length:84},(_,i)=>i));assert.equal(chat.readyState,'open');assert.equal(pc.closed,undefined)}finally{engine.close();globalThis.RTCPeerConnection=oldPC}
});

test('engine close cancels queued delivery',async()=>{const oldPC=globalThis.RTCPeerConnection;globalThis.RTCPeerConnection=PC;const r=await receiver();try{for(let i=0;i<40;i++)r.chat.onmessage({data:String(i)});assert.equal(r.count(),32);r.engine.close();await new Promise(done=>setTimeout(done,120));assert.equal(r.count(),32)}finally{r.engine.close();globalThis.RTCPeerConnection=oldPC}});

test('closing channel cannot drain its backlog before the close event',async()=>{const oldPC=globalThis.RTCPeerConnection;globalThis.RTCPeerConnection=PC;const r=await receiver();try{for(let i=0;i<40;i++)r.chat.onmessage({data:String(i)});assert.equal(r.count(),32);r.chat.readyState='closing';await new Promise(done=>setTimeout(done,120));assert.equal(r.count(),32)}finally{r.engine.close();globalThis.RTCPeerConnection=oldPC}});
