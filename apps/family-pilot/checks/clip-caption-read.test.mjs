import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
const counted={name:'count-caption-validation',setup(b){b.onLoad({filter:/\/clip-caption-room\.ts$/},async({path})=>{
 const source=await readFile(path,'utf8');const anchor="import {validateClipCard,type ClipCard} from './clip-contract';";assert(source.includes(anchor));
 return {loader:'ts',contents:source.replace(anchor,"import {validateClipCard as validateParent,type ClipCard} from './clip-contract'; const validateClipCard=(...args:Parameters<typeof validateParent>)=>{globalThis.__captionChecks++;return validateParent(...args)};")};
})}};
const built=await build({stdin:{contents:"export * from './src/clip-caption-room';export * from './src/clip-caption-binding';export * from './src/clip-contract';export * from './src/authority';",resolveDir:process.cwd(),loader:'ts'},plugins:[counted],bundle:true,platform:'node',format:'esm',write:false});
const {createClipCaptionRoom,chooseClipDescription,createSourceIdentity,randomKey,signClipCard,signClipAudioProof}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
async function fixture(count=3){
 const identity=await createSourceIdentity(),cards=new Map(),room=createClipCaptionRoom();let parentLists=0,parentLookups=0;
 const ctx={roomId:'caption-read',sourceKey:identity.publicKey,privateKey:identity.privateKey,current:()=>true,peers:()=>[],send:()=>true,changed:()=>{},card:id=>{parentLookups++;return cards.get(id)},cards:()=>{parentLists++;return [...cards.values()]}};
 room.attach(ctx);
 for(let i=0;i<count;i++){
  const now=Date.now(),card=await signClipCard({type:'clip-card',version:'semk2-clip/1',roomId:ctx.roomId,sourceKey:ctx.sourceKey,clipId:randomKey(),caption:'A manual source note.',issuedAtMs:now,expiresAtMs:now+120000,durationMs:20000,totalBytes:100,objectCount:2,manifest:{kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'application/vnd.same-end.clip+json',codecConfigId:'clip-manifest/1',lengthBytes:120,infoHash:'a'.repeat(40),sha256:'b'.repeat(64)}},identity.privateKey);
  cards.set(card.clipId,card);
  const base={type:'clip-audio-transcript',version:'semk2-clip-audio/1',roomId:ctx.roomId,sourceKey:ctx.sourceKey,clipId:card.clipId,manifestSha256:card.manifest.sha256,durationMs:card.durationMs,revision:0};
  const primary=await signClipAudioProof({...base,id:randomKey(),sampleStartMs:0,sampleEndMs:10000,text:'The ball is passed safely back.'},identity.privateKey,card);
  const secondary=await signClipAudioProof({...base,id:randomKey(),sampleStartMs:10000,sampleEndMs:20000,text:'The goalkeeper catches the ball.'},identity.privateKey,card);
  assert(room.publishPassages(card,primary,secondary));
  await room.publish(card,{text:primary.text,model:'deepseek-flash',evidence:[{id:primary.id,revision:0,quote:primary.text}]},[primary]);
 }
 return {identity,room,cards,ctx,reset(){parentLists=parentLookups=0;globalThis.__captionChecks=0},get lists(){return parentLists},get lookups(){return parentLookups}};
}
const choose=(room,card)=>{const reading=room.readFor(card.clipId);return chooseClipDescription(card,reading.caption,reading.recognition?[reading.recognition]:[],reading.passages?[reading.passages]:[])};
test('live targeted reads avoid full purges and preserve identical caption/evidence choices',async()=>{
 const f=await fixture(16),cards=[...f.cards.values()],ai=f.room.list(),expected=cards.map(card=>chooseClipDescription(card,ai.find(x=>x.clipId===card.clipId),f.room.recognitions(),f.room.passages()));
 f.reset();for(let pass=0;pass<4;pass++)for(const card of cards){f.room.recognitions();f.room.passages()}const before=globalThis.__captionChecks;assert.equal(before,4096);
 f.reset();for(let pass=0;pass<4;pass++)for(let i=0;i<cards.length;i++)assert.deepEqual(choose(f.room,cards[i]),expected[i]);
 assert.equal(f.lists,0);assert.equal(f.lookups,64);assert.equal(globalThis.__captionChecks,64);f.room.clear();
});
test('targeted records are detached, and every subsequent read rechecks a signed parent',async()=>{
 const f=await fixture(1),card=[...f.cards.values()][0],view=f.room.readFor(card.clipId);view.caption.text='mutated display copy';view.recognition.text='mutated proof';view.passages.secondary.text='mutated companion';
 const next=f.room.readFor(card.clipId);assert.notEqual(next.caption.text,view.caption.text);assert.notEqual(next.recognition.text,view.recognition.text);
 f.cards.set(card.clipId,{...card,caption:'forged parent text'});assert.deepEqual(f.room.readFor(card.clipId),{});f.room.clear();
});
test('expiry and parent removal between synchronous reads cannot retain stale evidence',async()=>{
 const f=await fixture(2),cards=[...f.cards.values()],now=Date.now;
 try{assert(f.room.readFor(cards[0].clipId).caption);Date.now=()=>cards[0].expiresAtMs;assert.deepEqual(f.room.readFor(cards[0].clipId),{})}finally{Date.now=now}
 assert(f.room.readFor(cards[1].clipId).caption);f.cards.delete(cards[1].clipId);assert.deepEqual(f.room.readFor(cards[1].clipId),{});f.room.clear();
});
test('a signed parent manifest replacement purges its former caption and sampled passages',async()=>{
 const f=await fixture(1),card=[...f.cards.values()][0];const {signature,...unsigned}=card;
 const replacement=await signClipCard({...unsigned,manifest:{...card.manifest,sha256:'c'.repeat(64)}},f.identity.privateKey);f.cards.set(card.clipId,replacement);
 assert.deepEqual(f.room.readFor(card.clipId),{});f.room.clear();
});
test('same-session stronger recognition is visible on the next read without a render cache',async()=>{
 const f=await fixture(1),card=[...f.cards.values()][0];assert.equal(choose(f.room,card).text,'The ball is passed safely back.');
 const proof=await signClipAudioProof({type:'clip-audio-transcript',version:'semk2-clip-audio/1',roomId:card.roomId,sourceKey:card.sourceKey,clipId:card.clipId,manifestSha256:card.manifest.sha256,durationMs:card.durationMs,sampleStartMs:10000,sampleEndMs:20000,id:randomKey(),revision:0,text:'Correction: it was a save, not a goal.'},f.identity.privateKey,card);
 assert(f.room.publishRecognition(card,proof));assert.equal(choose(f.room,card).text,proof.text);f.room.clear();
});
test('a reentrant room replacement during the parent read cannot expose preceding room evidence',async()=>{
 const f=await fixture(1),card=[...f.cards.values()][0];let changed=false;
 f.room.attach({...f.ctx,card:id=>{if(!changed){changed=true;f.room.attach({...f.ctx,roomId:'replacement',card:()=>undefined})}return f.cards.get(id)}});
 assert.deepEqual(f.room.readFor(card.clipId),{});assert(changed);f.room.clear();
});


test('retained same-room display survives detach with live parent validation, while clear removes it',async()=>{
 const f=await fixture(1),card=[...f.cards.values()][0],before=f.room.readFor(card.clipId);f.room.detach();
 assert.deepEqual(f.room.readFor(card.clipId),before);f.cards.delete(card.clipId);assert.deepEqual(f.room.readFor(card.clipId),{});f.room.clear();assert.deepEqual(f.room.readFor(card.clipId),{});
});
