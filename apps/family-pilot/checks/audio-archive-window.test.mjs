import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {build} from 'esbuild';
globalThis.crypto ??= webcrypto;
const built = await build({stdin:{contents:`
 export {createRetainedProgrammeAudio} from './src/retained-programme-audio';
 export {createRetainedAudioReceiver} from './src/retained-audio-receiver';
 export {createSharedRetainedBudget} from './src/shared-retained-budget';
 export {signArchiveRecord,archiveRecordDescriptors} from './src/audio-archive-contract';
 export {buildObjectInfo} from './src/object-integrity';
 export {signAudioRenditionHead} from './src/live-audio-rendition-contract';
`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createRetainedProgrammeAudio,createRetainedAudioReceiver,createSharedRetainedBudget,signArchiveRecord,archiveRecordDescriptors,buildObjectInfo,signAudioRenditionHead} = await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const pair=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
const sourceKey=Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url');
const map={timescale:48000,movieTimescale:1000,editMediaTimeTicks:0,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:48000};
const group={recordingId:'R'.repeat(43),epochId:'R'.repeat(43),profile:'aac96'};
const digest=async (alg,data)=>Buffer.from(await crypto.subtle.digest(alg,data)).toString('hex');
async function payload(n){const bytes=new Uint8Array(100).fill(n);const {info}=await buildObjectInfo(bytes);return {bytes,hash:await digest('SHA-1',info),sha:await digest('SHA-256',bytes)}}
const assets=await Promise.all([0,1,2,3,4].map(payload));
const init=[100,assets[0].hash,assets[0].sha];
const common={version:1,roomId:'room',sourceKey,group,policy:{roomExpiresAtMs:1,forward:'members-until-expiry'},map,init};
const tuple=n=>[n,(n-1)*48000,48000,100,assets[n].hash,assets[n].sha];
const records=await Promise.all([1,2,3,4].map(n=>signArchiveRecord({...common,type:'same-end-audio-archive',media:[tuple(n)]},pair.privateKey)));
const terminal=await signArchiveRecord({...common,type:'same-end-audio-archive-terminal',final:tuple(3),state:'ended'},pair.privateKey);
const obj=(record,kind)=>({descriptor:archiveRecordDescriptors(record)[kind],bytes:assets[kind==='init'?0:archiveRecordDescriptors(record).media.sequence].bytes});
const make=extra=>createRetainedProgrammeAudio({roomId:'room',sourceKey,maxBytes:65536,maxEntries:64,maxDurationSeconds:3600,now:()=>999999,...extra});
const window12=()=>({records:[records[0],records[1]],objects:[obj(records[0],'init'),obj(records[0],'media'),obj(records[1],'media')],cursor:1.2,localOwnerCurrent:()=>true});
test('verified local restore retains cursor and cannot authorise peer fetch or append',async()=>{
 const x=make();const r=await x.importArchiveWindow(window12());assert.equal(r.cursor,1.2);assert.equal(x.currentHead().expiresAtMs,0);assert.equal(x.status().nextSequence,3);assert.equal(x.replayPlan().firstSequence,1);await assert.rejects(x.append(3,assets[3].bytes),/authorized/);assert.throws(()=>x.claimIncoming(3));x.close();
});
test('fresh receiver import does not call network and can extend without moving cursor',async()=>{
 let fetched=0;const receiver=createRetainedAudioReceiver({ledger:{roomId:'room',sourceKey,maxBytes:65536,maxEntries:64,maxDurationSeconds:3600,now:()=>999999},fetch:async()=>{fetched++;throw Error('unexpected')}});
 await receiver.importArchiveWindow(window12());await receiver.importArchiveWindow({records:[records[1],records[2]],objects:[obj(records[2],'media')],localOwnerCurrent:()=>true});assert.equal(receiver.status().ledger.cursor,1.2);assert.equal(receiver.status().ledger.receivedEdge,3);receiver.tick();await receiver.whenSettled();assert.equal(fetched,0);receiver.close();
});
test('invalid proof, byte hash, scope, map and missing preroll roll back',async()=>{
 for(const change of [w=>w.records[0]={...w.records[0],roomId:'wrong'},w=>w.records[0]={...w.records[0],signature:'A'.repeat(86)},w=>w.objects[1]={...w.objects[1],bytes:new Uint8Array(100)},w=>w.records[1]={...w.records[1],map:{...map,firstPtsTicks:1}},w=>{w.records=[records[1]];w.objects=[obj(records[1],'init'),obj(records[1],'media')]}]){
  const x=make(),before=x.status(),w=window12();change(w);await assert.rejects(x.importArchiveWindow(w));assert.deepEqual(x.status(),before);x.close();
 }
});
test('terminal end and exact boundary require valid predecessor',async()=>{
 const x=make();const r=await x.importArchiveWindow({records:[records[1],records[2],terminal],objects:[obj(records[1],'init'),obj(records[1],'media'),obj(records[2],'media')],cursor:3,localOwnerCurrent:()=>true});assert.equal(r.ended,true);assert.equal(x.status().cursor,3);x.close();
 const y=make();const v=window12();v.cursor=1;const result=await y.importArchiveWindow(v);assert.equal(result.cursor,1);assert.equal(y.replayPlan().firstSequence,1);y.close();
});
test('owner revocation while hashing and shared-budget admission fail atomically',async()=>{
 const pool=createSharedRetainedBudget();const x=make({sharedBudget:pool});let calls=0;const w=window12();w.localOwnerCurrent=()=>++calls<2;const before=x.status();await assert.rejects(x.importArchiveWindow(w),/owner/);assert.deepEqual(x.status(),before);assert.equal(pool.status().bytes,0);x.close();
 const pool2=createSharedRetainedBudget();const holder=pool2.account();pool2.replace([{account:holder,bytes:64*1024*1024-1024,entries:0}]);const y=make({sharedBudget:pool2});await assert.rejects(y.importArchiveWindow(window12()),/capacity/i);assert.equal(y.status().entries,0);y.close();pool2.close(holder);
});
test('a later terminal seal may complete the already verified tail without extra bytes',async()=>{
 const x=make();await x.importArchiveWindow(window12());await x.importArchiveWindow({records:[records[2]],objects:[obj(records[2],'media')],localOwnerCurrent:()=>true});
 const r=await x.importArchiveWindow({records:[records[2],terminal],objects:[],localOwnerCurrent:()=>true});assert.equal(r.receivedEdge,3);assert.equal(r.ended,false);assert.equal(x.status().cursor,1.2);x.close();
});
test('separate signed policy or group cannot be spliced into existing recording',async()=>{
 const x=make();await x.importArchiveWindow(window12());const changed=await signArchiveRecord({...common,policy:{...common.policy,roomExpiresAtMs:2},type:'same-end-audio-archive',media:[tuple(3)]},pair.privateKey);
 const before=x.status();await assert.rejects(x.importArchiveWindow({records:[changed],objects:[obj(changed,'media')],localOwnerCurrent:()=>true}),/policy/);assert.deepEqual(x.status(),before);x.close();
});

test('fresh subsequent head authorises only its current descriptors after local import',async()=>{
 const x=make();await x.importArchiveWindow(window12());
 const head=await signAudioRenditionHead({type:'live-audio-rendition-head',version:2,roomId:'room',sourceKey,recordingId:group.recordingId,epochId:group.epochId,profile:'aac96',sequence:1,issuedAtMs:999999,expiresAtMs:1009999,state:'running',map,init,media:[tuple(2),tuple(3)]},pair.privateKey);
 x.acceptHead(head);await x.append(3,assets[3].bytes);assert.equal(x.status().receivedEdge,3);assert.equal(x.status().cursor,1.2);x.close();
});
test('short final media is accepted only with matching signed terminal and cannot extend',async()=>{
 const envelope={maxBytesPerSecond:32768,burstBytes:8192,minFragmentSeconds:.5,allowTerminalShortFragment:true,maxFragmentBytes:512*1024};
 const short=[3,96000,12000,100,assets[3].hash,assets[3].sha];
 const media=await signArchiveRecord({...common,type:'same-end-audio-archive',media:[short]},pair.privateKey);
 const final=await signArchiveRecord({...common,type:'same-end-audio-archive-terminal',final:short,state:'ended'},pair.privateKey);
 const input={records:[records[1],media],objects:[obj(records[1],'init'),obj(records[1],'media'),obj(media,'media')],cursor:2.1,localOwnerCurrent:()=>true};
 const x=make({sourceEnvelope:envelope});await assert.rejects(x.importArchiveWindow(input),/terminal/);assert.equal(x.status().entries,0);
 await x.importArchiveWindow({...input,records:[...input.records,final]});const before=x.status();await assert.rejects(x.importArchiveWindow({records:[records[3]],objects:[obj(records[3],'media')],localOwnerCurrent:()=>true}));assert.deepEqual(x.status(),before);x.close();
});
test('snapshots cursor and owner callback before asynchronous hashing',async()=>{
 const x=make(),w=window12(),original=crypto.subtle.digest.bind(crypto.subtle);let release,startedResolve;
 const started=new Promise(resolve=>{startedResolve=resolve});const held=new Promise(resolve=>{release=resolve});let blocked=false;
 crypto.subtle.digest=async (...args)=>{if(!blocked){blocked=true;startedResolve();await held}return original(...args)};
 try {const pending=x.importArchiveWindow(w);await started;w.cursor=1.9;w.localOwnerCurrent=()=>false;release();const r=await pending;assert.equal(r.cursor,1.2);assert.equal(x.status().cursor,1.2)} finally {release?.();crypto.subtle.digest=original;x.close()}
});
test('short archive object needs signed terminal even without an optional source envelope',async()=>{
 const short=[2,48000,12000,100,assets[2].hash,assets[2].sha];
 const media=await signArchiveRecord({...common,type:'same-end-audio-archive',media:[short]},pair.privateKey);
 const x=make(),before=x.status();await assert.rejects(x.importArchiveWindow({records:[records[0],media],objects:[obj(records[0],'init'),obj(records[0],'media'),obj(media,'media')],cursor:1.1,localOwnerCurrent:()=>true}),/short fragment lacks terminal/);assert.deepEqual(x.status(),before);x.close();
});
test('archive continuation cannot extend an observed or accepted live terminal',async()=>{
 const signed=await signAudioRenditionHead({type:'live-audio-rendition-head',version:2,roomId:'room',sourceKey,recordingId:group.recordingId,epochId:group.epochId,profile:'aac96',sequence:1,issuedAtMs:999999,expiresAtMs:1009999,state:'ended',map,init,media:[tuple(1),tuple(2)]},pair.privateKey);
 for (const observe of [true,false]) {const x=make();await x.importArchiveWindow(window12());if(observe)x.observeTerminal(signed);else x.acceptHead(signed);const before=x.status();await assert.rejects(x.importArchiveWindow({records:[records[2]],objects:[obj(records[2],'media')],localOwnerCurrent:()=>true}),/prior terminal/);assert.deepEqual(x.status(),before);x.close()}
});
test('archive continuation cannot extend a previously observed short live tail',async()=>{
 const envelope={maxBytesPerSecond:32768,burstBytes:8192,minFragmentSeconds:.5,allowTerminalShortFragment:true,maxFragmentBytes:512*1024};
 const short=[3,96000,12000,100,assets[3].hash,assets[3].sha];
 const signed=await signAudioRenditionHead({type:'live-audio-rendition-head',version:2,roomId:'room',sourceKey,recordingId:group.recordingId,epochId:group.epochId,profile:'aac96',sequence:1,issuedAtMs:999999,expiresAtMs:1009999,state:'running',map,init,media:[tuple(1),tuple(2),short]},pair.privateKey);
 const x=make({sourceEnvelope:envelope});x.acceptHead(signed);const before=x.status();await assert.rejects(x.importArchiveWindow({records:[records[3]],objects:[obj(records[3],'media')],localOwnerCurrent:()=>true}),/prior short/);assert.deepEqual(x.status(),before);x.close();
});
test('signed archive terminal contradicting an observed terminal fails without mutation',async()=>{
 const head=await signAudioRenditionHead({type:'live-audio-rendition-head',version:2,roomId:'room',sourceKey,recordingId:group.recordingId,epochId:group.epochId,profile:'aac96',sequence:1,issuedAtMs:999999,expiresAtMs:1009999,state:'ended',map,init,media:[tuple(1),tuple(2)]},pair.privateKey);
 const contradictory=await signArchiveRecord({...common,type:'same-end-audio-archive-terminal',final:tuple(2),state:'error'},pair.privateKey);
 const x=make();await x.importArchiveWindow(window12());x.observeTerminal(head);const before=x.status();
 await assert.rejects(x.importArchiveWindow({records:[records[1],contradictory],objects:[],localOwnerCurrent:()=>true}),/terminal conflicts/);assert.deepEqual(x.status(),before);x.close();
});
