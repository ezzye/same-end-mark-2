import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const b=await build({entryPoints:['src/live-audio-rendition-room.ts'],bundle:true,platform:'node',format:'esm',write:false});const {createRenditionSubscriptions}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
const message=profiles=>({type:'live-audio-rendition-subscribe',version:2,profiles});
test('subscription follows hello and tracks independent current and preparing profiles',()=>{const h=createRenditionSubscriptions();h.add('fast');h.add('slow');assert.equal(h.receive('fast',message(['aac96'])),false);h.hello('fast');h.hello('slow');assert(h.receive('fast',message(['aac96'])));assert(h.receive('slow',message(['aac48mono','aac96'])));assert(h.wants('fast','aac96'));assert(!h.wants('fast','aac48mono'));assert(h.wants('slow','aac48mono'));assert.deepEqual(h.requested('slow'),['aac48mono','aac96']);const copy=h.requested('slow');copy.pop();assert.equal(h.requested('slow').length,2);});
test('malformed subscriptions do not erase earlier valid interest',()=>{const h=createRenditionSubscriptions();h.add('p');h.hello('p');h.receive('p',message(['aac96']));for(const m of [message([]),message(['aac96','aac96']),message(['other']),{...message(['aac48mono']),extra:true},{...message(['aac96']),version:1},message(new Array(1))])assert.equal(h.receive('p',m),false);assert.deepEqual(h.requested('p'),['aac96']);});
test('every peer can negotiate audio and a reconnect resets only that peer',()=>{
 const h=createRenditionSubscriptions();
 for(let i=0;i<12;i++){
  const id=String(i);
  assert(h.add(id));assert(h.hello(id));assert(h.receive(id,message(['aac96'])));
 }
 h.reset('11');
 assert.equal(h.negotiated('11'),false);
 assert.equal(h.receive('11',message(['aac96'])),false);
 assert(h.negotiated('1'));
 assert(h.hello('11'));assert(h.receive('11',message(['aac48mono'])));
 h.remove('0');assert(!h.negotiated('0'));
 h.close();assert.equal(h.add('x'),false);assert.deepEqual(h.requested('11'),[]);
});
test('authenticated priority is a copied nonempty subset; legacy interests remain all priority',()=>{const h=createRenditionSubscriptions();h.add('p');const profiles=['aac96','aac48mono'],priorityProfiles=['aac48mono'],m={...message(profiles),priorityProfiles};assert.equal(h.receive('p',m),false);h.hello('p');assert(h.receive('p',m));profiles.pop();priorityProfiles[0]='aac96';assert.deepEqual(h.requested('p'),['aac96','aac48mono']);assert.deepEqual(h.priority('p'),['aac48mono']);const copy=h.priority('p');copy.pop();assert.deepEqual(h.priority('p'),['aac48mono']);for(const priority of [[],['aac96','aac96'],['other'],['aac96','aac48mono','aac96']])assert.equal(h.receive('p',{...message(['aac96']),priorityProfiles:priority}),false);assert.deepEqual(h.priority('p'),['aac48mono']);assert(h.receive('p',message(['aac96','aac48mono'])));assert.deepEqual(h.priority('p'),['aac96','aac48mono']);});
