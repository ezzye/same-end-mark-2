import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({entryPoints:['src/programme-status.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {finishedPictureStatus,soundControlCopy}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
const playing={ownsLive:true,muted:false,volume:1,paused:false,ended:false,readyState:4,nativeState:'playing',sourceState:'running',stalled:false};
test('finished picture reports reason and observed sound accurately',()=>{
 assert.equal(finishedPictureStatus('ended',playing),'Earlier clip finished · live sound continues');
 assert.equal(finishedPictureStatus('error',playing),'Earlier clip unavailable · live sound continues');
 assert.equal(finishedPictureStatus('skipped',playing),'Earlier clip skipped · live sound continues');
 for(const change of [{muted:true},{volume:0}]) assert.match(finishedPictureStatus('ended',{...playing,...change}),/sound is muted/);
 for(const change of [{paused:true},{ended:true},{readyState:2},{nativeState:'ready'},{stalled:true},{ownsLive:false}]) assert.match(finishedPictureStatus('ended',{...playing,...change}),/not currently playing/);
 assert.match(finishedPictureStatus('ended',{...playing,sourceState:'ended'}),/final shared sound continues/);
 assert.match(finishedPictureStatus('ended',{...playing,sourceState:'ended',nativeState:'ended'}),/shared sound has ended/);
});
test('sound controls name the actual or selected sound without promising playback',()=>{
 const empty={owner:null,pending:null};
 for(const state of [empty,{...empty,owner:'live'},{...empty,pending:'live'}, {...empty,selection:{kind:'video'}}, {...empty,selection:{kind:'audio',finished:true}}]){
  assert.equal(soundControlCopy(state,false).label,'Enable live sound');
  assert.equal(soundControlCopy(state,true).label,'Mute live sound');
  assert.equal(soundControlCopy(state,true).note,'Earlier video stays muted. These controls change live sound.');
 }
 for(const state of [{...empty,owner:'audio'},{...empty,pending:'audio'},{...empty,selection:{kind:'audio'}}]){
  assert.equal(soundControlCopy(state,false).label,'Enable earlier audio');
  assert.equal(soundControlCopy(state,true).label,'Mute earlier audio');
  assert.match(soundControlCopy(state,false).note,/selected audio clip/);
 }
 assert.equal(soundControlCopy({...empty,owner:'live',selection:{kind:'audio'}},true).label,'Mute live sound');
});

test('blocked sound offers an honest retry even if the preference is enabled',()=>{
 for(const selection of [undefined,{kind:'video'},{kind:'audio'}]){const copy=soundControlCopy({owner:null,pending:null,blocked:'audio',selection},true);assert.equal(copy.label,'Enable sound');assert.match(copy.note,/Tap to try again/);assert.doesNotMatch(copy.note,/video stays muted/)}
});
