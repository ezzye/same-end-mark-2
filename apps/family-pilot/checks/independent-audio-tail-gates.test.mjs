import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isPauseBoundary,assertPausedTail,assertAfterEnd,nonFiniteNumberReplacer} from './fixtures/independent-audio-tail-gates.mjs';
const element=()=>({paused:true,ended:false,time:15,buffered:[[0,23]]});
const start=()=>({audio:element(),video:element(),viewer:{receivedObjects:10}});
const end=()=>({audio:element(),video:element(),viewer:{receivedObjects:12}});
const mse=()=>({overflow:false,rows:[{kind:'audio'},{kind:'video'}],sources:[{kind:'audio',readyState:'ended'},{kind:'video',readyState:'ended'}]});
test('requires both native EOS requests, future buffers, verified arrivals and paused elements',()=>{assert.doesNotThrow(()=>assertPausedTail(start(),end(),mse()));let m=mse();m.rows.pop();assert.throws(()=>assertPausedTail(start(),end(),m));let e=end();e.audio.ended=true;assert.throws(()=>assertPausedTail(start(),e,mse()));e=end();e.viewer.receivedObjects=10;assert.throws(()=>assertPausedTail(start(),e,mse()));e=end();e.video.buffered=[[0,15.2]];assert.throws(()=>assertPausedTail(start(),e,mse()));m=mse();m.overflow=true;assert.throws(()=>assertPausedTail(start(),end(),m));});
test('explicit play after actual ended must stay ended without a blocked report',()=>{const d={audio:{time:23},video:{time:23}},s={audio:{time:23,ended:true},video:{time:23,ended:true},viewer:{playBlocked:false}};assert.doesNotThrow(()=>assertAfterEnd(d,s));assert.throws(()=>assertAfterEnd(d,{...s,audio:{...s.audio,ended:false}}));assert.throws(()=>assertAfterEnd(d,{...s,viewer:{playBlocked:true}}));assert.throws(()=>assertAfterEnd(d,{...s,video:{...s.video,time:0}}));});

test('pause boundary requires both live clocks in window and finite mapped skew',()=>{
  const live=()=>({audio:{time:15.4,paused:false,ended:false},video:{time:15.35,paused:false,ended:false},mappedSkew:-.05});
  assert.equal(isPauseBoundary(live()),true);
  let x=live();x.video.time=14;assert.equal(isPauseBoundary(x),false);
  x=live();x.mappedSkew=NaN;assert.equal(isPauseBoundary(x),false);
  x=live();delete x.mappedSkew;assert.equal(isPauseBoundary(x),false);
  x=live();x.audio.ended=true;assert.equal(isPauseBoundary(x),false);
  x=live();x.video.paused=true;assert.equal(isPauseBoundary(x),false);
  x=live();x.mappedSkew=.101;assert.equal(isPauseBoundary(x),false);
});

test('report preserves non-finite values distinctly; NaN cannot satisfy silence comparison',()=>{
  const data={silence:-Infinity,unknown:NaN,positive:Infinity,finite:-60};
  const parsed=JSON.parse(JSON.stringify(data,nonFiniteNumberReplacer));
  assert.deepEqual(parsed,{silence:{$number:'-Infinity'},unknown:{$number:'NaN'},positive:{$number:'Infinity'},finite:-60});
  assert.equal(data.silence<=-60,true);assert.equal(data.unknown<=-60,false);
});
