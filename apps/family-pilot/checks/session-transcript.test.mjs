import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {build}=createRequire(process.cwd()+'/package.json')('esbuild');
const built=await build({stdin:{contents:"export * from './src/session-transcript';",resolveDir:process.cwd(),sourcefile:'session-transcript-test.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createSessionTranscript,SESSION_TRANSCRIPT_LIMIT}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const e=(id,startMs,endMs,extra={})=>({type:'automatic-transcript',version:'semk2-transcript/1',roomId:'room',sourceKey:'source',id,revision:0,text:'words '+id,startMs,endMs,signature:'sig',...extra});
const ids=log=>log.list().map(x=>x.id);
const fresh=(limit)=>{const log=createSessionTranscript(limit);log.reset('room','source');return log};

test('default limit is 2000 and invalid limits throw',()=>{
  assert.equal(SESSION_TRANSCRIPT_LIMIT,2000);
  for(const bad of [0,-1,1.5,20001,NaN,Infinity,'5',Number.MAX_SAFE_INTEGER+1])assert.throws(()=>createSessionTranscript(bad),/Invalid session transcript limit/);
  createSessionTranscript(1);createSessionTranscript(20000);
});

test('nothing is kept before reset',()=>{
  const log=createSessionTranscript();
  assert.deepEqual(log.observe([e('a',0,1)]),{added:0,revised:[]});
  assert.equal(log.size,0);
  assert.deepEqual(log.list(),[]);
});

test('entries for another room or source are ignored',()=>{
  const log=fresh();
  const r=log.observe([e('a',0,1,{roomId:'other'}),e('b',0,1,{sourceKey:'other'}),e('c',0,1)]);
  assert.equal(r.added,1);
  assert.deepEqual(ids(log),['c']);
});

test('malformed entries are ignored',()=>{
  const log=fresh();
  const r=log.observe([null,undefined,'x',e('',0,1),e(undefined,0,1),e('neg',0,1,{revision:-1}),e('frac',0,1,{revision:1.5}),e('rev',5,1),e('txt',0,1,{text:5}),e('nan',NaN,1),e('inf',0,Infinity),e('ok',0,0)]);
  assert.equal(r.added,1);
  assert.deepEqual(ids(log),['ok']);
});

test('list orders by startMs, endMs then id regardless of arrival',()=>{
  const log=fresh();
  log.observe([e('d',20,30),e('b',10,20),e('c',10,20),e('a',10,15),e('z',0,5)]);
  assert.deepEqual(ids(log),['z','a','b','c','d']);
  assert.equal(log.size,5);
});

test('higher revision replaces and is reported; equal or lower is ignored',()=>{
  const log=fresh();
  assert.deepEqual(log.observe([e('a',0,1,{revision:2})]),{added:1,revised:[]});
  assert.deepEqual(log.observe([e('a',0,1,{revision:2,text:'same'}),e('a',0,1,{revision:1,text:'older'})]),{added:0,revised:[]});
  assert.equal(log.get('a').text,'words a');
  assert.deepEqual(log.observe([e('a',0,2,{revision:3,text:'new'}),e('a',0,2,{revision:4,text:'newer'})]),{added:0,revised:['a']});
  assert.equal(log.get('a').text,'newer');
  assert.equal(log.size,1);
});

test('duplicates are not double-counted',()=>{
  const log=fresh();
  assert.equal(log.observe([e('a',0,1),e('a',0,1),e('b',1,2)]).added,2);
  assert.equal(log.observe([e('a',0,1)]).added,0);
  assert.equal(log.size,2);
});

test('eviction keeps the latest entries by ordering',()=>{
  const log=fresh(3);
  log.observe([e('e',40,50),e('a',0,10),e('c',20,30),e('b',10,20),e('d',30,40)]);
  assert.deepEqual(ids(log),['c','d','e']);
  assert.equal(log.get('a'),undefined);
  assert.equal(log.observe([e('a',0,10)]).added,1);
  assert.deepEqual(ids(log),['c','d','e']);
});

test('range uses closed-interval overlap and rejects bad bounds',()=>{
  const log=fresh();
  log.observe([e('a',0,10),e('b',10,20),e('c',21,30)]);
  assert.deepEqual(log.range(10,10).map(x=>x.id),['a','b']);
  assert.deepEqual(log.range(11,20).map(x=>x.id),['b']);
  assert.deepEqual(log.range(-5,100).map(x=>x.id),['a','b','c']);
  assert.deepEqual(log.range(31,40),[]);
  assert.deepEqual(log.range(20,10),[]);
  assert.deepEqual(log.range(NaN,10),[]);
  assert.deepEqual(log.range(0,Infinity),[]);
});

test('reset and clear empty the log; clear drops the scope',()=>{
  const log=fresh();
  log.observe([e('a',0,1)]);
  log.reset('room2','source2');
  assert.equal(log.size,0);
  assert.equal(log.observe([e('a',0,1)]).added,0);
  assert.equal(log.observe([e('a',0,1,{roomId:'room2',sourceKey:'source2'})]).added,1);
  log.clear();
  assert.equal(log.size,0);
  assert.equal(log.observe([e('a',0,1,{roomId:'room2',sourceKey:'source2'})]).added,0);
});

test('returned entries are safe to mutate',()=>{
  const log=fresh();
  const input=e('a',0,1);
  log.observe([input]);
  input.text='mutated input';
  const out=log.list();
  out.push(e('x',0,1));out[0].text='mutated output';
  log.get('a').text='mutated get';
  assert.equal(log.size,1);
  assert.equal(log.list()[0].text,'words a');
});
