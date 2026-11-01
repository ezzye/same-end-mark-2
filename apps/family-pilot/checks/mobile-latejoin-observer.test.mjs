import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {mobileMasterTransform} from './mobile-leaf-transform.mjs';

const fixtureSource=await readFile(new URL('./mobile-latejoin-observer.mjs',import.meta.url),'utf8');

test('master transform is anchored exactly once and rejects drift', async () => {
  const source=await readFile('src/audio-master-playout.ts','utf8');
  const transformed=mobileMasterTransform(source);
  assert.match(transformed,/mobileLateJoinProbe\?\.recordOptions\(options\)/);
  assert.throws(()=>mobileMasterTransform('unexpected source'));
  assert.throws(()=>mobileMasterTransform(transformed));
});

test('observer records start and first clocks while preserving native promise and ownership', () => {
  const code=readFileSyncFixture();
  const promise=Promise.resolve();class Media {play(){return promise;}}
  const video=new Media(),audio=new Media();
  for(const [element,time] of [[video,8],[audio,13]])Object.assign(element,{currentTime:time,paused:true,seeking:false,readyState:4,buffered:{length:1,start:()=>time,end:()=>time+2}});
  const document={querySelector:selector=>selector==='#player'?video:selector.startsWith('audio')?audio:null};
  const window={};runInNewContext(code,{window,document,HTMLMediaElement:Media,Reflect,structuredClone});
  const map={timescale:1000,firstPtsTicks:0,firstCommonTicks:-2000,commonTimescale:1000,editMediaTimeTicks:0,movieTimescale:1000};
  const initial=window.mobileLateJoinProbe.snapshot();assert.equal(initial.first.audio,null);assert.equal(initial.current.audio.currentTime,13);assert.equal(initial.current.video.ranges[0][0],8);
  window.mobileLateJoinProbe.recordOptions({startCommonSeconds:11,firstAudioSequence:10,audioMap:map,videoMap:map});
  assert.equal(video.play(),promise);assert.equal(audio.play(),promise);video.play();
  const result=window.mobileLateJoinProbe.snapshot();assert.equal(result.options.startCommonSeconds,11);assert.equal(result.first.audio.currentTime,13);assert.equal(result.first.video.currentTime,8);assert.equal(result.counts.video,2);assert.equal(result.overflow,false);
  audio.buffered={length:9,start:()=>0,end:()=>1};const truncated=window.mobileLateJoinProbe.snapshot();assert.equal(truncated.overflow,true);assert.equal(truncated.current.audio.ranges.length,0);
  const later=()=>promise;Media.prototype.play=later;window.mobileLateJoinProbe.dispose();assert.equal(Media.prototype.play,later);
});
function readFileSyncFixture() {
  return fixtureSource.replace('export function','function')+'\ninstallMobileLateJoinObserver();';
}
