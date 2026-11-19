import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './clip-app-fixture.mjs';

test('an approved viewer can configure their source and validate it before screen sharing',async()=>{
 const {api,elements}=await fixture();
 api.testPublisherShortcut()();
 const input=elements('publisher-source-note');
 const start=elements('publisher-start');
 let focused='';
 input.focus=()=>{focused='note'};
 input.closest=()=>elements('room-controls');
 input.value='x'.repeat(120);
 assert.equal(elements('unified-add-tab').hidden,true);
 start.onclick();
 assert.equal(elements('room-controls').open,true);
 assert.equal(focused,'note');
 assert.equal(input.value,'x'.repeat(120));
 assert.match(elements('publisher-source-note-help').textContent,/Shorten/);
});

test('one sharing request is available in settings and only capture-capable viewers can use it',async()=>{
 const {api,elements}=await fixture();
 const hidden=id=>elements(id).classList.contains('hidden');
 const setup=elements('publisher-caption-controls');
 const request=elements('publisher-request');
 let focusOptions;
 setup.classList.add('hidden');
 setup.contains=element=>element===elements('publisher-source-note');
 request.focus=options=>{focusOptions=options};

 api.testPublisherShortcut(false)();
 assert.equal(hidden('publisher-panel'),false);
 assert.equal(hidden('publisher-request'),false);
 assert.equal(elements('unified-add-tab').hidden,true);
 assert.equal(hidden('publisher-caption-controls'),true);
 assert.equal(hidden('publisher-start'),true);

 api.testPublisherShortcut(true)();
 assert.equal(hidden('publisher-request'),true);
 assert.equal(hidden('publisher-caption-controls'),false);
 assert.equal(hidden('publisher-start'),false);
 document.activeElement=elements('publisher-source-note');
 api.testPublisherShortcut(false)();
 assert.equal(hidden('publisher-caption-controls'),true);
 assert.deepEqual(focusOptions,{preventScroll:true});

 delete navigator.mediaDevices.getDisplayMedia;
 api.testPublisherShortcut(false)();
 assert.equal(hidden('publisher-panel'),true);
 assert.equal(elements('unified-add-tab').hidden,true);
});
