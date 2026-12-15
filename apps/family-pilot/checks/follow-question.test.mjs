import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const compiled=await build({entryPoints:['src/follow-question.ts'],bundle:true,format:'esm',platform:'node',write:false});
const {cleanFollowQuestion,followQuestionParts,showFollowQuestion,savedFollowQuestion,createFollowQuestionSetting,followQuestionCopy,FOLLOW_QUESTION_MAX}=
 await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].contents).toString('base64'));
import {directoryState,restoreDirectory} from '../infra/page-directory-state.mjs';
const memory=()=>{const kept=new Map();return {getItem:k=>kept.get(k)??null,setItem:(k,v)=>void kept.set(k,String(v)),removeItem:k=>void kept.delete(k)};};

test('a question is one bounded line of plain words',()=>{
 assert.equal(cleanFollowQuestion('  How do we\n\tknow each other?  '),'How do we know each other?');
 assert.equal(cleanFollowQuestion('x'.repeat(500)).length,FOLLOW_QUESTION_MAX);
 assert.equal(cleanFollowQuestion(undefined),'');assert.equal(cleanFollowQuestion(42),'');
});
test('only https addresses become links, and a link always reads as its own address',()=>{
 const parts=followQuestionParts('Follow me at https://instagram.com/ez, then tell me your name. Not http://plain.example or javascript:alert(1).');
 assert.deepEqual(parts,[{text:'Follow me at '},{text:'https://instagram.com/ez',href:'https://instagram.com/ez'},
  {text:', then tell me your name. Not http://plain.example or javascript:alert(1).'}]);
 assert.deepEqual(followQuestionParts('No links here'),[{text:'No links here'}]);
 assert.deepEqual(followQuestionParts('https://user:pw@evil.example/x'),[{text:'https://user:pw@evil.example/x'}]);
 assert.deepEqual(followQuestionParts('<b>bold</b> https://x.com/ez'),[{text:'<b>bold</b> '},{text:'https://x.com/ez',href:'https://x.com/ez'}]);
});
test('the question is shown as text and safe links, never as markup',()=>{
 const made=[];const doc={createTextNode:text=>({text}),createElement:tag=>{const e={tag};made.push(e);return e;}};
 let shown;const into={replaceChildren:(...nodes)=>{shown=nodes;}};
 showFollowQuestion(into,'<img src=x onerror=alert(1)> see https://bsky.app/profile/ez',doc);
 assert.deepEqual(shown[0],{text:'<img src=x onerror=alert(1)> see '});
 assert.deepEqual(shown[1],{tag:'a',href:'https://bsky.app/profile/ez',textContent:'https://bsky.app/profile/ez',target:'_blank',rel:'noopener noreferrer nofollow'});
 assert.equal(made.length,1);
});
test('the setting keeps the question in this browser and gives it to the open room',async()=>{
 const store=memory(),sent=[];let hosting=true;
 const form={},field={value:''},status={textContent:''};
 const setting=createFollowQuestionSetting({form,field,status,storage:()=>store,send:async question=>{sent.push(question);return hosting;}});
 assert.equal(setting.question(),'');
 field.value='  What is\nmy dog called? ';await form.onsubmit({});
 assert.equal(field.value,'What is my dog called?');assert.equal(savedFollowQuestion(()=>store),'What is my dog called?');
 assert.deepEqual(sent,['What is my dog called?']);assert.equal(status.textContent,followQuestionCopy.saved);
 hosting=false;field.value='Who told you about this room?';await form.onsubmit({});
 assert.equal(status.textContent,followQuestionCopy.later);assert.equal(setting.question(),'Who told you about this room?');
 hosting=true;field.value='';await form.onsubmit({});
 assert.equal(savedFollowQuestion(()=>store),'');assert.equal(status.textContent,followQuestionCopy.cleared);
 // A new visit starts from what was saved.
 store.setItem('same-end-follow-question','Saved earlier');const later={value:''};
 createFollowQuestionSetting({form:{},field:later,status:{},storage:()=>store,send:async()=>true});assert.equal(later.value,'Saved earlier');
});
test('a room that will not take the question says so, and the question is still kept here',async()=>{
 const store=memory(),form={},field={value:''},status={textContent:''};
 createFollowQuestionSetting({form,field,status,storage:()=>store,send:async()=>{throw Error('old coordinator');}});
 field.value='Where did we meet?';await form.onsubmit({});
 assert.equal(status.textContent,followQuestionCopy.failed);assert.equal(savedFollowQuestion(()=>store),'Where did we meet?');
});
test('a lasting page keeps its sharer\'s question while the sharer is away',()=>{
 const state=directoryState({roomId:'x',roomTitle:{name:'Friends'},followQuestion:'Where did we meet?',members:{}});
 assert.equal(state.followQuestion,'Where did we meet?');
 assert.equal(restoreDirectory({followQuestion:'old'},state).followQuestion,'Where did we meet?');
 assert.equal('followQuestion' in restoreDirectory({followQuestion:'old'},{roomTitle:{name:'Friends'}}),false);
});
