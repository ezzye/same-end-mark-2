// Two real browser pages in one private room: the host's signed fixture transcripts go
// through the real desk controller, the local authenticated gateway and (with
// DEEPSEEK_API_KEY) the real provider; the viewer must receive and render the signed
// Editor posts over peer data channels. No capture, speech recognition or media.
// Scope: generated text in one browser engine on one machine. Not a device, network,
// listening or editorial acceptance.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium,firefox,webkit} from 'playwright';
import {createControlServer} from '../server.mjs';
import {createDeepseekCommentary} from '../deepseek-commentary.mjs';
import {EDITOR_GLOSSARIES} from '../editor-glossary.mjs';
const out=process.env.EDITOR_REPORT_DIR;assert(out?.startsWith('/'),'Set EDITOR_REPORT_DIR to an absolute private directory.');await mkdir(out,{recursive:true});
const engines={chromium,firefox,webkit},viewerEngine=process.env.EDITOR_VIEWER_ENGINE||'chromium';
assert(viewerEngine in engines,'Unsupported viewer engine');
const real=process.env.EDITOR_REAL_PROVIDER==='1',apiKey=process.env.DEEPSEEK_API_KEY;
delete process.env.DEEPSEEK_API_KEY; // Keep the credential in this process, never in browser child environments.
assert(!real||apiKey,'Real provider requires a key in the operator environment');
const penalty=EDITOR_GLOSSARIES.football.penalty;let calls=0;
// Without a key, a scripted provider returns contract-shaped results so the delivery path can still be checked.
const scripted=async({transcripts,freshRefs=[],context})=>{calls++;const t=transcripts[(freshRefs.at(-1)??transcripts.length)-1],said=freshRefs.map(n=>transcripts[n-1].text).join(' '),base={model:'deepseek-flash',usage:{},notes:[],evidence:[{id:t.id,revision:t.revision,quote:t.text.slice(0,100)}]};
 if(/penalty to/i.test(said))return {...base,kind:'key-moment',headline:'Penalty to Halden',significance:3,text:'Vance is brought down and the referee points to the spot. What do you make of that?',...(context.story.some(p=>p.id)?{revises:context.story.find(p=>p.id).id}:{}),explainer:{headline:penalty.headline,text:penalty.text,evidence:base.evidence}};
 if(/Correction:/.test(said))return {...base,kind:'correction',headline:'Penalty cancelled for offside',significance:3,text:'Correction: the penalty is cancelled. Vance was offside.'};
 if(/welcome/i.test(said))return {...base,kind:'scene',headline:'Cup night at Harbour Road',significance:2,text:'Halden host Marsh Town in the cup on a cold, clear night.'};
 return {...base,kind:'update',headline:'Okoro sends Vance through',significance:2,text:'Okoro slips a pass through for Vance, in behind the defence.'}};
const provider=real?createDeepseekCommentary({apiKey,timeoutMs:15000}):undefined;
const control=createControlServer({testMode:true,maxPeers:4,iceServers:[],commentaryEditor:true,commentaryGenerate:real?async input=>{if(calls>=5)throw Error('Provider call limit reached');calls++;return provider(input)}:scripted});
await new Promise((resolve,reject)=>{control.server.once('error',reject);control.server.listen(0,'127.0.0.1',resolve)});
const base=`http://127.0.0.1:${control.server.address().port}/`,checks={},errors=[],report={scope:'generated text, two pages, one machine',provider:real?'deepseek-flash (real)':'scripted',viewerEngine,checks,errors};
const args=['--no-sandbox','--disable-background-timer-throttling','--disable-renderer-backgrounding'];
let hostBrowser,viewerBrowser,stage='browser-launch';
try{
 hostBrowser=await chromium.launch({headless:true,args,...(process.env.PILOT_BROWSER?{executablePath:process.env.PILOT_BROWSER}:{})});
 viewerBrowser=viewerEngine==='chromium'?hostBrowser:await engines[viewerEngine].launch({headless:true});
 report.hostVersion=hostBrowser.version();report.viewerVersion=viewerBrowser.version();stage='setup';
 const init=()=>{const media=navigator.mediaDevices;if(media){media.getDisplayMedia=async()=>{throw Error('Capture disabled in fixture')};media.getUserMedia=async()=>{throw Error('Microphone disabled in fixture')}}
  // Observe native connection state only; do not change signalling or delivery.
  const history=[];window.__editorConnectionHistory=history;const origin=performance.now();
  const record=(type,value)=>{if(history.length<200)history.push({ms:Math.round(performance.now()-origin),type,value})};
  const Native=window.RTCPeerConnection;window.RTCPeerConnection=new Proxy(Native,{construct(target,args){const pc=Reflect.construct(target,args);for(const type of ['connectionstatechange','iceconnectionstatechange','signalingstatechange'])pc.addEventListener(type,()=>record(type,{connection:pc.connectionState,ice:pc.iceConnectionState,signaling:pc.signalingState}));pc.addEventListener('datachannel',e=>{record('datachannel',e.channel.readyState);for(const event of ['open','close','error'])e.channel.addEventListener(event,()=>record('datachannel-'+event,e.channel.readyState))});return pc}});
 };
 const hostContext=await hostBrowser.newContext({viewport:{width:1280,height:900}}),viewerContext=await viewerBrowser.newContext({viewport:{width:390,height:844}});
 await hostContext.addInitScript(init);await viewerContext.addInitScript(init);
 const host=await hostContext.newPage(),viewer=await viewerContext.newPage();Object.defineProperty(report,'pages',{value:{host,viewer},enumerable:false,configurable:true,writable:true});
 for(const [name,page] of [['host',host],['viewer',viewer]]){page.on('pageerror',e=>errors.push(name+': '+String(e.message).slice(0,200)));await page.goto(base);await page.waitForFunction(()=>!document.querySelector('#start-chat').disabled,null,{timeout:20000})}
 const config=await(await fetch(new URL('/api/config',base))).json();assert.equal(config.commentary?.editor,1,'local gateway advertises the Editor');checks.editorAdvertised=true;
 stage='open-room';await host.click('#start-chat');await host.waitForFunction(()=>!!document.querySelector('#invite-output').value,null,{timeout:20000});const invite=await host.locator('#invite-output').inputValue();
 stage='join';await viewer.fill('#invite-input',invite);await viewer.click('#join');await viewer.waitForFunction(()=>document.querySelector('#chat-status').textContent.startsWith('1 chat connection'),null,{timeout:30000});
 await host.waitForFunction(()=>document.querySelector('#chat-status').textContent.startsWith('1 chat connection'),null,{timeout:30000});checks.peersConnected=true;
 stage='enable';await host.evaluate(()=>window.sameEndPilotTest.enableFixtureEditor());
 const posts=page=>page.evaluate(()=>[...document.querySelectorAll('#room-timeline > li[data-entry-type="commentary"]')].map(row=>({kind:row.dataset.editorKind||null,significance:row.dataset.significance||null,badge:row.querySelector('.card-kind')?.textContent||'',headline:row.querySelector('.card-headline')?.textContent||'',headlineHidden:!!row.querySelector('.card-headline')?.hidden,body:row.querySelector('.card-body')?.textContent||'',label:row.querySelector('.card-header strong')?.textContent||'',caveat:row.querySelector('p.small')?.textContent||'',hidden:row.hidden})));
 const say=async(text,start,end)=>host.evaluate(({text,start,end})=>window.sameEndPilotTest.publishFixtureTranscript(text,start,end).then(e=>!!e?.signature),{text,start,end});
 const until=async(page,test,arg,timeout=75000)=>page.waitForFunction(test,arg,{timeout});
 const kinds=n=>[...document.querySelectorAll('#room-timeline > li[data-entry-type="commentary"]')].filter(r=>r.dataset.editorKind&&!r.hidden).length>=n;
 stage='scene';assert(await say('Good evening and welcome to Harbour Road, where Halden host Marsh Town in the cup.',0,6000));assert(await say('It is a cold, clear night and the ground is full.',6500,9500));
 await until(viewer,kinds,1);checks.firstPostDelivered=true;report.afterScene=await posts(viewer);
 stage='build-up';assert(await say('Halden win it back in midfield. Okoro slips a pass through for Vance, who is in behind the defence.',40000,46000));
 await until(viewer,kinds,2);report.afterBuildUp=await posts(viewer);
 stage='penalty';assert(await say('Vance is brought down by the goalkeeper. The referee points to the spot. It is a penalty to Halden.',47000,53000));
 await until(viewer,()=>[...document.querySelectorAll('#room-timeline > li[data-entry-type="commentary"]')].some(r=>r.dataset.editorKind==='key-moment'&&!r.hidden));
 await viewer.waitForTimeout(1500);report.afterPenalty=await posts(viewer);
 stage='correction';assert(await say('Correction: the penalty has been cancelled. Vance was offside, so play restarts with a free kick to the defending side.',100000,107000));
 await until(viewer,()=>[...document.querySelectorAll('#room-timeline > li[data-entry-type="commentary"]')].some(r=>r.dataset.editorKind==='correction'&&!r.hidden));
 await viewer.waitForTimeout(1000);
 stage='assert';const seen=report.final=await posts(viewer),hostSeen=report.hostFinal=await posts(host),visible=seen.filter(p=>!p.hidden&&p.kind);
 assert(visible.length>=3,'viewer shows Editor posts');for(const p of visible){assert.doesNotMatch(p.badge,/\bAI\b/,'Editor posts carry their kind and nothing else');if(p.kind!=='explainer')assert(p.headline&&!p.headlineHidden,'headline shown');assert(p.body.trim().length>0)}
 checks.labelsAndHeadlines=true;
 const key=visible.find(p=>p.kind==='key-moment');assert(key&&key.significance==='3');checks.keyMoment=true;
 assert(visible.some(p=>p.kind==='correction'));checks.correctionIsItsOwnPost=true;
 checks.updatedInPlace=visible.some(p=>/ · Updated/.test(p.label));if(!real)assert(checks.updatedInPlace,'scripted update should be visible');
 const explainer=visible.find(p=>p.kind==='explainer');checks.explainer=!!explainer;if(!real)assert(explainer,'scripted glossary explainer should be visible');if(explainer){assert(Object.values(EDITOR_GLOSSARIES.football).some(e=>e.text===explainer.body),'explainer is exact glossary wording');assert.match(explainer.caveat,/General background, not taken from the broadcast/)}
 assert.deepEqual(visible.map(p=>[p.kind,p.headline,p.body]).sort(),hostSeen.filter(p=>!p.hidden&&p.kind).map(p=>[p.kind,p.headline,p.body]).sort(),'viewer and host show the same signed posts');checks.viewerMatchesHost=true;
 const story=await viewer.evaluate(()=>{const root=document.getElementById('story-so-far');return {hidden:root.hidden,open:root.open,summary:document.getElementById('story-so-far-summary').textContent,lines:[...document.querySelectorAll('#story-so-far-list li')].map(li=>li.textContent)}});
 report.storySoFar=story;const correctionHeadline=visible.find(p=>p.kind==='correction').headline;assert(!story.hidden&&story.lines.length>=2&&story.lines.some(l=>l===correctionHeadline||l==='Correction · '+correctionHeadline),'summary contains the correction headline');assert.equal(story.open,false,'the summary stays closed until opened');checks.keyMomentsSoFar=true;
 stage='screenshots';await viewer.screenshot({path:out+'/viewer-phone.png',fullPage:true});await viewer.evaluate(()=>{document.getElementById('story-so-far').open=true});await viewer.locator('#story-so-far').scrollIntoViewIfNeeded();await viewer.screenshot({path:out+'/viewer-phone-key-moments.png'});
 const correctionButton=viewer.locator('#story-so-far-list button').filter({hasText:correctionHeadline});assert.equal(await correctionButton.count(),1,'correction has one recap button');await correctionButton.click();
 report.correctionNavigation=await viewer.evaluate(()=>{const e=document.activeElement,r=e?.getBoundingClientRect();return {kind:e?.dataset?.editorKind??null,headline:e?.querySelector('.card-headline')?.textContent??null,inViewport:!!r&&r.bottom>0&&r.top<innerHeight}});assert.equal(report.correctionNavigation.kind,'correction','recap focuses the correction');assert.equal(report.correctionNavigation.headline,correctionHeadline);assert(report.correctionNavigation.inViewport,'correction is brought into view');checks.correctionNavigation=true;
 await host.screenshot({path:out+'/host-desktop.png',fullPage:true});
 report.providerCalls=calls;report.passed=true;
}catch(error){report.passed=false;report.stage=stage;for(const [name,page] of Object.entries(report.pages??{}))report['rows:'+name]=await page.evaluate(()=>({rows:[...document.querySelectorAll('#room-timeline > li')].map(r=>[r.dataset.entryType,r.dataset.editorKind||'',r.hidden]),chat:document.querySelector('#chat-status')?.textContent,status:document.querySelector('#commentary-status')?.textContent})).catch(e=>String(e.message).slice(0,200));for(const [name,page] of Object.entries(report.pages??{}))report['connection:'+name]=await page.evaluate(()=>window.__editorConnectionHistory).catch(()=>[]);delete report.pages;report.failure=String(error?.message).slice(0,600);report.providerCalls=calls}
finally{await writeFile(out+'/report-'+viewerEngine+'.json',JSON.stringify(report,null,1));await hostBrowser?.close().catch(()=>{});if(viewerBrowser&&viewerBrowser!==hostBrowser)await viewerBrowser.close().catch(()=>{});await control.close().catch(()=>{})}
console.log(JSON.stringify({passed:report.passed,stage:report.stage,failure:report.failure,checks,errors:errors.slice(0,5),providerCalls:calls}));
process.exit(report.passed?0:1);
