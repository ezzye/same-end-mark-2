import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundled=await build({stdin:{contents:`
export * from './src/live-audio-contract';
export * from './src/compact-live-audio-head';
`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false});
const m=await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].contents).toString('base64'));
const keys=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
const sourceKey=Buffer.from(await crypto.subtle.exportKey('raw',keys.publicKey)).toString('base64url');
const now=Date.now(),roomId='R'.repeat(22),map={timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000};
function descriptor(n){
 const startTicks=n?(n-1)*24576:0,durationTicks=n?24576:0;
 return {kind:n?'media':'init',track:'audio',sequence:n,mediaStartMs:startTicks/48,durationMs:durationTicks/48,startTicks,durationTicks,
  mime:m.LIVE_AUDIO_MIME,codecConfigId:m.LIVE_AUDIO_CONFIG,lengthBytes:n?6218:817,infoHash:(n?'a':'b').repeat(40),sha256:(n?'c':'d').repeat(64)};
}
const create=sequence=>m.signAudioHead({type:'live-audio-head',version:1,roomId,sourceKey,epochId:'A'.repeat(43),sequence,issuedAtMs:now,expiresAtMs:now+15000,
 state:'running',map,init:descriptor(0),media:Array.from({length:6},(_,i)=>descriptor(sequence-5+i))},keys.privateKey);

test('consecutive signed rolling heads are independently decodable and at least 65% smaller',async()=>{
 for(const sequence of [240,241,242]){
  const full=await create(sequence);
  const wire=JSON.stringify(m.packAudioHead(full));
  assert.ok(Buffer.byteLength(wire)<=.35*Buffer.byteLength(JSON.stringify(full)));
  assert.deepEqual(m.verifyCompactAudioHead(JSON.parse(wire),roomId,sourceKey,now),full);
 }
});

test('bad tuple shapes, noncanonical digests, changed timing and signatures fail closed',async()=>{
 const head=await create(240),packed=m.packAudioHead(head);
 for(const change of [
  h=>{h.extra=true}, h=>{h.media.push(h.media[0])}, h=>{h.first[0]++}, h=>{h.map[0]++},
  h=>{h.media[0][2]=h.media[0][2].slice(0,-1)+'_'},
  h=>{h.media[0][2]='A'.repeat(70)}, h=>{h.proof=(h.proof[0]==='A'?'B':'A')+h.proof.slice(1)}
 ]){
  const changed=structuredClone(packed);change(changed);
  assert.throws(()=>m.verifyCompactAudioHead(changed,roomId,sourceKey,now));
 }
 assert.throws(()=>m.verifyCompactAudioHead(packed,'other',sourceKey,now));
 assert.throws(()=>m.verifyCompactAudioHead(packed,roomId,sourceKey,head.expiresAtMs));
 assert.throws(()=>m.verifyAudioHead(packed,roomId,sourceKey,now));
});

test('fractional millisecond positions, negative origin and reordered fields retain exact v1 meaning',async()=>{
 const timescale=44100, f=await create(240);
 const retime=(d)=>({
  ...d,durationMs:d.durationTicks*1000/timescale,mediaStartMs:d.startTicks*1000/timescale,
 });
 const mapper={...f.map,firstPtsTicks:-1024,timescale};
 const {signature,...body}=f;
 const head=await m.signAudioHead({...body,map:Object.fromEntries(Object.entries(mapper).reverse()),
  init:retime(f.init),media:f.media.map(d=>retime({...d,startTicks:d.startTicks-1024}))},keys.privateKey);
 const packed=m.packAudioHead(head);
 assert.ok(packed);
 assert.deepEqual(m.verifyCompactAudioHead(packed,roomId,sourceKey,now),head);
 assert.equal(m.packAudioHead({...head,state:'ended'}),undefined);
 // A new unrepresented field must use the original wire, even if a future
 // v1 validator starts to permit that field.
 assert.equal(m.packAudioHead({...head,extra:'future'}),undefined);
});
