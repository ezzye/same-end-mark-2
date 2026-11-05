import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const b=await build({stdin:{contents:"export {createStreamDirector} from './src/stream-director';export {directorEntryEligible,directorWordCount,directorStillCurrent,directorVersionMatches} from './src/stream-director-policy'",resolveDir:process.cwd(),sourcefile:'director-test.ts',loader:'ts'},bundle:true,format:'esm',platform:'node',write:false});
const {createStreamDirector,directorEntryEligible,directorWordCount,directorStillCurrent,directorVersionMatches}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
const item=(key,kind,words=0,readable=true)=>({key,kind,words,readable});
test('fixed deadline, diversity, reader veto, and bounded seen identity',()=>{
 const originalSet=globalThis.setTimeout,originalClear=globalThis.clearTimeout;let timer,now=0;
 globalThis.setTimeout=(fn,delay)=>{timer={fn,delay};return timer};globalThis.clearTimeout=id=>{if(timer===id)timer=undefined};
 try{
  const shown=[];let releases=0;
  const candidates=[item('long','chat',100),item('i','image'),item('i2','image'),item('t','transcript',60)];
  const d=createStreamDirector({candidates:()=>candidates,valid:()=>true,present:c=>(shown.push(c),true),released:()=>releases++,now:()=>now});
  d.start();assert.deepEqual(shown.map(c=>[c.key,c.dwellMs]),[['i',8000]]);assert.equal(timer.delay,500);
  now=9000;timer.fn();assert.deepEqual(shown.map(c=>[c.key,c.dwellMs]),[['i',8000],['t',20000]]);
  now=33000;timer.fn();assert.equal(d.waiting,false);assert.equal(releases,1);
  d.start();assert.equal(shown.at(-1).key,'i2');d.veto();d.veto();assert.equal(releases,2);d.start();assert.equal(shown.length,3);
 }finally{globalThis.setTimeout=originalSet;globalThis.clearTimeout=originalClear}
});
test('empty or invalid candidates do not create a wait',()=>{
 let releases=0;const d=createStreamDirector({candidates:()=>[item('x','chat',1,false)],valid:()=>false,present:()=>{throw Error('unexpected')},released:()=>releases++});d.start();assert.equal(d.waiting,false);assert.equal(releases,0);
});
test('revision or eviction skips the current card without restarting its dwell',()=>{
 const originalSet=globalThis.setTimeout,originalClear=globalThis.clearTimeout;let timer,now=0,valid=true,releases=0,shown=[];
 globalThis.setTimeout=(fn,delay)=>{timer={fn,delay};return timer};globalThis.clearTimeout=id=>{if(timer===id)timer=undefined};
 try{
  const d=createStreamDirector({candidates:()=>[item('image','image'),item('words','commentary',50)],valid:()=>valid,present:c=>(shown.push(c.key),true),released:()=>releases++,now:()=>now});
  d.start();assert.deepEqual(shown,['image']);valid=false;now=500;timer.fn();assert.equal(d.waiting,false);assert.equal(releases,1);
  d.rearm();d.start();assert.equal(releases,2);assert.deepEqual(shown,['image']);
 }finally{globalThis.setTimeout=originalSet;globalThis.clearTimeout=originalClear}
});
test('reentrant user veto during presentation never schedules a stale move',()=>{
 let d,releases=0;d=createStreamDirector({candidates:()=>[item('image','image')],valid:()=>true,present:()=>{d.veto();return true},released:()=>releases++});
 d.start();assert.equal(d.waiting,false);assert.equal(releases,1);
});
test('source churn preserves a reader veto until an explicit return',()=>{
 let shown=0;const d=createStreamDirector({candidates:()=>[item('image','image')],valid:()=>true,present:()=>{shown++;return true},released(){}});
 d.veto();d.sourceChanged();d.start();assert.equal(shown,0);d.rearm();d.start();assert.equal(shown,1);d.reset();
});

test('withdrawn or stale commentary and removed editorial are not selected',()=>{
 const comment={type:'commentary',value:{withdrawn:false}};
 assert(directorEntryEligible(comment,'current'));assert(!directorEntryEligible(comment,'stale'));assert(!directorEntryEligible(comment,'unknown'));
 comment.value.withdrawn=true;assert(!directorEntryEligible(comment,'current'));
 assert(!directorEntryEligible({type:'match',value:{editorial:{removed:true}}},'current'));
 assert(directorEntryEligible({type:'match',value:{score:{minute:null}}},'current'));assert.equal(directorWordCount('', 'Home 1 – 0 Away'),5);
});

test('image must still belong to the current decoded cache after DOM becomes stale',()=>{
 assert(directorStillCurrent('blob:one','blob:one'));
 assert(!directorStillCurrent('blob:one',undefined));assert(!directorStillCurrent('blob:one','blob:two'));assert(!directorStillCurrent(null,'blob:one'));
});
test('appended signed transcript at ten seconds keeps the original twelve-second dwell',()=>{
 const originalSet=globalThis.setTimeout,originalClear=globalThis.clearTimeout;let timer,now=0,version='one:two',released=0;
 globalThis.setTimeout=(fn,delay)=>{timer={fn,delay};return timer};globalThis.clearTimeout=id=>{if(timer===id)timer=undefined};
 try{
  const candidate=()=>({...item('passage','transcript',30),version});
  const d=createStreamDirector({candidates:()=>[candidate()],valid:choice=>directorVersionMatches(choice,candidate()),present:()=>true,released:()=>released++,now:()=>now});
  d.start();now=10000;version='one:two:three';d.revalidate();assert(d.waiting);assert.equal(released,0);
  timer.fn();assert(d.waiting);now=12000;timer.fn();assert.equal(d.waiting,false);assert.equal(released,1);
  assert(!directorVersionMatches({key:'passage',kind:'transcript',dwellMs:12000,version:'one:two'}, {...candidate(),version:'one:revised:three'}));
  assert(!directorVersionMatches({key:'passage',kind:'transcript',dwellMs:12000,version:'one:two'}, {...candidate(),version:'one'}));
 }finally{globalThis.setTimeout=originalSet;globalThis.clearTimeout=originalClear}
});
