import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const out=await build({stdin:{contents:"export * from './src/room-message-budget';export * from './src/reach-notice';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false});
const {createRoomMessageBudget,createReachNotice,reachCopy}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].text).toString('base64'));

/** The real send queue wired to the notice the way the room wires it, on a clock the test controls. */
function room(engine){
  let time=0,next=1;const tasks=new Map(),shown=[],banner=[];
  const notice=createReachNotice({now:()=>time,show:words=>shown.push(words)});
  const budget=createRoomMessageBudget(engine,()=>time,{
    setTimeout(fn,ms){const id=next++;tasks.set(id,{at:time+ms,fn});return id;},clearTimeout(id){tasks.delete(id);},
    // What the released page did with every failure:
    onFailure:(reason,peer)=>{if(reason!=='invalidated')banner.push('Some queued room updates were superseded or could not be sent. Check the connection and try again.');
      if(peer&&(reason==='expired'||reason==='queue-full'))notice.failed(peer);},
    onDelivered:peer=>notice.delivered(peer)});
  const advance=ms=>{const end=time+ms;for(;;){const entry=[...tasks].sort((a,b)=>a[1].at-b[1].at)[0];if(!entry||entry[1].at>end)break;tasks.delete(entry[0]);time=entry[1].at;entry[1].fn();}time=end;};
  return {budget,notice,shown,banner,advance,update:i=>JSON.stringify({type:'programme-position',id:i})};
}

test('a newcomer being caught up overflows the queue: the released page raised its error; now nothing is shown',()=>{
  const r=room(()=>true);
  for(let i=0;i<80;i++)r.budget.send('newcomer',r.update(i));
  assert.ok(r.banner.length>0,'reproduced: the released page showed “could not be sent” for an ordinary burst');
  r.advance(6000);
  assert.deepEqual(r.shown,[],'the person was reachable all along, so the room says nothing');
  assert.equal(r.notice.troubled(),0);
});
test('a busy connection that drops some updates but still gets others through is not reported',()=>{
  let busy=true;const r=room(()=>!busy);
  for(let second=0;second<60;second++){
    busy=second%12<11;                       // eleven seconds blocked, one second open, for a minute
    r.budget.send('reader',r.update(second));r.advance(1000);
  }
  assert.ok(r.banner.length>0,'reproduced: updates did expire unsent');
  assert.deepEqual(r.shown,[]);
});
test('someone who cannot be reached at all is named after twenty seconds, and the notice goes when they are back',()=>{
  let asleep=true;const r=room(()=>!asleep);
  for(let second=0;second<19;second++){r.budget.send('laptop',r.update(second));r.advance(1000);}
  assert.deepEqual(r.shown,[],'not yet: a short gap is ordinary');
  for(let second=19;second<45;second++){r.budget.send('laptop',r.update(second));r.advance(1000);}
  assert.deepEqual(r.shown,[reachCopy.trouble(1)]);
  assert.match(r.shown[0],/Having trouble reaching 1 person.*Updates will resume by themselves/);
  asleep=false;r.budget.send('laptop',r.update(99));r.advance(1000);
  assert.deepEqual(r.shown,[reachCopy.trouble(1),''],'cleared by the first update that gets through');
});
test('the count follows each person; leaving the room or the person leaving clears it',()=>{
  let time=0;const shown=[],n=createReachNotice({now:()=>time,show:w=>shown.push(w),graceMs:20000});
  n.failed('a');time=5000;n.failed('b');time=21000;n.failed('a');
  assert.deepEqual(shown,[reachCopy.trouble(1)]);
  time=26000;n.failed('b');assert.equal(shown.at(-1),reachCopy.trouble(2));
  n.forget('a');assert.equal(shown.at(-1),reachCopy.trouble(1));
  n.reset();assert.equal(shown.at(-1),'');
  n.delivered('nobody');assert.equal(shown.length,4,'nothing is redrawn when nothing changed');
  time=30000;n.failed('c');time=4_000_000;n.failed('c');
  assert.equal(shown.at(-1),'','a single failure after a quiet hour is a fresh start, not an hour of trouble');
});
