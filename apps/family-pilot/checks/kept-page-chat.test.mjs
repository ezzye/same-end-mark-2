import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const {outputFiles}=await build({stdin:{contents:"export * from './src/kept-page-chat';export {shouldCapturePageText} from './src/kept-page-post';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false});
const {createKeptPageChat,savedChat,shouldCapturePageText}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'));
const author='abcdefghijklmnop', id=n=>`${String(n).padStart(8,'0')}-0000-0000-0000-000000000000`;
const entry=(n,hash='a')=>({id:`text:${author}:${id(n)}`,kind:'text',hash,createdAtMs:n});
const bytes=(text,extra={})=>new TextEncoder().encode(JSON.stringify({title:'',text,by:'Sam',session:'Room',...extra}));
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
test('old stories are display only and preserve valid reply references',()=>{
 const e=savedChat(entry(2),bytes('reply',{parent:`text:${author}:${id(1)}`}));
 assert.equal(e.role,'viewer');assert.equal(e.own,false);assert.deepEqual(e.accepted,[]);
 assert.deepEqual(e.parent,{kind:'text',author,id:id(1)});
 assert.equal(savedChat(entry(1),bytes('hello',{role:'host'})).role,'host');
 assert.equal(savedChat(entry(1),bytes('hello',{parent:'text:bad:bad'})).parent,undefined);
});
test('projection merges live and saved entries and discards removed or replaced hashes',async()=>{
 let changes=0,reads=0;
 const p=createKeptPageChat({read:async e=>{reads++;return bytes(e.hash)},changed:()=>changes++});
 p.project([entry(1),entry(2)],[]);await tick();
 const live={...savedChat(entry(2),bytes('live')),own:true};
 let result=p.project([entry(1),entry(2)],[live]);assert.deepEqual(result.map(x=>x.text),['a','live']);assert.equal(result[1],live);
 result=p.project([entry(2,'b')],[]);assert.equal(result.length,0);await tick();
 assert.deepEqual(p.project([entry(2,'b')],[]).map(x=>x.text),['b']);
 assert.equal(reads,3);assert.equal(changes,2);
});
test('in-flight old room reads cannot appear after reset; failed reads retry only when requested',async()=>{
 let resolve,attempts=0;
 const p=createKeptPageChat({read:()=>{attempts++;return attempts===1?new Promise(r=>resolve=r):Promise.resolve(null)},changed:()=>{}});
 p.project([entry(1)],[]);p.reset();resolve(bytes('old'));await tick();assert.deepEqual(p.project([],[]),[]);
 p.project([entry(2)],[]);await tick();p.project([entry(2)],[]);await tick();assert.equal(attempts,2);
 p.available();await new Promise(r=>setTimeout(r,280));assert.equal(attempts,3);
});
test('limits reads and results to the latest 200',async()=>{
 let count=0;const p=createKeptPageChat({read:async()=>{count++;return bytes('x')},changed:()=>{}});
 const entries=Array.from({length:205},(_,i)=>entry(i));p.project(entries,[]);await tick();
 assert.equal(count,200);assert.equal(p.project(entries,[]).length,200);
});


test('live entries avoid reads and cached words survive a temporary read suspension',async()=>{
 let reads=0;const p=createKeptPageChat({read:async()=>{reads++;return bytes('saved')},changed:()=>{}});
 const live=savedChat(entry(2),bytes('live'));
 p.project([entry(1),entry(2)],[live]);await tick();assert.equal(reads,1);
 p.suspend();assert.deepEqual(p.project([entry(1),entry(2)],[live],false).map(e=>e.text),['saved','live']);
 assert.deepEqual(p.project([entry(2)],[live],false).map(e=>e.text),['live']);
 p.project([entry(2,'new')],[],false);await tick();assert.equal(reads,1);
});

test('same-head availability coalesces local retries and restores newly copied stories',async()=>{
 let reads=0,ready=false,notifications=0;
 const p=createKeptPageChat({read:async()=>{reads++;return ready?bytes('now available'):null},changed:()=>notifications++});
 p.project([entry(1)],[]);await tick();assert.equal(reads,1);
 ready=true;for(let i=0;i<8;i++)p.available();await new Promise(r=>setTimeout(r,280));
 assert.equal(reads,2);assert.equal(notifications,1);assert.equal(p.project([entry(1)],[])[0].text,'now available');
});

test('role and editor metadata must be consistent with the message',()=>{
 assert.equal(savedChat(entry(1),bytes('x',{editor:'question'})).editor,undefined);
 assert.equal(savedChat(entry(1),bytes('x',{role:'viewer',editor:'question'})).editor,undefined);
 assert.equal(savedChat(entry(1),bytes('x',{role:'host',editor:'question'})).editor,'question');
 assert.equal(savedChat(entry(1),bytes('x',{role:'invalid'})),undefined);
});


test('only fresh, unremoved page text is queued and repeated renders do not queue it again',()=>{
 const listed=new Set(['old']),observed=new Set();
 assert.equal(shouldCapturePageText('old',listed,observed,false),false);
 assert.equal(shouldCapturePageText('removed',listed,observed,true),false);
 assert.equal(shouldCapturePageText('new',listed,observed,false),true);
 observed.add('new');assert.equal(shouldCapturePageText('new',listed,observed,false),false);
});
