// Real signature/schema/transition verification; only media player and browser capability are stubbed.
import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({entryPoints:['src/independent-viewer.ts','src/authority-v2.ts'],bundle:true,write:false,outdir:'out',platform:'node',format:'esm',plugins:[{name:'media-only',setup(b){b.onResolve({filter:/^\.\/(audio-master-playout|viewing-capability)$/},a=>a.importer.endsWith('/src/independent-viewer.ts')?{path:a.path,namespace:'media'}:undefined);b.onLoad({filter:/.*/,namespace:'media'},a=>({loader:'js',contents:a.path.endsWith('audio-master-playout')?`export function createAudioMasterPlayout(){return {readyToPlay:()=>false,stats:()=>({intent:true,audioTime:0,videoTime:0,video:{}}),audioElement:{buffered:{length:0}},end(){},append:async()=>{},close:async()=>{},pause(){},play:async()=>{}}}`:`export function selectMediaSource(){};export class ViewingUnavailableError extends Error {}`}));}}]});
const load=async suffix=>import('data:text/javascript;base64,'+Buffer.from(built.outputFiles.find(f=>f.path.endsWith(suffix)).contents).toString('base64'));
const {createIndependentViewer}=await load('/independent-viewer.js'),{signHeadV2}=await load('/authority-v2.js');
const old=Object.getOwnPropertyDescriptor(globalThis,'MediaSource');Object.defineProperty(globalThis,'MediaSource',{configurable:true,value:class{static isTypeSupported(){return true;}}});after(()=>{if(old)Object.defineProperty(globalThis,'MediaSource',old);else delete globalThis.MediaSource;});
const pair=await crypto.subtle.generateKey({name:'Ed25519'},true,['sign','verify']),key=Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url');
const map={timescale:1000,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:1000,editMediaTimeTicks:0,movieTimescale:1000};
const desc=(track,kind,sequence)=>({kind,track,sequence,mediaStartMs:sequence*1000,durationMs:kind==='init'?0:2000,startTicks:kind==='init'?0:sequence*1000,durationTicks:kind==='init'?0:2000,mime:track==='audio'?'audio/mp4; codecs="mp4a.40.2"':'video/mp4; codecs="avc1.42E01E"',codecConfigId:track,lengthBytes:100,infoHash:'a'.repeat(40),sha256:'b'.repeat(64)});
const track=name=>{const init=desc(name,'init',0);return {state:'running',error:null,mime:init.mime,codecConfigId:name,map:{...map},init,media:[desc(name,'media',1)]};};
const unsigned=()=>{const now=Date.now();return {version:'semk2-pilot/2',roomId:'room',sourceKey:key,epochId:'A'.repeat(43),sequence:1,issuedAtMs:now,expiresAtMs:now+45000,tracks:{muxed:track('muxed'),audio:track('audio')}};};
const sign=async x=>signHeadV2(x,pair.privateKey);
const viewer=()=>createIndependentViewer({element:{buffered:{length:0}},engine:{},roomId:'room',sourceKey:key,signal:new AbortController().signal,isCurrent:()=>true,suppliers:()=>[],onState:()=>{},onStats:()=>{},onError:e=>{throw e;}});
test('authenticated reverse delivery and exact duplicates leave newest head usable for N+2',async()=>{
  const base=unsigned(),one=await sign(base),two=await sign({...base,sequence:2}),three=await sign({...base,sequence:3});const v=viewer();try{await v.acceptHead(two);await v.acceptHead(one);await v.acceptHead(structuredClone(two));
    const changed=structuredClone(base);changed.sequence=2;changed.tracks.audio.media[0].sha256='c'.repeat(64);await assert.rejects(v.acceptHead(await sign(changed)),/Conflicting/);
    await v.acceptHead(three);
    const incompatible=structuredClone(base);incompatible.sequence=4;incompatible.tracks.audio.media[0].sha256='c'.repeat(64);await assert.rejects(v.acceptHead(await sign(incompatible)),/Changed or replayed/);
  }finally{await v.close();}
});
test('stale candidates still require valid signature, room, source, epoch and freshness',async()=>{
  const base=unsigned(),newest=await sign({...base,sequence:2}),one=await sign(base),v=viewer();try{await v.acceptHead(newest);
    const tampered=structuredClone(one);tampered.tracks.audio.media[0].sha256='c'.repeat(64);await assert.rejects(v.acceptHead(tampered),/signature/i);
    await assert.rejects(v.acceptHead(await sign({...base,roomId:'other'})),/metadata/i);
    const other=await crypto.subtle.generateKey({name:'Ed25519'},true,['sign','verify']);const otherKey=Buffer.from(await crypto.subtle.exportKey('raw',other.publicKey)).toString('base64url');await assert.rejects(v.acceptHead(await signHeadV2({...base,sourceKey:otherKey},other.privateKey)),/metadata/i);
    await assert.rejects(v.acceptHead(await sign({...base,epochId:'B'.repeat(42)+'A'})),/epoch/);
    const original=Date.now, then=original()-61000;let expired;try{Date.now=()=>then;expired=await sign({...base,issuedAtMs:then,expiresAtMs:then+1000});}finally{Date.now=original;}await assert.rejects(v.acceptHead(expired),/metadata/i);
  }finally{await v.close();}
});
test('close before a queued accepted head prevents later application',async()=>{const v=viewer(),h=await sign(unsigned()),pending=v.acceptHead(h);await v.close();await assert.rejects(pending,/cancelled/i);assert.equal(v.stats().receivedObjects,0);});
test('metadata queue retains its eight-head bound',async()=>{const v=viewer(),h=await sign(unsigned());try{const pending=Array.from({length:8},()=>v.acceptHead(h));await assert.rejects(v.acceptHead(h),/queue exceeded/);await Promise.all(pending);}finally{await v.close();}});
test('expired newer signed metadata remains rejected',async()=>{const base=unsigned(),v=viewer();try{await v.acceptHead(await sign(base));const original=Date.now,then=original()-61000;let expired;try{Date.now=()=>then;expired=await sign({...base,sequence:2,issuedAtMs:then,expiresAtMs:then+1000});}finally{Date.now=original;}await assert.rejects(v.acceptHead(expired),/metadata/i);}finally{await v.close();}});
