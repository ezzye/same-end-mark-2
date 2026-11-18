import test from 'node:test';import assert from 'node:assert/strict';import {webcrypto,createHash} from 'node:crypto';import {build} from 'esbuild';
import {applyPublisherRecord,publisherSnapshot} from '../infra/publisher-registry.mjs';
import {commitPublisherPost,commitPublisherCaption,commitPublisherRendition,commitPublisherAudio,commitPublisherStill,readPublisherPostIndex} from '../infra/publisher-post-index.mjs';
Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
const built=await build({stdin:{contents:`
 export {createPublisherControl,applyPublisherMembershipDelta} from './src/publisher-control';
 export {createSourceIdentity,randomKey} from './src/authority';
 export {signClipCard} from './src/clip-contract';
 export {signClipRenditionCard} from './src/clip-rendition-contract';
 export {signClipAudioAssetCard} from './src/clip-audio-asset-contract';
 export {signClipStillCard} from './src/clip-still-contract';
 export {publisherRenditionDigest} from './src/publisher-post-card';
 export {signClipAudioProof,createClipCaptionRoom} from './src/clip-caption-room';
`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createPublisherControl,applyPublisherMembershipDelta,createSourceIdentity,randomKey,signClipCard,signClipRenditionCard,signClipAudioAssetCard,signClipStillCard,publisherRenditionDigest,signClipAudioProof,createClipCaptionRoom}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const tick=()=>new Promise(r=>setTimeout(r,20));
test('a failed changed-index read retries promptly and resumes normal polling',async()=>{
 const owner=await createSourceIdentity(),now=Date.now(),expiresAtMs=now+120000;let control;const sends=[];
 control=createPublisherControl({roomId:'room',ownerKey:owner.publicKey,expiresAtMs,selfId:'viewer',sessionGeneration:1,viewerKey:'',postIndex:true,captionIndex:true,current:()=>true,peerCurrent:()=>true,changed(){},onSources(){},onRevoked(){},send(m){
  if(m.type!=='publisher-post-sync')return;sends.push(Date.now());const index=sends.length;
  queueMicrotask(()=>control.receive(index===2?{type:'publisher-post-error',nonce:m.nonce}:{type:'publisher-post-snapshot',nonce:m.nonce,revision:index===1?0:1,asOfMs:Date.now(),roomExpiresAtMs:expiresAtMs,entries:[],captions:[]}));
 }});
 try{
  while(sends.length<1)await tick();await tick();control.receive({type:'publisher-post-changed'});
  const end=Date.now()+3800;while(sends.length<3&&Date.now()<end)await tick();
  assert.equal(sends.length,3,'one failed changed read is retried');
  assert(sends[1]-sends[0]>=1000&&sends[2]-sends[1]>=1000,'all reads respect coordinator spacing');
  await new Promise(r=>setTimeout(r,150));assert.equal(sends.length,3,'successful retry ends prompt polling');
 }finally{control.close()}
});
test('repeated changed-index failures stop after two prompt retries',async()=>{
 const owner=await createSourceIdentity(),expiresAtMs=Date.now()+120000;let control;const sends=[];
 control=createPublisherControl({roomId:'room',ownerKey:owner.publicKey,expiresAtMs,selfId:'viewer',sessionGeneration:1,viewerKey:'',postIndex:true,captionIndex:true,current:()=>true,peerCurrent:()=>true,changed(){},onSources(){},onRevoked(){},send(m){
  if(m.type!=='publisher-post-sync')return;sends.push(Date.now());const first=sends.length===1;
  queueMicrotask(()=>control.receive(first?{type:'publisher-post-snapshot',nonce:m.nonce,revision:0,asOfMs:Date.now(),roomExpiresAtMs:expiresAtMs,entries:[],captions:[]}:{type:'publisher-post-error',nonce:m.nonce}));
 }});
 try{
  while(sends.length<1)await tick();await tick();control.receive({type:'publisher-post-changed'});
  const end=Date.now()+5000;while(sends.length<4&&Date.now()<end)await tick();assert.equal(sends.length,4);
  await new Promise(r=>setTimeout(r,1400));assert.equal(sends.length,4,'failed change does not cause an unbounded retry loop');
  for(let i=1;i<sends.length;i++)assert(sends[i]-sends[i-1]>=1000);
 }finally{control.close()}
});
test('a committed caption notification during an older snapshot requests a fresh rate-limited snapshot',async()=>{
 const owner=await createSourceIdentity(),source=await createSourceIdentity(),now=Date.now(),expiresAtMs=now+120000,entry={member:'a'.repeat(64),sourceKey:source.publicKey,generation:1,clipId:randomKey(),cardSha256:'b'.repeat(64),committedAtMs:now,expiresAtMs:now+60000};
 let control,first,revision=0;const sends=[],postTimers=[];const realSetTimeout=globalThis.setTimeout;
 globalThis.setTimeout=(fn,ms,...args)=>{if(new Error().stack?.includes('schedulePost'))postTimers.push(ms);return realSetTimeout(fn,ms,...args)};
 control=createPublisherControl({roomId:'room',ownerKey:owner.publicKey,expiresAtMs,selfId:'viewer',sessionGeneration:1,viewerKey:'',postIndex:true,captionIndex:true,current:()=>true,peerCurrent:()=>true,changed(){},onSources(){},onRevoked(){},send(m){
  if(m.type!=='publisher-post-sync')return;
  sends.push(Date.now());const snapshot={type:'publisher-post-snapshot',nonce:m.nonce,revision,asOfMs:Date.now(),roomExpiresAtMs:expiresAtMs,entries:revision?[entry]:[],captions:revision?[{clipId:entry.clipId,captionSha256:'c'.repeat(64)}]:[]};
  if(!first)first=snapshot;else queueMicrotask(()=>control.receive(snapshot));
 }});
 try{
  while(!first)await tick();revision=1;control.receive({type:'publisher-post-changed'});
  await new Promise(r=>setTimeout(r,1300));control.receive(first);
  const deadline=Date.now()+1800;while(!control.caption(entry.clipId)&&Date.now()<deadline)await tick();
  assert.equal(control.caption(entry.clipId)?.captionSha256,'c'.repeat(64));
  assert.equal(sends.length,2,'notification produces exactly one follow-up snapshot');
  assert(sends[1]-sends[0]>=1000,'coordinator read rate remains respected');
  await new Promise(r=>setTimeout(r,250));assert.equal(sends.length,2,'no polling loop after catching up');
  assert.equal(postTimers.at(-1),20000,'normal periodic schedule resumes after catch-up');
 }finally{control.close();globalThis.setTimeout=realSetTimeout}
});
test('app coordinator requests, confirms signed grant, binds self, then revokes',async()=>{
 const owner=await createSourceIdentity(),viewerKey='x'.repeat(43),member=createHash('sha256').update(viewerKey).digest('hex'),now=Date.now(),room={roomId:'room',sourceKey:owner.publicKey,expiresAtMs:now+120000,membershipRevision:2,members:{owner:{id:'owner',role:'host',ready:true},viewer:{id:'viewer',role:'viewer',ready:true,sessionHash:member}}};
 let host,viewer,revoked=0;const send=(id,m)=>{if(m.type==='publisher-sync'){queueMicrotask(()=>({host,owner:host,viewer}[id]).receive({...publisherSnapshot(room,Date.now()),syncNonce:m.nonce}));return}if(m.type==='publisher-request'){queueMicrotask(()=>host.receive({type:'publisher-request',member,peerId:'viewer',sourceKey:m.sourceKey}));return}if(m.type==='publisher-authority'){applyPublisherRecord(room,m.record,Date.now());queueMicrotask(()=>{for(const c of [host,viewer])c.receive(publisherSnapshot(room,Date.now()))})}};
 const base={roomId:'room',ownerKey:owner.publicKey,expiresAtMs:room.expiresAtMs,sessionGeneration:1,current:()=>true,peerCurrent:()=>true,changed(){},onSources(){},onRevoked(){}};
 host=createPublisherControl({...base,selfId:'owner',viewerKey:'',ownerPrivate:owner.privateKey,send:m=>send('host',m)});
 viewer=createPublisherControl({...base,selfId:'viewer',viewerKey,send:m=>send('viewer',m),onRevoked:()=>revoked++});
 try{await tick();await viewer.request();await tick();assert.equal(host.requests().length,1);const request=host.requests()[0];assert.equal(viewer.self(),undefined);await host.decide(request);const granted=viewer.self();assert(granted);assert.equal(viewer.mayPublish(granted,'',true),true);assert.equal(host.mayPublish(granted,'viewer',false),true);assert.equal(host.mayPublish(granted,'other',false),false);await host.decide(request,'revoke');assert.equal(viewer.mayPublish(granted,'',true),false);assert(revoked>0)}finally{host.close();viewer.close()}
});


test('stale and duplicate leave deltas never fence the current publisher session',()=>{
 const peer='p'.repeat(16),revisions=new Map([[peer,5]]),seen=[];let invalidated=0;
 for(const revision of [1,4,5])assert.equal(applyPublisherMembershipDelta({type:'peer-left',id:peer,revision},1,revisions,()=>invalidated++,(...args)=>seen.push(args)),'ignore');
 assert.deepEqual(seen,[]);assert.equal(invalidated,0);
 assert.equal(applyPublisherMembershipDelta({type:'peer-left',id:peer,revision:6},1,revisions,()=>invalidated++,(...args)=>seen.push(args)),'apply');assert.deepEqual(seen,[[6,peer]]);
 assert.equal(applyPublisherMembershipDelta({type:'peer-left',id:peer,revision:5},1,revisions,()=>invalidated++,(...args)=>seen.push(args)),'ignore');assert.equal(seen.length,1);
});

test('publisher control commits an exact signed card and confirms it through fresh coordinator index',async()=>{
 const owner=await createSourceIdentity(),viewerKey='w'.repeat(43),member=createHash('sha256').update(viewerKey).digest('hex'),now=Date.now(),room={roomId:'room',sourceKey:owner.publicKey,expiresAtMs:now+120000,membershipRevision:2,members:{owner:{id:'owner',role:'host',ready:true},viewer:{id:'viewer',role:'viewer',ready:true,sessionHash:member}}};
 let host,viewer,lastEntries=[],betweenReads,commitTimes=[],holdRendition=false,releaseRendition;const send=(id,m)=>{if(['publisher-post-commit','publisher-caption-commit','publisher-rendition-commit'].includes(m.type))commitTimes.push(performance.now());if(m.type==='publisher-sync'){queueMicrotask(()=>({host,owner:host,viewer}[id]).receive({...publisherSnapshot(room,Date.now()),syncNonce:m.nonce}));return}if(m.type==='publisher-post-sync'){const result=readPublisherPostIndex(room,id,Date.now(),m.includeCaptions===1,m.includeRenditions===1);if(id==='viewer'&&!m.includeRenditions&&betweenReads){const run=betweenReads;betweenReads=undefined;run()}const deliver=()=>({host,owner:host,viewer}[id]).receive({type:'publisher-post-snapshot',nonce:m.nonce,...result});if(id==='viewer'&&m.includeRenditions&&holdRendition){holdRendition=false;releaseRendition=deliver}else queueMicrotask(deliver);return}if(m.type==='publisher-post-commit'){const result=commitPublisherPost(room,id,m.proof,Date.now());queueMicrotask(()=>viewer.receive({type:'publisher-post-committed',nonce:m.nonce,revision:result.revision}));return}if(m.type==='publisher-caption-commit'||m.type==='publisher-rendition-commit'){const result=(m.type==='publisher-caption-commit'?commitPublisherCaption:commitPublisherRendition)(room,id,m.proof,Date.now());queueMicrotask(()=>viewer.receive({type:'publisher-post-committed',nonce:m.nonce,revision:result.revision}));return}if(m.type==='publisher-request'){queueMicrotask(()=>host.receive({type:'publisher-request',member,peerId:'viewer',sourceKey:m.sourceKey}));return}if(m.type==='publisher-authority'){applyPublisherRecord(room,m.record,Date.now());queueMicrotask(()=>{for(const c of [host,viewer])c.receive(publisherSnapshot(room,Date.now()))})}};
 const state={},base={roomId:'room',ownerKey:owner.publicKey,expiresAtMs:room.expiresAtMs,sessionGeneration:1,current:()=>true,peerCurrent:()=>true,changed(){},onSources(){},onRevoked(){},postIndex:true,postPerSource:32,captionIndex:true,renditionIndex:true};
 host=createPublisherControl({...base,selfId:'owner',viewerKey:'',ownerPrivate:owner.privateKey,send:m=>send('owner',m)});viewer=createPublisherControl({...base,identityState:state,selfId:'viewer',viewerKey,send:m=>send('viewer',m),onPostIndex:entries=>lastEntries=entries});
 try{await tick();await viewer.request();await tick();await host.decide(host.requests()[0]);const source=viewer.self(),card=await signClipCard({type:'clip-card',version:'semk2-clip/1',roomId:'room',sourceKey:source.sourceKey,clipId:randomKey(),caption:'test',issuedAtMs:Date.now(),expiresAtMs:Date.now()+60000,durationMs:2000,totalBytes:500,objectCount:2,manifest:{kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'application/vnd.same-end.clip+json',codecConfigId:'clip-manifest/1',lengthBytes:100,infoHash:'a'.repeat(40),sha256:'b'.repeat(64)}},state.identity.privateKey);const confirmed=await viewer.commitPost(source,card);assert.equal(confirmed.entry.clipId,card.clipId);assert.equal(lastEntries.length,1);assert.equal(viewer.post(card.clipId).entry.generation,1);const proof=await signClipAudioProof({type:'clip-audio-transcript',version:'semk2-clip-audio/1',roomId:'room',sourceKey:source.sourceKey,clipId:card.clipId,manifestSha256:card.manifest.sha256,durationMs:card.durationMs,sampleStartMs:0,sampleEndMs:2000,id:randomKey(),revision:0,text:'A shot and a goal.'},state.identity.privateKey,card);const captions=createClipCaptionRoom();captions.attach({roomId:'room',sourceKey:source.sourceKey,privateKey:state.identity.privateKey,current:()=>true,peers:()=>[],send:()=>true,changed(){},card:()=>card});const entry=await captions.publish(card,{text:'A shot is described.',model:'deepseek-flash',evidence:[{id:proof.id,revision:0,quote:'shot'}]},[proof]);const committedCaption=await viewer.commitCaption(source,card,entry);assert.equal(committedCaption.entry.clipId,card.clipId);assert.equal(viewer.caption(card.clipId).captionSha256,committedCaption.captionSha256);captions.clear();const {signature:parentSignature,...unsignedParent}=card;const child=await signClipCard({...unsignedParent,clipId:randomKey(),issuedAtMs:Date.now(),totalBytes:5,manifest:{...card.manifest,sha256:'c'.repeat(64)}},state.identity.privateKey);const envelope=await signClipRenditionCard({type:'clip-rendition-card',version:'semk2-clip-rendition/1',roomId:'room',sourceKey:source.sourceKey,parentClipId:card.clipId,parentSignature:card.signature,parentManifestSha256:card.manifest.sha256,rendition:'small-video/1',issuedAtMs:Date.now(),expiresAtMs:card.expiresAtMs,child},state.identity.privateKey,card);const {publisherRenditionPayload}=await import('../publisher-post-contract.mjs');const renditionSha256=await publisherRenditionDigest(envelope),unsigned={version:'semk2-source-rendition/1',roomId:'room',...source,clipId:card.clipId,cardSha256:confirmed.entry.cardSha256,renditionSha256,expiresAtMs:card.expiresAtMs},signature=Buffer.from(await crypto.subtle.sign('Ed25519',state.identity.privateKey,publisherRenditionPayload(unsigned))).toString('base64url');betweenReads=()=>commitPublisherRendition(room,'viewer',{...unsigned,signature},Date.now());viewer.receive({type:'publisher-post-changed'});const deadline=Date.now()+9000;while(!viewer.rendition(card.clipId)&&Date.now()<deadline)await tick();assert.equal(viewer.rendition(card.clipId)?.renditionSha256,renditionSha256,'a real intervening commit appears in the follow-up read');await assert.rejects(viewer.commitRendition(source,card,envelope,()=>false),/authority/);let allowQueued=true;const parallelCaption=viewer.commitCaption(source,card,entry),cancelled=viewer.commitRendition(source,card,envelope,()=>allowQueued);allowQueued=false;await parallelCaption;await assert.rejects(cancelled,/cancelled/);const [committedRendition]=await Promise.all([viewer.commitRendition(source,card,envelope,()=>true),viewer.commitCaption(source,card,entry)]);assert.equal(viewer.rendition(card.clipId).renditionSha256,committedRendition.renditionSha256);holdRendition=true;viewer.receive({type:'publisher-post-changed'});const refreshDeadline=Date.now()+6000;while(!releaseRendition&&Date.now()<refreshDeadline)await tick();assert(releaseRendition,'extended read was requested');assert.equal(viewer.rendition(card.clipId)?.renditionSha256,renditionSha256,'fresh proof stays usable during refresh');releaseRendition();assert(commitTimes.length>=3,'all commits are measured');assert(commitTimes.every((time,i)=>i===0||time-commitTimes[i-1]>=1000),'shared commit rate must hold');await host.decide({member,sourceKey:source.sourceKey,peerId:'viewer'},'revoke');assert.equal(viewer.mayPublish(source,'',true),false);await assert.rejects(viewer.commitPost(source,card),/authority/);await assert.rejects(viewer.commitRendition(source,card,envelope,()=>true),/authority/)}finally{host.close();viewer.close()}
});

async function publisherCommitFixture(indices,wire){
 const owner=await createSourceIdentity(),viewerKey='v'.repeat(43),member=createHash('sha256').update(viewerKey).digest('hex');
 const room={roomId:'room',sourceKey:owner.publicKey,expiresAtMs:Date.now()+120000,membershipRevision:2,members:{
  owner:{id:'owner',role:'host',ready:true},viewer:{id:'viewer',role:'viewer',ready:true,sessionHash:member}
 }};
 const state={},reads=[],commits=[];
 const handlers={
  'publisher-post-commit':commitPublisherPost,'publisher-caption-commit':commitPublisherCaption,
  'publisher-rendition-commit':commitPublisherRendition,'publisher-audio-commit':commitPublisherAudio,'publisher-still-commit':commitPublisherStill
 };
 let host,viewer;
 function send(id,message){
  const control=id==='owner'?host:viewer;
  if(message.type==='publisher-sync')queueMicrotask(()=>control.receive({...publisherSnapshot(room,Date.now()),syncNonce:message.nonce}));
  if(message.type==='publisher-request')queueMicrotask(()=>host.receive({type:'publisher-request',member,peerId:id,sourceKey:message.sourceKey}));
  if(message.type==='publisher-authority'){
   applyPublisherRecord(room,message.record,Date.now());
   queueMicrotask(()=>{for(const participant of [host,viewer])participant.receive(publisherSnapshot(room,Date.now()))});
  }
  if(message.type==='publisher-post-sync'){
   const {nonce,includeCaptions,includeRenditions,includeAudio,includeStills}=message;
   const rendition=includeRenditions===1?true:includeRenditions;
   const snapshot=readPublisherPostIndex(room,id,Date.now(),includeCaptions===1,rendition,includeAudio===1,includeStills);
   const kind=includeStills??(includeAudio?'audio':rendition===true?'rendition':rendition||'post');
   const read={kind,nonce,revision:snapshot.revision,sentAt:performance.now()};
   reads.push(read);
   const deliver=()=>control.receive({type:'publisher-post-snapshot',nonce,...snapshot});
   if(!wire.holdRead?.(read,deliver))queueMicrotask(deliver);
  }
  const commit=handlers[message.type];
  if(commit){
   const result=commit(room,id,message.proof,Date.now());
   const record={message,result,acknowledgedAt:undefined};
   commits.push(record);
   queueMicrotask(()=>{
    record.acknowledgedAt=performance.now();
    control.receive({type:'publisher-post-committed',nonce:message.nonce,revision:result.revision});
    if(wire.notifyChanges&&result.inserted)control.receive({type:'publisher-post-changed'});
    wire.onAck?.(result);
   });
  }
 }
 const base={roomId:room.roomId,ownerKey:owner.publicKey,expiresAtMs:room.expiresAtMs,sessionGeneration:1,current:()=>true,peerCurrent:()=>true,changed(){},onSources(){},onRevoked(){}};
 host=createPublisherControl({...base,selfId:'owner',viewerKey:'',ownerPrivate:owner.privateKey,send:m=>send('owner',m)});
 viewer=createPublisherControl({...base,...indices,identityState:state,selfId:'viewer',viewerKey,postIndex:true,send:m=>send('viewer',m),onPostIndex:wire.onPostIndex});
 const close=()=>{host.close();viewer.close()};
 try{
  await viewer.request();await tick();await host.decide(host.requests()[0]);
  const source=viewer.self(),key=state.identity.privateKey;
  const now=Date.now();
  const card=await signClipCard({type:'clip-card',version:'semk2-clip/1',roomId:room.roomId,sourceKey:source.sourceKey,clipId:randomKey(),caption:'second sharer',issuedAtMs:now,expiresAtMs:now+60000,durationMs:2000,totalBytes:500,objectCount:2,
   manifest:{kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'application/vnd.same-end.clip+json',codecConfigId:'clip-manifest/1',lengthBytes:100,infoHash:'a'.repeat(40),sha256:'b'.repeat(64)}
  },key);
  return {viewer,source,card,key,reads,commits,close,revoke:()=>host.decide({...source,peerId:'viewer'},'revoke')};
 }catch(error){close();throw error}
}

test('a secondary publisher confirms its post after the base read of an older multi-index refresh', {timeout:12000}, async()=>{
 const renditionPending=Promise.withResolvers(),accepted=Promise.withResolvers();
 let lastEntries=[];
 const wire={notifyChanges:true,onAck:accepted.resolve,onPostIndex:entries=>lastEntries=entries,
  holdRead(read,deliver){if(read.kind==='rendition'&&read.revision===0){renditionPending.resolve(deliver);return true}}
 };
 const {viewer,source,card,reads,commits,close}=await publisherCommitFixture({captionIndex:true,renditionIndex:true,audioIndex:true},wire);
 try{
  const deliverRendition=await renditionPending.promise;
  assert.deepEqual(reads.map(({kind,revision})=>[kind,revision]),[['post',0],['rendition',0]]);
  const completion=viewer.commitPost(source,card);
  const {entry,inserted,revision}=await accepted.promise;
  assert.equal(inserted,true);
  assert.equal(revision,1);
  assert.equal(viewer.post(card.clipId),undefined,'the older base snapshot has no entry');
  await tick();deliverRendition();
  assert.deepEqual((await completion).entry,entry);
  assert.deepEqual(lastEntries,[entry],'normal post index notification sees the update');
  assert.deepEqual(reads.map(({kind,revision})=>[kind,revision]),[['post',0],['rendition',0],['post',1]],'confirmation reads only the relevant index before the sweep continues');
  assert.notEqual(reads[0].nonce,reads[2].nonce);
  assert(reads.every(({sentAt},i)=>i===0||sentAt-reads[i-1].sentAt>=1000),'read rate remains bounded');
  assert.equal(commits.length,1,'the write is sent once');
  viewer.close();
  await new Promise(resolve=>setTimeout(resolve,1200));
  assert.equal(reads.length,3,'closing the connection fences the next queued background index read');
 }finally{close()}
});

test('each publisher commitment confirms its exact digest in the selected post-acknowledgement index', {timeout:30000}, async()=>{
 const startupComplete=Promise.withResolvers();
 const wire={holdRead(read,deliver){
  if(read.kind==='extra'&&read.revision===0)queueMicrotask(()=>{deliver();startupComplete.resolve()});
  return read.kind==='extra'&&read.revision===0;
 }};
 const {viewer,source,card,key,reads,commits,close,revoke}=await publisherCommitFixture({captionIndex:true,renditionIndex:true,ladderIndex:true,audioIndex:true,stillIndex:true},wire);
 const captions=createClipCaptionRoom();
 try{
  const {roomId,sourceKey,clipId,expiresAtMs,durationMs,issuedAtMs,manifest,signature,...parentFields}=card;
  const binding={roomId,sourceKey,clipId,manifestSha256:manifest.sha256,expiresAtMs,issuedAtMs};
  const transcript=await signClipAudioProof({type:'clip-audio-transcript',version:'semk2-clip-audio/1',roomId,sourceKey,clipId,manifestSha256:manifest.sha256,durationMs,sampleStartMs:0,sampleEndMs:2000,id:randomKey(),revision:0,text:'A shot and a goal.'},key,card);
  captions.attach({roomId,sourceKey,privateKey:key,current:()=>true,peers:()=>[],send:()=>true,changed(){},card:()=>card});
  const caption=await captions.publish(card,{text:'A shot is described.',model:'deepseek-flash',evidence:[{id:transcript.id,revision:0,quote:'shot'}]},[transcript]);
  const child=await signClipCard({...parentFields,roomId,sourceKey,clipId:randomKey(),issuedAtMs,expiresAtMs,durationMs,totalBytes:5,manifest:{...manifest,sha256:'c'.repeat(64)}},key);
  const rendition={type:'clip-rendition-card',roomId,sourceKey,parentClipId:clipId,parentSignature:signature,parentManifestSha256:manifest.sha256,issuedAtMs,expiresAtMs,child};
  const legacy=await signClipRenditionCard({...rendition,version:'semk2-clip-rendition/1',rendition:'small-video/1'},key,card);
  const medium=await signClipRenditionCard({...rendition,version:'semk2-clip-rendition/2',rendition:'video-ladder/2',profile:{name:'medium',width:640,height:360,frameRate:30,codec:'avc1'}},key,card);
  const audio=await signClipAudioAssetCard({...binding,type:'clip-audio-asset-card',version:'semk2-audio-asset/1',durationMs,
   audioDescriptor:{...manifest,mime:'audio/mp4; codecs="mp4a.40.2"',codecConfigId:'semk2-audio-asset/1'}
  },key);
  const still={...binding,width:2,height:2,atMs:500,imageDescriptor:{...manifest,mime:'image/jpeg',codecConfigId:'semk2-still/1'}};
  const primary=await signClipStillCard({...still,type:'clip-still-card',version:'semk2-clip-still/1'},key);
  const extra=await signClipStillCard({...still,type:'clip-still-v2-card',version:'semk2-clip-still/2',atMs:1500},key);
  await startupComplete.promise;
  const cases=[
   ['post','cardSha256',()=>viewer.commitPost(source,card)],
   ['post','captionSha256',()=>viewer.commitCaption(source,card,caption)],
   ['rendition','renditionSha256',()=>viewer.commitRendition(source,card,legacy)],
   ['ladder-medium/2','renditionSha256',()=>viewer.commitRendition(source,card,medium)],
   ['audio','audioSha256',()=>viewer.commitAudio(source,card,audio)],
   ['primary','stillSha256',()=>viewer.commitStill(source,card,primary)],
   ['extra','stillSha256',()=>viewer.commitStill(source,card,extra)]
  ];
  for(const [kind,digest,commit] of cases){
   const before=reads.length;
   const confirmed=await commit();
   const {message,result,acknowledgedAt}=commits.at(-1);
   const fresh=reads.slice(before);
   assert.deepEqual(fresh.map(read=>read.kind),[kind]);
   assert(fresh[0].sentAt>=acknowledgedAt);
   assert.equal(fresh[0].revision,result.revision);
   assert.notEqual(fresh[0].nonce,message.nonce);
   assert.equal((digest==='cardSha256'?confirmed.entry:confirmed)[digest],message.proof[digest]);
   assert.deepEqual(confirmed.entry,viewer.post(clipId).entry);
  }
  assert.equal(new Set(reads.map(read=>read.nonce)).size,reads.length);

  const pending=Promise.withResolvers();
  wire.holdRead=(read,deliver)=>{if(read.kind==='audio'){pending.resolve(deliver);return true}};
  const rejection=assert.rejects(viewer.commitAudio(source,card,audio),/Publisher audio was not confirmed/);
  const deliver=await pending.promise;
  await revoke();
  assert(!viewer.mayPublish(source,'',true));
  deliver();
  await rejection;
  assert(viewer.audio(clipId),'the coordinator proof remains available for retained playback');
 }finally{captions.clear();close()}
});

test('idle watchdog notifies the view when its grant expires',async()=>{
 const realNow=Date.now;let offset=0;Date.now=()=>realNow()+offset;
 const owner=await createSourceIdentity(),viewerKey='z'.repeat(43),member=createHash('sha256').update(viewerKey).digest('hex'),now=Date.now();
 const room={roomId:'room',sourceKey:owner.publicKey,expiresAtMs:now+120000,membershipRevision:2,members:{owner:{id:'owner',role:'host',ready:true},viewer:{id:'viewer',role:'viewer',ready:true,sessionHash:member}}};
 let host,viewer,changes=0,revoked=0;const send=(id,m)=>{
  if(m.type==='publisher-sync')queueMicrotask(()=>({host,viewer}[id])?.receive({...publisherSnapshot(room,Date.now()),syncNonce:m.nonce}));
  if(m.type==='publisher-request')queueMicrotask(()=>host.receive({type:'publisher-request',member,peerId:'viewer',sourceKey:m.sourceKey}));
  if(m.type==='publisher-authority'){applyPublisherRecord(room,m.record,Date.now());queueMicrotask(()=>{for(const c of [host,viewer])c.receive(publisherSnapshot(room,Date.now()))})}
 };
 const base={roomId:'room',ownerKey:owner.publicKey,expiresAtMs:room.expiresAtMs,sessionGeneration:1,current:()=>true,peerCurrent:()=>true,changed(){},onSources(){},onRevoked(){}};
 host=createPublisherControl({...base,selfId:'owner',viewerKey:'',ownerPrivate:owner.privateKey,send:m=>send('host',m)});
 viewer=createPublisherControl({...base,selfId:'viewer',viewerKey,send:m=>send('viewer',m),changed:()=>changes++,onRevoked:()=>revoked++});
 try{
  await tick();await viewer.request();await tick();await host.decide(host.requests()[0]);const self=viewer.self();assert(viewer.mayPublish(self,'',true));
  const priorChanges=changes,priorRevoked=revoked;offset=121000;
  await new Promise(resolve=>setTimeout(resolve,1100));
  assert.equal(viewer.mayPublish(self,'',true),false);assert(revoked>priorRevoked);assert(changes>priorChanges);
  const once=changes;await new Promise(resolve=>setTimeout(resolve,1000));assert.equal(changes,once,'unchanged expiry is not reported repeatedly');
 }finally{host.close();viewer.close();Date.now=realNow}
});
test('still snapshots negotiate independently and a rejected refresh invalidates its proof',async()=>{
 const owner=await createSourceIdentity(),source=await createSourceIdentity(),now=Date.now(),expiresAtMs=now+120000,entry={member:'a'.repeat(64),sourceKey:source.publicKey,generation:1,clipId:randomKey(),cardSha256:'b'.repeat(64),committedAtMs:now,expiresAtMs:now+60000};
 let control,rejectPrimary=false;const requests=[];
 control=createPublisherControl({roomId:'room',ownerKey:owner.publicKey,expiresAtMs,selfId:'viewer',sessionGeneration:1,viewerKey:'',postIndex:true,stillIndex:true,current:()=>true,peerCurrent:()=>true,changed(){},onSources(){},onRevoked(){},send(m){
  if(m.type!=='publisher-post-sync')return;requests.push(m);queueMicrotask(()=>control.receive(rejectPrimary&&m.includeStills==='primary'?{type:'publisher-post-error',nonce:m.nonce}:{type:'publisher-post-snapshot',nonce:m.nonce,revision:1,asOfMs:Date.now(),roomExpiresAtMs:expiresAtMs,entries:[entry],...(m.includeStills?{stills:[{clipId:entry.clipId,stillSha256:(m.includeStills==='primary'?'c':'d').repeat(64)}]}:{})}));
 }});
 try{const deadline=Date.now()+5000;while(!control.still(entry.clipId,'extra')&&Date.now()<deadline)await tick();assert.equal(control.still(entry.clipId)?.stillSha256,'c'.repeat(64));assert.equal(control.still(entry.clipId,'extra')?.stillSha256,'d'.repeat(64));assert.deepEqual(requests.map(m=>m.includeStills??'post'),['post','primary','extra']);rejectPrimary=true;control.receive({type:'publisher-post-changed'});const stop=Date.now()+4000;while(control.still(entry.clipId)&&Date.now()<stop)await tick();assert.equal(control.still(entry.clipId),undefined)}finally{control.close()}
});

test('ladder snapshots use three bounded negotiated reads and expose separate fresh proofs',async()=>{
 const owner=await createSourceIdentity(),source=await createSourceIdentity(),now=Date.now(),expiresAtMs=now+120000,entry={member:'a'.repeat(64),sourceKey:source.publicKey,generation:1,clipId:randomKey(),cardSha256:'b'.repeat(64),committedAtMs:now,expiresAtMs:now+60000};
 let control;const requests=[];const digests={tiny:'c'.repeat(64),small:'d'.repeat(64),medium:'e'.repeat(64)};
 control=createPublisherControl({roomId:'room',ownerKey:owner.publicKey,expiresAtMs,selfId:'viewer',sessionGeneration:1,viewerKey:'',postIndex:true,renditionIndex:true,ladderIndex:true,current:()=>true,peerCurrent:()=>true,changed(){},onSources(){},onRevoked(){},send(m){
  if(m.type!=='publisher-post-sync')return;requests.push(m);const profile=typeof m.includeRenditions==='string'?m.includeRenditions.slice(7,-2):undefined;queueMicrotask(()=>control.receive({type:'publisher-post-snapshot',nonce:m.nonce,revision:1,asOfMs:Date.now(),roomExpiresAtMs:expiresAtMs,entries:[entry],...(m.includeRenditions===1?{renditions:[]}:profile?{renditionsV2:[{clipId:entry.clipId,renditionSha256:digests[profile]}]}:{})}));
 }});
 try{const deadline=Date.now()+8500;while(!control.rendition(entry.clipId,'medium')&&Date.now()<deadline)await tick();for(const name of ['tiny','small','medium'])assert.equal(control.rendition(entry.clipId,name)?.renditionSha256,digests[name]);assert.deepEqual(requests.map(m=>m.includeRenditions??'post'),['post',1,'ladder-tiny/2','ladder-small/2','ladder-medium/2'])}finally{control.close()}
});
