import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const compiled = await build({entryPoints:['src/independent-timeline.ts'],bundle:true,write:false,platform:'node',format:'esm'});
const {commonFromNative,nativeFromCommon,objectCommonRange,chooseIndependentStart} = await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].contents).toString('base64'));
const map = (timescale=48000, firstCommonTicks=-2112, firstPtsTicks=0, editMediaTimeTicks=2112) => ({timescale,firstCommonTicks,commonTimescale:timescale,firstPtsTicks,editMediaTimeTicks,movieTimescale:1000});
const close = (a,b) => assert(Math.abs(a-b)<1e-9, `${a} differs from ${b}`);
const object = (track,sequence,startTicks,durationTicks) => ({kind:'media',track,sequence,startTicks,durationTicks});
function head(audioMap=map(48000,0,0,0),videoMap=map(1000,0,0,0)) {
  return {tracks:{
    audio:{map:audioMap,media:Array.from({length:12},(_,i)=>object('audio',i+1,i*24000,24000))},
    muxed:{map:videoMap,media:Array.from({length:3},(_,i)=>object('muxed',i+1,i*2000,2000))},
  }};
}

test('negative AAC priming edit maps native zero to shared zero at both rates',()=>{
  for(const rate of [44100,48000]) for(const native of [0,0.1,3.75,14390]) {
    const value=map(rate);close(commonFromNative(value,native),native);close(nativeFromCommon(value,native),native);
  }
});
test('positive first PTS and nanosecond video origin retain their explicit offsets',()=>{
  const audio=map(48000,4800,4800,0);
  close(commonFromNative(audio,.1),.1);close(nativeFromCommon(audio,4.5),4.5);
  const video={...map(90000,1234567,0,0),commonTimescale:1e9};
  close(commonFromNative(video,0),.001234567);close(nativeFromCommon(video,.001234567),0);
  close(commonFromNative(video,nativeFromCommon(video,4321.123456)),4321.123456);
});
test('fragment range uses composition ticks and source anchor, without descriptor milliseconds',()=>{
  const descriptor={...object('audio',99,144000,24000),mediaStartMs:999999,durationMs:1};
  const range=objectCommonRange(map(),descriptor);close(range[0],2.956);close(range[1],3.456);
  assert.throws(()=>objectCommonRange(map(),{...descriptor,kind:'init'}),/Initialization/);
});
test('joining chooses common retained time and each containing object at a boundary',()=>{
  assert.deepEqual(chooseIndependentStart(head()),{commonSeconds:3,firstSequence:{audio:7,muxed:2}});
  const late=head();late.tracks.audio.media=late.tracks.audio.media.slice(8);
  assert.deepEqual(chooseIndependentStart(late),{commonSeconds:4,firstSequence:{audio:9,muxed:3}});
});
test('missing, non-overlapping or insufficient retained media cannot start',()=>{
  const missing=head();missing.tracks.audio.media=[];assert.equal(chooseIndependentStart(missing),undefined);
  const disjoint=head();disjoint.tracks.audio.media=[object('audio',90,480000,24000)];assert.equal(chooseIndependentStart(disjoint),undefined);
  const short=head();short.tracks.audio.media=[object('audio',1,0,24000)];assert.equal(chooseIndependentStart(short),undefined);
  const gap=head();gap.tracks.audio.media=gap.tracks.audio.media.filter(x=>x.sequence!==7);assert.equal(chooseIndependentStart(gap),undefined);
});
