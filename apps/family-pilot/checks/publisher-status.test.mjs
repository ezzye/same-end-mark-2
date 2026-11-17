import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const out=await build({entryPoints:['src/publisher-status.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createPublisherStatus}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'));
function setup(){
 let text='',resolve,reject,current=true;
 const control={isCurrent:()=>current,request:()=>new Promise((a,b)=>{resolve=a;reject=b})};
 const view=createPublisherStatus(()=>text,x=>text=x);
 const state={control,viewer:true,authorized:false,active:false};
 view.update(state);
 return {view,state,control,get text(){return text},write:x=>text=x,resolve:()=>resolve(),reject:e=>reject(e),close:()=>current=false};
}
test('request, grant and withdrawal reflect current permission',async()=>{
 const s=setup(),p=s.view.request();s.resolve();await p;assert.match(s.text,/Waiting for approval/);
 s.view.update({...s.state,authorized:true});assert.match(s.text,/now share/);
 s.view.update({...s.state,authorized:false});assert.match(s.text,/Ask the room owner/);
});
test('grant before completion and switching rooms fence late results',async()=>{
 const s=setup(),p=s.view.request();s.view.update({...s.state,authorized:true});s.resolve();await p;assert.match(s.text,/now share/);
 s.view.update({...s.state,authorized:false});const p2=s.view.request();s.view.update({viewer:false,authorized:false,active:false});s.view.update({...s.state,control:{...s.control}});s.resolve();await p2;assert.match(s.text,/Ask the room owner/);
});
test('capture and actionable errors survive permission changes',async()=>{
 const s=setup();s.write('Capture failed: choose a tab.');s.view.update({...s.state,authorized:true});assert.equal(s.text,'Capture failed: choose a tab.');
 s.view.update({...s.state,authorized:false});const p=s.view.request();s.reject(Error('Connection failed'));await p;assert.equal(s.text,'Connection failed');s.view.update({...s.state,authorized:true});assert.match(s.text,/now share/);
});
test('late request failure cannot overwrite active capture',async()=>{
 const s=setup(),p=s.view.request();s.view.update({...s.state,active:true});s.write('Sharing is running.');s.reject(Error('late failure'));await p;assert.equal(s.text,'Sharing is running.');
});
test('rapid requests do not race a successful request with a rate-limit error',async()=>{
 const s=setup();let calls=0;const request=s.control.request;s.control.request=()=>{calls++;return request()};
 const first=s.view.request(),second=s.view.request();await second;assert.equal(calls,1);s.resolve();await first;assert.match(s.text,/Waiting for approval/);
});

test('a fast retry error is superseded by a real grant',async()=>{
 const s=setup(),first=s.view.request();s.resolve();await first;
 const retry=s.view.request();s.reject(Error('Please wait before requesting again'));await retry;assert.match(s.text,/Please wait/);
 s.view.update({...s.state,authorized:true});assert.match(s.text,/now share/);
});
test('late success cannot restore sent status after grant and withdrawal',async()=>{
 const s=setup(),pending=s.view.request();s.view.update({...s.state,authorized:true});s.view.update({...s.state,authorized:false});
 s.resolve();await pending;assert.match(s.text,/Ask the room owner/);
});
test('late request errors do not replace an external capture failure',async()=>{
 const s=setup(),pending=s.view.request();s.write('Capture failed: choose a tab.');s.reject(Error('Request failed'));await pending;assert.equal(s.text,'Capture failed: choose a tab.');
});
