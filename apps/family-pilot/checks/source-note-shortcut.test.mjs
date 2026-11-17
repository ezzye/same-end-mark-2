import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './clip-app-fixture.mjs';

test('approved shortcut opens the screen settings and keeps validation on the capture action',async()=>{
 const {api,elements}=await fixture();
 api.testPublisherShortcut();
 const input=elements('publisher-source-note');
 const start=elements('publisher-start');
 let focused='';
 let starts=0;
 input.focus=()=>{focused='note'};
 input.closest=()=>null;
 elements('publisher-heading').focus=()=>{focused='settings'};
 start.click=()=>{starts++};
 input.value='x'.repeat(120);
 elements('unified-add-tab').dispatchEvent(new Event('click'));
 assert.equal(elements('room-controls').open,true);
 assert.equal(focused,'settings');
 assert.equal(starts,0);
 start.onclick();
 assert.equal(focused,'note');
 assert.equal(input.value,'x'.repeat(120));
 assert.match(elements('publisher-source-note-help').textContent,/Shorten/);
});

test('screen setup follows the viewer grant and a browser without capture hides the sharing panel and shortcut',async()=>{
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
 assert.equal(hidden('publisher-caption-controls'),true);
 assert.equal(hidden('publisher-start'),true);

 api.testPublisherShortcut(true)();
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
