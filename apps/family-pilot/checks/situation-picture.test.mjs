import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const compiled=await build({entryPoints:['src/situation-picture.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createSituationPicture}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].contents).toString('base64'));

function fixture(){
  let time=0, next=1;
  const control=createSituationPicture(400_000,()=>time,96_000);
  function advance(to){
    assert(to>=time);
    while(next*2000<=to){time=next*2000;control.produced(next++,2000);}
    time=to;
  }
  function send(seq,at,duration=3500,bytes=90_000){advance(at);control.completed(seq,duration,bytes);return control.update();}
  return {control,advance,send};
}
function congest(f){
  // At least one original is sent in each interval. Gaps in sequence do not credit missing video.
  for(const [n,at] of [[1,6000],[2,10000],[4,14400],[5,18400],[7,22400]]) f.send(n,at);
}
test('busy sender with repeated late first copies lowers even when sequence order is incomplete',()=>{
  const f=fixture();congest(f);assert.equal(f.control.update(),150000);
});
test('ample sender keeps its working target during a blackout and a fast backlog drain',()=>{
  const f=fixture();
  for(let n=1;n<=12;n++)f.send(n,n*2000+450,400);
  f.advance(46500);assert.equal(f.control.update(),400000);
  f.send(13,46600,20500);for(let n=14;n<=23;n++)f.send(n,46600+(n-13)*420,400);
  assert.equal(f.control.update(),400000);
});
test('duplicate and unknown completions consume no extra original delivery credit',()=>{
  const f=fixture();f.send(1,8000);
  for(let i=1;i<=10;i++){f.send(1,8000+4000*i);f.control.completed(9999,3500,90000);}
  assert.equal(f.control.update(),400000);
});
test('hold the reduced target through loss; sustained timely recovery allows a cautious one-level raise',()=>{
  const f=fixture();congest(f);f.advance(48500);assert.equal(f.control.update(),150000);
  f.send(15,49000,26000);
  for(let n=25;n<=41;n++)f.send(n,n*2000+400,400,40_000);
  assert.equal(f.control.update(),220000);
});
test('a cold, idle or absent audience supplies no evidence; a new epoch restores nominal',()=>{
  const f=fixture();f.advance(35000);assert.equal(f.control.update(),400000);
  f.control.audienceChanged();f.control.completed(5,6000,90000);
  assert.equal(f.control.snapshot().samples,0);
  f.control.reset();assert.equal(f.control.update(),400000);
});
