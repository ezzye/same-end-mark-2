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

function recoveryWithLateCopies(misses,{interrupted=true,bytes=40_000}={}){
  const f=fixture();congest(f);
  if(interrupted)f.send(15,49000,26000);
  else for(let n=13;n<=23;n++)f.send(n,n*2000+3200,400,bytes);
  const receipts=[];
  for(let n=25;n<=40;n++){
    const [age,elapsed]=misses.get(n)??[600,400];
    receipts.push({n,at:n*2000+age,elapsed});
  }
  for(const {n,at,elapsed} of receipts.sort((a,b)=>a.at-b.at)) {
    if(at<80600)assert.equal(f.send(n,at,elapsed,bytes),150000,'hold until the observation window is long enough');
    else f.send(n,at,elapsed,bytes);
  }
  return f.control.update();
}

test('a timely successor and spare upload allow recovery across one marginally late older copy',()=>{
  assert.equal(recoveryWithLateCopies(new Map([[34,[3212,400]]])),220000);
});

test('multiple marginal misses still break picture recovery',()=>{
  assert.equal(recoveryWithLateCopies(new Map([[34,[3212,400]],[38,[3169,400]]])),150000);
});

test('a slow transfer, a substantially old copy or a newer copy arriving late still breaks recovery',()=>{
  assert.equal(recoveryWithLateCopies(new Map([[34,[3212,1250]]])),150000);
  assert.equal(recoveryWithLateCopies(new Map([[34,[3950,400]]])),150000);
  assert.equal(recoveryWithLateCopies(new Map([[34,[3212,400]],[35,[1500,400]]])),150000);
});

test('the reordering allowance needs an interruption and capacity at the next bitrate',()=>{
  const copies=new Map([[34,[3212,400]]]);
  assert.equal(recoveryWithLateCopies(copies,{interrupted:false}),150000);
  assert.equal(recoveryWithLateCopies(copies,{bytes:12_000}),150000);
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
test('opening with growing first-copy age chooses a rung which leaves measured sending headroom',()=>{
  const f=fixture();f.send(1,4000,2000,115000);f.send(1,6000,2000,115000);f.send(2,8000,2000,115000);
  assert.equal(f.send(3,11000,3000,115000),220000);
  const measured=f.control.snapshot().upload.bitsPerSecond;
  assert((300000+96000)*1.15>0.9*measured);
  assert((220000+96000)*1.15<=0.9*measured);
  assert.equal(f.control.snapshot().reason,'opening first-copy age rising on a busy sender');
});
test('an opening one step down still holds when it fits the observed sending budget',()=>{
  const f=fixture();f.send(1,4000,2000,145000);f.send(1,6000,2000,145000);f.send(2,8000,2000,145000);
  assert.equal(f.send(3,11000,3000,145000),300000);
});
test('persistent first-copy lag also opens the measured budget before delay reaches two fragments',()=>{
  const f=fixture();
  f.send(1,3900,1800,76000);
  f.send(1,5850,1950,77000);
  assert.equal(f.send(2,6380,2100,77000),400000,'two originals are too little evidence');
  assert.equal(f.send(3,8430,2050,77000),150000);
  assert.equal(f.control.snapshot().reason,'opening first copies stay late on a busy sender');
});
test('the same first-copy age on a sender with spare capacity keeps the picture target',()=>{
  const f=fixture();
  f.send(1,3900,500,76000);
  f.send(1,5850,500,77000);
  f.send(2,6380,500,77000);
  assert.equal(f.send(3,8430,500,77000),400000);
  assert.equal(f.control.snapshot().upload.uploads,4);
});
test('an isolated opening delay cannot combine with duplicate copies to price the picture',()=>{
  const f=fixture();
  f.send(1,3900,1800,76000);
  f.send(1,5850,1950,77000);
  f.send(2,6200,2100,77000);
  assert.equal(f.send(3,8450,2250,77000),400000);
  assert.equal(f.send(3,9100,1600,77000),400000);
});
test('no further upload cannot turn prior pressure into a speculative opening downshift',()=>{
  const f=fixture();f.send(1,5000,3000);f.send(1,8000,3000);f.send(2,11000,3000);
  for(const t of [12000,13000,20000,60000]){f.advance(t);assert.equal(f.control.update(),400000)}
  // The first returning copy was delayed through the outage and cannot price the restored path.
  assert.equal(f.send(3,61000,50000),400000);
});
test('ordinary one-fragment latency at opening does not trigger the cheaper target',()=>{
  const f=fixture();f.send(1,4000,1800);f.send(1,4100,1800);f.send(2,6000,1800);
  for(let n=3;n<=9;n++)f.send(n,n*2000+2000,1800);
  assert(f.control.snapshot().upload.busyShare>=0.70);
  assert.equal(f.control.update(),400000);
});
test('a brief growing delay with only three completed uploads does not establish sender pressure',()=>{
  const f=fixture();f.send(1,5000,3000);f.send(1,8000,3000);f.send(2,11000,3000);
  assert.equal(f.control.snapshot().upload.uploads,3);assert.equal(f.control.update(),400000);
});
test('a cautious opening step may fall further only on renewed sustained late-copy evidence',()=>{
  const f=fixture();f.send(1,4000,2000,145000);f.send(1,6000,2000,145000);f.send(2,8000,2000,145000);
  assert.equal(f.send(3,11000,3000,145000),300000);
  assert.equal(f.send(4,16000,4000,110000),300000);
  assert.equal(f.send(5,20000,4000,110000),150000);
  f.advance(40000);assert.equal(f.control.update(),150000);
});

test('the opening shortcut expires even if the encoder never changed rate',()=>{
  const f=fixture();f.advance(32000);
  f.send(16,34000,2000,100000);f.send(17,36000,2000,100000);f.send(18,39000,3000,100000);
  assert.equal(f.send(19,43000,4000,100000),400000);
});

// 7 December 2026: on the Mac the picture stayed at 300 through a 20 second cut and reached 150 only 18 seconds
// after upload returned, because nothing completes during a cut and only completions were consulted.
test('a short sender whose upload stops makes its fragments as cheap as it can within six seconds',()=>{
  const f=fixture();
  // 450 kbit/s carrying about 400: a copy every two seconds, each taking most of that time.
  for(let n=1;n<=11;n++)f.send(n,n*2000+1900,1800);
  assert.equal(f.control.update(),400000,'keeping up, and left alone');
  f.advance(24000);const demand=f.control.requested('viewer',12,()=>true);
  f.advance(24000+5900);assert.equal(f.control.update(),400000,'not before six seconds of silence');
  demand.end(true); // The viewer remains a member while its link reconnects.
  f.advance(24000+6100);assert.equal(f.control.update(),150000);
  assert.equal(f.control.snapshot().reason,'fragments waiting and nothing sent');
  // It stays cheap through the cut and the return; the fragment that waited through the cut prices nothing.
  f.advance(45000);assert.equal(f.control.update(),150000);
  assert.equal(f.send(12,46800,21000),150000);
  for(let n=13;n<=20;n++)f.send(n,46800+(n-12)*900,850,40_000);
  assert.equal(f.control.update(),150000,'not raised while what it missed is still going out');
});
test('verified pieces keep a long moving upload out of blackout pricing',()=>{
  const f=fixture();
  for(let n=1;n<=11;n++)f.send(n,n*2000+1900,1800);
  f.advance(24000);const demand=f.control.requested('viewer',12,()=>true);
  for(const at of [27000,31000,35000]){
    f.advance(at);demand.piece();assert.equal(f.control.update(),400000);
  }
  demand.end(false);
  f.advance(48000);assert.equal(f.control.update(),400000,'an idle audience supplies no outstanding demand');
});
test('a request that ends or loses membership stops counting as demand',()=>{
  const f=fixture();
  for(let n=1;n<=11;n++)f.send(n,n*2000+1900,1800);
  f.advance(24000);let member=true;const lost=f.control.requested('viewer',12,()=>member);
  lost.end(true);member=false;
  f.advance(30000);assert.equal(f.control.update(),400000);
  f.control.requested('next viewer',14,()=>true);
  f.control.audienceChanged();lost.piece();
  f.advance(36000);assert.equal(f.control.update(),400000);
});
