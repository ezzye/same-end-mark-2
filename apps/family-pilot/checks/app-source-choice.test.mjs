import test from 'node:test';import assert from 'node:assert/strict';import {fileURLToPath} from 'node:url';import {readFile} from 'node:fs/promises';import {build} from 'esbuild';
import ts from 'typescript';
const appDir=fileURLToPath(new URL('../',import.meta.url));const original=await readFile(appDir+'/src/app.ts','utf8');
const sourceFile = ts.createSourceFile('app.ts', original, ts.ScriptTarget.Latest, true);
// Include the production declarations the harness instantiates. Neighbouring
// application startup effects run only in the full application.
function declarations(names) {
 const wanted = new Set(names);
 const code = [];
 for (const statement of sourceFile.statements) {
  const name = ts.isVariableStatement(statement)
   ? statement.declarationList.declarations[0].name.getText(sourceFile)
   : statement.name?.getText(sourceFile);
  if (wanted.delete(name)) code.push(statement.getText(sourceFile));
 }
 assert.deepEqual([...wanted], [], 'missing production declaration');
 return code.join('\n');
}
const fragment = declarations(['RetainedSourceOffer', 'retainedSourceChoice', 'sourceChoiceBridge',
 'sourceChoiceReason', 'offerRetainedSource', 'renderRetainedSourceChoice']);
const harness=`import {createRetainedSourceChoice} from './src/retained-source-choice';import {createProgrammePlayback} from './src/programme-playback';
export function makeHarness(){
 let archiveMissing=false,archiveHeads=new Map(),archiveWaitReason='missing',archiveRepairState='idle';
 let session=1,ws={},role='viewer',roomId='room',sourceKey='key',retainedHead,adaptiveRetainedAudio, explicitProgrammePause=false,streamSoundEnabled=true;
 const socket=ws,owner={active:true},log=[],nodes=new Map();let release;let retirement=new Promise(r=>release=r),verified=true;let retainedOwner=owner;
 const media={muted:true,playing:false};const port={mute:(v:boolean)=>{media.muted=v},pause:()=>{media.playing=false},play:async()=>{media.playing=true},seekLatest:()=>{}};
 const programme=createProgrammePlayback({ports:{live:port,video:port,audio:port},preservedLive:{requiresReservation:()=>false,pauseCommitted:()=>true,previewReservation:()=>({ok:false}),reserve:()=>({ok:false})}});
 let old={status:()=>({failed:null}),close:async()=>{log.push('close');await retirement},whenSettled:async()=>({verified})};let retainedAudio=old;
 let offeredHead={recordingId:'new',epochId:'newEpoch',expiresAtMs:Date.now()+60000,state:'running',profile:'aac96'};
 const room={currentRenditionHead:(profile:string)=>profile==='aac96'?offeredHead:undefined,currentHead:()=>undefined};let liveAudioRoom=room;
 const audioPolicy={settings:{initialProfile:'aac96'}},audioPlayer={stop:()=>log.push('audio-stop')},viewer={stop:()=>log.push('video-stop')};
 const $=<T>(id:string):any=>{if(!nodes.has(id))nodes.set(id,{classList:{toggle:()=>{}},checked:false});return nodes.get(id)};
 const startStreamWatching=()=>{};const renderProgramme=()=>{};
 function acceptRetainedHead(head:any,profile:any){log.push('activate:'+head.recordingId);retainedAudio={status:()=>({failed:null}),close:async()=>{},whenSettled:async()=>({verified:true})};retainedOwner={active:true};queueMicrotask(()=>programme.setLive({sourceId:head.recordingId,available:true,connected:true,decodable:true,startReady:true,returnReady:true}));}
 ${fragment}
 programme.setLive({sourceId:'old',available:true,connected:true,decodable:true,startReady:true,returnReady:true});programme.backToLive();
 return {programme,media,log,offer:(id:string,reason:any='source-change')=>offerRetainedSource(id,room,session,socket,reason),confirm:()=>retainedSourceChoice?.confirm(),state:()=>retainedSourceChoice?.state(),render:()=>renderRetainedSourceChoice(),release:()=>release(),badCleanup:()=>{verified=false},stale:()=>{offeredHead=undefined as any},replace:(id:string)=>{offeredHead={...offeredHead,recordingId:id}},disconnect:()=>{session++},closeChoice:()=>retainedSourceChoice?.close(),pause:()=>{explicitProgrammePause=true;programme.pause()},sound:(on:boolean)=>{streamSoundEnabled=on},soundEnabled:()=>streamSoundEnabled};
}`;
const out=await build({stdin:{contents:harness,resolveDir:appDir,loader:'ts'},bundle:true,format:'esm',platform:'node',write:false});const {makeHarness}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'));
const turn=()=>new Promise(r=>setTimeout(r,0));
test('offer preserves current sound; explicit confirmation activates only fresh source after cleanup',async()=>{const f=makeHarness();await turn();assert.equal(f.media.playing,true);f.offer('new');assert.equal(f.media.playing,true);assert(!f.log.includes('close'));const p=f.confirm();assert.equal(f.media.playing,false);assert(!f.log.some(x=>x.startsWith('activate:')));f.release();assert.equal(await p,true);await turn();assert.equal(f.programme.state.sourceChangeBlocked,false);assert.equal(f.programme.state.live.sourceId,'new');assert.equal(f.programme.state.owner,'live')});
test('explicit paused intent remains paused after source choice',async()=>{const f=makeHarness();await turn();f.pause();f.offer('new');const p=f.confirm();f.release();assert.equal(await p,true);await turn();assert.equal(f.programme.state.intent,'paused');assert.notEqual(f.programme.state.owner,'live');assert.equal(f.media.playing,false)});
test('same id refresh survives retirement; changed offer/session/close rejects stale activation',async()=>{for(const mode of ['same','different','session','close']){const f=makeHarness();await turn();f.offer('new');const p=f.confirm();if(mode==='same')f.offer('new');if(mode==='different')f.offer('other');if(mode==='session')f.disconnect();if(mode==='close')f.closeChoice();f.release();assert.equal(await p,mode==='same');assert.equal(f.log.some(x=>x==='activate:new'),mode==='same')}});
test('unverified cleanup and expired source never activate',async()=>{for(const mode of ['cleanup','stale']){const f=makeHarness();await turn();f.offer('new');const p=f.confirm();if(mode==='cleanup')f.badCleanup();else f.stale();f.release();assert.equal(await p,false);assert(!f.log.some(x=>x.startsWith('activate:')))}});
test('a recovery offer for old source cannot replace pending fresh source choice',async()=>{const f=makeHarness();await turn();f.offer('new','source-change');f.offer('old','recovery');assert.equal(f.state().offered,'new');const p=f.confirm();f.release();assert.equal(await p,true);assert(f.log.includes('activate:new'))});

test('source confirmation does not mutate the global sound preference',async()=>{const f=makeHarness();await turn();f.sound(false);f.offer('new');const p=f.confirm();f.release();assert.equal(await p,true);assert.equal(f.soundEnabled(),false)});
async function runHead(identity,head,profile,roomProfile="legacy"){
 const handler = declarations(['acceptRetainedHead']);
 const fixture=`export function run(identity:any,head:any,profile:any,roomProfile:any){const CHAT_ROOM_PROFILE="social";let archiveBoot=false,archiveMissing=false,archiveHeads=new Map();function renderProgramme(){}let session=1,ws={},liveAudioRoom={},adaptiveRetainedAudio=identity.profile==='legacy'?undefined:{},retainedAudio={status:()=>({identity})},audioPolicy={settings:{enabled:true}},offers=[];const room=liveAudioRoom,socket=ws;function offerRetainedSource(id:any,_r:any,_g:any,_s:any,reason:any){offers.push({id,reason})}${handler}acceptRetainedHead(head,profile,room,1,socket);return offers}`;
 const code=await build({stdin:{contents:fixture,resolveDir:appDir,loader:'ts'},bundle:true,format:'esm',platform:'node',write:false});const {run}=await import('data:text/javascript;base64,'+Buffer.from(code.outputFiles[0].contents).toString('base64'));return run(identity,head,profile,roomProfile);
}
test('actual head handler ignores same legacy epoch and offers a distinct legacy epoch while modern is active',async()=>{
 const identity={recordingId:'old',epochId:'old-modern',profile:'aac96'};
 assert.deepEqual(await runHead(identity,{epochId:'old'},'legacy'),[]);
 assert.deepEqual(await runHead(identity,{epochId:'new-legacy'},'legacy'),[{id:'new-legacy',reason:'source-change'}]);
});
test('actual head handler offers late modern source when legacy bridge owns sound',async()=>{
 assert.deepEqual(await runHead({recordingId:'old',epochId:'old',profile:'legacy'},{recordingId:'new-modern',epochId:'modern-epoch',profile:'aac96'},'aac96'),[{id:'new-modern',reason:'source-change'}]);
});

test('social feed suppresses both retained-source offers on head arrival',async()=>{
 const identity={recordingId:'old',epochId:'old',profile:'legacy'};
 assert.deepEqual(await runHead(identity,{recordingId:'new',epochId:'new',profile:'aac96'},'aac96','social'),[]);
 assert.deepEqual(await runHead({...identity,profile:'aac96'},{epochId:'another'},'legacy','social'),[]);
});
