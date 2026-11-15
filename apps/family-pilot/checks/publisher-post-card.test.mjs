import test from 'node:test';import assert from 'node:assert/strict';import {webcrypto} from 'node:crypto';import {build} from 'esbuild';
Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
const built=await build({stdin:{contents:"export * from './src/publisher-post-card';export {signClipCard} from './src/clip-contract';export {createSourceIdentity,randomKey} from './src/authority';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {publisherPostCardDigest,validateCommittedPublisherCard,signClipCard,createSourceIdentity,randomKey}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
async function fixture(lifetime=120000){const identity=await createSourceIdentity(),now=Date.now(),room='room',expiresAtMs=now+lifetime,card=await signClipCard({type:'clip-card',version:'semk2-clip/1',roomId:room,sourceKey:identity.publicKey,clipId:randomKey(),caption:'A source moment',issuedAtMs:now,expiresAtMs,durationMs:2000,totalBytes:5,objectCount:2,manifest:{kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'application/vnd.same-end.clip+json',codecConfigId:'clip-manifest/1',lengthBytes:100,infoHash:'a'.repeat(40),sha256:'b'.repeat(64)}},identity.privateKey);const entry={member:'a'.repeat(64),sourceKey:identity.publicKey,generation:1,clipId:card.clipId,cardSha256:await publisherPostCardDigest(card),expiresAtMs,committedAtMs:now};return {identity,now,room,expiresAtMs,card,entry}}
test('only the exact signed card bound to authenticated metadata is accepted',async()=>{const f=await fixture(),valid=await validateCommittedPublisherCard(f.card,f.entry,f.room,f.expiresAtMs,f.now);assert.deepEqual(valid,f.card);assert.notEqual(valid,f.card);for(const card of [{...f.card,caption:'altered'},{...f.card,signature:'A'.repeat(86)},{...f.card,clipId:randomKey()},{...f.card,sourceKey:(await createSourceIdentity()).publicKey}])await assert.rejects(validateCommittedPublisherCard(card,f.entry,f.room,f.expiresAtMs,f.now));await assert.rejects(validateCommittedPublisherCard(f.card,{...f.entry,cardSha256:'c'.repeat(64)},f.room,f.expiresAtMs,f.now),/mismatch/);await assert.rejects(validateCommittedPublisherCard(f.card,{...f.entry,clipId:randomKey()},f.room,f.expiresAtMs,f.now),/mismatch/);await assert.rejects(validateCommittedPublisherCard(f.card,f.entry,'different',f.expiresAtMs,f.now));await assert.rejects(validateCommittedPublisherCard(f.card,f.entry,f.room,f.expiresAtMs,f.expiresAtMs),/metadata/)});
test('asynchronous verification returns owned immutable-by-alias data',async()=>{const f=await fixture(),pending=validateCommittedPublisherCard(f.card,f.entry,f.room,f.expiresAtMs,f.now);f.card.caption='Changed while hashing';const result=await pending;assert.equal(result.caption,'A source moment')});

test('even a different valid card signed by the same publisher cannot reuse a committed digest',async()=>{
 const f=await fixture(),{signature,...unsigned}=f.card,other=await signClipCard({...unsigned,caption:'A different authorised-looking moment'},f.identity.privateKey);
 await assert.rejects(validateCommittedPublisherCard(other,f.entry,f.room,f.expiresAtMs,f.now),/mismatch/);
 const reordered=Object.fromEntries(Object.entries(f.card).reverse());assert.equal(await publisherPostCardDigest(reordered),f.entry.cardSha256);
});

test('expired, future-committed or invalid-clock entries never authorise a card',async()=>{
 const f=await fixture();await assert.rejects(validateCommittedPublisherCard(f.card,{...f.entry,committedAtMs:f.now+1},f.room,f.expiresAtMs,f.now),/metadata/);
 await assert.rejects(validateCommittedPublisherCard(f.card,f.entry,f.room,f.expiresAtMs,NaN),/metadata/);
 await assert.rejects(validateCommittedPublisherCard(f.card,{...f.entry,expiresAtMs:f.expiresAtMs+1},f.room,f.expiresAtMs,f.now),/metadata/);
});

test('metadata mutation while digest is pending cannot turn a mismatch into an accepted card',async()=>{
 const f=await fixture(),bad={...f.entry,cardSha256:'c'.repeat(64)},pending=validateCommittedPublisherCard(f.card,bad,f.room,f.expiresAtMs,f.now);bad.cardSha256=f.entry.cardSha256;await assert.rejects(pending,/mismatch/);
});


test('room-bound publisher cards remain valid after thirty-one minutes; old shorter cards expire at their signed deadline',async()=>{
 const long=await fixture(2*60*60*1000);assert.deepEqual(await validateCommittedPublisherCard(long.card,long.entry,long.room,long.expiresAtMs,long.now+31*60*1000),long.card);
 const legacy=await fixture(30*60*1000);assert.deepEqual(await validateCommittedPublisherCard(legacy.card,legacy.entry,legacy.room,legacy.expiresAtMs+60*60*1000,legacy.now+29*60*1000),legacy.card);
 await assert.rejects(validateCommittedPublisherCard(legacy.card,legacy.entry,legacy.room,legacy.expiresAtMs+60*60*1000,legacy.expiresAtMs),/metadata/);
});
