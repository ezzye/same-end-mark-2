import assert from 'node:assert/strict';
import {assertPausedViewer} from './direct-room-native-case.mjs';

// Observes only this synthetic text, in memory; report never contains private links or IDs.
export async function instrumentReplyWire(context){
 await context.addInitScript(()=>{window.__replyWire=[];const send=RTCDataChannel.prototype.send;RTCDataChannel.prototype.send=function(value){if(typeof value==='string'){try{const m=JSON.parse(value);if(m.text==='Synthetic private reply draft, sent only by explicit action')window.__replyWire.push(m)}catch{}}return Reflect.apply(send,this,[value])}});
}
export async function checkReplyDraft({fresh,host,candidateSelector,postRef,sharedHref,bound,ready,remain,newPage,checks}){

 const draft='Synthetic private reply draft, sent only by explicit action';
 // data-shared-post and aria-current belong to the same row, not descendants.
 const selected=fresh.p.locator('li[aria-current="true"][data-shared-post]');
 assert.equal(await bound(selected.count()),1);
 const originalParent=await bound(selected.locator('.inline-replies').getAttribute('data-reply-parent'));
 assert(originalParent,'selected signed parent is replyable');
 await bound(fresh.p.fill('#chat-name','Synthetic visitor'));
 await bound(selected.locator('[data-action="reply"]').click());
 await bound(selected.getByLabel('Your reply').fill(draft));
 await bound(assertPausedViewer(fresh.p));
 assert.equal(await bound(host.p.getByText(draft,{exact:true}).count()),0,'unsent draft must not reach peer');
 assert.equal(await bound(fresh.p.evaluate(()=>window.__replyWire.length)),0,'draft never entered peer transport');checks.unsentDraftPrivate=true;
 // Close the actual tab, retain its browser context and storage, then reopen the same direct selected-post link.
 await bound(fresh.p.close());
 await new Promise(r=>setTimeout(r,1000));
 assert.equal(await bound(host.p.getByText(draft,{exact:true}).count()),0,'closing must not send draft');
 fresh.p=await newPage();
 await bound(fresh.p.goto(sharedHref));await bound(ready(fresh.p));
 await bound(fresh.p.waitForFunction(ref=>[...document.querySelectorAll('#room-timeline li')].some(e=>e.getAttribute('data-shared-post')===ref&&e.getAttribute('aria-current')==='true'),postRef,{timeout:Math.min(60000,remain())}));
 const reopened=fresh.p.locator('li[aria-current="true"][data-shared-post]');
 assert.equal(await bound(reopened.count()),1);assert.equal(await bound(reopened.locator('.inline-replies').getAttribute('data-reply-parent')),originalParent,'same signed parent');
 if(await bound(reopened.locator('[data-action="reply"]').getAttribute('aria-expanded'))!=='true')await bound(reopened.locator('[data-action="reply"]').click());
 assert.equal(await bound(reopened.getByLabel('Your reply').inputValue()),draft,'draft restored after close');
 await bound(fresh.p.locator('#chat-name').fill('Synthetic visitor'));
 await bound(assertPausedViewer(fresh.p));
 assert.equal(await bound(host.p.getByText(draft,{exact:true}).count()),0,'reopening must not send draft');
 assert.equal(await bound(fresh.p.evaluate(()=>window.__replyWire.length)),0,'reopened draft never entered peer transport');checks.samePostAndDraftRestored=true;checks.noAutoplayOnReopen=true;
 await bound(reopened.getByRole('button',{name:'Send reply'}).click());
 const hostRow=host.p.locator(candidateSelector),peerReply=hostRow.locator('.inline-replies p').filter({hasText:draft});
 await bound(peerReply.waitFor({timeout:Math.min(30000,remain())}));await new Promise(r=>setTimeout(r,1200));
 assert.equal(await bound(peerReply.count()),1,'peer receives reply exactly once under selected parent');
 assert.equal(await bound(hostRow.locator('.inline-replies').getAttribute('data-reply-parent')),originalParent);
 assert.match(await bound(peerReply.innerText()),/^Synthetic visitor:/,'peer sees correct author');
 assert.equal(await bound(host.p.getByText(draft,{exact:true}).count()),1);
 await bound(assertPausedViewer(fresh.p));
 const wire=await bound(fresh.p.evaluate(()=>({sent:window.__replyWire,selfId:window.__directProbe.welcome?.selfId})));
 assert(wire.sent.length>=1,'signed reply attempted on peer channel');
 const signed=wire.sent.filter(x=>x.type==='member-post/1');
 assert(signed.length>0,'signed reply was sent');
 for(const x of signed){assert.equal(x.author,wire.selfId,'wire admitted author');assert.equal(x.role,'viewer','wire role');assert.equal(x.name,'Synthetic visitor','wire display name');assert.equal(JSON.stringify([x.parent?.kind,x.parent?.id]),originalParent,'wire parent');assert.equal(typeof x.signature,'string','wire signature');}
 assert.equal(new Set(signed.map(x=>x.id)).size,1,'only one signed reply identity was sent');
 checks.explicitSendReceivedOnceSameParent=true;
 return {beforeSendPeerCount:0,beforeSendTransportCount:0,transportAttempts:wire.sent.length,signedTransportAttempts:signed.length,uniqueSignedReplyIds:1,authorMatchesAdmittedViewer:true,transportTypes:[...new Set(wire.sent.map(x=>x.type))],parentMatchesSelected:true,peerRenderedCount:1};
}
