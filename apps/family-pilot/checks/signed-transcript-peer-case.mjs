import assert from 'node:assert/strict';
import {observation,passiveCheckpoint,playPost} from './social-feed-journey-observer.mjs';
import {writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

// Controlled source-signed subjects and positions cross the real two-peer room.
export async function runSignedTranscriptPeerCase({host,viewer,inputObjects,actualPost,requirePost,prepareVideo,wait,result}) {
 const caption='Generated moving-colour fixture';
 const text='Correction: generated colours are moving.';
 const recording='A'.repeat(43),other='B'.repeat(42)+'A',unplaced='C'.repeat(42)+'A';
 const first=await actualPost(host,viewer,inputObjects,caption);await requirePost(viewer,first.clipId,'text',caption);
 await passiveCheckpoint(viewer,'prepare first fixture',async()=>{await prepareVideo(viewer,first.clipId);await requirePost(viewer,first.clipId,'video',caption,60000)},500);
 await playPost(viewer,first.clipId,'video');
 await viewer.evaluate(()=>{window.__r119Video=document.getElementById('clip-player')});
 await viewer.fill('#chat-text','Draft stays while signed text arrives');
 await viewer.locator('#chat-text').evaluate(e=>e.setSelectionRange(6,15));
 const focus=()=>viewer.evaluate(()=>{const e=document.querySelector('#chat-text'),v=document.getElementById('clip-player');return {focused:document.activeElement===e,start:e.selectionStart,end:e.selectionEnd,value:e.value,sameVideo:v===window.__r119Video,src:v?.getAttribute('src'),paused:v?.paused,muted:v?.muted}});
 const baseline=await focus();assert(baseline.focused&&baseline.sameVideo&&!baseline.paused);
 const stable=async()=>{const f=await focus();assert.deepEqual(f,baseline,'focused draft or selected video changed during peer update')};
 const received=async value=>{assert(value?.signature,'source fixture must return signed record');await wait(viewer,sig=>window.__socialWire.cards.some(c=>c.signature===sig),value.signature,30000);const got=await viewer.evaluate(sig=>window.__socialWire.cards.find(c=>c.signature===sig),value.signature);assert.deepEqual(got,value,'peer record differs from host signed receipt');return got};
 const position=async(kind,id,rec,start,end)=>received(await host.evaluate(({kind,id,rec,start,end})=>window.sameEndPilotTest.publishFixturePosition(kind,id,rec,start,end),{kind,id,rec,start,end}));
 const placement=async(expected,id=first.clipId)=>wait(viewer,({expected,text,id})=>{const rows=[...document.querySelectorAll('li[data-entry-type=clip]')],attached=rows.filter(r=>r.querySelector('[data-transcript-fragments]')?.textContent.includes(text)),pending=document.querySelector('#transcript-pending-content')?.textContent.includes(text);return expected==='attached'?attached.length===1&&attached[0].dataset.clipId===id&&!pending:attached.length===0&&pending},{expected,text,id},30000);
 let clipPos,entry,transPos;
 await passiveCheckpoint(viewer,'signed transcript and positions',async()=>{
  clipPos=await position('clip',first.clipId,recording,0,30000);
  entry=await received(await host.evaluate(({text})=>window.sameEndPilotTest.publishFixtureTranscript(text,4000,6000),{text}));
  await placement('pending');
  transPos=await position('transcript',entry.id,recording,4000,6000);await placement('attached');
 },500);await stable();
 await viewer.evaluate(({first,entry,positions})=>window.__validateTranscriptFixture(first,entry,positions),{first,entry,positions:[clipPos,transPos]});
 assert.equal(await viewer.locator('li[data-entry-type=transcript]:visible').count(),0,'incomplete correction must not appear as standalone text');
 result.checks.signedTranscriptBinding=true;
 let mismatch;
 await passiveCheckpoint(viewer,'different recording remains unplaced',async()=>{mismatch=await position('transcript',entry.id,other,4000,6000);await placement('pending')},500);await stable();
 await viewer.evaluate(({first,entry,positions})=>window.__validateTranscriptFixture(first,entry,positions),{first,entry,positions:[mismatch]});result.checks.signedTranscriptMismatch=true;
 let restored;
 await passiveCheckpoint(viewer,'restore original recording',async()=>{restored=await position('transcript',entry.id,recording,4000,6000);await placement('attached')},500);await stable();
 let second,secondPos;
 await passiveCheckpoint(viewer,'second candidate creates ambiguity',async()=>{
  second=await actualPost(host,viewer,inputObjects,'Second generated moving-colour fixture');await requirePost(viewer,second.clipId,'text','Second generated moving-colour fixture');
  secondPos=await position('clip',second.clipId,recording,0,30000);await placement('pending');
 },500);await stable();
 await viewer.evaluate(({clip,entry,positions})=>window.__validateTranscriptFixture(clip,entry,positions),{clip:second,entry,positions:[secondPos]});result.checks.signedTranscriptAmbiguity=true;
 let secondOther;
 await passiveCheckpoint(viewer,'second candidate moves to another recording',async()=>{secondOther=await position('clip',second.clipId,other,0,30000);await placement('attached')},500);await stable();
 await viewer.evaluate(({clip,entry,positions})=>window.__validateTranscriptFixture(clip,entry,positions),{clip:second,entry,positions:[secondOther]});result.checks.signedTranscriptRestored=true;
 // Screenshot the actual expanded peer-rendered excerpt, with its caution visible.
 const row=viewer.locator('li[data-entry-type=clip]').filter({has:viewer.locator('[data-transcript-fragments]').filter({hasText:text})});assert.equal(await row.count(),1);
 const details=row.locator('details').first();if(!await details.evaluate(e=>e.open))await details.locator('summary').click();
 const fragment=row.locator('[data-transcript-fragments]');assert(await fragment.isVisible());assert.match(await fragment.innerText(),/may be incomplete or misheard/i);assert((await fragment.innerText()).includes(text));
 for(const [name,size] of [['signed-transcript-mobile',{width:390,height:844}],['signed-transcript-desktop',{width:1280,height:900}]]){
  await viewer.setViewportSize(size);await row.scrollIntoViewIfNeeded();const data=await row.screenshot({timeout:10000});assert(data.length>0&&data.length<5*1024*1024);const path=process.env.PILOT_REPORT+'.viewer-'+name+'.png';await writeFile(path,data,{flag:'wx',mode:0o600});(result.evidence.screenshots??=[]).push({name,path,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')});
 }
 // The host can correct the real signed excerpt. Keep its focused affordance
 // through reassignment, then require canonical association after focus leaves.
 const hostRow=host.locator('li[data-entry-type=clip]').filter({has:host.locator('[data-transcript-fragments]').filter({hasText:text})});assert.equal(await hostRow.count(),1);
 const hostDetails=hostRow.locator('details').first();if(!await hostDetails.evaluate(e=>e.open))await hostDetails.locator('summary').click();
 const correction=hostRow.locator('[data-transcript-fragments] [data-action=correct-transcript]');assert(await correction.isVisible());
 await host.evaluate(()=>{document.querySelector('#transcript-pending').open=true});await correction.focus();
 const originalKey=await correction.getAttribute('data-fragment-key');assert(originalKey,'signed excerpt control identity missing');
 const hostState=()=>host.evaluate(({text,key,id,secondId})=>{const target=document.activeElement,sections=[...document.querySelectorAll('[data-transcript-fragments],#transcript-pending-content')],container=target?.closest('[data-transcript-fragments],#transcript-pending-content'),row=container?.closest('li[data-entry-type=clip]'),details=target?.closest('details');const visible=sections.flatMap(s=>[...s.querySelectorAll('p')]).filter(p=>p.textContent.includes(text)&&p.getClientRects().length>0);return {correctControl:target?.dataset.action==='correct-transcript'&&target?.dataset.fragmentKey===key,location:container?.id==='transcript-pending-content'?'pending':row?.dataset.clipId===id?'parent':row?.dataset.clipId===secondId?'second':'other',disclosureOpen:!!details?.open,visibleCopies:visible.length,attached:[...document.querySelectorAll('li[data-entry-type=clip] [data-transcript-fragments]')].filter(s=>s.textContent.includes(text)).length,pending:!!document.querySelector('#transcript-pending-content')?.textContent.includes(text)}},{text,key:originalKey,id:first.clipId,secondId:second.clipId});
 const steps=result.evidence.focusedCorrectionSteps=[];const step=(name)=>steps.push({name});
 let hostSecond,hostMismatch,hostRestored,secondFocused,focused,returned,afterBlur;
 try{
  step('focused-before-mismatch');
  await passiveCheckpoint(viewer,'focused correction moves to second parent',async()=>{step('issue-second-parent');hostSecond=await position('transcript',entry.id,other,4000,6000);step('peer-received-second-parent');await placement('attached',second.clipId);step('viewer-second-parent');await wait(host,({id,key})=>{const t=document.activeElement,r=t?.closest('li[data-entry-type=clip]');return t?.dataset.action==='correct-transcript'&&t.dataset.fragmentKey===key&&r?.dataset.clipId===id&&!!t.closest('details')?.open},{id:second.clipId,key:originalKey},15000);step('host-focus-second-parent')},400);
  secondFocused=await hostState();assert(secondFocused.correctControl&&secondFocused.location==='second'&&secondFocused.disclosureOpen&&secondFocused.visibleCopies===1&&secondFocused.attached===1&&!secondFocused.pending,'focus must follow the excerpt to the second open parent');
  await passiveCheckpoint(viewer,'host correction focus during mismatch',async()=>{step('issue-mismatch');hostMismatch=await position('transcript',entry.id,unplaced,4000,6000);step('peer-received-mismatch');await placement('pending');step('viewer-pending');await wait(host,({text,key})=>{const t=document.activeElement;return t?.dataset.action==='correct-transcript'&&t.dataset.fragmentKey===key&&!!t.closest('#transcript-pending-content')&&!!t.closest('details')?.open},{text,key:originalKey},15000);step('host-focus-pending')},400);
  focused=await hostState();assert(focused.correctControl&&focused.location==='pending'&&focused.disclosureOpen&&focused.visibleCopies===1&&focused.attached===0&&focused.pending,'focus must follow the excerpt to its open pending disclosure with one visible copy');
  await passiveCheckpoint(viewer,'focused correction returns to unique parent',async()=>{step('issue-restore');hostRestored=await position('transcript',entry.id,recording,4000,6000);step('peer-received-restore');await placement('attached');step('viewer-attached');await wait(host,({id,key})=>{const t=document.activeElement,r=t?.closest('li[data-entry-type=clip]');return t?.dataset.action==='correct-transcript'&&t.dataset.fragmentKey===key&&r?.dataset.clipId===id&&!!t.closest('details')?.open},{id:first.clipId,key:originalKey},15000);step('host-focus-parent')},400);
  returned=await hostState();assert(returned.correctControl&&returned.location==='parent'&&returned.disclosureOpen&&returned.visibleCopies===1&&returned.attached===1&&!returned.pending,'focus must return to the unique open parent');
  await host.locator('#chat-text').focus();step('blurred');
  await wait(host,text=>{const a=[...document.querySelectorAll('li[data-entry-type=clip] [data-transcript-fragments]')].filter(s=>s.textContent.includes(text));return a.length===1&&!document.querySelector('#transcript-pending-content')?.textContent.includes(text)},text,15000);
  afterBlur=await hostState();assert(!afterBlur.correctControl&&afterBlur.attached===1&&!afterBlur.pending,'blur must leave exactly the current association');step('blur-canonical');
 }catch(e){result.evidence.focusedCorrectionFailure={host:await hostState().catch(()=>null),viewer:await viewer.evaluate(text=>({pending:!!document.querySelector('#transcript-pending-content')?.textContent.includes(text),attached:[...document.querySelectorAll('li[data-entry-type=clip] [data-transcript-fragments]')].filter(s=>s.textContent.includes(text)).length,wireCount:window.__socialWire.cards.length}),text).catch(()=>null)};throw e}
 await viewer.evaluate(({first,entry,positions})=>window.__validateTranscriptFixture(first,entry,positions),{first,entry,positions:[hostSecond,hostMismatch,hostRestored]});
 result.checks.signedTranscriptFocusedCorrection=true;assert.equal(new Set([hostSecond.signature,hostMismatch.signature,hostRestored.signature]).size,3,'distinct signed updates required');result.evidence.focusedCorrection={secondFocused,focused,returned,afterBlur};
 const final=await observation(viewer);assert.equal(final.observer.calls.length,1,'only explicit video play is permitted');assert(!final.observer.overflow);assert.equal(final.posts.filter(p=>p.id===first.clipId).length,1);assert.equal(final.posts.filter(p=>p.id===second.clipId).length,1);
 result.checks.signedTranscriptPresentation=true;result.evidence.signedTranscript={caption,fixtureText:text,clipId:first.clipId,secondClipId:second.clipId,transcriptId:entry.id,positionSignatures:[clipPos,transPos,mismatch,restored,secondPos,secondOther].map(x=>x.signature),scope:'generated fixture positions and words; no ASR, real-match or semantic accuracy claim'};
}
