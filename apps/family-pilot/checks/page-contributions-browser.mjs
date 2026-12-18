// A private three-browser journey over the actual control and WebRTC paths.
import {chooseTestNickname,clickChatPost} from './test-nickname.mjs';
import assert from 'node:assert/strict';
import {observeVideoBlobs} from './video-blob-proof.mjs';
import {freshInvitation} from './fresh-invitation-browser.mjs';
import {createHash, randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFile, writeFile} from 'node:fs/promises';
import {setTimeout as wait} from 'node:timers/promises';
import {launchOwnedBrowser} from './owned-browser.mjs';

const {PILOT_BROWSER:executablePath, PILOT_VERSION:version, PILOT_REPORT:reportPath,
  PILOT_EXPECTED_RELEASE:release} = process.env;
assert(executablePath?.startsWith('/') && version && reportPath?.startsWith('/'));
assert(!release || /^[0-9a-f]{40}$/.test(release));
const revision = execFileSync('git', ['rev-parse','HEAD'], {encoding:'utf8'}).trim();
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const bundleHash = digest(await readFile('dist/app.js'));
const fixture = 'Private page attachments ' + randomUUID().slice(0,8);
const cases = {}, contexts = [];
const result = {revision,bundleHash,mode:release?'published':'loopback',passed:false,cases};
let browser, control, base, controlOrigin, roomId, reader, stage = 'setup';
const movie = execFileSync(process.env.PILOT_FFMPEG ?? '/opt/homebrew/bin/ffmpeg',
  ['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=640x360:rate=20',
    '-f','lavfi','-i','sine=frequency=523:sample_rate=48000','-t','5','-c:v','libx264',
    '-preset','ultrafast','-crf','17','-pix_fmt','yuv420p','-c:a','aac',
    '-movflags','empty_moov+default_base_moof+frag_keyframe','-f','mp4','pipe:1'],
  {timeout:20000,maxBuffer:4*1024*1024});
assert(movie.length>256*1024,'The file must span more than one peer object');
const picture = execFileSync(process.env.PILOT_FFMPEG ?? '/opt/homebrew/bin/ffmpeg',
  ['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=orange:s=320x180',
    '-frames:v','1','-f','image2pipe','-c:v','png','pipe:1'], {timeout:10000});
const audio = execFileSync(process.env.PILOT_FFMPEG ?? '/opt/homebrew/bin/ffmpeg',
  ['-hide_banner','-loglevel','error','-f','lavfi','-i','sine=frequency=659:sample_rate=48000',
    '-t','2','-c:a','aac','-movflags','empty_moov+default_base_moof','-f','mp4','pipe:1'], {timeout:10000});
const head = async () => {
  const res = await fetch(controlOrigin+'/api/page', {
    method:'POST',headers:{'content-type':'application/json',Origin:new URL(base).origin},
    body:JSON.stringify({action:'head',roomId}),signal:AbortSignal.timeout(10000)});
  assert(res.ok);
  return (await res.json()).revision;
};
const saved = (page, words) => page.locator('#room-timeline > li[data-saved-post]').filter({hasText:words});
const status = (page, words) => page.locator('#post-status').filter({hasText:words}).waitFor();
const ready = page => page.waitForFunction(() =>
  document.querySelector('#chat-status')?.textContent.startsWith('2 chat connection') &&
  !document.querySelector('#post-add').hidden);
async function makePage(mobile = false) {
  const context = await browser.browser.newContext({
    viewport:mobile?{width:393,height:852}:{width:1200,height:900},
    isMobile:mobile,hasTouch:mobile,serviceWorkers:'block',acceptDownloads:true,
  });
  contexts.push(context);
  await context.route(/^https?:/, route => {
    const url = new URL(route.request().url());
    return [new URL(base).origin,controlOrigin].includes(url.origin) &&
      !(url.pathname==='/api/directory-cover' && route.request().method()==='GET')?route.continue():route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(25000);
  await page.addInitScript(observeVideoBlobs);
  await page.addInitScript(() => {
    window.attachmentMedia = [];
    for (const event of ['loadedmetadata','playing','timeupdate','ended','error']) {
      document.addEventListener(event, ({target}) => {
        if (!(target instanceof HTMLMediaElement) || !target.closest('[data-saved-post]')) return;
        if (window.attachmentMedia.length >= 100) return;
        window.attachmentMedia.push({event,tag:target.tagName,seconds:target.currentTime,
          duration:target.duration,muted:target.muted,paused:target.paused,decoded:target.webkitAudioDecodedByteCount,
          frames:target.getVideoPlaybackQuality?.().totalVideoFrames??0,error:target.error?.code});
      }, true);
    }
  });
  return page;
}
async function open(page,url){
  await page.goto(url);
  if(release)assert.equal(await page.locator('meta[name=same-end-source-commit]').getAttribute('content'),release);
}
async function attach(page, words, file) {
  await chooseTestNickname(page);
  await page.locator('#chat-text').fill(words);
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#post-add').click();
  await (await chooser).setFiles(file);
  await status(page,'Attached: '+file.name);
  await clickChatPost(page);
}
async function removeFixture(){
  const management = await contexts[0].newPage();
  await open(management,base);
  await management.locator('button[data-view-target="entry"]').first().click();
  const option = management.locator('#saved-pages option').filter({hasText:new RegExp('^'+fixture+'$')});
  await option.waitFor({state:'attached'});
  assert.equal(await option.count(),1);
  const room = await option.getAttribute('value');
  if(roomId)assert.equal(room,roomId);
  await management.selectOption('#saved-pages',room);
  const confirmation = management.waitForEvent('dialog').then(async d => {
    const own = d.type()==='confirm' && d.message().includes(fixture);
    if(own)await d.accept();else await d.dismiss();
    assert(own);
  });
  await Promise.all([confirmation,management.locator('#page-delete').click()]);
  await option.waitFor({state:'detached'});
  await management.close();
  cases.fixtureDeleted = true;
}
try {
  if(release){
    assert.equal(revision,release);
    base='https://www.sameend.com/';
    const manifest=await (await fetch(new URL('manifest.json',base),{cache:'no-store'})).json();
    assert.equal(manifest.sourceCommit,release);
    assert.equal(manifest.appPath,'/app-'+bundleHash.slice(0,16)+'.js');
    assert.equal(digest(new Uint8Array(await (await fetch(new URL(manifest.appPath,base))).arrayBuffer())),bundleHash);
    controlOrigin=manifest.controlOrigin;
  }else{
    const {createControlServer}=await import('../server.mjs');
    control=createControlServer({testMode:true,iceServers:[],maxPeers:8});
    await new Promise((ok,no)=>control.server.once('error',no).listen(0,'127.0.0.1',ok));
    controlOrigin='http://127.0.0.1:'+control.server.address().port;
    base=controlOrigin+'/';
  }
  browser=await launchOwnedBrowser({executablePath,version,label:'page-attachments',
    args:release?[]:['--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns',
      '--disable-background-timer-throttling','--disable-renderer-backgrounding']});
  const owner=await makePage(), proposer=await makePage(true);
  reader=await makePage();
  stage='open the private page';
  await open(owner,base);
  await owner.locator('button[data-view-target="entry"]').first().click();
  await owner.locator('#lasting-pages > summary').click();
  await owner.locator('#page-name').fill(fixture);
  await owner.locator('#page-create').click();
  await owner.waitForFunction(()=>document.querySelector('#invite-output').value.includes('#go='));
  const invite=await freshInvitation(owner);
  roomId=new URL(invite).hash.slice(4).split('.')[0];
  assert.match(roomId,/^[\w-]{22}$/);
  await open(proposer,invite);
  await open(reader,await freshInvitation(owner));
  await Promise.all([ready(owner),ready(proposer),ready(reader)]);
  stage='owner picture from file picker';
  const pictureWords='An orange test picture with its own caption';
  await attach(owner,pictureWords,{name:'orange.png',mimeType:'image/png',buffer:picture});
  await status(owner,'Added to your page');
  const pictureRow=saved(reader,pictureWords);
  const image=pictureRow.locator('img').first();
  const load=pictureRow.getByRole('button',{name:'Load picture',exact:true});
  await image.or(load).first().waitFor();
  if(!await image.isVisible()){
    // A reader may still be waiting for the automatic local copy.
    // Exercise the same on-demand retrieval available to that reader.
    await load.click({timeout:4000}).catch(async error=>{if(!await image.isVisible())throw error;});
  }
  await image.waitFor();
  assert(await image.evaluate(async img=>{await img.decode();return img.naturalWidth===320 && img.naturalHeight===180;}));
  const pictureHead=await head();
  assert(pictureHead>=2);
  cases.ownerPicture={decoded:true,revision:pictureHead};
  stage='guest offer with forwarding disabled';
  await proposer.locator('#forwarding').evaluate(input=>{if(input.checked)input.click();});
  assert(!await proposer.locator('#forwarding').isChecked());
  const clipWords='A five-second moving test with a tone';
  await attach(proposer,clipWords,{name:'moving.mp4',mimeType:'video/mp4',buffer:movie});
  await status(proposer,'Queued for the page owner');
  const offer=owner.locator('#page-asks p').filter({hasText:clipWords});
  const approve=offer.getByRole('button',{name:'Add to my page',exact:true});
  await approve.waitFor();
  assert.equal(await reader.locator('#page-asks p').count(),0);
  assert.equal(await saved(reader,clipWords).count(),0);
  assert.equal(await head(),pictureHead);
  stage='approve guest video and wait for signed publication';
  await approve.click();
  await status(proposer,'The owner added your file');
  const approvedHead=await head();
  assert(approvedHead>pictureHead);
  cases.approvedSignedRevision = approvedHead;
  stage='retrieve and play the approved video';
  const clip=saved(reader,clipWords);
  await clip.waitFor();
  const playbackAt=performance.now();
  const play=clip.getByRole('button',{name:/^(Play|Get) video$/});
  await play.first().click();
  await reader.waitForFunction(()=>window.attachmentMedia.some(v=>
    v.tag==='VIDEO' && v.frames>1 && v.decoded>0 && v.seconds>0.3),undefined,{timeout:75000});
  const startedAfterMs=Math.round(performance.now()-playbackAt);
  stage='verify exact video bytes on the reader';
  // The room is private. Keep export hidden and compare the bytes of the
  // generated fixture inside the browser which is already playing them.
  assert.equal(await clip.locator('[data-action=send-video]:visible').count(),0);
  const videoHash=await clip.locator('video').evaluate(video=>window.blobProofs.get(video.currentSrc));
  assert.equal(videoHash,digest(movie));
  cases.guestVideo={bytes:movie.length,hashMatched:true,decodedVideoAndAudio:true,startedAfterMs,revision:approvedHead};
  stage='decline a second guest file';
  const rejectWords='A separate sound offer for decline';
  await attach(proposer,rejectWords,{name:'note.m4a',mimeType:'audio/mp4',buffer:audio});
  const decline=owner.locator('#page-asks p').filter({hasText:rejectWords})
    .getByRole('button',{name:'Not this one',exact:true});
  await decline.click();
  await status(proposer,'Your file was not added');
  await wait(350);
  assert.equal(await head(),approvedHead);
  assert.equal(await saved(reader,rejectWords).count(),0);
  cases.decline=true;
  stage='play owner sound on the reader';
  const soundWords='A separate two-second sound post';
  await attach(owner,soundWords,{name:'owner-sound.m4a',mimeType:'audio/mp4',buffer:audio});
  await status(owner,'Added to your page');
  const sound=saved(reader,soundWords);
  await sound.getByRole('button',{name:/^(Listen|Get audio)$/}).first().click();
  await reader.waitForFunction(()=>window.attachmentMedia.some(a=>
    a.tag==='AUDIO' && a.decoded>0 && a.seconds>0.3));
  const soundHead=await head();
  assert(soundHead>approvedHead);
  cases.ownerSound={decoded:true,revision:soundHead};
  if(release){stage='delete private fixture';await removeFixture();}
  result.passed=true;
} catch(error) {
  result.failure={stage,message:String(error.message).split('\n')[0]
    .replace(/(?:https?|wss?):\/\/[^\s)]+/g,'[url]').replace(/\b[A-Za-z0-9_-]{22,}\b/g,'[redacted]').slice(0,250)};
  if(reader)result.failure.media=await reader.evaluate(()=>({
    events:window.attachmentMedia?.slice(-8),
    slots:[...document.querySelectorAll('.kept-media')].map(n=>n.textContent.slice(0,100)),
    status:document.querySelector('#kept-page-status')?.textContent,
    engine:window.sameEndPilotTest?.mediaRecoverySnapshot().audio,
  })).catch(()=>null);
} finally {
  if(release && roomId && !cases.fixtureDeleted && contexts.length){
    try{await removeFixture();}catch{result.cleanupFailed=true;}
  }
  for(const context of contexts)await context.close().catch(()=>{});
  if(browser)result.browserCleanup=(await browser.close()).passed;
  if(control){control.wss?.close();await new Promise(ok=>control.server.close(ok));}
  result.passed=result.passed&&result.browserCleanup===true;
  await writeFile(reportPath,JSON.stringify(result,null,2)+'\n',{mode:0o600,flag:'wx'});
  console.log(JSON.stringify(result));
  if(!result.passed)process.exitCode=1;
}
