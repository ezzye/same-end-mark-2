import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {build} from 'esbuild';

const {outputFiles}=await build({entryPoints:['src/football-picture.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createFootballPictureClock,pitchFraction}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));

const change={lastOldMs:130_000,firstNewMs:150_000,settledMs:159_000};
const series=(clock,start,values)=>values.forEach((v,i)=>clock.note((start+i)*1000,v/100));
const wide=[59,55,52,60,54],close=[12,9];

test('a return to the old score cannot move the camera cue past a delayed finish',()=>{
 const clock=createFootballPictureClock();
 series(clock,77,[...wide,...close,...Array(38).fill(25)]);
 const noisy={firstVoteMs:105_000,lastOldMs:117_000,firstNewMs:121_000,settledMs:121_000};
 const anchor=clock.locate(noisy);
 assert.ok(anchor>=78_000&&anchor<=95_000,'keep the pass before the shot at 80 seconds');
 assert.equal(clock.locate(noisy,88_000),undefined,'do not reuse a prior scoring play');
 assert.equal(clock.locate({...noisy,firstVoteMs:60_000}),clock.locate({...noisy,firstVoteMs:undefined}));
});

test('a late vote can recover the attack even with a second close-up just after the new score',()=>{
  const clock=createFootballPictureClock();
  series(clock,99,[...wide,...close,...Array(40).fill(28),...wide,...close]);
  assert.equal(clock.locate(change),116_000);
  assert.equal(clock.locate(change,110_000),undefined,'the previous goal owns that close-up');
  assert.equal(clock.recentBreak(106_000),true);
  assert.equal(clock.recentBreak(144_000),false);
  assert.equal(clock.recentBreak(151_000),false,'do not look ahead to the second low picture');
  assert.equal(clock.recentBreak(152_000),true);
  clock.reset();
  assert.equal(clock.locate(change),undefined);
  assert.equal(clock.recentBreak(159_000),false);
});

test('a flash, a frozen camera, a replay, a real gap or resumed play do not move a score cut',()=>{
  for(const [start,values] of [
    [129,[...wide,5,60,55]], [123,Array(25).fill(70)], [128,Array(18).fill(0)],
    [110,[...wide,...close,...Array(18).fill(55)]], [150,[...wide,...close]],
    [71,[...wide,...close]], [132,[...wide,30,27]], [131,[55,55,55,...close]],
  ]){
    const clock=createFootballPictureClock();
    series(clock,start,values);
    assert.equal(clock.locate(change),undefined,JSON.stringify([start,values]));
  }
  const clock=createFootballPictureClock();
  series(clock,125,wide);series(clock,133,close);
  assert.equal(clock.locate(change),undefined);
  series(clock,135,[...wide,...close]);assert.equal(clock.locate(change),134_000);
  clock.note(143_000,.7);assert.equal(clock.locate(change),undefined);
});

test('a cut is a timing hint only and stays bounded when the vote is quick',()=>{
  const clock=createFootballPictureClock();
  series(clock,99,[...wide,...close]);
  assert.equal(clock.locate({lastOldMs:123_000,firstNewMs:128_000,settledMs:134_000}),109_000);
  assert.equal(clock.locate({lastOldMs:128_000,firstNewMs:128_000,settledMs:134_000}),undefined);
  assert.equal(clock.locate({...change,settledMs:140_000}),undefined);
  assert.equal(clock.locate({...change,settledMs:165_000}),undefined);
});

test('disabled, missing and failed picture reads never interrupt encoding, no frame is kept',()=>{
  const rgba=new Uint8ClampedArray([25,130,18,255,100,81,5,255,26,35,2,255,0,100,120,255]);
  assert.equal(pitchFraction(rgba),.25);
  let draws=0,clears=0;
  const original=globalThis.OffscreenCanvas;
  globalThis.OffscreenCanvas=class {
    getContext(){return {getImageData:()=>({data:rgba}),clearRect(){clears++}}}
  };
  try{
    const clock=createFootballPictureClock();
    const sample={draw:()=>draws++};
    clock.sample(sample,0,()=>false);
    assert.equal(draws,0);
    for(let t=1000;t<3000;t+=25)clock.sample(sample,t,()=>true);
    assert.equal(draws,3);
    assert.equal(clears,draws);
    series(clock,110,[...wide,...close]);
    assert.ok(clock.locate(change));
    clock.sample(sample,118_000,()=>false);
    assert.equal(clock.locate(change),undefined);
    assert.doesNotThrow(()=>clock.sample({draw(){throw Error('frame closed')}},120_000,()=>true));
    assert.equal(clock.locate(change),undefined);
    clock.reset();delete globalThis.OffscreenCanvas;
    assert.doesNotThrow(()=>clock.sample(sample,0,()=>true));
  }finally{
    if(original)globalThis.OffscreenCanvas=original;else delete globalThis.OffscreenCanvas;
  }
});

test('a quick score during play stays in the cut even if there was an earlier stoppage',()=>{
 const clock=createFootballPictureClock();
 series(clock,91,[...wide,...close,...Array(8).fill(20),...Array(8).fill(59),...close]);
 const vote={lastOldMs:101_000,firstNewMs:112_500,settledMs:121_000};
 assert.equal(clock.locate(vote),99_500);
 assert.equal(clock.locate(vote,100_000),undefined,'leave an earlier goal alone');
 assert.equal(clock.locate({...vote,lastOldMs:77_000}),undefined,'a long gap could hide a separate replay');
});

test('a slow zoom onto the scorer localises the end of wide play',()=>{
 const clock=createFootballPictureClock();
 series(clock,130,[46,48,47,48,38,40,20,13]);
 assert.equal(clock.locate(change),134_000);
});

test('the first cut of one stoppage stays in reach when a second close-up follows the finish',()=>{
  const bracket={lastOldMs:128_000,firstNewMs:135_000,settledMs:149_000};
  for(const second of [9,54]){
    const clock=createFootballPictureClock();
    series(clock,98,[55,...wide,12,second,...Array(13).fill(32),...wide,...close]);
    assert.equal(clock.locate(bracket),114_000);
    assert.equal(clock.locate(bracket,109_000),119_000,'a previous goal stays outside the window');
  }
  const flash=createFootballPictureClock();
  series(flash,98,[55,...wide,12,54]);
  assert.equal(flash.locate(bracket),undefined);
});

test('a wide replay within the score gap can keep an earlier play, sustained new play cannot',()=>{
  const bracket={lastOldMs:128_000,firstNewMs:150_000,settledMs:159_000};
  for(const length of [14,18]){
    const clock=createFootballPictureClock();
    series(clock,99,[...wide,...close,...Array(24).fill(32),...Array(length).fill(55),24,28]);
    assert.equal(clock.locate(bracket),length===14?114_000:undefined);
  }
});
