import test from 'node:test';
import assert from 'node:assert/strict';
import canonicalize from 'canonicalize';
import {build} from 'esbuild';
const mod=await build({stdin:{contents:"export * from './src/authority.ts';export * from './src/commentary-room.ts';export {createTranscriptRoom} from './src/transcript-room.ts'",resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false});
const {createSourceIdentity,randomKey,b64,createCommentaryRoom,createTranscriptRoom}=await import('data:text/javascript;base64,'+Buffer.from(mod.outputFiles[0].contents).toString('base64'));
const encode=new TextEncoder();
test('rolling history retains live and visible proof, detects conflicts and revisions, and is bounded',async()=>{
 const source=await createSourceIdentity();let visible=[],sent=[];
 const base={roomId:'room',sourceKey:source.publicKey,current:()=>true,peers:()=>['peer'],send:(_p,raw)=>{sent.push(raw);return true},changed:()=>{},transcripts:()=>visible};
 async function makeTranscript(id,text='goal',revision=0){const unsigned={type:'automatic-transcript',version:'semk2-transcript/1',roomId:'room',sourceKey:source.publicKey,id,revision,text,startMs:0,endMs:100};const payload=encode.encode(canonicalize({domain:'same-end.automatic-transcript.v1',entry:unsigned}));return {...unsigned,signature:b64(new Uint8Array(await crypto.subtle.sign('Ed25519',source.privateKey,payload)))}}
 const old=await makeTranscript(randomKey());visible=[old];
 const host=createCommentaryRoom(()=>{}),viewer=createCommentaryRoom(()=>{});host.attach({...base,privateKey:source.privateKey});viewer.attach(base);
 const result=t=>({text:'A claim',model:'deepseek-flash',evidence:[{id:t.id,revision:t.revision,quote:'goal'}]});
 await host.publish(result(old),[old],()=>true);viewer.receive('a',sent.at(-1));assert.equal(viewer.list().length,1);assert.equal(viewer.proofState(viewer.list()[0]),'current');
 // Each observation is genuinely source-signed, while the visible transcript window moves.
 for(let baseIndex=0;baseIndex<2200;baseIndex+=100){const chunk=await Promise.all(Array.from({length:100},()=>makeTranscript(randomKey())));for(const t of chunk){visible.push(t);if(visible.length>200)visible.shift();viewer.observe([t])}}
 assert.equal(viewer.historySize(),2000);assert.equal(viewer.proofState(viewer.list()[0]),'current');
 const latest=visible.at(-1);const currentHost=createCommentaryRoom(()=>{});currentHost.attach({...base,privateKey:source.privateKey});await currentHost.publish(result(latest),[latest],()=>true);viewer.receive('b',sent.at(-1));assert.equal(viewer.list().length,2);assert.equal(viewer.proofState(viewer.list()[1]),'current');
 // Validly signed same-id/same-revision divergence cannot replace the observed old proof.
 const conflict=await makeTranscript(old.id,'goal alternate');const conflictHost=createCommentaryRoom(()=>{});conflictHost.attach({...base,privateKey:source.privateKey,transcripts:()=>[conflict]});await conflictHost.publish(result(conflict),[conflict],()=>true);viewer.receive('c',sent.at(-1));assert.equal(viewer.list().length,2);
 const correction=await makeTranscript(old.id,'corrected words',1);viewer.observe([correction]);assert.equal(viewer.proofState(viewer.list()[0]),'stale');
 // Another full rotation cannot evict the updated history of visible evidence.
 for(let baseIndex=0;baseIndex<2100;baseIndex+=100){const chunk=await Promise.all(Array.from({length:100},()=>makeTranscript(randomKey())));for(const t of chunk){visible.push(t);visible.shift();viewer.observe([t])}}
 assert.equal(viewer.historySize(),2000);assert.equal(viewer.proofState(viewer.list()[0]),'stale');assert.equal(viewer.proofState(viewer.list()[1]),'current');
 // A live transcript without visible commentary is pinned too.
 const live=visible[0];visible=[live];
 for(let i=0;i<2100;i+=100){const chunk=await Promise.all(Array.from({length:100},()=>makeTranscript(randomKey())));viewer.observe(chunk)}
 const liveHost=createCommentaryRoom(()=>{});liveHost.attach({...base,privateKey:source.privateKey});await liveHost.publish(result(live),[live],()=>true);viewer.receive('d',sent.at(-1));assert.equal(viewer.proofState(viewer.list().at(-1)),'current');assert.equal(viewer.historySize(),2000);
 // Unbounded forged canonical strings are not admitted into even an empty history.
 const empty=createCommentaryRoom(()=>{});empty.observe([{...old,id:randomKey(),extra:'x'.repeat(100000)}]);assert.equal(empty.historySize(),0);
 viewer.clear();assert.equal(viewer.historySize(),0);
});

test('a room reads the transcript list once per change while peer proofs and corrections take effect immediately',async()=>{
 const source=await createSourceIdentity();
 const context={roomId:'room',sourceKey:source.publicKey,current:()=>true,peers:()=>[],send:()=>true,changed:()=>{}};
 const transcripts=createTranscriptRoom(()=>{});
 transcripts.attach({...context,privateKey:source.privateKey});
 const commentary=createCommentaryRoom(()=>{});
 let reads=0;
 const roomContext={...context,transcripts:()=>{reads++;return transcripts.list()},transcriptVersion:transcripts.transcriptVersion};
 commentary.attach(roomContext);
 const line=await transcripts.publish('The ball crosses the line.',100,900);
 const post={evidence:[{transcript:line,quote:'crosses the line'}]};
 for(let i=0;i<100;i++)assert.equal(commentary.proofState(post),'current');
 assert.equal(reads,2,'once on attach and once after the first transcript');

 const corrected=await transcripts.correct(line.id,'The ball crosses the touchline.');
 assert.equal(commentary.proofState(post),'stale');
 const revised={evidence:[{transcript:corrected,quote:'the touchline'}]};
 assert.equal(commentary.proofState(revised),'current');
 assert.equal(reads,3);
 const conflicting={evidence:[{transcript:{...corrected,text:'Different words'},quote:'Different'}]};
 assert.equal(commentary.proofState(conflicting),'unknown');

 // Reconnect proof frames enter the same history independently of the current transcript window.
 commentary.observe([{...corrected,revision:corrected.revision+1}]);
 assert.equal(commentary.proofState(revised),'stale');
 assert.equal(reads,4,'observing a peer proof reads the visible window for retention');
 commentary.clear();
 commentary.attach(roomContext);
 assert.equal(commentary.proofState(revised),'current','fresh attachment observes even the same transcript version');
 const lastVersion=transcripts.transcriptVersion();
 transcripts.clear();
 assert.notEqual(transcripts.transcriptVersion(),lastVersion);
 commentary.clear();
 commentary.attach(roomContext);
 assert.equal(commentary.proofState(revised),'unknown');
});
