// Optional native-app acceptance helpers. Generated media travels over the real room;
// the helper never creates or alters a displayed card or a production API.
import assert from 'node:assert/strict';
import {openRoomSettings} from './room-settings-browser-controls.mjs';
import {startAutomaticClipCapture, waitForAutomaticClip, stopAutomaticClipCapture} from './automatic-clip-browser-fixture.mjs';
const fallback='From the shared screen',prefix='Sharer’s original caption: ';
async function checkFrameLabels(viewer,id,title){
 await viewer.waitForFunction(id=>document.querySelectorAll(`li[data-entry-type=image][data-parent-clip-id="${CSS.escape(id)}"]`).length>=2,id,{timeout:45000});
 const frames=await viewer.locator(`li[data-entry-type=image][data-parent-clip-id="${id}"]`).evaluateAll(rows=>rows.map(row=>{const frameNode=[...row.querySelectorAll('.card-body > .card-time')].find(e=>/^Frame \d+\.\d+s into this video$/.test(e.textContent||'')),frame=frameNode?.textContent||'',image=row.querySelector('img'),button=row.querySelector('[data-action=picture]'),rect=frameNode?.getBoundingClientRect(),style=frameNode&&getComputedStyle(frameNode);return {heading:row.querySelector('header strong')?.textContent,frame,frameVisible:!!rect&&rect.width>0&&rect.height>0&&style?.display!=='none'&&style?.visibility==='visible'&&!frameNode.closest('details'),buttonLabel:button?.getAttribute('aria-label')||'',loaded:!!image?.getAttribute('src'),alt:image?.getAttribute('alt')||''}}));
 assert(frames.length>=2);for(const frame of frames){assert.equal(frame.heading,title);assert(frame.frame&&frame.frameVisible&&frame.buttonLabel.includes(title)&&frame.buttonLabel.includes(frame.frame));if(frame.loaded)assert(frame.alt.includes(title)&&frame.alt.includes(frame.frame));assert.doesNotMatch(frame.buttonLabel,/2026-|audio hint/i)}assert(new Set(frames.map(frame=>frame.frame)).size>=2,'distinct frame offsets must be visible');
 return {distinctFrames:true};
}
export async function checkNoAiGenerated({host,viewer}){
 assert.equal(await host.locator('#clip-caption-opt-in').isChecked(),false,'caption AI must be off');const hostRow=host.locator('li[data-entry-type=clip]').filter({hasText:'Recorded moment · about '}).first();await hostRow.waitFor({timeout:90000});
 const id=await hostRow.getAttribute('data-clip-id');assert(id,'host generated clip absent');const original=(await hostRow.locator('details p').filter({hasText:prefix}).first().textContent()).slice(prefix.length);assert.match(original,/^Recorded moment · about \d{4}-\d{2}-\d{2}T/);
 const clip=viewer.locator(`li[data-entry-type=clip][data-clip-id="${id}"]`);await clip.waitFor({timeout:30000});
 const audio=viewer.locator(`li[data-entry-type=audio][data-parent-clip-id="${id}"]`);await audio.waitFor({timeout:45000});
 const title=await clip.locator('header strong').first().textContent();assert.match(title,/^Screen clip · first shared .+/);assert.doesNotMatch(title,/2026-|audio hint|goal/i);assert.equal(await clip.locator('details p').filter({hasText:prefix}).first().textContent(),prefix+original);assert.equal(await clip.locator('[data-action=play]').getAttribute('aria-label'),'Play: '+title);await viewer.waitForFunction(id=>!!document.querySelector(`li[data-entry-type=clip][data-clip-id="${CSS.escape(id)}"] figure img[src]`),id,{timeout:45000});assert.equal(await clip.locator('figure img').getAttribute('alt'),'Picture from clip: '+title);
 assert.equal(await audio.locator('header strong').first().textContent(),title);assert.equal(await audio.locator('.card-body > p').first().textContent(),fallback);assert.equal(await audio.locator('[data-action=listen]').getAttribute('aria-label'),'Listen to clip: '+title);assert.equal(await audio.locator('details p').filter({hasText:prefix}).first().textContent(),prefix+original);
 await checkFrameLabels(viewer,id,title);
 const play=clip.locator('[data-action=play]');if(!await clip.locator('#clip-playback').count()){await viewer.waitForFunction(id=>document.querySelector(`li[data-entry-type=clip][data-clip-id="${CSS.escape(id)}"] [data-action=play]`)?.getAttribute('aria-disabled')==='false',id,{timeout:30000});await play.click();await viewer.waitForFunction(id=>!!document.querySelector(`li[data-entry-type=clip][data-clip-id="${CSS.escape(id)}"] #clip-playback`),id,{timeout:30000})}const contextDetails=viewer.locator('#clip-playback details.clip-caption-details');if(!await contextDetails.evaluate(e=>e.open))await contextDetails.locator(':scope > summary').click();await viewer.locator('#clip-context-caption').waitFor({state:'visible',timeout:30000});assert.equal(await viewer.locator('#clip-context-caption').textContent(),fallback);assert.match(await viewer.locator('#clip-context-source').textContent(),/Caption supplied by the sharer/);assert.equal(await viewer.locator('#clip-context-original').textContent(),prefix+original);assert.match(await viewer.locator('#clip-context-time').textContent(),/First shared/);
 const replay=hostRow.locator('[data-action=replay]'),replayDetails=replay.locator('xpath=ancestor::details[1]');if(!await replayDetails.evaluate(e=>e.open))await replayDetails.locator(':scope > summary').click();await replay.waitFor({state:'visible',timeout:30000});await host.waitForFunction(id=>document.querySelector(`li[data-entry-type=clip][data-clip-id="${CSS.escape(id)}"] [data-action=replay]`)?.getAttribute('aria-disabled')==='false',id,{timeout:30000});await replay.click();const replayRow=viewer.locator(`li[data-entry-type=replay][data-parent-clip-id="${id}"]`).first();await replayRow.waitFor({timeout:30000});assert.equal(await replayRow.locator('header strong').first().textContent(),title);assert.equal(await replayRow.locator('.card-body > p').first().textContent(),fallback);assert.equal(await replayRow.locator('[data-action=play]').getAttribute('aria-label'),'Play earlier video: '+title);assert.equal(await replayRow.locator('details p').filter({hasText:prefix}).first().textContent(),prefix+original);assert.match(await replayRow.locator('details p').first().textContent(),/First shared.*replay shared/);
 return {video:true,audio:true,replay:true,context:true,accessibleLabels:true,pictureAlt:true,distinctFrames:true,originalRetained:true,noAi:true};
}
export async function checkSourceNote({host,viewer}){
 const stop=host.locator('#moments-stop-global');
 if(await stop.isVisible())await stopAutomaticClipCapture(host);
 await openRoomSettings(host,'#clip-ai-options');
 await host.uncheck('#transcript-opt-in');
 const literal='Family <b>literal</b> caption';
 await startAutomaticClipCapture(host,literal);
 const row=await waitForAutomaticClip(viewer,literal);
 try{
  assert.equal(await row.locator('b').count(),0);
  assert.equal(await row.locator('details p').filter({hasText:prefix}).first().textContent(),prefix+literal);
  assert((await row.textContent()).includes(literal));
  return {literal:true,originalRetained:true};
 }finally{await stopAutomaticClipCapture(host)}
}
export async function checkAiAudioPresentation(viewer){
 const candidate=await viewer.waitForFunction(()=>[...document.querySelectorAll('li[data-entry-type=audio]')].find(row=>{const id=row.dataset.parentClipId,clip=id&&document.querySelector(`li[data-entry-type=clip][data-clip-id="${CSS.escape(id)}"]`),audio=row.querySelector('.card-body > p')?.textContent||'',video=clip?.querySelector('.card-body > p')?.textContent||'',provenance=row.querySelector('.audio-provenance')?.textContent||'';return !!audio&&/AI · from audio/.test(video)&&/AI description of sampled clip audio.*may be wrong/.test(provenance)}),null,{timeout:45000});
 const row=candidate.asElement();assert(row,'matching audio card unavailable');const id=await row.getAttribute('data-parent-clip-id');assert(id);const audio=viewer.locator(`li[data-entry-type=audio][data-parent-clip-id="${id}"]`),clip=viewer.locator(`li[data-entry-type=clip][data-clip-id="${id}"]`),head=clip.locator('.card-body > p').first(),details=clip.locator('.card-body > details').first(),audioDescription=audio.locator('.card-body > p').first(),provenance=audio.locator('.audio-provenance');
 await head.scrollIntoViewIfNeeded();assert(await head.isVisible(),'clip AI caption must be visible');const headText=await head.textContent();assert.match(headText,/AI · from audio: .+/);
 if(!await details.evaluate(e=>e.open))await details.locator(':scope > summary').click();const sample=details.locator('p').filter({hasText:'Sampled audio'});assert(await sample.isVisible(),'sample details must open');assert.match(await sample.textContent(),/AI from sampled audio\. May be wrong; does not verify visible action\. Sampled audio \d+\.\d+–\d+\.\d+s.*does not describe the whole clip/);
 const original=await details.locator('p').filter({hasText:prefix}).first().textContent(),audioOriginal=await audio.locator('details p').filter({hasText:prefix}).first().textContent();assert(original&&original===audioOriginal,'matching original captions must remain in both details');
 await audio.scrollIntoViewIfNeeded();const grouped=await audio.getAttribute('data-moment')==='part',captionHidden=await audioDescription.isHidden(),provenanceHidden=await provenance.isHidden();
 if(captionHidden||provenanceHidden){assert(grouped&&captionHidden&&provenanceHidden,'only grouped duplicate context may be hidden');assert(headText.includes(await audioDescription.textContent()),'hidden audio caption must match head');}
 else {assert(await audioDescription.isVisible()&&await provenance.isVisible(),'ungrouped or different audio context must be visible');assert.match(await provenance.textContent(),/AI description of sampled clip audio.*may be wrong/);}
 const listen=audio.locator('[data-action=listen]');assert(await listen.isVisible(),'separate Listen control must be visible');const title=await clip.locator('header strong').first().textContent();assert.equal(await audio.locator('header strong').first().textContent(),title);assert.equal(await listen.getAttribute('aria-label'),'Listen to clip: '+title);assert.equal(await clip.locator('[data-action=play]').getAttribute('aria-label'),'Play: '+title);
 return {clipId:id,headCaptionVisible:true,detailUncertainty:true,sampleDetailsAccessible:true,originalsRetained:true,grouped,duplicateHidden:captionHidden,standaloneContextVisible:!captionHidden,separateListen:true};
}
export async function checkAiCaption(viewer){
 const audio=await checkAiAudioPresentation(viewer),clip=viewer.locator(`li[data-entry-type=clip][data-clip-id="${audio.clipId}"]`),title=await clip.locator('header strong').first().textContent();assert.match(title,/^Screen clip · first shared .+/);const labels=await checkFrameLabels(viewer,audio.clipId,title);return {audio,labels};
}
