/** Local Chrome owner -> native Electron keeper -> fresh Chrome viewer. Uses only temporary profiles and synthetic text. */
import {freshInvitation} from './fresh-invitation-browser.mjs';
import {clickChatPost} from './test-nickname.mjs';
import assert from 'node:assert/strict';
import {mkdtemp,rm,mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {chromium,_electron} from 'playwright';
import {createControlServer} from '../server.mjs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {installObservedPreviewBlobs} from './observed-preview-blobs.mjs';
import {generatedFixture} from './clip-piece-browser-helpers.mjs';
import {createRequire} from 'node:module';
import {pageContentHash} from '../page-manifest.mjs';
const keeperDir=resolve('../room-keeper'), installedBinary=process.env.KEEPER_TEST_BINARY, electronBinary=installedBinary||createRequire(join(keeperDir,'package.json'))('electron');
// The portable Windows harness can run through the installed Electron's Node runtime.
delete process.env.ELECTRON_RUN_AS_NODE;
const control=createControlServer({testMode:true,iceServers:[],maxPeers:8}),profile=await mkdtemp(join(tmpdir(),'keeper-journey-'));
const requestLocations=[];
control.server.prependListener('request',req=>requestLocations.push([req.url,req.headers.referer??'']));
let chrome,ownerContext,native,mounted=false,ownerPage,keeperPage,friendPage,stage='start';
const fixture='Family keeps this on the page';
const flags=['--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns'];
let room,invite,nativeExecutable=electronBinary;
const fileHash=async path=>createHash('sha256').update(await readFile(path)).digest('hex');
const userData=join(profile,'profile'),browserOptions={executablePath:process.env.PILOT_BROWSER,headless:true,args:flags};
const sourceProfile=()=>chromium.launchPersistentContext(join(profile,'owner-chrome'),browserOptions);
const digest=locator=>locator.evaluate(async element=>(await window.__observedPreviewBlobs.inspect(element.currentSrc||element.src)).sha256);
async function wait(fn,label,ms=18000){
  const end=Date.now()+ms;let value;
  while(Date.now()<end){value=await fn();if(value)return;await new Promise(r=>setTimeout(r,120));}
  throw Error(label);
}
async function launchKeeper(base){
  const launch=await _electron.launch({executablePath:nativeExecutable,args:[...(mounted||installedBinary?[]:[keeperDir]),'--keeper-local-test','--user-data-dir='+userData,...flags],env:{...process.env,SAME_END_URL:base}});
  const page=await launch.firstWindow();page.setDefaultTimeout(9000);
  try{await page.waitForFunction(()=>typeof window.sameEndKeeper==='object'&&document.querySelector('#lasting-pages'));}
  catch(error){await launch.close();throw error;}
  return {launch,page};
}
async function keeperHas(id){return keeperPage.evaluate(async id=>{const p=await sameEndKeeper.readPage(id);return !!p&&p.entries.length>0&&!!(await sameEndKeeper.readPost(id,p.entries.at(-1).id));},id);}
try{
  await new Promise((yes,no)=>{control.server.once('error',no);control.server.listen(0,'127.0.0.1',yes);});
  const bundle=await fileHash('dist/app.js');
  const base='http://127.0.0.1:'+control.server.address().port+'/';
  await mkdir(userData,{mode:0o700});
  if(process.env.KEEPER_TEST_DMG){
    const volume=join(profile,'mounted');
    await mkdir(volume);
    execFileSync('hdiutil',['attach','-readonly','-nobrowse','-mountpoint',volume,resolve(process.env.KEEPER_TEST_DMG)],{stdio:'ignore'});
    mounted=true;nativeExecutable=join(volume,'Same End.app','Contents','MacOS','Same End');
  }
  const film=process.env.KEEPER_TEST_MEDIA_JSON?JSON.parse(await readFile(process.env.KEEPER_TEST_MEDIA_JSON,'utf8')):await generatedFixture(profile);
  ownerContext=await sourceProfile();
  await ownerContext.addInitScript(()=>{
    window.hostVideoPlayEvents=0;
    window.videoHandoffs=[];
    document.addEventListener('play',event=>{if(event.target instanceof HTMLVideoElement)window.hostVideoPlayEvents++;},true);
    Object.defineProperty(navigator,'canShare',{value:()=>true});
    Object.defineProperty(navigator,'share',{configurable:true,value:async data=>{
      const file=data.files?.[0];
      const hash=file&&Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
      window.videoHandoffs.push({keys:Object.keys(data),hash});
    }});
  });
  ownerPage=await ownerContext.newPage();ownerPage.setDefaultTimeout(9000);
  await ownerPage.goto(base);stage='owner create';
  await ownerPage.locator('button[data-view-target="entry"]').first().click();
  await ownerPage.locator('#lasting-pages > summary').click();await ownerPage.fill('#page-name','An unlisted family page');
  // The generated fixtures can be shared. Unlock sharing without listing the room (ADR-127).
  await ownerPage.check('#page-undertaking');assert(!await ownerPage.isChecked('#page-list-public'));
  await ownerPage.click('#page-create');
  await wait(()=>ownerPage.inputValue('#invite-output').then(x=>x.includes('#go=')),'private page invitation absent');
  invite=await freshInvitation(ownerPage);
  const guestInvite=await freshInvitation(ownerPage);
  assert.ok(guestInvite!==invite);
  room=new URL(invite).hash.slice('#go='.length).split('.')[0];
  assert.match(room,/^[A-Za-z0-9_-]{22}$/);
  stage='owner posts';
  await ownerPage.fill('#chat-name','Room owner');await ownerPage.fill('#chat-text',fixture);await clickChatPost(ownerPage);
  await wait(async()=>{const r=await fetch(base+'api/page',{method:'POST',body:JSON.stringify({action:'head',roomId:room}),headers:{'content-type':'application/json'}});return (await r.json()).revision>=2;},'Owner post missing from coordinator');
  stage='keeper attaches';
  ({launch:native,page:keeperPage}=await launchKeeper(base));
  await keeperPage.locator('button[data-view-target="entry"]').first().click();
  await keeperPage.locator('#lasting-pages > summary').click();await keeperPage.fill('#keeper-invitation',invite);await keeperPage.click('#keeper-attach');
  await wait(()=>keeperHas(room),'Keeper did not receive signed content',36000);
  assert(await keeperPage.locator('#room-timeline').getByText(fixture,{exact:true}).count());
  stage='publish generated unplayed clip and photo';
  const ids=await ownerPage.evaluate(async objects=>{
    const clip=await sameEndPilotTest.publishFixtureClip(objects.map(({data,...d})=>({...d,bytes:Uint8Array.from(atob(data),c=>c.charCodeAt(0))})),6000,'Signed test programme');
    const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;
    const c=canvas.getContext('2d');c.fillStyle='#234657';c.fillRect(0,0,320,180);c.fillStyle='#88ddab';c.fillRect(48,36,125,70);
    const image=await new Promise(r=>canvas.toBlob(r,'image/jpeg',.85)),bytes=new Uint8Array(await image.arrayBuffer());
    const photo=await sameEndPilotTest.publishFixtureProgrammeStill({bytes,width:320,height:180,capturedAtMs:Date.now(),caption:'A green square in the programme.'});
    return {clip:'clip:'+clip.clipId,photo:'photo:'+photo.stillId,photoHash:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('')};
  },film.objects);
  stage='owner sends the unplayed live video privately with outside sharing off';
  await ownerPage.locator('#clip-export-opt-in').evaluate(input=>{
    input.checked=false;
    input.dispatchEvent(new Event('change',{bubbles:true}));
  });
  const liveClip=ownerPage.locator('[data-entry-type="clip"][data-clip-id="'+ids.clip.slice(5)+'"]');
  await liveClip.locator('[data-action="send-video"]').click();
  const videoDialog=ownerPage.getByRole('dialog',{name:'Send video'});
  assert.equal(await videoDialog.locator('[data-social]').count(),0);
  await videoDialog.getByRole('button',{name:'Share file',exact:true}).click();
  await wait(()=>ownerPage.evaluate(()=>window.videoHandoffs.length===1),'Video handoff was not captured');
  assert.deepEqual(await ownerPage.evaluate(()=>window.videoHandoffs),[{keys:['files'],hash:film.sha256}]);
  await videoDialog.getByRole('button',{name:'Close',exact:true}).click();
  stage='keeper receives full verified assets';
  await wait(()=>keeperPage.evaluate(async ({room,ids})=>{
    const p=await sameEndKeeper.readPage(room);
    for(const id of [ids.photo,ids.clip]){
      const e=p?.entries.find(e=>e.id===id);if(!e?.assets?.length)return false;
      for(const h of e.assets)if(!await sameEndKeeper.hasContent(room,h))return false;
    }
    return true;
  },{room,ids}),'Keeper did not retain both full media objects',50000);
  assert.equal(await ownerPage.evaluate(()=>window.hostVideoPlayEvents),0);
  stage='native restart';await ownerContext.close();ownerContext=null;await native.close();native=null;
  ({launch:native,page:keeperPage}=await launchKeeper(base));
  await wait(()=>keeperHas(room),'Keeper did not recover signed content from disk');
  await wait(()=>keeperPage.locator('#room-timeline').getByText(fixture,{exact:true}).count(),'Keeper did not automatically reopen the attached room');
  stage='friend joins keeper after owner leaves';
  chrome=await chromium.launch(browserOptions);
  const friend=await chrome.newContext();await friend.addInitScript(installObservedPreviewBlobs);friendPage=await friend.newPage();friendPage.setDefaultTimeout(12000);await friendPage.goto(guestInvite);
  await wait(()=>friendPage.locator('#room-timeline').getByText(fixture,{exact:true}).count(),'Fresh visitor did not receive the saved post',36000);
  stage='fresh visitor sees decoded photo and deliberately plays video';
  const photoSelector='[data-saved-post="'+ids.photo+'"]:visible, [data-entry-type="programme-still"][data-still-id="'+ids.photo.slice(6)+'"]:visible';
  const clipSelector='[data-saved-post="'+ids.clip+'"]:visible, [data-entry-type="clip"][data-clip-id="'+ids.clip.slice(5)+'"]:visible';
  const photoCard=friendPage.locator(photoSelector).first(),photo=photoCard.locator('img').first();
  await photoCard.scrollIntoViewIfNeeded();
  await wait(()=>photo.count(),'Saved card image is still missing');await wait(()=>photo.evaluate(img=>img.complete&&img.naturalWidth===320),'Photo decode failed');
  assert.equal(await digest(photo),ids.photoHash);
  const videoCard=friendPage.locator(clipSelector).first();
  await videoCard.scrollIntoViewIfNeeded();
  const archivePlay=videoCard.locator('button[data-saved-play="ready"],button[data-saved-play="checking"]');
  const livePlay=videoCard.locator('[data-action="play"]');
  const more=videoCard.locator('details > summary').first();
  const get=videoCard.locator('[data-action="get"]');
  let requested=false;
  await wait(async()=>{
    if(await archivePlay.isVisible()){await archivePlay.click();return true;}
    if(await livePlay.isVisible()&&await livePlay.getAttribute('aria-disabled')!=='true'){await livePlay.click();return true;}
    if(!requested&&await get.isVisible()&&await get.getAttribute('aria-disabled')!=='true'){await get.click();requested=true;}
    else if(!await livePlay.isVisible()&&await more.isVisible()&&await more.evaluate(e=>!e.parentElement.open))await more.click();
    return false;
  },'No working source for the visible Play control',28000);
  const video=friendPage.locator('video').filter({visible:true}).first();
  await wait(()=>video.evaluate(v=>v.currentTime>.8&&v.getVideoPlaybackQuality().totalVideoFrames>=8),'Visitor video did not advance');
  assert.equal(await digest(video),film.sha256);
  const media=await video.evaluate(async v=>{
    const canvas=document.createElement('canvas');canvas.width=48;canvas.height=27;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const sample=()=>{ctx.drawImage(v,0,0,48,27);return ctx.getImageData(0,0,48,27).data;};
    const a=sample();await new Promise(ok=>setTimeout(ok,260));const b=sample();let movingPixels=0;
    for(let i=0;i<a.length;i+=4)if(a[i]!==b[i]||a[i+1]!==b[i+1]||a[i+2]!==b[i+2])movingPixels++;
    const audioTracks=v.captureStream?.().getAudioTracks().length??0;
    return {decodedFrames:v.getVideoPlaybackQuality().totalVideoFrames,movingPixels,audioTracks,audioDecodedBytes:v.webkitAudioDecodedByteCount??0,width:v.videoWidth,height:v.videoHeight};
  });
  assert(media.movingPixels>0 && (media.audioDecodedBytes>0||media.audioTracks>0));
  stage='a member post link requires approval while the owner is away';
  const shareCard=friendPage.locator(clipSelector).first();
  await shareCard.getByRole('button',{name:'Share post link',exact:true}).click();
  const dialog=friendPage.getByRole('dialog',{name:'Share post'});
  await dialog.getByRole('button',{name:'Copy words and link',exact:true}).waitFor();
  const exact=await dialog.locator('p').evaluateAll(ps=>ps.map(p=>p.textContent).join('\n').match(/https?:\/\/[^\s]+#go=[^\s]+/)?.[0]);
  if(!exact)throw Error('No exact persistent-page link was available');
  const exactPost='saved:'+new URL(exact).hash.split('.').at(-1);assert.match(exactPost,/^saved:[a-f0-9]{16}$/);
  assert.equal(exact.includes('hostToken'),false);await dialog.getByRole('button',{name:'Close',exact:true}).click();
  const longRef='saved:'+await pageContentHash(['same-end-saved-post/1',room,ids.clip]);
  assert.equal(exactPost,longRef.slice(0,22));
  const {sourceKey}=await (await fetch(base+'api/page',{method:'POST',body:JSON.stringify({action:'head',roomId:room}),headers:{'content-type':'application/json'}})).json();
  const shortToken=new URL(exact).hash.slice('#go='.length).split('.')[1];
  assert.match(sourceKey,/^[A-Za-z0-9_-]{43}$/);
  const legacy=new URL(base);
  legacy.hash=new URLSearchParams({page:'1',room,source:sourceKey,join:shortToken,mode:'semk2-room/1',post:longRef}).toString();
  // A member's link identifies the post, but cannot admit an unknown visitor (ADR-128).
  for(const href of [exact,legacy.href]){
    const targetContext=await chrome.newContext(),target=await targetContext.newPage();
    await target.goto(href);
    await target.locator('#directory-rooms').getByRole('button',{name:'Ask to follow',exact:true}).waitFor();
    assert(!await target.isVisible('#session-panel'));
    assert.equal(await target.locator('[data-saved-post]').count(),0);
    assert.equal(await target.getByText(fixture,{exact:true}).count(),0);
    await targetContext.close();
  }
  assert(requestLocations.flat().every(location=>!location.includes('#')&&!location.includes(shortToken)&&!location.includes(sourceKey)),
    'Invitation credentials appeared in an HTTP request URL or referrer');
  stage='returning owner prunes photo';
  ownerContext=await sourceProfile();ownerPage=await ownerContext.newPage();ownerPage.setDefaultTimeout(10000);await ownerPage.goto(base);
  await ownerPage.locator('button[data-view-target="entry"]').first().click();
  await ownerPage.click('#page-return');
  const manage=ownerPage.locator(photoSelector).first().locator('.kept-actions');
  await manage.locator('summary').click();
  ownerPage.once('dialog',dialog=>dialog.accept());await manage.getByRole('button',{name:'Remove',exact:true}).click();
  await wait(()=>keeperPage.evaluate(async ({room,id,hash})=>{const p=await sameEndKeeper.readPage(room);return !!p&&!p.entries.some(e=>e.id===id)&&!await sameEndKeeper.hasContent(room,hash);},{room,id:ids.photo,hash:ids.photoHash}),'Keeper retained pruned photo',30000);
  await wait(async()=>await friendPage.locator(photoSelector).count()===0,'Fresh visitor still shows removed photo',30000);
  assert.equal(await fileHash('dist/app.js'),bundle,'Web bundle changed during the journey');
  const receipt={passed:true,endedAt:new Date().toISOString(),platform:process.platform,arch:process.arch,
    chrome:chrome.version(),electron:await native.evaluate(()=>process.versions.electron),webBundleSha256:bundle,
    packageSha256:mounted?await fileHash(process.env.KEEPER_TEST_DMG):process.env.KEEPER_TEST_INSTALLER?await fileHash(process.env.KEEPER_TEST_INSTALLER):null,
    installedExecutableSha256:installedBinary?await fileHash(installedBinary):null,
    ownerProcessClosed:true,actualElectronRestarts:1,mountedMacDMG:mounted,restoredFromDisk:true,freshVisitor:true,memberLinksRequireApproval:true,
    hostVideoPlayEvents:0,ownerPrivateVideoFilesOnlyWithConsentOff:true,decodedPhotoHash:true,decodedVideoHash:true,media,ownerReturned:true,prunedPhotoRemovedOnKeeperAndVisitor:true,shortMemberLinkGated:true,legacyMemberLinkGated:true,noInvitationCredentialsInRequestLocations:true,loginItemChanged:false};
  if(process.env.KEEPER_TEST_RECEIPT)await writeFile(process.env.KEEPER_TEST_RECEIPT,JSON.stringify(receipt,null,2)+'\n',{flag:'wx',mode:0o600});
  console.log(JSON.stringify(receipt));
}catch(e){
  const diagnostics={};for(const [key,page] of Object.entries({ownerPage,keeperPage,friendPage}))if(page&&!page.isClosed())diagnostics[key]=await page.evaluate(()=>({
    app:(document.querySelector('#message')?.textContent??'').slice(0,200),chat:document.querySelector('#chat-status')?.textContent,
    storage:(document.querySelector('#page-controls')?.textContent??'').slice(-180),
    rows:Array.from(document.querySelectorAll('#room-timeline > li')).map(x=>({kind:x.dataset.savedPost?.split(':')[0]||x.dataset.entryType,hidden:x.hidden,images:x.querySelectorAll('img').length,videos:x.querySelectorAll('video').length})),keepers:typeof window.sameEndKeeper,
  })).catch(()=>({}));
  const message=String(e.message).split('\n')[0].replace(/https?:\/\/\S+/g,'[site]').replace(/[\w-]{22,}/g,'[redacted]');
  console.error(JSON.stringify({stage,diagnostics,error:message}));process.exitCode=1;
}finally{await native?.close().catch(()=>{});await chrome?.close().catch(()=>{});await ownerContext?.close().catch(()=>{});await control.close();if(mounted)execFileSync('hdiutil',['detach',join(profile,'mounted')],{stdio:'ignore'});await rm(profile,{recursive:true,force:true});}
