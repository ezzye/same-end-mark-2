// A newcomer opens the sharer's link to one Editor post. Scripted gateway, fictional text,
// two real browser engines on one machine. Not a device, network or editorial acceptance.
// EDITOR_REPORT=/absolute/private/path.json node checks/editor-share-newcomer-browser.mjs
import {clickChatPost} from './test-nickname.mjs';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {createControlServer} from '../server.mjs';
const reportPath=process.env.EDITOR_REPORT;assert(reportPath?.startsWith('/'),'Set EDITOR_REPORT to a private absolute path');
// Every paragraph must pass the public readability gate. Private source words
// differ from the report offered by the share dialog.
const firstSource='The winger cuts it back into the box. The home striker is pulled down and the referee gives a penalty.';
const first=[
 'A home forward is held as the ball comes into the area. The official signals for a penalty.',
 'The attack starts out wide. The delivery is turned back towards the middle.',
].join('\n\n');
const secondSource='The keeper is on the line. The taker backs away from the spot and the crowd goes quiet.';
const second='The goalkeeper waits on the line while the shooter gets set. The crowd falls quiet for the kick.';
const diagnoseTranscriptRows=process.env.EDITOR_TEST_TRANSCRIPT_ROWS==='1';
let providerCalls=0;
const control=createControlServer({testMode:true,iceServers:[],commentaryEditor:true,commentaryGenerate:async({transcripts,freshRefs})=>{
 providerCalls++;
 const source=transcripts[(freshRefs?.at(-1)??transcripts.length)-1];
 assert([firstSource,secondSource].includes(source.text));
 const opening=source.text===firstSource;
 return {kind:'update',headline:opening?'Penalty given':'The goalkeeper waits',
  significance:2,text:opening?first:second,model:'deepseek-flash',usage:{},notes:[],
  evidence:[{id:source.id,revision:source.revision,quote:source.text}]};
}});
const log={steps:[],checks:{},passed:false};const step=async name=>{log.steps.push(name);await writeFile(reportPath,JSON.stringify(log,null,2),{mode:0o600})};
const ready=p=>p.waitForFunction(()=>!!document.querySelector('#chat-status')?.textContent.match(/\d+ chat connection/)&&!document.querySelector('#chat-send')?.disabled,null,{timeout:60000});
const hasPost=(p,text)=>p.waitForFunction(expected=>[...document.querySelectorAll('#room-timeline li[data-entry-type="commentary"] .card-body')].some(b=>b.textContent===expected),text,{timeout:70000});
let chrome,fox;
try{
 await new Promise(r=>control.server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+control.server.address().port+'/';
 chrome=await chromium.launch({...(process.env.PILOT_BROWSER?{executablePath:process.env.PILOT_BROWSER}:{})});fox=await firefox.launch();log.browsers={host:chrome.version(),newcomer:fox.version()};
 const hostContext=await chrome.newContext();
 if(diagnoseTranscriptRows)await hostContext.addInitScript(()=>localStorage.setItem('same-end-transcript-posts','1'));
 await hostContext.grantPermissions(['clipboard-read','clipboard-write'],{origin:new URL(base).origin}).catch(()=>{});const host=await hostContext.newPage();globalThis.hostPage=host;
 await step('open room and publish two Editor posts');
 await host.goto(base);await host.click('#start-chat');await host.waitForFunction(()=>document.querySelector('#invite-output').value);
 const invite=await host.locator('#invite-output').inputValue(),witness=await chrome.newPage();await witness.goto(base);await witness.locator('#invite-input').fill(invite);await witness.click('#join');await ready(witness);
 await host.waitForFunction(()=>parseInt(document.querySelector('#chat-status').textContent,10)>=1,null,{timeout:60000});
 await host.evaluate(()=>sameEndPilotTest.enableFixtureEditor());
 const publish=async(text,start,end)=>host.evaluate(({text,start,end})=>sameEndPilotTest.publishFixtureTranscript(text,start,end).then(entry=>!!entry?.signature),{text,start,end});
 assert(await publish(firstSource,0,9000),'the first transcript was signed');
 await hasPost(host,first);
 await step('publish a second signed post in the same room');
 assert(await publish(secondSource,45000,52000),'the second transcript was signed');
 await hasPost(host,second);
 if(diagnoseTranscriptRows){
  const sourceWords=await host.evaluate(()=>[...document.querySelectorAll('#room-timeline > li[data-entry-type="transcript"]')].map(e=>({cited:e.dataset.cited,hidden:e.hidden,opacity:getComputedStyle(e.querySelector('.card-body')).opacity})));
  log.sourceWords=sourceWords;assert(sourceWords.length>=2&&sourceWords.every(w=>w.cited==='true'&&!w.hidden&&w.opacity==='1'),'cited source words are marked, shown and not dimmed');log.checks.citedSourceWordsReadable=true;
  const folded=await host.evaluate(()=>[...document.querySelectorAll('#room-timeline > li[data-entry-type="transcript"]')].map(e=>({read:e.dataset.deskRead,proseShown:!!e.querySelector('.card-body > p')&&getComputedStyle(e.querySelector('.card-body > p')).display!=='none',label:e.querySelector('.card-header strong, strong')?.textContent,summary:e.querySelector('details > summary')?.textContent})));
  log.folded=folded;assert(folded.every(t=>t.read==='true'&&!t.proseShown&&t.summary==='Read the source words'),'transcript the Editor has written up is folded to source words');log.checks.readTranscriptFoldedBehindEditorCopy=true;
 }else{
  assert.equal(await host.locator('#room-timeline > li[data-entry-type="transcript"]').count(),0);
  const pending=host.locator('#transcript-pending');
  assert.equal(await pending.evaluate(details=>details.open),false,'host source review starts closed');
  assert.equal(await pending.getByText(firstSource,{exact:true}).count(),1,'the source still exists in host controls');
  assert.equal(await witness.locator('#transcript-pending').isVisible(),false,'the viewer has no source controls');
  log.checks.rawWordsStayInHostControls=true;
 }
 await step('sharer prepares share text for one post');
 const card=host.locator('#room-timeline > li[data-entry-type="commentary"]',{hasText:'Penalty given'});await card.locator('[data-action="share-editor"]').click();
 const dialog=host.locator('dialog.selected-share[open]');
 // The share dialog prepares its link and offers text destinations on opening.
 const xButton=dialog.locator('.social-share:not([hidden]) button[data-social="x"]');
 await xButton.waitFor({state:'visible'});
 await dialog.locator('[data-share-caption]').waitFor({state:'visible'});
 const draft=await dialog.locator('textarea').inputValue();assert(draft.startsWith('Penalty given.')&&draft.length>=14&&draft.length<=250,'a meaningful opening is offered');assert(!draft.includes(firstSource),'prepared text uses reporting');
 await host.evaluate(()=>{window.__socialHandoff='';window.open=(url)=>{window.__socialHandoff=String(url);return null}});log.initialXDisabled=await dialog.locator('button[data-social="x"]').isDisabled();assert.equal(log.initialXDisabled,false,'the suggested text fits X alongside the resolved room link');await dialog.locator('button[data-social="x"]').click();const firstX=new URL(await host.evaluate(()=>window.__socialHandoff));assert.equal(firstX.searchParams.get('text'),`${draft}\n\nJoin our private watchalong:`);assert.match(firstX.searchParams.get('url'),/#room=.*post=/);log.checks.sitesOfferedOnOpening=true;
 await dialog.locator('textarea').fill('What a moment for the home side.');
 await host.waitForFunction(()=>{const d=document.querySelector('dialog.selected-share[open]');return !!d?.querySelector('.social-share:not([hidden]) button[data-social="x"]')},null,{timeout:20000});await dialog.locator('button[data-social="x"]').click();assert(new URL(await host.evaluate(()=>window.__socialHandoff)).searchParams.get('text').startsWith('What a moment for the home side.'));log.checks.sitesFollowAnEdit=true;
 const exported=await dialog.locator('[data-share-caption]').textContent();log.exported=exported.replace(/https?:\/\/\S+$/,'[room link]');
 assert.match(exported,/^What a moment for the home side\.\n\nJoin our private watchalong: http/);assert.doesNotMatch(exported,/\bAI\b|can be wrong/);log.checks.invitationSurvivesEditing=true;
 const link=exported.match(/https?:\/\/\S+$/)[0],params=new URLSearchParams(new URL(link).hash.slice(1)),reference=params.get('post');
 assert.match(reference,/^ai:[A-Za-z0-9_-]{43}:[A-Za-z0-9_-]{43}$/);assert.equal(new URL(link).search,'');log.checks.linkCarriesSignedPostReference=true;
 // Text destinations appear without a second menu and open only through the selected button.
 const social=await dialog.locator('.social-share button').evaluateAll(as=>as.map(a=>({id:a.dataset.social,hasHref:a.hasAttribute('href')})));
 log.social=social.map(s=>s.id);assert.deepEqual(social.map(s=>s.id),['x','bluesky','threads','whatsapp','telegram','facebook']);assert(social.every(s=>!s.hasHref));
 const xUrl=new URL(await host.evaluate(()=>window.__socialHandoff));assert.equal(xUrl.searchParams.get('url'),link);assert.match(xUrl.searchParams.get('text'),/^What a moment for the home side\./);
 await dialog.locator('textarea').fill('Changed after preparing.');const blocked=await host.evaluate(()=>{const d=document.querySelector('dialog.selected-share[open]'),t=d.querySelector('textarea');t.value='Changed again.';t.dispatchEvent(new Event('input',{bubbles:true}));return d.querySelectorAll('.social-share button').length===0&&d.querySelector('.social-share').hidden});
 log.checks.socialLinksCarryRoomLink=true;assert.equal(blocked,true,'controls built from text that has since changed are withdrawn at once');log.checks.staleSocialLinkRefused=true;
 await dialog.locator('button',{hasText:'Close'}).click();
 await step('newcomer opens the link in Firefox');
 const freshContext=await fox.newContext({viewport:{width:390,height:700}}),fresh=await freshContext.newPage();await fresh.goto(link);await ready(fresh);log.checks.newcomerAdmitted=true;
 await fresh.waitForFunction(ref=>[...document.querySelectorAll('#room-timeline li[data-entry-type="commentary"]')].some(e=>e.getAttribute('data-shared-post')===ref&&e.getAttribute('aria-current')==='true'),reference,{timeout:70000});
 log.initialMarkedBody=await fresh.evaluate(()=>{const e=document.querySelector('#room-timeline li[data-shared-post][aria-current=true]');window.__markedPost=e;return e.querySelector('.card-body').textContent});
 await fresh.waitForFunction(({ref,expected})=>window.__markedPost===document.querySelector(`#room-timeline li[data-shared-post="${CSS.escape(ref)}"][aria-current=true]`)&&window.__markedPost?.querySelector('.card-body')?.textContent===expected,{ref:reference,expected:first},{timeout:6000});
 const landed=await fresh.evaluate(ref=>{const e=document.querySelector(`#room-timeline li[data-shared-post="${ref}"]`),r=e.getBoundingClientRect();return {headline:e.querySelector('.card-headline,h3,strong')?.textContent,body:e.querySelector('.card-body').textContent,inView:r.top<innerHeight&&r.bottom>0,marked:document.querySelectorAll('#room-timeline li[data-shared-post]').length,share:[...e.querySelectorAll('[data-action="share-editor"]')].filter(b=>!b.hidden).length}},reference);
 log.landed=landed;assert.equal(landed.body,first);assert.equal(landed.inView,true,'the selected post is on screen');assert.equal(landed.marked,1);assert.equal(landed.share,0,'a member is not offered Share on the sharer\'s AI post');
 log.checks.newcomerTakenToSelectedPost=true;await hasPost(fresh,second);log.checks.restOfRoomAvailable=true;
 assert.equal(await fresh.evaluate(()=>document.querySelector('#shared-post-fallback').hidden),true);
 assert.deepEqual(await fresh.evaluate(()=>{const box=document.getElementById('stream-video-key-only');return {box:box?.type,checked:box?.checked,bytes:document.getElementById('video-bytes-state')?.textContent}}),{box:'checkbox',checked:false,bytes:''});log.checks.saveDataOffByDefault=true;
 await step('on a phone-sized screen the message box is in reach and a message reaches the room');
 const box=await fresh.evaluate(()=>{const f=document.getElementById('chat-text'),s=document.getElementById('chat-send'),r=f.getBoundingClientRect(),q=s.getBoundingClientRect();const c=document.getElementById('room-composer'),cs=getComputedStyle(c),chain=[];for(let n=c;n&&n!==document.documentElement;n=n.parentElement){const st=getComputedStyle(n),rr=n.getBoundingClientRect();chain.push([n.id||n.tagName,st.position,st.overflowY,st.display,Math.round(rr.top),Math.round(rr.bottom)].join('|'))}return {top:r.top,bottom:r.bottom,sendBottom:q.bottom,height:innerHeight,width:r.width,disabled:s.disabled,pos:cs.position,stickyTop:cs.top,chain,scrollY}});log.messageBox=box;
 assert(box.top>=0&&box.bottom<=box.height&&box.sendBottom<=box.height&&box.width>=150,'message box and Send are on screen without scrolling: '+JSON.stringify(box));
 log.newcomerReads=await fresh.evaluate(()=>[...document.querySelectorAll('[role=status],.small,.notice,summary,button,h2,label')].filter(e=>{const r=e.getBoundingClientRect(),st=getComputedStyle(e);return r.width>0&&r.height>0&&st.visibility!=='hidden'&&!e.closest('#room-timeline')}).map(e=>(e.tagName+': '+e.textContent.trim().replace(/\s+/g,' ')).slice(0,170)).filter((t,i,a)=>t.length>8&&a.indexOf(t)===i));
 await fresh.locator('#chat-text').fill('Evening all, just arrived.');await clickChatPost(fresh);
 await host.waitForFunction(()=>[...document.querySelectorAll('#room-timeline li')].some(e=>e.textContent.includes('Evening all, just arrived.')),null,{timeout:30000});log.checks.phoneMessageBoxInReach=true;
 // Inspect the real post body and sticky composer at two phone-sized viewport heights.
 await fresh.locator('#chat-text').fill('Draft survives reading and resizing');
 log.phoneGeometry=[];
 for(const viewport of [{width:390,height:700},{width:320,height:568}]){
  await fresh.setViewportSize(viewport);
  const body=fresh.locator('#room-timeline li[data-entry-type="commentary"] .card-body').first();
  await body.evaluate(e=>e.scrollIntoView({block:'center'}));
  const geometry=await body.evaluate(e=>{const r=e.getBoundingClientRect(),c=document.querySelector('#room-composer').getBoundingClientRect(),x=Math.max(1,Math.min(innerWidth-2,r.left+r.width/2)),y=Math.max(1,Math.min(innerHeight-2,r.top+r.height/2)),hit=document.elementFromPoint(x,y);return {viewport:{width:innerWidth,height:innerHeight},body:{top:r.top,bottom:r.bottom,left:r.left,right:r.right},composer:{top:c.top,bottom:c.bottom},point:{x,y},bodyPointReachable:!!hit&&(hit===e||e.contains(hit)),draft:document.querySelector('#chat-text').value}});
  log.phoneGeometry.push(geometry);
  assert(geometry.body.top<viewport.height&&geometry.body.bottom>0&&geometry.bodyPointReachable,'post body obscured on phone viewport: '+JSON.stringify(geometry));
  assert.equal(geometry.draft,'Draft survives reading and resizing');
 }
 log.checks.phonePostReadableAndDraftPreserved=true;

 await step('a link to a post that is no longer there still opens the room');
 const missing=new URL(link),mp=new URLSearchParams(missing.hash.slice(1));mp.set('post',`ai:${'Z'.repeat(43)}:${reference.split(':')[2]}`);missing.hash=mp.toString();
 const lateContext=await fox.newContext(),late=await lateContext.newPage();await late.goto(missing.href);await ready(late);await hasPost(late,first);await hasPost(late,second);
 assert.equal(await late.locator('#room-timeline li[data-shared-post]').count(),0);
 await late.waitForFunction(()=>!document.querySelector('#shared-post-fallback').hidden,null,{timeout:40000});log.fallback=await late.locator('#shared-post-fallback').textContent();
 assert.equal(log.fallback,'This post isn’t shown in the room right now. You can browse the rest of the room.');
 assert.equal(await late.locator('#chat-send').isDisabled(),false);log.checks.missingPostLeavesRoomUsable=true;
 log.passed=true;
}catch(error){log.error=String(error?.message??error).slice(0,600);try{log.hostState=await globalThis.hostPage?.evaluate(()=>({
 chat:document.querySelector('#chat-status')?.textContent,
 editor:document.querySelector('#commentary-status')?.textContent,
 cards:[...document.querySelectorAll('#room-timeline li')].map(e=>[e.dataset.entryType,e.dataset.editorKind,e.hidden])
 }))}catch{}}
finally{log.providerCalls=providerCalls;await writeFile(reportPath,JSON.stringify(log,null,2),{mode:0o600});await chrome?.close().catch(()=>{});await fox?.close().catch(()=>{});await new Promise(r=>control.server.close(r));console.log(JSON.stringify({passed:log.passed,checks:log.checks,error:log.error}));process.exit(log.passed?0:1)}
