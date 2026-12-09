import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import ts from 'typescript';

const bundle=await build({entryPoints:['src/display-capture-options.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {displayCaptureOptions}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

test('fresh options request local suppression while retaining capture settings',()=>{
 for(const fps of [15,30]){
  const first=displayCaptureOptions(fps),second=displayCaptureOptions(fps);
  assert.deepEqual(first,{video:{frameRate:fps},selfBrowserSurface:'exclude',surfaceSwitching:'exclude',audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false,suppressLocalAudioPlayback:true}});
  assert.notEqual(first,second);assert.notEqual(first.audio,second.audio);assert.notEqual(first.video,second.video);
  first.audio.suppressLocalAudioPlayback=false;assert.equal(second.audio.suppressLocalAudioPlayback,true);
 }
});

const handoffBundle=await build({entryPoints:['src/shared-tab-sound.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createRetainedTabSoundHold,createSharedTabSound}=await import('data:text/javascript;base64,'+Buffer.from(handoffBundle.outputFiles[0].contents).toString('base64'));

function setup({play=()=>Promise.resolve()}={}) {
 const document=Object.assign(new EventTarget(),{hidden:false});
 const log=[],monitors=[],controlStates=[];
 let failRoomMute=false, post=false;
 const handoff=createSharedTabSound({document,postPlaying:()=>post,audioStream:track=>({track}),controlChanged:state=>controlStates.push(state),audio:()=>{
  const monitor={paused:true,srcObject:null,play(){this.paused=false;return play()},pause(){this.paused=true},get muted(){return this.quiet},set muted(value){if(value!==this.quiet)log.push(['source',value]);this.quiet=value}};
  monitors.push(monitor);return monitor;
 },setRoomQuiet:()=>{if(failRoomMute)throw Error('Native output failed');log.push(['room',handoff.quietRoom])}});
 return {handoff,monitors,log,controlStates,post(value){post=value;handoff.refresh()},failRoomMute(value){failRoomMute=value},hide(value){document.hidden=value;document.dispatchEvent(new Event('visibilitychange'))}};
}
function captured({surface='browser',suppressed=true,audio=true}={}) {
 const track=settings=>Object.assign(new EventTarget(),{readyState:'live',getSettings:()=>settings});
 const picture=track({displaySurface:surface}),sound=track({suppressLocalAudioPlayback:suppressed});
 return {getVideoTracks:()=>[picture],getAudioTracks:()=>audio?[sound]:[]};
}
test('tab sound hands off in silence-first order without changing the publishing track',async()=>{
 const {handoff,monitors,log,hide,post}=setup(),stream=captured();
 handoff.attach('story',stream);
 await Promise.resolve();
 assert.equal(handoff.quietRoom,true);
 assert.equal(monitors[0].srcObject.track,stream.getAudioTracks()[0]);
 assert.equal(monitors[0].muted,false);
 log.length=0;hide(true);hide(false);
 assert.deepEqual(log,[], 'reading and chatting leave the programme audible');
 post(true);post(false);
 assert.deepEqual(log,[['source',true],['room',false],['room',true],['source',false]]);
 stream.getAudioTracks()[0].dispatchEvent(new Event('ended'));
 assert.equal(monitors[0].muted,true);assert.equal(monitors[0].paused,true);assert.equal(monitors[0].srcObject,null);
 assert.equal(handoff.quietRoom,false);
});

test('only confirmed suppressed browser audio loops back and a stale release cannot clear its successor',async()=>{
 const {handoff,monitors,hide}=setup(),older=captured();
 handoff.attach('story',captured({surface:'monitor'}));hide(true);
 assert.equal(handoff.quietRoom,false);
 handoff.attach('story',captured({audio:false}));
 assert.equal(handoff.quietRoom,false);
 handoff.attach('story',captured({suppressed:false}));
 assert.equal(handoff.quietRoom,true,'native audio may still be audible');
 assert.equal(monitors.length,0);
 handoff.attach('story',older);
 const fresh=captured();
 handoff.attach('story',fresh);
 await Promise.resolve();
 handoff.detach('story',older);
 assert.equal(monitors[0].srcObject,null);
 assert.equal(monitors[1].srcObject.track,fresh.getAudioTracks()[0]);
 handoff.detach('cast');assert.equal(monitors[1].muted,false);
 handoff.detach('story',fresh);assert.equal(monitors[1].srcObject,null);
});

test('failure to silence the room never enables the source monitor',async()=>{
 const rig=setup();
 rig.handoff.attach('story',captured());
 await Promise.resolve();
 rig.post(true);rig.failRoomMute(true);rig.post(false);
 assert.equal(rig.monitors[0].muted,true);
 rig.failRoomMute(false);rig.hide(true);
 assert.equal(rig.monitors[0].muted,false);
});

test('host mute changes only the local output and follows source replacements',async()=>{
 const rig=setup(), stream=captured(), track=stream.getAudioTracks()[0];
 Object.defineProperty(track,'enabled',{value:true,writable:false});
 rig.handoff.attach('story',stream);
 await Promise.resolve();
 rig.handoff.toggleLocalSound();
 assert.equal(rig.controlStates.at(-1),'muted');
 assert.equal(rig.handoff.quietRoom,true);
 rig.hide(true);rig.hide(false);rig.post(true);rig.post(false);
 assert.equal(rig.monitors[0].muted,true);
 assert.equal(rig.monitors[0].srcObject.track,track);
 assert.equal(track.readyState,'live');
 const replacement=captured();
 rig.handoff.attach('story',replacement);
 assert.equal(rig.monitors[1].muted,true);
 assert.equal(rig.monitors[1].paused,true);
 rig.handoff.detach('story',stream);
 assert.equal(rig.controlStates.at(-1),'muted');
 rig.handoff.toggleLocalSound();
 await Promise.resolve();
 assert.equal(rig.monitors[1].muted,false);
 assert.equal(rig.controlStates.at(-1),'on');
 rig.handoff.detach('story',replacement);
 assert.equal(rig.controlStates.at(-1),'hidden');
});

test('mute wins over a pending monitor start and unsupported capture never offers a working toggle',async()=>{
 let finish;
 const rig=setup({play:()=>new Promise(resolve=>{finish=resolve})});
 rig.handoff.attach('story',captured());
 rig.handoff.toggleLocalSound();finish();await Promise.resolve();
 assert.equal(rig.monitors[0].muted,true);
 assert.equal(rig.controlStates.at(-1),'muted');
 rig.handoff.attach('cast',captured({suppressed:false}));
 assert.equal(rig.controlStates.at(-1),'unavailable');
 rig.handoff.toggleLocalSound();
 assert.equal(rig.monitors.length,1);
 rig.handoff.attach('story',captured({audio:false}));
 assert.equal(rig.controlStates.at(-1),'hidden');
});

test('a denied monitor start exposes one explicit retry and discards late starts after cleanup',async()=>{
 let calls=0,finishRetry;
 const rig=setup({play:()=>++calls===1 ? Promise.reject(new DOMException('Autoplay blocked','NotAllowedError')) : new Promise(resolve=>{finishRetry=resolve;})});
 const stream=captured();
 rig.handoff.attach('story',stream);
 await Promise.resolve();
 assert.deepEqual(rig.controlStates,['starting','blocked']);
 rig.hide(true);
 assert.equal(rig.monitors[0].muted,true);
 assert.equal(calls,1,'visibility never retries a denied audio start');
 rig.handoff.toggleLocalSound();rig.handoff.toggleLocalSound();
 assert.equal(calls,2);
 assert.deepEqual(rig.controlStates,['starting','blocked','starting']);
 rig.handoff.detach('story',stream);
 finishRetry();
 await Promise.resolve();
 assert.deepEqual(rig.controlStates,['starting','blocked','starting','hidden']);
 assert.equal(rig.monitors[0].muted,true);
 assert.equal(rig.monitors[0].srcObject,null);
});

test('a rejected monitor stream leaves capture live and the local control unavailable',()=>{
 const states=[],stream=captured();
 const handoff=createSharedTabSound({document:Object.assign(new EventTarget(),{hidden:false}),
  postPlaying:()=>false,setRoomQuiet:()=>{},controlChanged:state=>states.push(state),
  audioStream:track=>({track}),audio:()=>({set srcObject(_){throw Error('Unsupported local stream')}})});
 handoff.attach('story',stream);
 handoff.toggleLocalSound();
 assert.deepEqual(states,['unavailable']);
 assert.equal(handoff.monitoring,false);
 assert.equal(stream.getAudioTracks()[0].readyState,'live');
});

test('retry success restores programme sound while reading the room',async()=>{
 let calls=0;
 const rig=setup({play:()=>++calls===1 ? Promise.reject(Error('Autoplay blocked')) : Promise.resolve()});
 rig.handoff.attach('story',captured());
 await Promise.resolve();
 rig.handoff.toggleLocalSound();
 await Promise.resolve();
 assert.deepEqual(rig.controlStates,['starting','blocked','starting','on']);
 assert.equal(rig.monitors[0].muted,false);
 rig.hide(true);
 assert.equal(rig.monitors[0].muted,false);
});

test('retained visibility hold restores only its already playing, still-authorised owner',()=>{
 const hold=createRetainedTabSoundHold(),calls=[];
 const output=name=>({setMuted(muted){calls.push([name,muted]);},play(){calls.push([name,'play']);return Promise.resolve();}});
 const retained=output('same'),replacement=output('replacement');
 hold.sync(retained,true,true,true);
 hold.sync(retained,false,true,false);
 assert.deepEqual(calls,[['same',true],['same',false],['same','play']]);
 calls.length=0;
 hold.sync(retained,true,true,false);
 hold.sync(retained,false,true,false);
 assert.deepEqual(calls,[['same',true],['same',false]],'an initially paused selection never restarts');
 calls.length=0;
 hold.sync(retained,true,true,true);
 hold.sync(retained,true,false,false);
 hold.sync(retained,false,true,false);
 assert.deepEqual(calls,[['same',true],['same',true],['same',false]],'a user mute while hidden revokes the return');
 calls.length=0;
 hold.sync(retained,true,true,true);
 hold.sync(replacement,false,true,false);
 assert.deepEqual(calls,[['same',true],['replacement',false]],'a replacement never inherits the return');
});

test('retained return survives a temporarily unavailable output and retries the same held owner',()=>{
 const hold=createRetainedTabSoundHold();
 let rebind='throws',muted=false,resumes=0;
 const output={setMuted(value){if(!value&&rebind==='throws')throw Error('Retained output unavailable');if(value||!rebind)muted=value;},play(){resumes++;return Promise.resolve();}};
 const sync=quiet=>hold.sync(output,quiet,true,!muted,()=>muted);
 sync(true);
 assert.throws(()=>sync(false),/unavailable/);
 assert.equal(muted,true);assert.equal(resumes,0);
 rebind='waiting';
 assert.throws(()=>sync(false),/still held/);
 assert.equal(muted,true);assert.equal(resumes,0);
 rebind='';
 sync(false);
 assert.equal(muted,false);assert.equal(resumes,1);
 sync(false);
 assert.equal(resumes,1);
});

test('every actual app capture call uses the shared options with its original frame rate',async()=>{
 const source=await readFile('src/app.ts','utf8'),file=ts.createSourceFile('app.ts',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS),calls=[];
 function visit(node){if(ts.isCallExpression(node)&&node.expression.getText(file)==='navigator.mediaDevices.getDisplayMedia')calls.push(node);ts.forEachChild(node,visit)}visit(file);
 // Both host entry paths use the same timed picker.
 assert.match(source,/choose:selectMomentsCapture/);
 assert.match(source,/selected\s*\?\?\s*await chooseTimedMomentsCapture\(\)/);
 // The third is a guest offering a tab to the host (ADR-137), at the room's frame rate.
 assert.equal(calls.length,3);
 assert.deepEqual(calls.map(c=>c.arguments.map(a=>a.getText(file)).join(',')).sort(),['displayCaptureOptions(15)','displayCaptureOptions(15)','displayCaptureOptions(30)']);
});
