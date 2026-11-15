import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './clip-app-fixture.mjs';

test('publisher shortcut keeps focus on an invalid draft and otherwise follows the existing path',async()=>{
 const {api,elements}=await fixture();
 api.testPublisherShortcut();
 const input=elements('publisher-source-note');
 const status=elements('publisher-status');
 const shortcut=elements('unified-add-tab');
 const start=elements('publisher-start');
 let focused='';
 let starts=0;
 input.focus=()=>{focused='note'};
 input.closest=()=>null;
 status.focus=()=>{focused='status'};
 start.click=()=>{starts++};
 input.value='x'.repeat(120);
 shortcut.dispatchEvent(new Event('click'));
 assert.equal(focused,'note');
 assert.equal(starts,0);
 assert.equal(input.value,'x'.repeat(120));
 assert.match(elements('publisher-source-note-help').textContent,/Shorten/);
 input.value='A valid note';
 shortcut.dispatchEvent(new Event('click'));
 assert.equal(starts,1);
 assert.equal(focused,'status');
});
