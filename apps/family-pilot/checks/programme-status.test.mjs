import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({entryPoints:['src/programme-status.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {finishedPictureStatus,soundControlCopy,playingPictureStatus,returnToSoundCopy}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
const playing={ownsLive:true,muted:false,volume:1,paused:false,ended:false,readyState:4,nativeState:'playing',sourceState:'running',stalled:false,observedPlaying:true};
test('finished picture reports reason and observed sound accurately',()=>{
 assert.equal(finishedPictureStatus('ended',playing),'Earlier clip finished · buffered source sound continues');
 assert.equal(finishedPictureStatus('error',playing),'Earlier clip unavailable · buffered source sound continues');
 assert.equal(finishedPictureStatus('skipped',playing),'Earlier clip skipped · buffered source sound continues');
 for(const change of [{muted:true},{volume:0}]) assert.match(finishedPictureStatus('ended',{...playing,...change}),/sound is muted/);
 for(const change of [{observedPlaying:false},{paused:true},{ended:true},{readyState:2},{nativeState:'ready'},{stalled:true},{ownsLive:false}]) assert.match(finishedPictureStatus('ended',{...playing,...change}),/not currently playing/);
 assert.match(finishedPictureStatus('ended',{...playing,sourceState:'ended'}),/final shared sound continues/);
 assert.match(finishedPictureStatus('ended',{...playing,sourceState:'ended',nativeState:'ended'}),/shared sound has ended/);
});
test('sound controls are a global preference and name current or pending source',()=>{
 for(const [state,word] of [[{owner:'live',pending:null},'buffered source'],[{owner:'video',pending:null},'clip sound'],[{owner:'audio',pending:null},'earlier audio'],[{owner:null,pending:'video'},'Preparing clip sound'],[{owner:null,pending:null},'whole stream']]){
  assert.equal(soundControlCopy(state,false).label,'Enable sound');
  assert.equal(soundControlCopy(state,true).label,'Mute sound');
  assert.match(soundControlCopy(state,true).note,new RegExp(word));
 }
 const retry=soundControlCopy({owner:'live',pending:null,blocked:'video'},true);
 assert.equal(retry.label,'Enable sound');assert.match(retry.note,/blocked.*retry/i);
});
test('picture sound claims require playback evidence and enabled native sound',()=>{
 const live='buffered source sound continues';
 assert.match(playingPictureStatus({owner:'video',enabled:true,muted:false,volume:1,observedPlaying:false},live),/not currently playing/);
 assert.equal(playingPictureStatus({owner:'video',enabled:true,muted:false,volume:1,observedPlaying:true},live),'Earlier clip playing · clip sound playing');
 for(const change of [{enabled:false},{muted:true},{volume:0}])assert.match(playingPictureStatus({owner:'video',enabled:true,muted:false,volume:1,observedPlaying:true,...change},live),/muted/);
 assert.equal(playingPictureStatus({owner:'live',enabled:true,muted:false,volume:1,observedPlaying:true},live),'Earlier clip playing · buffered source sound continues');
});
test('return copy distinguishes retained saved position, legacy jump and ended tail',()=>{
 assert.match(returnToSoundCopy(true,false,false,true,false).note,/saved sound position/);
 assert.match(returnToSoundCopy(true,true,false,true,false).note,/saved sound position/);
 assert.equal(returnToSoundCopy(true,true,false,true,false).label,'Back to final sound');
 assert.match(returnToSoundCopy(false,true,false,true,false).note,/jump ahead/);
 assert.match(returnToSoundCopy(true,false,false,true,true).note,/no longer available/);
 assert.equal(returnToSoundCopy(true,true,true,false,false).label,'Back to stream');
});

test('a picture-only goal never claims recorded sound or obscures separate live sound',()=>{
 const clip={owner:'video',enabled:true,muted:false,volume:1,observedPlaying:true};
 assert.equal(playingPictureStatus(clip,'waiting',true),'Earlier clip playing · no sound in this clip');
 assert.equal(playingPictureStatus({...clip,owner:'live'},'shared sound continues',true),'Earlier clip playing · shared sound continues');
 assert.equal(finishedPictureStatus('skipped',{...playing,ownsLive:false,muted:true},true),'Earlier clip skipped · no sound in this clip');
 assert.equal(finishedPictureStatus('ended',playing,true),'Earlier clip finished · buffered source sound continues');
});
