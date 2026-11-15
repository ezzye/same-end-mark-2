import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
const built=await build({stdin:{contents:"export * from './src/live-transcript-publisher.ts';export * from './src/transcript-room.ts';export * from './src/authority.ts';export * from './src/commentary-controller.ts'",resolveDir:process.env.SPEECH_REVIEW_BASELINE_ROOT||process.cwd()},bundle:true,platform:'node',format:'esm',write:false});
const {createLiveTranscriptPublisher,createTranscriptRoom,createSourceIdentity,createCommentaryController}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const fixture=JSON.parse(await readFile('checks/fixtures/speech-review-observed.json','utf8'));
test('observed complete result is signed unchanged but held from automatic commentary',async()=>{
 const source=await createSourceIdentity(),sent=[],requests=[];const room=createTranscriptRoom(()=>{});const current=()=>true;
 const commentary=createCommentaryController();room.attach({roomId:'room',sourceKey:source.publicKey,privateKey:source.privateKey,current,peers:()=>['peer'],send:(_id,raw)=>{sent.push(raw);return true},changed:()=>commentary.observe()});
 commentary.attach({roomId:'room',sourceKey:source.publicKey,token:'local',config:{available:true,url:'',editorialBatchMs:1,maxRequests:2},current,active:current,transcripts:()=>room.list(),status:()=>{},publish:async()=>{},request:async body=>{requests.push(body);return {requestId:body.requestId,result:{text:'',evidence:[],model:'deepseek-flash'}}}});commentary.enable(true);
 const publisher=createLiveTranscriptPublisher();publisher.start({current,publish:room.publish,status:()=>{}});
 const evidence={concern:'repetitive-speech'};for(const s of fixture.segments)publisher.enqueue(s,evidence);
 await new Promise(r=>setTimeout(r,100));publisher.stop();commentary.detach();
 assert.equal(sent.length,1);assert.equal(room.list()[0].text,fixture.segments.map(s=>s.text).join(' '));assert.equal(requests.length,0,'repetitive signed window must not reach automatic commentary');assert.equal(room.list()[0].concern,'repetitive-speech');
});
