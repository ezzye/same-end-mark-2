import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';

const built=await build({stdin:{contents:`
 export {createSourceIdentity,randomKey} from './src/authority';
 export {signClipCard,validateClipCard,CLIP_MANIFEST_MIME} from './src/clip-contract';
 export {signClipRenditionCard,validateClipRenditionCard,validateClipRenditionManifest,validateClipRenditionFamily} from './src/clip-rendition-contract';
 export {buildObjectInfo} from './src/object-integrity';
 export {verifyPlayedClip} from './checks/verified-clip-playback';`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const api=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const digest=(algorithm,bytes)=>createHash(algorithm).update(bytes).digest('hex');
const descriptor=async(bytes,attrs)=>{const info=await api.buildObjectInfo(bytes);return {...attrs,lengthBytes:bytes.length,infoHash:digest('sha1',info.info),sha256:digest('sha256',bytes)}};
const makeManifestDescriptor=bytes=>descriptor(bytes,{kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:api.CLIP_MANIFEST_MIME,codecConfigId:'clip-manifest/1'});
const unsigned=card=>{const {signature,...rest}=card;return rest};
async function fixture(alterManifest=()=>{}){
 const identity=await api.createSourceIdentity(),now=Date.now(),roomId='room',sourceKey=identity.publicKey,expiresAtMs=now+120000;
 const parent=await api.signClipCard({type:'clip-card',version:'semk2-clip/1',roomId,sourceKey,clipId:api.randomKey(),caption:'Moment',issuedAtMs:now-1000,expiresAtMs,durationMs:1000,totalBytes:1000000,objectCount:2,manifest:{kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:api.CLIP_MANIFEST_MIME,codecConfigId:'clip-manifest/1',lengthBytes:100,infoHash:'a'.repeat(40),sha256:'b'.repeat(64)}},identity.privateKey);
 const clipId=api.randomKey(),mime='video/mp4; codecs="avc1.42E01E, mp4a.40.2"',common={track:'muxed',mime,codecConfigId:'config'};
 const objects=[await descriptor(Uint8Array.of(1,2,3),{...common,kind:'init',sequence:0,mediaStartMs:0,durationMs:0}),await descriptor(Uint8Array.of(4,5,6,7),{...common,kind:'media',sequence:1,mediaStartMs:0,durationMs:1000})];
 const manifest={version:'semk2-clip-manifest/1',roomId,sourceKey,clipId,objects};alterManifest(manifest);
 const bytes=new TextEncoder().encode(JSON.stringify(manifest)),md=await makeManifestDescriptor(bytes);
 const child=await api.signClipCard({type:'clip-card',version:'semk2-clip/1',roomId,sourceKey,clipId,caption:parent.caption,issuedAtMs:now,expiresAtMs,durationMs:1000,totalBytes:7,objectCount:2,manifest:md},identity.privateKey);
 const input={type:'clip-rendition-card',version:'semk2-clip-rendition/1',roomId,sourceKey,parentClipId:parent.clipId,parentSignature:parent.signature,parentManifestSha256:parent.manifest.sha256,rendition:'small-video/1',issuedAtMs:now,expiresAtMs,child};
 const envelope=await api.signClipRenditionCard(input,identity.privateKey,parent,now);
 return {identity,now,roomId,sourceKey,parent,child,input,envelope,bytes,manifest};
}
const validate=f=>api.validateClipRenditionCard(f.envelope,f.roomId,f.sourceKey,f.parent,f.now);

test('signed parent and child bind a separate smaller rendition and verified manifest',async()=>{
 const f=await fixture(),original=JSON.stringify(f.parent),card=validate(f);
 assert(Object.isFrozen(card));assert(Object.isFrozen(card.child));assert(Object.isFrozen(card.child.manifest));
 const manifest=await api.validateClipRenditionManifest(f.bytes,card,f.roomId,f.sourceKey,f.parent,f.now);
 assert.deepEqual(manifest,f.manifest);assert(Object.isFrozen(manifest.objects));assert(Object.isFrozen(manifest.objects[0]));
 assert.deepEqual(api.validateClipCard(f.parent,f.roomId,f.sourceKey,f.now),f.parent);assert.equal(JSON.stringify(f.parent),original);
});

test('binding and both signatures reject cross-room, cross-source, parent and child tampering',async()=>{
 const f=await fixture(),other=await api.createSourceIdentity();
 assert.throws(()=>api.validateClipRenditionCard(f.envelope,'other',f.sourceKey,f.parent,f.now));
 assert.throws(()=>api.validateClipRenditionCard(f.envelope,f.roomId,other.publicKey,f.parent,f.now));
 for(const patch of [{parentClipId:api.randomKey()},{parentSignature:'A'.repeat(86)},{parentManifestSha256:'c'.repeat(64)},{rendition:'other'},{version:'semk2-clip-rendition/2'},{signature:'A'.repeat(86)},{child:{...f.child,caption:'forged'}}])assert.throws(()=>api.validateClipRenditionCard({...f.envelope,...patch},f.roomId,f.sourceKey,f.parent,f.now));
 const swapped=await api.signClipCard({...unsigned(f.child),clipId:api.randomKey()},f.identity.privateKey);
 assert.throws(()=>api.validateClipRenditionCard({...f.envelope,child:swapped},f.roomId,f.sourceKey,f.parent,f.now));
 const changedParent=await api.signClipCard({...unsigned(f.parent),caption:'Replacement'},f.identity.privateKey);
 assert.throws(()=>api.validateClipRenditionCard(f.envelope,f.roomId,f.sourceKey,changedParent,f.now));
 await assert.rejects(api.signClipRenditionCard(f.input,other.privateKey,f.parent,f.now));
});

test('signed child must have distinct identity, parent caption and expiry, valid times and smaller bounded cost',async()=>{
 const f=await fixture(),p=f.parent;
 const invalid=[{clipId:p.clipId},{caption:'Other'},{expiresAtMs:p.expiresAtMs-1},{issuedAtMs:p.issuedAtMs-1},{durationMs:p.durationMs+251},{totalBytes:p.totalBytes+p.manifest.lengthBytes-f.child.manifest.lengthBytes},{totalBytes:2*1024*1024-f.child.manifest.lengthBytes+1}];
 for(const patch of invalid){const child=await api.signClipCard({...unsigned(f.child),...patch},f.identity.privateKey);await assert.rejects(api.signClipRenditionCard({...f.input,child},f.identity.privateKey,p,f.now));}
 for(const patch of [{issuedAtMs:f.now-1},{issuedAtMs:f.now+60001},{expiresAtMs:p.expiresAtMs-1},{parentClipId:api.randomKey()}])await assert.rejects(api.signClipRenditionCard({...f.input,...patch},f.identity.privateKey,p,f.now));
 const bigParent=await api.signClipCard({...unsigned(p),totalBytes:3*1024*1024},f.identity.privateKey);
 const boundedChild=await api.signClipCard({...unsigned(f.child),totalBytes:2*1024*1024-f.child.manifest.lengthBytes},f.identity.privateKey);
 const bounded={...f.input,parentSignature:bigParent.signature,child:boundedChild};
 await assert.doesNotReject(api.signClipRenditionCard(bounded,f.identity.privateKey,bigParent,f.now));
 const tooBig=await api.signClipCard({...unsigned(boundedChild),totalBytes:boundedChild.totalBytes+1},f.identity.privateKey);
 await assert.rejects(api.signClipRenditionCard({...bounded,child:tooBig},f.identity.privateKey,bigParent,f.now));
 assert.throws(()=>api.validateClipRenditionCard(f.envelope,f.roomId,f.sourceKey,p,p.expiresAtMs));
});

test('exact schema rejects extra/missing keys, non-data properties, symbols and mutation',async()=>{
 const f=await fixture();for(const bad of [{...f.envelope,extra:1},Object.fromEntries(Object.entries(f.envelope).filter(([key])=>key!=='child')),{...f.envelope,[Symbol('extra')]:1},{...f.envelope,child:{...f.child,manifest:{...f.child.manifest,extra:1}}}])assert.throws(()=>api.validateClipRenditionCard(bad,f.roomId,f.sourceKey,f.parent,f.now));
 const customProto=Object.assign(Object.create({}),f.envelope);assert.throws(()=>api.validateClipRenditionCard(customProto,f.roomId,f.sourceKey,f.parent,f.now));
 const getter={...f.envelope};Object.defineProperty(getter,'parentClipId',{enumerable:true,get(){throw Error('accessor called')}});assert.throws(()=>api.validateClipRenditionCard(getter,f.roomId,f.sourceKey,f.parent,f.now),/shape/);
 const copy=structuredClone(f.input),parentCopy=structuredClone(f.parent),promise=api.signClipRenditionCard(copy,f.identity.privateKey,parentCopy,f.now);copy.child.caption='mutated';copy.child.manifest.sha256='0'.repeat(64);parentCopy.manifest.sha256='0'.repeat(64);
 const signed=await promise;assert.equal(signed.child.caption,f.parent.caption);assert.notEqual(signed.child.manifest.sha256,copy.child.manifest.sha256);assert.doesNotThrow(()=>api.validateClipRenditionCard(signed,f.roomId,f.sourceKey,f.parent,f.now));
});

test('manifest bytes and existing object, sequence, count and timing rules are enforced',async()=>{
 const good=await fixture(),changed=good.bytes.slice();changed[changed.length-1]^=1;
 await assert.rejects(api.validateClipRenditionManifest(changed,good.envelope,good.roomId,good.sourceKey,good.parent,good.now));
 for(const alter of [m=>{m.objects[1].sequence=2},m=>{m.objects[1].mediaStartMs=500},m=>{m.objects[1].durationMs=10},m=>{m.objects.pop()},m=>{m.objects[1].infoHash=m.objects[0].infoHash},m=>{m.clipId=api.randomKey()}]){
  const f=await fixture(alter);await assert.rejects(api.validateClipRenditionManifest(f.bytes,f.envelope,f.roomId,f.sourceKey,f.parent,f.now));
 }
});

test('manifest snapshot ignores subclass copy overrides and survives caller mutation',async()=>{
 const f=await fixture();
 class AliasingBytes extends Uint8Array {
  slice(){return this}
  [Symbol.iterator](){throw Error('Caller iterator must not run')}
 }
 const source=new AliasingBytes(f.bytes.length);
 Uint8Array.prototype.set.call(source,f.bytes);
 const result=api.validateClipRenditionManifest(source,f.envelope,f.roomId,f.sourceKey,f.parent,f.now);
 source[0]^=1;
 assert.deepEqual(await result,f.manifest);
 const misleading=new Uint8Array(f.bytes);
 Object.defineProperty(misleading,'length',{value:f.bytes.length+1});
 assert.deepEqual(await api.validateClipRenditionManifest(misleading,f.envelope,f.roomId,f.sourceKey,f.parent,f.now),f.manifest);
 await assert.rejects(api.validateClipRenditionManifest(new Proxy(new Uint8Array(f.bytes),{}),f.envelope,f.roomId,f.sourceKey,f.parent,f.now));
 if(typeof SharedArrayBuffer==='function'){
  const shared=new Uint8Array(new SharedArrayBuffer(f.bytes.length));shared.set(f.bytes);
  await assert.rejects(api.validateClipRenditionManifest(shared,f.envelope,f.roomId,f.sourceKey,f.parent,f.now));
 }
});


test('played asset requires signed family, exact manifest and media, and all requests',async()=>{
 const f=await fixture(),bytes=Uint8Array.of(1,2,3,4,5,6,7),requests=[f.child.manifest.infoHash,...f.manifest.objects.map(x=>x.infoHash)];
 const input={parent:f.parent,envelopes:[f.envelope],room:f.roomId,source:f.sourceKey,bytes,manifests:[f.bytes],requests};
 const verified=await api.verifyPlayedClip(input);assert.equal(verified.assetId,f.child.clipId);assert.deepEqual(verified.hashes,requests);
 await assert.rejects(api.verifyPlayedClip({...input,bytes:Uint8Array.of(1,2,3,4,5,6,8)}));
 const badManifest=f.bytes.slice();badManifest[badManifest.length-2]^=1;
 await assert.rejects(api.verifyPlayedClip({...input,manifests:[badManifest]}));
 await assert.rejects(api.verifyPlayedClip({...input,requests:requests.slice(1)}));
 const forged=structuredClone(f.envelope);forged.child.clipId=api.randomKey();
 await assert.rejects(api.verifyPlayedClip({...input,envelopes:[forged]}));
 const wrongParent=await api.signClipCard({...unsigned(f.parent),clipId:api.randomKey()},f.identity.privateKey);
 await assert.rejects(api.verifyPlayedClip({...input,parent:wrongParent}));
 const original=await api.signClipCard({...unsigned(f.child),clipId:f.child.clipId},f.identity.privateKey);
 assert.equal((await api.verifyPlayedClip({...input,parent:original,envelopes:[]})).assetId,original.clipId);
});


test('v2 signed video profile is parent-bound, bounded and rejects tampering',async()=>{
 const f=await fixture();
 const {rendition,version,...rest}=f.input;
 const value={...rest,version:'semk2-clip-rendition/2',rendition:'video-ladder/2',profile:{name:'tiny',width:320,height:180,frameRate:15,codec:'avc1'}};
 const envelope=await api.signClipRenditionCard(value,f.identity.privateKey,f.parent,f.now);
 assert.equal(api.validateClipRenditionCard(envelope,f.roomId,f.sourceKey,f.parent,f.now).profile.name,'tiny');
 await api.validateClipRenditionManifest(f.bytes,envelope,f.roomId,f.sourceKey,f.parent,f.now);
 for(const profile of [{...value.profile,width:321},{...value.profile,frameRate:16},{...value.profile,codec:'vp9'},{...value.profile,name:'audio'},{...value.profile,extra:true}]){
  await assert.rejects(api.signClipRenditionCard({...value,profile},f.identity.privateKey,f.parent,f.now));
  assert.throws(()=>api.validateClipRenditionCard({...envelope,profile},f.roomId,f.sourceKey,f.parent,f.now));
 }
 assert.throws(()=>api.validateClipRenditionCard({...envelope,profile:{...value.profile,width:300}},f.roomId,f.sourceKey,f.parent,f.now));
 assert.throws(()=>api.validateClipRenditionCard(envelope,'other',f.sourceKey,f.parent,f.now));
 const other=await api.createSourceIdentity();
 assert.throws(()=>api.validateClipRenditionCard(envelope,f.roomId,other.publicKey,f.parent,f.now));
 const {signature:ignored,...original}=f.parent;const otherParent=await api.signClipCard({...original,sourceKey:other.publicKey},other.privateKey);
 assert.throws(()=>api.validateClipRenditionCard(envelope,f.roomId,other.publicKey,otherParent,f.now));
});


test('v2 family is limited to three unique immutable slots and child identities',async()=>{
 const f=await fixture(),{rendition,version,...rest}=f.input;
 const tiny=await api.signClipRenditionCard({...rest,version:'semk2-clip-rendition/2',rendition:'video-ladder/2',profile:{name:'tiny',width:320,height:180,frameRate:15,codec:'avc1'}},f.identity.privateKey,f.parent,f.now);
 assert.equal(api.validateClipRenditionFamily([tiny],f.roomId,f.sourceKey,f.parent,f.now).length,1);
 assert.throws(()=>api.validateClipRenditionFamily([tiny,tiny],f.roomId,f.sourceKey,f.parent,f.now));
 assert.throws(()=>api.validateClipRenditionFamily([tiny,tiny,tiny,tiny],f.roomId,f.sourceKey,f.parent,f.now));
 const small=await api.signClipRenditionCard({...rest,version:'semk2-clip-rendition/2',rendition:'video-ladder/2',profile:{name:'small',width:640,height:360,frameRate:30,codec:'avc1'}},f.identity.privateKey,f.parent,f.now);
 assert.throws(()=>api.validateClipRenditionFamily([f.envelope,small],f.roomId,f.sourceKey,f.parent,f.now));
 assert.throws(()=>api.validateClipRenditionFamily([tiny,small],f.roomId,f.sourceKey,f.parent,f.now));
});

test('v2 signed exact MIME binds the verified manifest and detects forgery',async()=>{
 const f=await fixture(),{rendition,version,...rest}=f.input,mime=f.manifest.objects[0].mime;
 const profile={name:'tiny',width:320,height:180,frameRate:15,codec:'avc1',mime};
 const value={...rest,version:'semk2-clip-rendition/2',rendition:'video-ladder/2',profile};
 const envelope=await api.signClipRenditionCard(value,f.identity.privateKey,f.parent,f.now);
 assert.equal(api.validateClipRenditionCard(envelope,f.roomId,f.sourceKey,f.parent,f.now).profile.mime,mime);
 await api.validateClipRenditionManifest(f.bytes,envelope,f.roomId,f.sourceKey,f.parent,f.now);
 const altered='video/mp4; codecs="avc1.4D401E"';
 assert.throws(()=>api.validateClipRenditionCard({...envelope,profile:{...profile,mime:altered}},f.roomId,f.sourceKey,f.parent,f.now),/signature/);
 const mismatched=await api.signClipRenditionCard({...value,profile:{...profile,mime:altered}},f.identity.privateKey,f.parent,f.now);
 await assert.rejects(api.validateClipRenditionManifest(f.bytes,mismatched,f.roomId,f.sourceKey,f.parent,f.now),/MIME mismatch/);
 for(const bad of ['video/webm; codecs="vp9"','video/mp4',undefined])await assert.rejects(api.signClipRenditionCard({...value,profile:{...profile,mime:bad}},f.identity.privateKey,f.parent,f.now));
});
