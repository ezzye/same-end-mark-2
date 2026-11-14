import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertSavedAudio,openStorageControls} from './durable-audio-case.mjs';
test('durable receipt rejects wrong source, signature, bytes, digest, expiry and duplicates',()=>{
 const until=Date.now()+60000,parent={clipId:'p',sourceKey:'s',signature:'parent',expiresAtMs:until},audio={signature:'audio',audioDescriptor:{lengthBytes:12}},row={id:'p',sourceKey:'s',parentSignature:'parent',audioSignature:'audio',sha256:'digest',bytes:12,until};
 assertSavedAudio([row],parent,audio,'digest');for(const field of ['id','sourceKey','parentSignature','audioSignature','sha256','bytes','until'])assert.throws(()=>assertSavedAudio([{...row,[field]:field==='until'?Date.now()-1:'wrong'}],parent,audio,'digest'));assert.throws(()=>assertSavedAudio([row,row],parent,audio,'digest'));
});


test('storage journey opens each closed disclosure without closing an open one',async()=>{
 const names=['#room-controls','#viewing-options >> xpath=..','#viewing-options','#clip-storage'],state=new Map(names.map((name,i)=>[name,i===1])),clicks=[],steps=[];
 const page={locator:name=>({getAttribute:async attr=>{assert.equal(attr,'open');return state.get(name)?'':null},locator:selector=>{assert.equal(selector,':scope > summary');return {click:async()=>{clicks.push(name);state.set(name,true)}}}})};
 await openStorageControls(page,name=>steps.push(name));assert.deepEqual(clicks,[names[0],names[2],names[3]]);assert.deepEqual(steps,['opt-out-open-room','opt-out-open-connection','opt-out-open-viewing','opt-out-open-storage']);
});
