// PREPARED ONLY. Observational add-on for the frozen c209241 candidate.
// This module never launches a browser, starts a provider, or writes product state.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {verifySourceSignature} from '../source-signature.mjs';
import {validateClipCaptionInput} from '../clip-caption-contract.mjs';
import {assertPausedViewer} from './direct-room-native-case.mjs';
import {prepareCapturedPost} from './prepare-captured-post.mjs';
const require=createRequire(new URL('../package.json',import.meta.url));
const canonicalize=require('canonicalize');
const bytes=x=>new TextEncoder().encode(canonicalize(x)||'');
const digest=x=>createHash('sha256').update(typeof x==='string'?x:canonicalize(x)).digest('hex');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const same=(a,b)=>canonicalize(a)===canonicalize(b);


// Open only the clip's own disclosure, and only when preparation controls are
// not already visible. Never toggle transcript or other nested disclosures.
export async function ensureClipPreparationControls(row){
 const get=row.locator('[data-action="get"]'),play=row.locator('[data-action="play"]');
 if(await get.isVisible()||await play.isVisible()&&await play.getAttribute('aria-disabled')==='false')return;
 const summary=row.getByText('Clip details and options',{exact:true});
 if(!await summary.evaluate(node=>node.parentElement?.open===true))await summary.click();
}

/** Install on each fresh context before its first navigation. It records bounded
 * data-channel frames and Blob references; it does not inject application data. */
export async function installRetainedProbe(context){
 await context.addInitScript(()=>{
  const state=window.__r110={sent:[],received:[],blobs:[],overflow:false};
  const keep=(list,data)=>{if(typeof data!=='string')return;try{const m=JSON.parse(data);if(!['member-post/1','source-clip/1','source-caption/1','source-retained/1','source-retained-caption/1'].includes(m?.type))return;if(list.length>=1024){state.overflow=true;return}list.push({at:Date.now(),message:m})}catch{}};
  const send=RTCDataChannel.prototype.send;RTCDataChannel.prototype.send=function(data){keep(state.sent,data);return Reflect.apply(send,this,[data])};
  const PC=window.RTCPeerConnection,attach=channel=>channel.addEventListener('message',e=>keep(state.received,e.data));
  window.RTCPeerConnection=new Proxy(PC,{construct(target,args,newTarget){const pc=Reflect.construct(target,args,newTarget),create=pc.createDataChannel.bind(pc);pc.createDataChannel=(...v)=>{const ch=create(...v);attach(ch);return ch};pc.addEventListener('datachannel',e=>attach(e.channel));return pc}});
  const create=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);URL.createObjectURL=value=>{const url=create(value);if(value instanceof Blob){if(state.blobs.length>=64)state.blobs.shift();state.blobs.push({url,blob:value})}return url};URL.revokeObjectURL=url=>{state.blobs=state.blobs.filter(x=>x.url!==url);return revoke(url)};
 });
}

export function verifyCardCaption({card,caption,indexEntry,indexCaption,source}){
 assert(card&&caption&&indexEntry&&indexCaption&&source);assert.equal(card.type,'clip-card');assert.equal(card.version,'semk2-clip/1');assert.equal(caption.type,'ai-clip-caption');assert.equal(caption.version,'semk2-clip-caption/1');assert.equal(caption.model,'deepseek-flash');
 assert.equal(card.sourceKey,source.sourceKey);assert.equal(card.clipId,caption.clipId);assert.equal(card.roomId,caption.roomId);assert.equal(card.sourceKey,caption.sourceKey);assert.equal(card.manifest.sha256,caption.manifestSha256);assert.equal(card.durationMs,caption.durationMs);
 assert.equal(indexEntry.clipId,card.clipId);assert.equal(indexEntry.member,source.member);assert.equal(indexEntry.sourceKey,source.sourceKey);assert.equal(indexEntry.generation,source.generation);assert.equal(indexEntry.expiresAtMs,card.expiresAtMs);assert.equal(indexEntry.cardSha256,digest(card));assert.equal(indexCaption.clipId,card.clipId);assert.equal(indexCaption.captionSha256,digest(caption));
 const {signature:cardSig,...unsignedCard}=card;assert(verifySourceSignature(cardSig,bytes({domain:'same-end.clip-card.v1',card:unsignedCard}),card.sourceKey));
 const {signature:captionSig,...unsignedCaption}=caption;assert(verifySourceSignature(captionSig,bytes({domain:'same-end.ai-clip-caption.v1',entry:unsignedCaption}),card.sourceKey));
 const proofs=validateClipCaptionInput(caption.evidence.map(x=>x.transcript),card.roomId,card.sourceKey);for(const item of caption.evidence){assert(proofs.some(p=>same(p,item.transcript)));assert.equal(item.transcript.clipId,card.clipId);assert.equal(item.transcript.manifestSha256,card.manifest.sha256);assert.equal(item.transcript.durationMs,card.durationMs);assert(item.transcript.text.includes(item.quote))}
 return {cardDigest:digest(card),captionDigest:digest(caption),samples:proofs.length};
}
function linkFrom(text,expectedRef,origin,roomId){const urls=text.match(/https?:\/\/\S+/g)||[];assert.equal(urls.length,1);const u=new URL(urls[0]);assert.equal(u.origin,origin);assert.equal(u.search,'');const p=new URLSearchParams(u.hash.slice(1));assert.equal(p.get('room'),roomId);assert.match(p.get('share')||'',/^[A-Za-z0-9_-]{43}$/);assert.equal(p.get('post'),expectedRef);assert.deepEqual([...p.keys()].sort(),['post','room','share']);return u.href}

/** Caller owns all resources and cleanup. Must invoke only after the parent case
 * has generated a real additional-source card+caption and a verified holder copy.
 * Candidate and source identity must be the same ones already checked there. */
export async function runRetainedCase({room,source,card,caption,expectedVideoSha256,selectedLink,reportPath,sharer,holder,makeNewcomer,checkpoint,deadline,progress={}}){
 progress.status='running';progress.phase='preconditions';progress.checks={};progress.evidence={};progress.cleanup=[];
 assert(room?.members instanceof Map&&typeof makeNewcomer==='function'&&typeof checkpoint==='function');assert(deadline-Date.now()>=150000,'Require 150 seconds remaining before starting');
 const localDeadline=Math.min(deadline,Date.now()+150000);let navigationDeadline=Infinity;
 const remaining=()=>Math.max(0,Math.min(localDeadline,navigationDeadline)-Date.now());
 const bound=async(work,ms=30000)=>{let timer;const left=Math.min(ms,remaining());if(left<=0)throw Error('R110 deadline');try{return await Promise.race([Promise.resolve().then(work),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('R110 deadline')),left)})])}finally{clearTimeout(timer)}};
 const until=async(fn,ms=30000)=>{const end=Math.min(localDeadline,Date.now()+ms);while(Date.now()<end){const result=await bound(fn,3000);if(result)return result;await sleep(100)}throw Error('R110 prerequisite did not arrive')};
 const actual=[...room.members.values()].filter(m=>m.sessionHash===source.member);assert.equal(actual.length,1);const author=actual[0].id,holderId=(await bound(()=>holder.evaluate(()=>window.__directProbe?.welcome?.selfId)));assert(author&&holderId&&author!==holderId);
 assert.equal(await bound(()=>holder.locator('#forwarding').isChecked()),true,'holder must elect to forward');
 const indexed=await until(()=>{const p=room.publisherPostIndex;const entry=p?.entries?.find(x=>x.clipId===card.clipId),captionEntry=p?.captions?.find(x=>x.clipId===card.clipId);return entry&&captionEntry?{entry,captionEntry}:undefined},30000);
 const integrity=verifyCardCaption({card,caption,indexEntry:indexed.entry,indexCaption:indexed.captionEntry,source});Object.assign(progress.evidence,integrity);progress.checks.committedParentAndCaption=true;
 progress.phase='holder-copy-and-links';const holderRow=holder.locator(`li[data-entry-type="clip"][data-clip-id="${card.clipId}"]`);await bound(()=>holderRow.waitFor());
 await bound(()=>holder.waitForFunction(id=>{const r=document.querySelector(`li[data-entry-type="clip"][data-clip-id="${id}"]`);return r?.dataset.local==='true'&&r.dataset.readiness?.startsWith('verified-copy')},card.clipId),60000);
 assert((await bound(()=>holderRow.innerText())).includes(caption.text),'holder must actually display the matching caption');
 // Use the real share dialogs; capability URLs stay in memory and never enter the report.
 progress.checks.exportAllowedWhilePublisherPresent=true;const clipLink=linkFrom(selectedLink,`clip2:${card.clipId}:${card.sourceKey}:${card.manifest.sha256}`,new URL(holder.url()).origin,card.roomId);
 const draft='R110 holder draft survives departure',before=await bound(()=>holder.evaluate(()=>({plays:window.__directProbe.plays,src:document.querySelector('#clip-player')?.src||''})));await bound(()=>holder.locator('#chat-text').fill(draft));
 progress.phase='publisher-departure';await checkpoint('r110-before-source-departure');await bound(()=>sharer.locator('#publisher-stop').click());await bound(()=>sharer.locator('#leave').click());const departureAt=Date.now();await until(()=>room.members.size===1&&[...room.members.values()][0].id===holderId,15000);
 const after=await bound(()=>holder.evaluate(()=>({plays:window.__directProbe.plays,src:document.querySelector('#clip-player')?.src||'',draft:document.querySelector('#chat-text')?.value})));assert.equal(after.plays,before.plays);assert.equal(after.src,before.src);assert.equal(after.draft,draft);progress.checks.actualPublisherDeparture=true;progress.checks.holderWasSolePeer=true;progress.checks.holderDraftAndPlaybackPreserved=true;
 async function openOne(label,href){const result=await bound(()=>makeNewcomer(label),30000);const page=result.page;assert(page);progress.navigationAt=Date.now();navigationDeadline=progress.navigationAt+75000;await bound(()=>page.goto(href));const welcome=await until(()=>page.evaluate(()=>window.__directProbe?.welcome),30000);assert(welcome.selfId!==holderId&&welcome.role==='viewer');await until(()=>room.members.size===2&&[...room.members.values()].some(x=>x.id===holderId)&&[...room.members.values()].some(x=>x.id===welcome.selfId),20000);return result}
 let first;
 try{
  progress.phase='newcomer-clip';first=await openOne('clip',clipLink);const p=first.page;await until(()=>p.evaluate(id=>window.__r110?.received.some(x=>x.message.type==='source-retained/1'&&x.message.payload?.clipId===id),card.clipId),60000);await until(()=>p.evaluate(id=>window.__r110?.received.some(x=>x.message.type==='source-retained-caption/1'&&x.message.payload?.clipId===id),card.clipId),60000);
  const frames=await bound(()=>p.evaluate(id=>window.__r110.received.filter(x=>x.message.payload?.clipId===id).map(x=>x.message),card.clipId));const videoFrame=frames.find(m=>m.type==='source-retained/1'),captionFrame=frames.find(m=>m.type==='source-retained-caption/1');assert(same(videoFrame.source,source)&&same(captionFrame.source,source));assert(same(videoFrame.payload,card)&&same(captionFrame.payload,caption));progress.checks.holderRelayedCommittedFrames=true;
  const row=p.locator(`li[data-entry-type="clip"][data-clip-id="${card.clipId}"]`);await bound(()=>row.waitFor(),60000);assert.equal((await bound(()=>row.locator('.card-kind').innerText())).trim(),`Member ${source.member.slice(0,8)}`,'retained author attribution');await until(async()=>{const text=await row.innerText();return text.includes(caption.text)&&text.includes('AI · from audio')&&text.includes('may be wrong')},30000);await until(()=>p.evaluate(ref=>document.querySelector('[data-shared-post]')?.getAttribute('data-shared-post')===ref,`clip2:${card.clipId}:${card.sourceKey}:${card.manifest.sha256}`),30000);const silent=await bound(()=>assertPausedViewer(p));assert.equal(silent.runningContexts,0,'no running AudioContext before Play');
  const sampleDetails=await bound(()=>row.locator(':scope > .card-body > details').textContent());for(const item of caption.evidence)assert(sampleDetails.includes(item.transcript.text),'retained signed speech sample must remain available in clip details');
  await bound(()=>ensureClipPreparationControls(row));const get=row.locator('[data-action="get"]'),play=row.locator('[data-action="play"]');await bound(()=>prepareCapturedPost({deadlineMs:Math.min(60000,remaining()),wait:sleep,read:async()=>({getVisible:await get.isVisible(),getEnabled:await get.getAttribute('aria-disabled')==='false',playVisible:await play.isVisible(),playEnabled:await play.getAttribute('aria-disabled')==='false'}),clickGet:()=>get.click()}),65000);await bound(()=>assertPausedViewer(p));await bound(()=>play.click());await bound(()=>p.waitForFunction(id=>{const v=document.querySelector('#clip-player');return v?.closest('li')?.dataset.clipId===id&&!v.paused&&v.currentTime>.2&&v.getVideoPlaybackQuality().totalVideoFrames>10},card.clipId),30000);
  const rendered=await bound(()=>p.evaluate(async()=>{const video=document.querySelector('#clip-player'),item=window.__r110.blobs.find(x=>x.url===video.src);if(!item)throw Error('Observed player Blob unavailable');const bytes=await item.blob.arrayBuffer(),hash=await crypto.subtle.digest('SHA-256',bytes);return {bytes:bytes.byteLength,sha256:[...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join(''),trustedPlay:window.__directProbe.trustedPlay,plays:window.__directProbe.plays}}),30000);assert.equal(rendered.bytes,card.totalBytes);assert.equal(rendered.sha256,expectedVideoSha256);assert(rendered.trustedPlay===1&&rendered.plays===1);const newcomerMs=Date.now()-progress.navigationAt;assert(newcomerMs<=75000,'newcomer exceeded 75 seconds from navigation');progress.evidence.newcomerMs=newcomerMs;navigationDeadline=Infinity;const shot=await bound(()=>row.screenshot(),10000);await bound(()=>writeFile(reportPath+'.newcomer-post.png',shot,{flag:'wx',mode:0o600}),5000);Object.assign(progress.evidence,{postScreenshot:reportPath+'.newcomer-post.png',postScreenshotSha256:createHash('sha256').update(shot).digest('hex')});progress.checks.selectedDirectClip=true;progress.checks.explicitPlayback=true;progress.checks.verifiedBytesMatchHolderExport=true;Object.assign(progress.evidence,{videoBytes:rendered.bytes,videoSha256:rendered.sha256,trustedPlay:rendered.trustedPlay});
  // Let any previously issued grant expire, then check ordinary preparation
  // explicitly denies a fresh outward export after the author has departed.
  progress.phase='export-denied-after-departure';const untilExpiry=departureAt+31000-Date.now();if(untilExpiry>0)await bound(()=>sleep(untilExpiry),untilExpiry+1000);
  await bound(()=>holderRow.locator('[data-action="share-clip"]').click());const denied=holder.locator('dialog.selected-share[open]');await bound(()=>denied.locator('select').selectOption({label:'Video excerpt'}));await bound(()=>denied.getByRole('button',{name:'Prepare selected media'}).click());await until(()=>holder.evaluate(()=>/Permission (could not be requested|was not received)/.test(document.querySelector('dialog.selected-share[open] [role="status"]')?.textContent||'')),10000);assert.equal(await bound(()=>denied.getByRole('button',{name:'Download media'}).isVisible()),false);await bound(()=>denied.getByRole('button',{name:'Close',exact:true}).click());progress.checks.exportDeniedAfterPublisherDeparture=true;
  await bound(()=>p.locator('#leave').click());progress.cleanup.push('first leave closed');await bound(()=>first.context.close());progress.cleanup.push('first context closed');first=undefined;await until(()=>room.members.size===1&&[...room.members.values()][0].id===holderId,15000);
  assert.equal(await bound(()=>holder.evaluate(()=>window.__r110.overflow)),false,'probe capacity exceeded');
  progress.status='passed';progress.phase='finished';progress.limits=['One local Mac and loopback coordinator','No mid-transfer interruption, tracker outage/restart, returning holder, physical device or separate network','Caption quality and owner/editor acceptance not assessed','Already-shared copies cannot be recalled'];
 }catch(error){progress.status='failed';throw error}finally{
  const settle=async(fn,ms)=>{let timer;try{await Promise.race([Promise.resolve().then(fn),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('cleanup timeout')),ms)})]);return true}catch{return false}finally{clearTimeout(timer)}};
  for(const x of [first])if(x){const left=await settle(()=>x.page.isClosed()?Promise.resolve():x.page.locator('#leave').click({timeout:3000}),3000);progress.cleanup.push(left?'leave closed':'leave failed');const closed=await settle(()=>x.context.close(),5000);progress.cleanup.push(closed?'context closed':'context failed')}
  if(progress.cleanup.some(x=>x.endsWith('failed'))){progress.status='cleanup-failed';throw Error('R110 newcomer cleanup failed; outer owned cleanup required')}
 }
 return {passed:progress.status==='passed',checks:progress.checks,evidence:progress.evidence,limits:progress.limits,cleanup:progress.cleanup};
}
