// Real local host and guest, default product view, generated assets and a scripted Editor.
// Run from apps/family-pilot after npm run build with absolute PILOT_BROWSER,
// PILOT_VERSION and EDITOR_REPORT. This is one-machine browser evidence.
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {createControlServer} from '../server.mjs';
import {generatedFixture,ready,row} from './clip-piece-browser-helpers.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';

const {PILOT_BROWSER:executablePath,PILOT_VERSION:version,EDITOR_REPORT:reportPath}=process.env;
assert(executablePath?.startsWith('/')&&/^\d+(?:\.\d+){3}$/.test(version??'')&&reportPath?.startsWith('/'),
  'Set the absolute browser and report paths and the exact browser version.');
const raw='The amber envelope is behind the ticket machine. Keep the station entrance clear.';
const source='The conductor closes the train doors. Passengers stay inside and wait in the aisle.';
const copy='The train crew shuts the carriage entrances. People on board remain in the passage while they wait.';
const heading='The doors close';
const photoContext='Evening at the station.';
const quoteCalls=[];
const control=createControlServer({
  testMode:true,maxPeers:4,iceServers:[],commentaryEditor:true,
  async commentaryGenerate({purpose,transcripts,freshRefs,context}){
    assert.equal(purpose,'editor');
    const entry=transcripts[freshRefs.at(-1)-1];
    const base={model:'deepseek-flash',usage:{},notes:[],evidence:[{id:entry.id,revision:entry.revision,quote:entry.text}]};
    if(entry.text===raw){
      quoteCalls.push(context.revise?.some(note=>note.includes('Do not copy the speakers'))===true);
      return {...base,kind:'quote',headline:'Scripted quote rejected',significance:2,text:entry.text};
    }
    assert.equal(entry.text,source);
    return {...base,kind:'key-moment',significance:3,headline:heading,text:copy};
  },
});
const fixtureDir=await mkdtemp(join(tmpdir(),'same-end-reporting-'));
const report={passed:false,checks:{},pageErrors:[]};
let owned,stage='generate material';
try{
  const {objects}=await generatedFixture(fixtureDir);
  stage='launch browser and local room';
  await new Promise((yes,no)=>{control.server.once('error',no);control.server.listen(0,'127.0.0.1',yes)});
  const base=new URL('http://127.0.0.1:'+control.server.address().port+'/');
  owned=await launchOwnedBrowser({executablePath,version,label:'editor-reporting'});
  const hostContext=await owned.browser.newContext({viewport:{width:1280,height:900}}),
    guestContext=await owned.browser.newContext({viewport:{width:390,height:780}});
  for(const context of [hostContext,guestContext]){
    await context.route('**/*',route=>new URL(route.request().url()).origin===base.origin?route.continue():route.abort());
  }
  // Store identities only. Receipt of a raw signed input and a legacy post on
  // the wire is separate evidence from their absence in the shared interface.
  await guestContext.addInitScript(()=>{
    const Native=window.RTCPeerConnection, seen=new WeakSet(), received=new Set();
    window.__reportingWire=received;
    const watch=channel=>{
      if(seen.has(channel))return;
      seen.add(channel);
      channel.addEventListener('message',event=>{
        if(typeof event.data!=='string'||event.data.length>16384||received.size>=128)return;
        try{
          const {type,id,headline,signature}=JSON.parse(event.data);
          if(typeof id!=='string'||typeof signature!=='string')return;
          if(type==='automatic-transcript')received.add(type+':'+id);
          if(type==='ai-commentary'&&typeof headline==='string')received.add(type+':'+headline);
        }catch{/* The wire carries other frame kinds. */}
      });
    };
    window.RTCPeerConnection=new Proxy(Native,{construct(target,args){
      const pc=Reflect.construct(target,args),create=pc.createDataChannel.bind(pc);
      pc.addEventListener('datachannel',event=>watch(event.channel));
      pc.createDataChannel=(...options)=>{const channel=create(...options);watch(channel);return channel;};
      return pc;
    }});
  });
  const host=await hostContext.newPage(), guest=await guestContext.newPage();
  for(const page of [host,guest]){
    page.setDefaultTimeout(45000);
    page.on('pageerror',error=>report.pageErrors.push(error.name));
    await page.goto(base.href);
  }
  await host.locator('#start-chat').click();
  await host.waitForFunction(()=>!!document.querySelector('#invite-output')?.value);
  await guest.locator('#invite-input').fill(await host.locator('#invite-output').inputValue());
  await guest.locator('#join').click();
  await Promise.all([ready(host,1),ready(guest,1)]);
  for(const page of [host,guest])assert.equal(await page.evaluate(()=>localStorage.getItem('same-end-transcript-posts')),null);

  stage='scripted quote and retry';
  await host.evaluate(()=>sameEndPilotTest.enableFixtureEditor());
  const say=(text,start,end)=>host.evaluate(args=>sameEndPilotTest.publishFixtureTranscript(...args),[text,start,end]);
  const privateSpeech=await say(raw,0,5000);
  assert(privateSpeech?.signature);
  await guest.waitForFunction(id=>window.__reportingWire.has('automatic-transcript:'+id),privateSpeech.id);
  const deadline=Date.now()+65000;
  while(quoteCalls.length<2&&Date.now()<deadline)await delay(100);
  assert.deepEqual(quoteCalls,[false,true],'one rewrite was requested for the copied speech');
  report.checks.quoteRetriedOnce=true;

  stage='signed older quote and current report';
  await host.evaluate(({entry,raw})=>sameEndPilotTest.publishFixtureCommentary({
    kind:'quote',headline:'Legacy source only',significance:2,text:raw,model:'deepseek-flash',
    evidence:[{id:entry.id,revision:entry.revision,quote:raw}],
  }),{entry:privateSpeech,raw});
  await guest.waitForFunction(()=>window.__reportingWire.has('ai-commentary:Legacy source only'));
  const fresh=await say(source,40000,46500);
  assert(fresh?.signature);
  await guest.waitForFunction(headline=>window.__reportingWire.has('ai-commentary:'+headline),heading);
  assert.equal(await guest.evaluate(()=>window.__reportingWire.has('ai-commentary:Scripted quote rejected')),false);
  const reportRow=page=>page.locator('#room-timeline > li[data-entry-type="commentary"]').filter({hasText:heading});
  for(const page of [host,guest]){
    await reportRow(page).getByText(copy,{exact:true}).waitFor({state:'visible'});
    assert.equal(await page.locator('#room-timeline > li[data-entry-type="transcript"]').count(),0);
    assert.doesNotMatch(await page.locator('#room-timeline').textContent(),/Scripted quote rejected|Legacy source only|amber envelope/);
  }
  assert.equal(await guest.locator('#room-timeline').getByText(source,{exact:false}).count(),0);
  assert.equal(await guest.locator('#transcript-pending').isVisible(),false);
  assert.equal(await guest.locator('#transcript-pending-content').getByText(raw,{exact:true}).count(),0);
  const correctionControl=host.locator('#transcript-pending');
  await correctionControl.locator('summary').click();
  await correctionControl.getByText(raw,{exact:true}).waitFor({state:'visible'});
  assert.equal(await correctionControl.getByRole('button',{name:'Correct this excerpt'}).count(),2);
  report.checks.hostOnlySourceReview=true;
  report.checks.signedLegacyQuoteHidden=true;

  stage='signed media stays visible';
  const media=await host.evaluate(async ({objects,caption})=>{
    const clip=await sameEndPilotTest.publishFixtureClip(objects.map(({data,...part})=>({
      ...part,bytes:Uint8Array.from(atob(data),char=>char.charCodeAt(0)),
    })),6000,'Generated station scene');
    const canvas=document.createElement('canvas');
    canvas.width=320;canvas.height=180;
    const context=canvas.getContext('2d');
    context.fillStyle='#244052';context.fillRect(0,0,320,180);
    context.fillStyle='#e6ab63';context.fillRect(45,55,220,80);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.85));
    const still=await sameEndPilotTest.publishFixtureProgrammeStill({
      bytes:new Uint8Array(await blob.arrayBuffer()),width:320,height:180,capturedAtMs:Date.now(),caption,
    });
    return {clipId:clip.clipId,photoId:still.stillId,signed:!!clip.signature&&!!still.signature};
  },{objects,caption:photoContext+' In the programme, someone said, “'+raw+'”'});
  assert(media.signed);
  for(const page of [host,guest]){
    await row(page,media.clipId).waitFor({state:'visible'});
    const photo=page.locator('li[data-entry-type="programme-still"][data-still-id="'+media.photoId+'"]');
    await photo.getByText(photoContext,{exact:true}).waitFor({state:'visible'});
    assert.equal(await photo.locator('img').evaluate(img=>img.complete&&img.naturalWidth===320),true);
    assert.doesNotMatch(await photo.textContent(),/amber envelope/);
  }
  report.checks.clipAndDecodedPhotoPresent=true;

  stage='guest catch-up';
  await guest.locator('#room-catch-up').click();
  await guest.locator('#catch-up-posts').getByText(copy,{exact:true}).waitFor({state:'visible'});
  assert.doesNotMatch(await guest.locator('#catch-up-posts').textContent(),/amber envelope|Scripted quote rejected|Legacy source only/);
  assert.deepEqual(quoteCalls,[false,true]);
  assert.deepEqual(report.pageErrors,[]);
  report.checks.catchUpUsesReporting=true;
  report.passed=true;
}catch(error){
  report.stage=stage;
  report.failure=String(error?.message??error).replace(/https?:\/\/\S+/g,'[local URL]').slice(0,450);
}finally{
  await owned?.close().catch(()=>{report.passed=false;report.cleanup='Browser cleanup failed';});
  await control.close().catch(()=>{report.passed=false;report.cleanup='Coordinator cleanup failed';});
  await rm(fixtureDir,{recursive:true,force:true});
  await writeFile(reportPath,JSON.stringify(report,null,2)+'\n',{mode:0o600,flag:'wx'});
}
console.log(JSON.stringify(report));
process.exitCode=report.passed?0:1;
