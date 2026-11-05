import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto,createHash} from 'node:crypto';
import {build} from 'esbuild';
Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
const built=await build({stdin:{contents:"export {createClipRoom} from './src/clip-room';export {createSourceIdentity} from './src/authority';export {buildObjectInfo} from './src/object-integrity';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createClipRoom,createSourceIdentity,buildObjectInfo}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const hash=(algorithm,bytes)=>createHash(algorithm).update(bytes).digest('hex');
async function fixture(){
 const identity=await createSourceIdentity(),cache=new Map();let gate;
 const engine={async put(input){const bytes=input.bytes,descriptor={...input,lengthBytes:bytes.length,infoHash:hash('sha1',(await buildObjectInfo(bytes)).info),sha256:hash('sha256',bytes)};delete descriptor.bytes;cache.set(descriptor.infoHash,{descriptor,bytes});if(gate)await gate();return descriptor},has:id=>cache.has(id),drop:id=>cache.delete(id)};
 const room=createClipRoom();room.attach({roomId:'room',sourceKey:identity.publicKey,privateKey:identity.privateKey,engine,current:()=>true,peers:()=>[],send:()=>true,canForward:()=>true,changed(){}});
 const part=(kind,sequence,bytes)=>({kind,track:'muxed',sequence,mediaStartMs:0,durationMs:sequence?2000:0,mime:'video/mp4; codecs="avc1.42E01E, mp4a.40.2"',codecConfigId:'test',bytes:Uint8Array.from(bytes)});
 const card=await room.publish('Manual caption',[part('init',0,[1,2]),part('media',1,[3,4,5])],2000,new AbortController().signal);
 return {room,cache,card};
}
test('audio input revalidates the exact manifest and all retained bytes before local decode',async()=>{
 const f=await fixture(),input=await f.room.audioInput(f.card.clipId,new AbortController().signal);
 assert.equal(input.card.signature,f.card.signature);assert.deepEqual(input.parts.map(b=>[...b]),[[1,2],[3,4,5]]);
 input.parts[1][0]^=1;
 await assert.rejects(f.room.audioInput(f.card.clipId,new AbortController().signal),/integrity/);
 assert.equal(f.room.list()[0].caption,'Manual caption');
});
test('changed manifest, cancelled session and expired clip cannot provide caption audio',async()=>{
 const changed=await fixture();changed.cache.get(changed.card.manifest.infoHash).bytes[0]^=1;
 await assert.rejects(changed.room.audioInput(changed.card.clipId,new AbortController().signal),/integrity/);
 const cancelled=await fixture(),abort=new AbortController();abort.abort();
 await assert.rejects(cancelled.room.audioInput(cancelled.card.clipId,abort.signal));
 const detached=await fixture();detached.room.detach();await assert.rejects(detached.room.audioInput(detached.card.clipId,new AbortController().signal));
 const expired=await fixture(),now=Date.now;try{Date.now=()=>expired.card.expiresAtMs;await assert.rejects(expired.room.audioInput(expired.card.clipId,new AbortController().signal))}finally{Date.now=now}
});

test('local-only clip retrieval never falls back to a peer after the copy is absent',async()=>{
 const source=await fixture();let fetches=0;const receiver=createClipRoom();receiver.attach({roomId:'room',sourceKey:source.card.sourceKey,engine:{fetch:async()=>{fetches++;throw Error('peer fetch')}},current:()=>true,peers:()=>['peer'],send:()=>true,canForward:()=>false,changed(){}});
 assert(receiver.receive('peer',JSON.stringify(source.card)));receiver.receive('peer',JSON.stringify({type:'clip-have',clipIds:[source.card.clipId]}));
 await assert.rejects(receiver.download(source.card.clipId,new AbortController().signal,undefined,true),/Local clip copy unavailable/);assert.equal(fetches,0);
 const bytes=await source.room.download(source.card.clipId,new AbortController().signal,undefined,true);assert.deepEqual(bytes.map(b=>[...b]),[[1,2],[3,4,5]]);receiver.clear();source.room.clear();
});
test('remote progress counts only new peer-verified pieces, never cached object completion',async()=>{
 const f=await fixture(),reports=[],receiver=createClipRoom();let mediaIndex=0,late;
 const engine={has:()=>true,drop(){},async fetch(d,_suppliers,_signal,onProgress){const item=f.cache.get(d.infoHash);assert(item);if(d.mime.startsWith('video/')){mediaIndex++;if(mediaIndex===2){onProgress({verifiedBytes:1,totalBytes:d.lengthBytes});onProgress({verifiedBytes:1,totalBytes:d.lengthBytes});onProgress({verifiedBytes:2,totalBytes:d.lengthBytes});late=onProgress}}return item.bytes.slice()}};
 receiver.attach({roomId:'room',sourceKey:f.card.sourceKey,engine,current:()=>true,peers:()=>['peer'],send:()=>true,canForward:()=>false,changed(){}});receiver.receive('peer',JSON.stringify(f.card));receiver.receive('peer',JSON.stringify({type:'clip-have',clipIds:[f.card.clipId]}));await receiver.download(f.card.clipId,new AbortController().signal,p=>reports.push(p));
 assert.deepEqual(reports.map(p=>[p.verifiedBytes,p.remoteVerifiedBytes]),[[2,0],[3,1],[4,2],[5,2]]);late({verifiedBytes:3,totalBytes:3});assert.equal(reports.length,4);receiver.clear();f.room.clear();
});
