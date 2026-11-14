import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,webcrypto} from 'node:crypto';
import {build} from 'esbuild';
Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
const built=await build({stdin:{contents:`export {createClipRoom} from './src/clip-room';export {createSourceIdentity} from './src/authority';export {buildObjectInfo} from './src/object-integrity';`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createClipRoom,createSourceIdentity,buildObjectInfo}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const digest=(name,b)=>createHash(name).update(b).digest('hex');
function engine(){const cache=new Map();return {async put(input){const {bytes,...rest}=input,info=await buildObjectInfo(bytes),d={...rest,lengthBytes:bytes.length,infoHash:digest('sha1',info.info),sha256:digest('sha256',bytes)};cache.set(d.infoHash,bytes);return d},has:id=>cache.has(id),drop:id=>cache.delete(id)}}
const items=[{kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'video/mp4; codecs="avc1.42E01E"',codecConfigId:'test',bytes:Uint8Array.of(1,2)},{kind:'media',track:'muxed',sequence:1,mediaStartMs:0,durationMs:2000,mime:'video/mp4; codecs="avc1.42E01E"',codecConfigId:'test',bytes:Uint8Array.of(3,4)}];
test('missed exact parent is repaired within 15s, bounded and cleared on peer churn',async()=>{
 const original=globalThis.performance;let time=0;Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>time}});
 const identity=await createSourceIdentity(),host=createClipRoom(),received=createClipRoom(),sent=[];let peers=[],fail=false;
 try{
 host.attach({roomId:'room',sourceKey:identity.publicKey,privateKey:identity.privateKey,engine:engine(),current:()=>true,peers:()=>peers,send:(id,raw)=>{const m=JSON.parse(raw);sent.push([id,m]);if(m.type==='clip-card'&&fail)return false;if(id==='new')received.receive('host',raw);return true},canForward:()=>true,changed(){}});
 received.attach({roomId:'room',sourceKey:identity.publicKey,engine:engine(),current:()=>true,peers:()=>['host'],send:()=>true,canForward:()=>false,changed(){}});
 const parent=await host.publish('Moment',items,2000,new AbortController().signal);peers=['new'];fail=true;host.receive('new',JSON.stringify({type:'clip-hello'}));assert.equal(received.list().length,0);
 time=3100;fail=false;host.tick();assert.equal(received.list()[0]?.clipId,parent.clipId);assert(sent.some(([id,m])=>id==='new'&&m.type==='clip-have'&&m.clipIds.includes(parent.clipId)));
 // Only an exact current card can be queued; discarded forged payloads do nothing.
 const count=()=>sent.filter(([,m])=>m.type==='clip-card').length;let before=count();host.queueExpired('new',JSON.stringify({...parent,caption:'forged'}));time+=3100;host.tick();assert.equal(count(),before);
 host.queueExpired('new',JSON.stringify(parent));host.forgetPeer('new');peers=[];time+=3100;host.tick();assert.equal(count(),before);
 }finally{host.clear();received.clear();Object.defineProperty(globalThis,'performance',{configurable:true,value:original})}
});

test('sustained pressure is limited and an expired card is never retried',async()=>{
 const original=globalThis.performance,originalDate=Date.now;let time=0,wall=originalDate();Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>time}});Date.now=()=>wall;
 const identity=await createSourceIdentity(),host=createClipRoom(),sent=[];let peers=[];
 try{host.attach({roomId:'room',sourceKey:identity.publicKey,privateKey:identity.privateKey,engine:engine(),current:()=>true,peers:()=>peers,send:(id,raw)=>{const m=JSON.parse(raw);if(m.type==='clip-card')sent.push(m);return m.type!=='clip-card'},canForward:()=>true,changed(){}});const card=await host.publish('Moment',items,2000,new AbortController().signal);peers=['new'];host.receive('new',JSON.stringify({type:'clip-hello'}));for(let i=0;i<8;i++){time+=3100;wall+=3100;host.tick()}assert.equal(sent.length,4,'initial attempt plus at most three repairs');host.queueExpired('new',JSON.stringify(card));time+=3100;wall+=3100;host.tick();assert.equal(sent.length,4,'duplicate queue reports do not reset attempts');wall=card.expiresAtMs;assert.equal(host.canSend('new',JSON.stringify(card)),false,'queued card expires inclusively before tick');time+=3100;host.tick();assert.equal(sent.length,4);
 }finally{host.clear();Date.now=originalDate;Object.defineProperty(globalThis,'performance',{configurable:true,value:original})}
});

test('queue admission followed by repeated expiry cannot replenish repair attempts',async()=>{
 const original=globalThis.performance;let time=0;Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>time}});
 const identity=await createSourceIdentity(),host=createClipRoom(),sent=[];let peers=[];
 try{host.attach({roomId:'room',sourceKey:identity.publicKey,privateKey:identity.privateKey,engine:engine(),current:()=>true,peers:()=>peers,send:(id,raw)=>{const m=JSON.parse(raw);if(m.type==='clip-card')sent.push(raw);return true},canForward:()=>true,changed(){}});const card=await host.publish('Moment',items,2000,new AbortController().signal);peers=['new'];host.receive('new',JSON.stringify({type:'clip-hello'}));const raw=JSON.stringify(card);for(let i=0;i<6;i++){host.queueExpired('new',raw);host.queueExpired('new',raw);time+=3100;host.tick()}assert.equal(sent.length,4,'the initial admission and three retries share one allowance');
 }finally{host.clear();Object.defineProperty(globalThis,'performance',{configurable:true,value:original})}
});
