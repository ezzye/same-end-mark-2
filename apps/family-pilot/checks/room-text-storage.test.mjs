import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {build} from 'esbuild';
import 'fake-indexeddb/auto';

Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
const {outputFiles}=await build({stdin:{contents:`
  export {createSourceIdentity,randomKey} from './src/authority';
  export {createTranscriptRoom} from './src/transcript-room';
  export {createCommentaryRoom} from './src/commentary-room';
  export {createMatchRoom} from './src/match-room';
  export {openSocialFeedDisk,deleteSocialFeedDisk,collectExpiredRoomFeedState} from './src/social-feed-disk';
`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createSourceIdentity,randomKey,createTranscriptRoom,createCommentaryRoom,createMatchRoom,
  openSocialFeedDisk,deleteSocialFeedDisk,collectExpiredRoomFeedState}=await import(
  'data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64')
);

test('verified text restores without peer traffic, and signed revisions and withdrawals survive',async()=>{
  const {publicKey:sourceKey,privateKey}=await createSourceIdentity();
  const roomId=randomKey(), until=Date.now()+30_000, writes=[], unused=[];
  const append=(entry,fallback)=>writes.push({entry,fallback,receivedAt:Date.now()});
  const context={roomId,sourceKey,privateKey,current:()=>true,peers:()=>[],send:()=>assert.fail('Unexpected network traffic'),changed(){}};
  const transcript=createTranscriptRoom(()=>{},append);
  transcript.attach(context);
  const commentary=createCommentaryRoom(()=>{},undefined,append);
  commentary.attach({...context,transcripts:transcript.list,transcriptVersion:transcript.transcriptVersion});
  const match=createMatchRoom(()=>{},append);
  match.attach({...context,isHostPeer:()=>false});

  const line=await transcript.publish('The away side has scored.',0,1700);
  await commentary.publish({kind:'update',headline:'Opening goal',significance:2,text:'The away side has scored.',model:'deepseek-flash',evidence:[{id:line.id,revision:0,quote:line.text}]},[line],()=>true);
  const removed=commentary.list()[0];
  await commentary.remove(removed.id);
  await transcript.correct(line.id,'The home side has scored.');
  const second=await transcript.publish('The home side has scored.',2500,4000);
  const fullReport='The home side has scored. '+'The crowd celebrated the moment with excitement. '.repeat(12);
  await commentary.publish({kind:'update',headline:'Another goal',significance:2,text:fullReport.trim(),model:'deepseek-flash',evidence:[{id:second.id,revision:0,quote:second.text}]},[second],()=>true);
  const signedReport=commentary.list().at(-1);
  const note=await match.publishEditorial({title:'Team notes',text:'Changed at half time.'});
  const removedNote=await match.publishEditorial({id:note.id,title:'',text:'',remove:true});
  const score=await match.publishScreenScore({home:'TWN',away:'UTD',homeGoals:1,awayGoals:0,minute:44,second:30});

  const first=await openSocialFeedDisk(roomId,sourceKey);
  await first.saveRoomText(writes,until);
  await first.saveRoomText([{entry:line},{entry:removed},{entry:note}],until);
  first.close();
  const store=await openSocialFeedDisk(roomId,sourceKey);
  const copies=await store.savedRoomText(until);
  const restoreContext={...context,changed(){unused.push('rendered')}};
  const restoredTranscripts=createTranscriptRoom(()=>unused.push('announced'),()=>unused.push('saved'));
  restoredTranscripts.attach(restoreContext);
  const restoredCommentary=createCommentaryRoom(()=>unused.push('added'),()=>unused.push('published'),()=>unused.push('saved'));
  restoredCommentary.attach({...restoreContext,transcripts:restoredTranscripts.list,transcriptVersion:restoredTranscripts.transcriptVersion});
  const restoredMatch=createMatchRoom(()=>unused.push('added'),()=>unused.push('saved'));
  restoredMatch.attach({...restoreContext,isHostPeer:()=>false});

  for(const {entry,fallback} of copies){
    if(entry.type==='automatic-transcript')assert(restoredTranscripts.restore(entry));
    else if(entry.type==='ai-commentary')assert(restoredCommentary.restore(entry,fallback));
    else assert(restoredMatch.restore(entry));
  }
  assert.deepEqual(unused,[]);
  assert.equal(restoredTranscripts.list()[0].text,'The home side has scored.');
  assert.equal(copies.find(copy=>copy.entry.id===line.id).receivedAt,writes[0].receivedAt);
  assert.equal(restoredCommentary.list().find(entry=>entry.id===removed.id).withdrawn,true);
  assert.equal(restoredCommentary.list().filter(entry=>!entry.withdrawn).length,1);
  assert.equal(restoredCommentary.list().at(-1).text,fullReport.trim());
  assert.equal(restoredCommentary.storedFallback(signedReport.id)?.text,'The home side has scored.');
  assert.equal(restoredMatch.list().some(entry=>entry.id===removedNote.id),false);
  assert.equal(restoredMatch.list().at(-1).signature,score.signature);
  const later=await restoredMatch.publishEditorial({title:'Full time',text:'The room can keep writing.'});
  assert.equal(later.sequence,score.sequence+1);

  await assert.rejects(store.saveRoomText([{entry:{...line,text:'Forged'}}],until),/signature/);
  const other=await openSocialFeedDisk(randomKey(),sourceKey);
  assert.deepEqual(await other.savedRoomText(until),[]);
  other.close();
  assert.deepEqual(await store.savedRoomText(until+1),[]);
  await deleteSocialFeedDisk(roomId,sourceKey);
  await assert.rejects(store.savedRoomText(until),/changed/);
  store.close();
  const fresh=await openSocialFeedDisk(roomId,sourceKey);
  assert.deepEqual(await fresh.savedRoomText(until),[]);
  fresh.close();
});

test('expired text and feed order are removed at the next storage sweep', async t=>{
  const {publicKey:sourceKey,privateKey}=await createSourceIdentity();
  const roomId=randomKey(),start=Date.now(),until=start+30_000;
  const transcript=createTranscriptRoom(()=>{});
  transcript.attach({roomId,sourceKey,privateKey,current:()=>true,changed(){},peers:()=>[]});
  const entry=await transcript.publish('A temporary transcript.',0,1000);
  const store=await openSocialFeedDisk(roomId,sourceKey);
  await store.saveRoomText([{entry}],until);
  await store.saveFeedOrder(['transcript:'+entry.id],until);
  assert.equal((await store.savedRoomText(until)).length,1);
  assert.deepEqual(await store.feedOrder(until),['transcript:'+entry.id]);
  const later=await openSocialFeedDisk(randomKey(),sourceKey);
  await later.saveFeedOrder(['clip:still-live'],until+1000);
  const now=t.mock.method(Date,'now',()=>until);
  await collectExpiredRoomFeedState();
  now.mock.restore();
  assert.deepEqual(await store.savedRoomText(until),[]);
  assert.deepEqual(await store.feedOrder(until),[]);
  assert.deepEqual(await later.feedOrder(until+1000),['clip:still-live']);
  store.close();
  later.close();
});
