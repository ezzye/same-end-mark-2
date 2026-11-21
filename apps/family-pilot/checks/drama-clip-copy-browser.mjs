// The normal viewer receives peer-signed cards, posts and recording positions.
// Generated media and dialogue exercise placement without Internet provider calls.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createControlServer} from '../server.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';
import {prepareTimeoutFixture} from './timeout-resume-fixture.mjs';
import {postProgramme,sendChat,waitForRoomChat} from './programme-chat-browser-controls.mjs';

const executablePath=process.env.PILOT_BROWSER,version=process.env.PILOT_VERSION;
assert(executablePath?.startsWith('/')&&version);
const programmes=[
  {title:'After the Fire',source:'Controlled listing',url:'https://example.com/film',kind:'programme',
    teams:[],people:['Same Actor'],dateScope:'2018',peopleContext:'film cast',
    roles:[{person:'Same Actor',role:'Élodie D’Orsay / Mara'}]},
  {title:'The Key S01E02',source:'Controlled listing',url:'https://example.com/episode',kind:'programme',
    teams:[],people:['Same Actor'],date:'2021-04-12',peopleContext:'episode guest cast',
    roles:[{person:'Same Actor',role:'Eve Hart'}]},
];
const scenes=[
  {source:'Mara, listen to me. I burned the letters so you could never read them.',
   headline:'The letters are gone',copy:'The speaker admits burning the letters to keep Mara from reading them.'},
  {source:'Eve Hart left the key in my old room. Tell her I still have it.',
   headline:'The key was kept',copy:'The speaker says they still have the key that Eve Hart left in their old room.'},
];
const admitted=[];
const control=createControlServer({testMode:true,maxPeers:4,iceServers:[],commentaryEditor:true,
  programmeLookup:async({query})=>({status:'results',results:programmes.filter(item=>item.title===query)}),
  commentaryGenerate:async({transcripts,freshRefs=[],context})=>{
    const entry=transcripts[freshRefs.at(-1)-1],scene=scenes.find(item=>entry?.text===item.source);
    assert(scene,'the normal gateway must admit an exact signed fresh excerpt');
    admitted.push(context);
    return {kind:'key-moment',headline:scene.headline,significance:3,text:scene.copy,model:'deepseek-flash',
      evidence:[{id:entry.id,revision:entry.revision,quote:entry.text}]};
  }});
const dir=await mkdtemp(join(tmpdir(),'same-end-drama-clip-copy-'));
let owned,stage='prepare';
try {
  const {bytes,cut}=await prepareTimeoutFixture(join(dir,'scene.mp4'),join(dir,'scene.json'));
  const media=[bytes.subarray(0,cut),bytes.subarray(cut)].map(part=>part.toString('base64'));
  await new Promise((resolve,reject)=>{control.server.once('error',reject);control.server.listen(0,'127.0.0.1',resolve)});
  const base=new URL(`http://127.0.0.1:${control.server.address().port}/`);
  owned=await launchOwnedBrowser({executablePath,version,label:'drama-clip-copy'});
  const sharer=await owned.browser.newContext(),guest=await owned.browser.newContext({viewport:{width:390,height:760}});
  const host=await sharer.newPage(),viewer=await guest.newPage();
  const errors=[],outgoing=[];
  for(const page of [host,viewer]) page.on('pageerror',error=>errors.push(error.message));
  await host.route('**/api/commentary',async route=>{
    const request=route.request(),body=request.postDataJSON();
    assert.equal(body.purpose,'editor');
    outgoing.push(structuredClone(body.context));
    // Try an unsupported name at the gateway without modifying the signed inputs.
    body.context.listing.people.push('Unheard Alias');
    await route.continue({postData:JSON.stringify(body)});
  });
  await host.goto(base.href);await host.locator('#start-chat').click();
  await host.waitForFunction(()=>!!document.querySelector('#invite-output').value);
  await viewer.goto(await host.locator('#invite-output').inputValue());
  await host.waitForFunction(()=>document.querySelector('#chat-status').textContent.startsWith('1 chat connection'));
  const firstTitle=programmes[0].title;
  await postProgramme(host,`We’re watching the film ${firstTitle}`,firstTitle,firstTitle);
  const spoiler='Mara is secretly the mayor. The detective learns it in the final scene.';
  await sendChat(viewer,spoiler);
  await waitForRoomChat(host,spoiler);
  await host.evaluate(()=>sameEndPilotTest.enableFixtureEditor());

  const position=(kind,id,recordingId,start,end)=>host.evaluate(args=>sameEndPilotTest.publishFixturePosition(...args),[kind,id,recordingId,start,end]);
  const clip=async(recording,start)=>{
    const card=await host.evaluate(async parts=>{
      const mime='video/mp4; codecs="avc1.42E01E"';
      const objects=parts.map((part,index)=>({kind:index?'media':'init',track:'muxed',sequence:index,mediaStartMs:0,
        durationMs:index?4000:0,mime,codecConfigId:'generated',bytes:Uint8Array.from(atob(part),char=>char.charCodeAt(0))}));
      return sameEndPilotTest.publishFixtureClip(objects,4000,'Recorded moment · 2026-11-20T12:00:00Z · Audio suggests a possible moment');
    },media);
    assert(card?.signature);
    if(recording)assert((await position('clip',card.clipId,recording,start,start+4000))?.signature);
    const row=viewer.locator(`#room-timeline > li[data-entry-type="clip"][data-clip-id="${card.clipId}"]`);
    await row.waitFor();
    return {card,row};
  };
  const speak=async(scene,recording,start)=>{
    const entry=await host.evaluate(args=>sameEndPilotTest.publishFixtureTranscript(...args),[scene.source,start,start+2200]);
    assert(entry?.signature);assert((await position('transcript',entry.id,recording,start,start+2200))?.signature);
    await viewer.locator('#room-timeline li[data-entry-type="commentary"]').filter({hasText:scene.headline}).waitFor({state:'attached'});
    return entry;
  };
  const expectCopy=async ({row},scene)=>{
    const text=row.locator('.clip-editor-copy');
    await text.waitFor({state:'visible'});
    const headline=await text.locator('strong').innerText(), copy=await text.locator('p').last().innerText();
    assert.equal(headline,scene.headline);
    assert.equal(copy,scene.copy);
    return {source:scene.source,headline,copy};
  };

  stage='clip arrives first';
  const firstId=randomBytes(32).toString('base64url'),secondId=randomBytes(32).toString('base64url');
  const first=await clip(firstId,10_000);
  assert.equal(await first.row.locator('.clip-editor-copy').count(),0);
  await speak(scenes[0],firstId,11_000);
  const initialCopy=await expectCopy(first,scenes[0]);

  stage='ambiguity';
  const unrelated=await clip(secondId,10_000);
  assert.equal(await unrelated.row.locator('.clip-editor-copy').count(),0,'an equal time on a different recording is unrelated');
  await expectCopy(first,scenes[0]);
  const competing=await clip(firstId,10_000);
  await first.row.locator('.clip-editor-copy').waitFor({state:'detached'});
  assert.equal(await competing.row.locator('.clip-editor-copy').count(),0);

  stage='Editor arrives first after switching programme';
  const secondTitle=programmes[1].title;
  await postProgramme(host,`Actually, we’re watching the TV drama ${secondTitle}`,'The Key',secondTitle);
  const evidence=await speak(scenes[1],secondId,51_000);
  assert.equal(await viewer.locator('.clip-editor-copy').count(),0);
  const second=await clip(secondId,50_000);
  const correctedCopy=await expectCopy(second,scenes[1]);
  assert.equal(await second.row.getAttribute('data-local'),'false','copy is available before a peer download');
  assert.deepEqual(outgoing.map(item=>item.listing.people),[['Mara'],['Eve Hart']]);
  assert.deepEqual(outgoing.map(item=>item.profile),['drama','drama']);
  assert.deepEqual(admitted.map(item=>item.listing.people),[['Mara'],['Eve Hart']]);
  assert.doesNotMatch(JSON.stringify(admitted),/Same Actor|Unheard Alias|D’Orsay/);
  assert(!JSON.stringify(outgoing).includes(spoiler),'guest spoiler is never sent to the Editor');

  stage='corrected transcript invalidates clip copy';
  const correct=host.locator(`[data-transcript-id="${evidence.id}"] [data-action="correct-transcript"]`).first();
  await correct.waitFor({state:'attached'});
  await correct.evaluate(button=>{for(let parent=button.parentElement;parent;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true});
  host.once('dialog',dialog=>void dialog.accept('Eve Hart left the book in my old room.'));
  await correct.click();
  await second.row.locator('.clip-editor-copy').waitFor({state:'detached'});
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({passed:true,signedClipAndEditorBothArrivalOrders:true,oneSentenceReadBeforeGet:true,
    sameTimeDifferentRecordingRejected:true,ambiguousClipMatchWithheld:true,transcriptCorrectionRemovesCopy:true,
    freshCharacterNamesSurviveProgrammeSwitch:true,gatewayStripsUnsupportedNames:true,
    viewerCopy:[initialCopy,correctedCopy],gatewayCharacterNames:admitted.map(item=>item.listing.people)}));
}catch(error){console.error(`Drama clip copy check failed at ${stage}`);throw error}
finally{
  try{if(owned)assert((await owned.close()).passed,'the isolated Chrome process did not close cleanly')}
  finally{await new Promise(resolve=>control.server.close(resolve));await rm(dir,{recursive:true,force:true})}
}
