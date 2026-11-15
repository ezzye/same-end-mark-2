import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {build}=createRequire(process.cwd()+'/package.json')('esbuild');
const built=await build({stdin:{contents:"export * from './src/editor-notebook';",resolveDir:process.cwd(),sourcefile:'editor-notebook-test.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createEditorNotebook,NOTEBOOK_LIMITS}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));

const prog=(text,id='e1',revision=0)=>({op:'programme',text,id,revision});
const person=(name,note,id='e1',revision=0)=>({op:'person',name,note,id,revision});
const open=(text,id='e1',revision=0)=>({op:'open',text,id,revision});
const close=(thread,text,id='e1',revision=0)=>({op:'close',thread,text,id,revision});

test('limits are the specified values',()=>{
  assert.deepEqual({...NOTEBOOK_LIMITS},{people:12,threads:6,settled:8});
  assert.ok(Object.isFrozen(NOTEBOOK_LIMITS));
});

test('a new notebook is empty with the empty context shape',()=>{
  const nb=createEditorNotebook();
  assert.equal(nb.empty,true);
  assert.deepEqual(nb.context(),{programme:'',people:[],threads:[],settled:[]});
  assert.equal(nb.apply([]),0);
});

test('programme: set, identical text is a no-op, change counts',()=>{
  const nb=createEditorNotebook();
  assert.equal(nb.apply([prog('  Evening news  ')]),1);
  assert.equal(nb.context().programme,'Evening news');
  assert.equal(nb.empty,false);
  assert.equal(nb.apply([prog('Evening news','e2')]),0);
  // source was not replaced: forgetting e2 removes nothing, e1 removes it
  assert.equal(nb.forget('e2'),0);
  assert.equal(nb.apply([prog('Late news','e2')]),1);
  assert.equal(nb.context().programme,'Late news');
  assert.equal(nb.forget('e1'),0);
  assert.equal(nb.forget('e2'),1);
  assert.equal(nb.context().programme,'');
});

test('person: add, case-insensitive update keeps position and spelling, unchanged note not counted',()=>{
  const nb=createEditorNotebook();
  assert.equal(nb.apply([person('Ann Smith','presenter'),person('Bob','guest')]),2);
  assert.equal(nb.apply([person('  ANN smith ','host')]),1);
  assert.deepEqual(nb.context().people,[{name:'Ann Smith',note:'host'},{name:'Bob',note:'guest'}]);
  assert.equal(nb.apply([person('ann SMITH','host')]),0);
});

test('person: limit drops the oldest entries',()=>{
  const nb=createEditorNotebook();
  const notes=[];
  for(let i=0;i<NOTEBOOK_LIMITS.people+2;i++) notes.push(person('P'+i,'n'+i));
  assert.equal(nb.apply(notes),NOTEBOOK_LIMITS.people+2);
  const names=nb.context().people.map(p=>p.name);
  assert.equal(names.length,NOTEBOOK_LIMITS.people);
  assert.equal(names[0],'P2');
  assert.equal(names.at(-1),'P13');
});

test('open: creates t1, t2, ignores duplicate text, never reuses ids',()=>{
  const nb=createEditorNotebook();
  assert.equal(nb.apply([open('Who is the guest?'),open('Where is it filmed?')]),2);
  assert.deepEqual(nb.context().threads,[{id:'t1',text:'Who is the guest?'},{id:'t2',text:'Where is it filmed?'}]);
  assert.equal(nb.apply([open('  WHO IS THE GUEST?  ')]),0);
  nb.apply([close('t1','Guest is Dr Lee')]);
  nb.apply([open('Third question')]);
  assert.deepEqual(nb.context().threads.map(t=>t.id),['t2','t3']);
});

test('open: thread limit drops oldest open thread without settling it',()=>{
  const nb=createEditorNotebook();
  const notes=[];
  for(let i=1;i<=NOTEBOOK_LIMITS.threads+2;i++) notes.push(open('q'+i));
  assert.equal(nb.apply(notes),NOTEBOOK_LIMITS.threads+2);
  const c=nb.context();
  assert.deepEqual(c.threads.map(t=>t.id),['t3','t4','t5','t6','t7','t8']);
  assert.deepEqual(c.settled,[]);
});

test('close: unknown thread ignored; known thread removed and settled; duplicates still count',()=>{
  const nb=createEditorNotebook();
  nb.apply([open('a'),open('b')]);
  assert.equal(nb.apply([close('t9','nothing')]),0);
  assert.equal(nb.context().settled.length,0);
  assert.equal(nb.apply([close('t1','  Answer one ')]),1);
  assert.deepEqual(nb.context().threads,[{id:'t2',text:'b'}]);
  assert.deepEqual(nb.context().settled,['Answer one']);
  assert.equal(nb.apply([close('t1','again')]),0);
  assert.equal(nb.apply([close('t2','ANSWER ONE')]),1);
  assert.deepEqual(nb.context().threads,[]);
  assert.deepEqual(nb.context().settled,['Answer one']);
});

test('close: settled limit drops the oldest',()=>{
  const nb=createEditorNotebook();
  const total=NOTEBOOK_LIMITS.settled+2;
  for(let i=1;i<=total;i++){ nb.apply([open('q'+i)]); nb.apply([close('t'+i,'s'+i)]); }
  const s=nb.context().settled;
  assert.equal(s.length,NOTEBOOK_LIMITS.settled);
  assert.equal(s[0],'s3');
  assert.equal(s.at(-1),'s10');
});

test('malformed notes are ignored and not counted',()=>{
  const nb=createEditorNotebook();
  nb.apply([open('x')]);
  const bad=[
    null, undefined, 'text', 42,
    {op:'bogus',text:'a',id:'e',revision:0},
    {text:'a',id:'e',revision:0},
    {op:'programme',text:'',id:'e',revision:0},
    {op:'programme',text:'   ',id:'e',revision:0},
    {op:'programme',text:'a',revision:0},
    {op:'programme',text:'a',id:'',revision:0},
    {op:'programme',text:'a',id:5,revision:0},
    {op:'programme',text:'a',id:'e',revision:-1},
    {op:'programme',text:'a',id:'e',revision:1.5},
    {op:'programme',text:'a',id:'e',revision:'1'},
    {op:'programme',text:'a',id:'e',revision:Number.MAX_SAFE_INTEGER+1},
    {op:'programme',text:'a',id:'e'},
    {op:'programme',text:7,id:'e',revision:0},
    {op:'person',name:'',note:'n',id:'e',revision:0},
    {op:'person',name:'N',note:' ',id:'e',revision:0},
    {op:'person',name:'N',note:{},id:'e',revision:0},
    {op:'open',text:null,id:'e',revision:0},
    {op:'close',thread:'t1',text:'',id:'e',revision:0},
    {op:'close',thread:'',text:'done',id:'e',revision:0},
    {op:'close',thread:1,text:'done',id:'e',revision:0},
    {op:'toString',text:'a',id:'e',revision:0},
  ];
  assert.equal(nb.apply(bad),0);
  assert.deepEqual(nb.context(),{programme:'',people:[],threads:[{id:'t1',text:'x'}],settled:[]});
});

test('strings are stored trimmed',()=>{
  const nb=createEditorNotebook();
  nb.apply([prog(' p '),person(' Ann ',' note '),open(' q '),close('t1',' done ')]);
  nb.apply([open(' r ')]);
  assert.deepEqual(nb.context(),{programme:'p',people:[{name:'Ann',note:'note'}],threads:[{id:'t2',text:'r'}],settled:['done']});
});

test('forget removes exactly the entries from one excerpt and returns the count',()=>{
  const nb=createEditorNotebook();
  nb.apply([prog('P','a'),person('Ann','x','a'),person('Bob','y','b'),open('q1','a'),open('q2','b'),open('q3','b'),close('t3','s1','a'),open('q4','c'),close('t4','s2','b')]);
  assert.equal(nb.forget('a'),4); // programme, Ann, t1, settled s1
  assert.deepEqual(nb.context(),{programme:'',people:[{name:'Bob',note:'y'}],threads:[{id:'t2',text:'q2'}],settled:['s2']});
  assert.equal(nb.forget('a'),0);
  assert.equal(nb.forget('b'),3); // Bob, t2, settled s2
  assert.equal(nb.empty,true);
  nb.apply([open('next')]);
  assert.equal(nb.context().threads[0].id,'t5'); // numbering not reset
});

test('person update replaces the source',()=>{
  const nb=createEditorNotebook();
  nb.apply([person('Ann','x','a')]);
  nb.apply([person('ann','z','b')]);
  assert.equal(nb.forget('a'),0);
  assert.equal(nb.forget('b'),1);
});

test('clear empties everything and restarts numbering at t1',()=>{
  const nb=createEditorNotebook();
  nb.apply([prog('P'),person('A','n'),open('q'),open('r'),close('t1','s')]);
  nb.clear();
  assert.equal(nb.empty,true);
  assert.deepEqual(nb.context(),{programme:'',people:[],threads:[],settled:[]});
  nb.apply([open('again')]);
  assert.deepEqual(nb.context().threads,[{id:'t1',text:'again'}]);
});

test('context() is a deep copy',()=>{
  const nb=createEditorNotebook();
  nb.apply([prog('P'),person('A','n'),open('q'),open('r'),close('t2','s')]);
  const c=nb.context();
  c.programme='changed'; c.people[0].note='changed'; c.people.push({name:'Z',note:'z'});
  c.threads[0].text='changed'; c.threads.length=0; c.settled.push('extra'); c.settled[0]='changed';
  assert.deepEqual(nb.context(),{programme:'P',people:[{name:'A',note:'n'}],threads:[{id:'t1',text:'q'}],settled:['s']});
});

test('methods work when destructured',()=>{
  const {apply,context,forget,clear}=createEditorNotebook();
  assert.equal(apply([prog('P'),open('q')]),2);
  assert.equal(context().programme,'P');
  assert.equal(forget('e1'),2);
  apply([open('q')]);
  clear();
  assert.deepEqual(context(),{programme:'',people:[],threads:[],settled:[]});
});


test('correcting either source invalidates a settled thread',()=>{
  for(const corrected of ['opening','outcome']){
    const nb=createEditorNotebook();
    nb.apply([open('Penalty under review','opening')]);
    nb.apply([close('t1','Penalty cancelled','outcome')]);
    assert.deepEqual(nb.context().settled,['Penalty cancelled']);
    assert.equal(nb.forget(corrected),1);
    assert.deepEqual(nb.context().settled,[]);
  }
});
