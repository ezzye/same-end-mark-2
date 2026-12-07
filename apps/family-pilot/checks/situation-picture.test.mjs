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

test('opening 300-like completed transfers lower while original ages grow, before the old repeated-late gate',()=>{
  const f=fixture();
  assert.equal(f.send(1,5000,3000),400000);assert.equal(f.send(1,8000,3000),400000);
  assert.equal(f.send(2,10750,2750),400000);
  assert.equal(f.send(2,12000,3000),150000);
  assert.equal(f.control.snapshot().reason,'opening first-copy age rising on a busy sender');
});
test('opening 450-like slow originals trigger without waiting for two six-second-old copies',()=>{
  const f=fixture();f.send(1,4000,2000,110000);f.send(1,6000,2000,110000);f.send(2,8000,2000,110000);
  assert.equal(f.send(3,11000,3000,110000),300000);
  assert.equal(f.control.snapshot().reason,'opening first-copy age rising on a busy sender');
});
test('no further upload cannot turn prior pressure into a speculative opening downshift',()=>{
  const f=fixture();f.send(1,5000,3000);f.send(1,8000,3000);f.send(2,11000,3000);
  for(const t of [12000,13000,20000,60000]){f.advance(t);assert.equal(f.control.update(),400000)}
  // The first returning copy was delayed through the outage and cannot price the restored path.
  assert.equal(f.send(3,61000,50000),400000);
});
test('duplicate uploads cannot replace distinct growing original ages',()=>{
  const f=fixture();f.send(1,6000,2500);f.send(1,7000,2500);f.send(2,8000,2500);
  for(let n=3;n<=9;n++)f.send(n,n*2000+4000,2000);
  assert.equal(f.control.update(),400000);
});
test('a brief growing delay with only three completed uploads does not establish sender pressure',()=>{
  const f=fixture();f.send(1,5000,3000);f.send(1,8000,3000);f.send(2,11000,3000);
  assert.equal(f.control.snapshot().upload.uploads,3);assert.equal(f.control.update(),400000);
});
test('a cautious opening step may fall further only on renewed sustained late-copy evidence',()=>{
  const f=fixture();f.send(1,4000,2000,110000);f.send(1,6000,2000,110000);f.send(2,8000,2000,110000);
  assert.equal(f.send(3,11000,3000,110000),300000);
  assert.equal(f.send(4,16000,4000,110000),300000);
  assert.equal(f.send(5,20000,4000,110000),150000);
  f.advance(40000);assert.equal(f.control.update(),150000);
});

test('the opening shortcut expires even if the encoder never changed rate',()=>{
  const f=fixture();f.advance(32000);
  f.send(16,34000,2000,100000);f.send(17,36000,2000,100000);f.send(18,39000,3000,100000);
  assert.equal(f.send(19,43000,4000,100000),400000);
});
