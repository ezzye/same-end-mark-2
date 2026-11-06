import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({entryPoints:['src/live-audio-contract.ts'],bundle:true,platform:'browser',format:'esm',write:false});
const {signAudioHead,verifyAudioHead,validateAudioHead,LIVE_AUDIO_CONFIG,LIVE_AUDIO_MIME}=await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString('base64')}`);
const pair=await crypto.subtle.generateKey({name:'Ed25519'},true,['sign','verify']);
const key=Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url');
const map={timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000};
function desc(seq){const ticks=seq?48000:0;return {kind:seq?'media':'init',track:'audio',sequence:seq,mediaStartMs:seq?(seq-1)*1000:0,durationMs:seq?1000:0,startTicks:seq?(seq-1)*48000:0,durationTicks:ticks,mime:LIVE_AUDIO_MIME,codecConfigId:LIVE_AUDIO_CONFIG,lengthBytes:100,infoHash:(seq?'a':'b').repeat(40),sha256:(seq?'c':'d').repeat(64)}}
function unsigned(){const t=Date.now();return {type:'live-audio-head',version:1,roomId:'r',sourceKey:key,epochId:'A'.repeat(43),sequence:1,issuedAtMs:t,expiresAtMs:t+15000,state:'running',map,init:desc(0),media:[desc(1),desc(2)]}}
test('signed head validates and rejects tampering and expired or wrong-room data',async()=>{const h=await signAudioHead(unsigned(),pair.privateKey);assert.deepEqual(verifyAudioHead(h,'r',key),h);for(const mutate of [x=>x.sequence++,x=>x.media[0].sha256='f'.repeat(64),x=>x.map.firstCommonTicks++]){const x=structuredClone(h);mutate(x);assert.throws(()=>verifyAudioHead(x,'r',key))}assert.throws(()=>verifyAudioHead(h,'other',key));assert.throws(()=>verifyAudioHead(h,'r',key,h.expiresAtMs));});
test('strict structure, size and contiguous timing',async()=>{const h=await signAudioHead(unsigned(),pair.privateKey);for(const mutate of [x=>x.extra=1,x=>x.media[1].startTicks++,x=>x.media[1].sequence++,x=>x.media[0].durationTicks=0,x=>x.media[0].lengthBytes=512*1024+1,x=>x.map.timescale=0,x=>x.media=Array(7).fill(x.media[0]),x=>x.epochId='wrong']){const x=structuredClone(h);mutate(x);assert.throws(()=>validateAudioHead(x,'r',key))}});
test('signer owns the input before asynchronous signing',async()=>{const x=unsigned();const p=signAudioHead(x,pair.privateKey);x.media[0].sha256='e'.repeat(64);const h=await p;assert.equal(h.media[0].sha256,'c'.repeat(64));assert.ok(new TextEncoder().encode(JSON.stringify(h)).length<4096)});
test('maximum normal rolling head fits the chat envelope',async()=>{const u=unsigned();u.media=Array.from({length:6},(_,i)=>desc(i+1));const h=await signAudioHead(u,pair.privateKey);assert.ok(new TextEncoder().encode(JSON.stringify(h)).length<=4096)});
