import {clickChatPost} from './test-nickname.mjs';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {assertPausedViewer} from './direct-room-native-case.mjs';

// Permit only the app's bounded local direct-resolve envelope, and never log it.
export function allowSharedResolve(request,origin){
 try{const u=new URL(request.url()),body=request.postData();if(u.origin!==origin||u.username||u.password||u.search||u.hash||u.pathname!=='/api/directory'||request.method()!=='POST'||typeof body!=='string'||body.length>512)return false;
  const v=JSON.parse(body),keys=Object.keys(v).sort().join(','),valid=(s,n)=>typeof s==='string'&&new RegExp(`^[A-Za-z0-9_-]{${n}}$`).test(s);
  return ['action,roomId,token','action,roomId,token,viewerSessionKey'].includes(keys)&&v.action==='direct-resolve'&&valid(v.roomId,22)&&valid(v.token,43)&&(v.viewerSessionKey===undefined||valid(v.viewerSessionKey,43));
 }catch{return false}
}

export async function runSharedSpeechNewcomer({fresh,share,parent,recognition,viewer,host,dialog,base,reportPath,remaining,hash,evidence,checks,setStage}){
 const expires=share.preparedAt+75000, left=()=>Math.max(1,Math.min(remaining(),expires-Date.now()));
 const bounded=async(p,ms=75000)=>{let timer;try{return await Promise.race([p,new Promise((_,reject)=>timer=setTimeout(()=>reject(Error('newcomer deadline')),Math.min(ms,left())))])}finally{clearTimeout(timer)}};
 let currentStage='newcomer-admission';const step=value=>{currentStage=value;setStage(value)};
 try{
 step('newcomer-admission');
 assert.equal((await fresh.c.cookies()).length,0,'fresh context must have no cookies');
 await bounded(fresh.p.goto(share.link,{waitUntil:'domcontentloaded'}));
 await bounded(fresh.p.waitForFunction(()=>window.sameEndPilotTest?.snapshot()?.joined===true&&window.sameEndPilotTest?.snapshot()?.role==='viewer'&&!document.querySelector('#chat-send')?.disabled,null,{timeout:left()}));
 step('newcomer-competing-post');
 await bounded(host.p.waitForFunction(()=>window.sameEndPilotTest?.snapshot()?.joined===true&&!document.querySelector('#chat-send')?.disabled,null,{timeout:left()}));
 await bounded(host.p.locator('#chat-text').fill('Generated competing room post'));await bounded(clickChatPost(host.p));await bounded(fresh.p.waitForFunction(()=>document.querySelector('#room-timeline')?.textContent.includes('Generated competing room post'),null,{timeout:left()}));
 step('newcomer-marked-card');
 const id=parent.payload.clipId,ref=`clip2:${id}:${parent.payload.sourceKey}:${parent.payload.manifest.sha256}`;
 await bounded(fresh.p.waitForFunction(({id,ref,text})=>{const rows=[...document.querySelectorAll('li[data-entry-type="clip"]')].filter(e=>e.dataset.clipId===id);return rows.length===1&&rows[0].getAttribute('data-shared-post')===ref&&rows[0].getAttribute('aria-current')==='true'&&rows[0].textContent.includes(text)&&rows[0].textContent.includes('Speech recognition from a clip sample · may be wrong')},{id,ref,text:recognition.payload.text},{timeout:left()}));
 const target=fresh.p.locator(`li[data-entry-type="clip"][data-clip-id="${id}"]`);assert.equal(await target.count(),1);const bounds=await target.evaluate(e=>{const r=e.getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,w:innerWidth,h:innerHeight}});assert(bounds.bottom>0&&bounds.top<bounds.h&&bounds.right>0&&bounds.left<bounds.w,'shared card must be in viewport');
 const author=target.locator('.card-kind');assert(await author.isVisible(),'source author must be visible');assert.equal((await author.innerText()).trim(),`Member ${parent.source.member.slice(0,8)}`,'source author must match signed source');
 step('newcomer-signed-proof');
 await bounded(fresh.p.waitForFunction(id=>twoPublisherProbe.cards.some(x=>x.kind==='parent'&&x.payload.clipId===id)&&twoPublisherProbe.recognitions.some(x=>x.kind==='recognition'&&x.payload.clipId===id),id,{timeout:left()}));const wire=await fresh.p.evaluate(id=>{const p=twoPublisherProbe,parent=p.cards.find(x=>x.kind==='parent'&&x.payload.clipId===id),proof=p.recognitions.find(x=>x.kind==='recognition'&&x.payload.clipId===id);return {parent,proof}},id);assert(wire.parent&&wire.proof);assert.deepEqual(wire.parent.payload,parent.payload);assert.deepEqual(wire.parent.source,parent.source);assert.deepEqual(wire.proof.source,parent.source);assert.deepEqual(wire.proof.payload,recognition.payload);await fresh.p.evaluate(async({parent,proof})=>{await window.validateParent(parent.payload);await window.validateRecognition(parent.payload,proof.payload)},wire);
 const pausedProbe=await assertPausedViewer(fresh.p);assert.equal(pausedProbe.runningContexts,0,'no running AudioContext before play');const before=await fresh.p.evaluate(()=>({plays:twoPublisherProbe.plays.length,resumes:twoPublisherProbe.audioResumes,starts:twoPublisherProbe.audioStarts,contexts:window.__newAudioContexts}));assert.deepEqual(before,{plays:0,resumes:0,starts:0,contexts:0});checks.sharedNewcomerTarget=true;
 step('newcomer-playable-action');
 const preferred=await bounded(fresh.p.waitForFunction(id=>{const r=[...document.querySelectorAll('li[data-entry-type="clip"]')].find(e=>e.dataset.clipId===id);for(const action of ['play','listen']){const b=r?.querySelector(`[data-action="${action}"]`);if(b&&!b.hidden&&b.getAttribute('aria-disabled')==='false'&&b.getClientRects().length)return action}return false},id,{timeout:left()}));const action=await preferred.jsonValue();assert(['play','listen'].includes(action));await bounded(target.locator(`[data-action="${action}"]`).click());
 step('newcomer-native-play');
 const player=action==='play'?'clip-player':'clip-audio-player';await bounded(fresh.p.waitForFunction(({id,player})=>{const v=document.getElementById(player);return v?.closest('li')?.dataset.clipId===id&&!v.paused&&v.currentTime>.2&&(player!=='clip-player'||v.getVideoPlaybackQuality().totalVideoFrames>0)},{id,player},{timeout:left()}));
 const observed=await fresh.p.evaluate(async player=>{const v=document.getElementById(player),e=twoPublisherProbe.blobs.find(x=>x.url===v.src);if(!e)throw Error('played blob unavailable');return {bytes:[...new Uint8Array(await e.blob.arrayBuffer())],time:v.currentTime,frames:player==='clip-player'?v.getVideoPlaybackQuality().totalVideoFrames:null,plays:twoPublisherProbe.plays.length,trusted:twoPublisherProbe.clicks.filter(x=>x.trusted).length}},player);assert(observed.time>0&&observed.plays===1&&observed.trusted>=1);if(player==='clip-player')assert(observed.frames>0);
 const shot=await bounded(target.screenshot());const shotPath=reportPath+'.newcomer-post.png';await writeFile(shotPath,shot,{flag:'wx',mode:0o600});const played=Buffer.from(observed.bytes),playedPath=reportPath+'.newcomer-played.mp4';await writeFile(playedPath,played,{flag:'wx',mode:0o600});
 // Ask the ordinary source-authorised share flow to prepare the same displayed
 // representation; compare its selected File to the actual native player Blob.
 step('newcomer-selected-export');
 await bounded(target.locator('[data-action="share-clip"]').click());const panel=fresh.p.locator('dialog.selected-share[open]');await bounded(panel.waitFor({state:'visible',timeout:left()}));await bounded(panel.getByRole('button',{name:'Prepare selected media',exact:true}).click());await bounded(panel.getByRole('button',{name:'Download media',exact:true}).waitFor({state:'visible',timeout:left()}));
 const selected=await fresh.p.evaluate(async player=>{const panel=document.querySelector('dialog.selected-share[open]');const el=player==='clip-player'?panel.querySelector('video'):null;if(el){const entry=twoPublisherProbe.blobs.find(x=>x.url===el.src);if(!entry)throw Error('prepared video File unavailable');return [...new Uint8Array(await entry.blob.arrayBuffer())]}return null},player);
 if(selected)assert.equal(hash(Buffer.from(selected)),hash(played));else{const asset=await fresh.p.evaluate(id=>twoPublisherProbe.assets.find(a=>a.payload?.type==='clip-audio-asset-card'&&a.payload.clipId===id),id);assert(asset);assert.deepEqual(asset.source,parent.source);await fresh.p.evaluate(async({parent,asset})=>await window.validateAudio(parent.payload,asset.payload),{parent,asset});assert.equal(hash(played),asset.payload.audioDescriptor.sha256)}assert(Date.now()<=expires);
 evidence.sharedNewcomer={elapsedMs:Date.now()-share.preparedAt,coldContext:true,competingMemberPost:true,selectedPost:true,signedSourceAndSpeech:true,receivePaths:{parent:wire.parent.path,recognition:wire.proof.path},sourceAuthorVisible:true,warningVisible:true,inViewport:true,prePlaySilent:true,explicitPlay:true,format:player==='clip-player'?'video':'audio',mediaSha256:hash(played),mediaPath:playedPath,screenshotPath:shotPath,screenshotSha256:hash(shot),sourceAuthorisedPreparation:true,scope:'audio hash checked against signed asset; video played Blob equals app-verified selected File; no independent signed-video object replay'};checks.sharedNewcomerPlay=true;
 }catch(error){
  if(['newcomer-admission','newcomer-competing-post','newcomer-marked-card'].includes(currentStage)){
   try{const diagnostic=await Promise.race([fresh.p.evaluate(id=>{const state=window.sameEndPilotTest?.snapshot?.(),rows=[...document.querySelectorAll('li[data-entry-type="clip"]')],target=rows.filter(e=>e.dataset.clipId===id),row=target[0],probe=window.twoPublisherProbe;return {joined:state?.joined===true,viewer:state?.role==='viewer',composerEnabled:!!document.querySelector('#chat-send')&&!document.querySelector('#chat-send').disabled,competingPostVisible:!!document.querySelector('#room-timeline')?.textContent.includes('Generated competing room post'),clipCount:Math.min(rows.length,100),matchingTargetCount:Math.min(target.length,100),targetMarked:row?.getAttribute('aria-current')==='true',targetHasSharedReference:!!row?.getAttribute('data-shared-post'),recognitionMessages:Math.min(probe?.recognitions?.length||0,100),sourceCards:Math.min(probe?.cards?.length||0,100),playCalls:Math.min(probe?.plays?.length||0,100)}},parent.payload.clipId),new Promise((_,reject)=>setTimeout(()=>reject(Error('diagnostic deadline')),2000))]);evidence.newcomerFailure={stage:currentStage,...diagnostic}}catch{evidence.newcomerFailure={stage:currentStage,unavailable:true}}
  }
  throw error;
 }
}
