import {freshInvitation} from './fresh-invitation-browser.mjs';
// Run after npm run build. RETURN_REPORT is a private absolute JSON path.
// EXPECTED_RELEASE pins both the public manifest and the pages of a live run.
// RETURN_CONTENT=1 adds local host-only feed restoration.
// RETURN_LIVE_FEED=1 adds generated native photo and chat to an exact release check.
import {clickChatPost} from './test-nickname.mjs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createControlServer} from '../server.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';
import {openRoomSettings} from './room-settings-browser-controls.mjs';

const {
  EXPECTED_RELEASE: release, RETURN_REPORT: output, RETURN_CONTENT, RETURN_LIVE_FEED,
  PILOT_BROWSER: executablePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
} = process.env;
assert(output?.startsWith('/'), 'Set RETURN_REPORT to a private absolute path');
assert(!release || /^[a-f0-9]{40}$/.test(release), 'EXPECTED_RELEASE must be a full commit SHA');

// The match journey uses only a generated local video, never a public room.
const matchClips = process.env.RETURN_MATCH_CLIPS === '1';
assert(!matchClips || (!release && RETURN_CONTENT !== '1'),'Use match clips only in a dedicated local trial');
const content = RETURN_CONTENT === '1';
assert(!(release && content),'Local content fixtures cannot run against production');
const liveFeed = RETURN_LIVE_FEED === '1';
assert(!liveFeed || release,'Native live feed verification requires EXPECTED_RELEASE');
const title = 'Same End return check ' + randomUUID().slice(0,8);
const sourceTitle = title + ' source';
const handle = randomUUID();
const deadline = 50_000;
const report = {
  mode: release ? 'public exact release' : 'local',
  release: release ?? null,
  startedAt: new Date().toISOString(),
  checks: {},
  passed: false,
};
const fixtureWords = {
  clip:'A short generated video with a steady tone.',
  owner:'Owner said this before the tab closed.',
  guest:'Guest replied before both tabs closed.',
  transcript:'Good evening and welcome to Harbour Road, where Halden host Marsh Town in the cup.',
  editor:'Halden host Marsh Town in the cup at Harbour Road. The ground is full on a cold, clear evening.',
  photo:'A turquoise square sits against a dark blue field.',
};
function fixtureMovie() {
  const bytes = execFileSync(process.env.PILOT_FFMPEG || '/opt/homebrew/bin/ffmpeg',[
    '-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=320x180:rate=15',
    '-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','6',
    '-c:v','libx264','-profile:v','baseline','-pix_fmt','yuv420p','-g','30','-keyint_min','30',
    '-sc_threshold','0','-bf','0','-c:a','aac','-b:a','64k',
    '-movflags','empty_moov+default_base_moof+frag_keyframe','-f','mp4','pipe:1',
  ],{timeout:15_000,maxBuffer:1024*1024});
  const boxes=[];
  for(let at=0;at<bytes.length;){
    const size=bytes.readUInt32BE(at);
    assert(size>=8&&at+size<=bytes.length,'Invalid generated MP4 box');
    boxes.push({type:bytes.toString('ascii',at+4,at+8),bytes:bytes.subarray(at,at+size)});
    at+=size;
  }
  const init=Buffer.concat(boxes.filter(box=>['ftyp','moov'].includes(box.type)).map(box=>box.bytes));
  const codec=init.indexOf('avcC');
  assert(codec>0 && init[codec+4]===1,'Fixture is missing H.264 configuration');
  const shared={track:'muxed',mime:'video/mp4; codecs="avc1.'+
    init.subarray(codec+5,codec+8).toString('hex')+', mp4a.40.2"',codecConfigId:'return-fixture'};
  const objects=[{...shared,kind:'init',sequence:0,mediaStartMs:0,durationMs:0,bytes:[...init]}];
  for(let i=0;i<boxes.length;i++) {
    if(boxes[i].type!=='moof')continue;
    assert.equal(boxes[i+1]?.type,'mdat');
    const sequence=objects.length;
    const fragment=Buffer.concat([boxes[i].bytes,boxes[++i].bytes]);
    objects.push({...shared,kind:'media',sequence,mediaStartMs:(sequence-1)*2_000,durationMs:2_000,bytes:[...fragment]});
  }
  assert.equal(objects.length,4,'Expected three generated media fragments');
  return objects;
}
const source = createServer((request,response) => {
  if (request.url !== '/') return response.writeHead(404).end();
  response.writeHead(200, {'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
  response.end(`<!doctype html><title>${sourceTitle}</title><canvas width="640" height="360"></canvas>
    <script>
    const context = document.querySelector('canvas').getContext('2d');
    let frame = 0;
    setInterval(() => {
      const scene=Math.floor(frame / 7);
      for(let y=0;y<6;y++)for(let x=0;x<8;x++){
        context.fillStyle='hsl('+((x*39+y*54+scene*73)%360)+' 70% 46%)';
        context.fillRect(x*80,y*60,80,60);
      }
      context.fillStyle = '#95ddd4'; context.fillRect(frame++ % 500,80,120,130);
      context.fillStyle = 'white'; context.font = '24px sans-serif';
      context.fillText('Generated capture fixture',40,290);
    },80);
    </script>`);
});
const listen = async server => {
  await new Promise((resolve,reject) => {
    server.once('error',reject);
    server.listen(0,'127.0.0.1',resolve);
  });
  return 'http://127.0.0.1:' + server.address().port;
};
const card = page => page.locator('#directory-rooms .directory-card')
  .filter({has:page.getByRole('heading',{name:title,exact:true})});
const waitPeople = (page,n) => page.waitForFunction(count => {
  const label = document.querySelector('#room-people');
  return label?.textContent === count + (count === 1 ? ' person in the room' : ' people in the room');
}, n, {timeout:deadline});
const waitFound = (page,selector,text) => page.waitForFunction(({selector,text}) =>
  Array.from(document.querySelectorAll(selector)).some(element => element.textContent.includes(text)),
{selector,text},{timeout:deadline});
const say = async (page,words) => {
  await page.locator('#chat-text').fill(words);
  await clickChatPost(page);
};
const sees = (page,words) => waitFound(page,'#room-timeline > li',words);
const watchCapture = () => {
  const original = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
  window.returnCheckCaptureCount = 0;
  navigator.mediaDevices.getDisplayMedia = async options => {
    window.returnCheckCaptureCount++;
    const stream = await original(options);
    window.returnCheckCapture = stream;
    return stream;
  };
};
const captureAttached = (page,sourceOrigin) => page.waitForFunction(({handle,sourceOrigin}) => {
  const track = window.returnCheckCapture?.getVideoTracks()[0];
  const source = track?.getCaptureHandle?.();
  return track?.readyState === 'live' && track.getSettings().displaySurface === 'browser' &&
    source?.handle === handle && source?.origin === sourceOrigin;
},{handle,sourceOrigin},{timeout:deadline});
const disableRoomProviders = page => page.evaluate(() => {
  for (const id of ['transcript-opt-in','commentary-opt-in','clip-caption-opt-in','cloud-ladder-enabled','screen-reading-opt-in']) {
    const input = document.getElementById(id);
    if (input?.checked) input.click();
  }
});

const readyForChat = page => page.waitForFunction(() => !document.querySelector('#chat-send')?.disabled &&
  document.querySelector('#chat-status')?.textContent.includes('1 chat connection'),null,{timeout:deadline});
const timelineOrder = (page,clipId) => page.evaluate(({words,clipId}) => {
  const result = [];
  for (const row of document.querySelectorAll('#room-timeline > li:not([hidden])')) {
    const type=row.dataset.entryType;
    const has=words=>row.textContent.includes(words);
    if (type==='text' && has(words.owner)) result.push('owner');
    if (type==='text' && has(words.guest)) result.push('guest');
    if (type==='transcript' && has(words.transcript)) result.push('transcript');
    if (type==='commentary' && has(words.editor)) result.push('editor');
    if (type==='programme-still' && has(words.photo)) result.push('photo');
    if (type==='clip' && row.dataset.clipId===clipId) result.push('clip');
    if (type==='match' && row.dataset.matchKind==='score' && has('Halden') && has('Marsh Town')) result.push('score');
  }
  return result;
},{words:fixtureWords,clipId});
const watchJpegs = () => {
  const nativeCreate=URL.createObjectURL.bind(URL);
  const nativeRevoke=URL.revokeObjectURL.bind(URL);
  const images=new Map();
  window.returnCheckJpegs=images;
  URL.createObjectURL=value=>{
    const url=nativeCreate(value);
    if(value instanceof Blob&&value.type==='image/jpeg')images.set(url,value);
    return url;
  };
  URL.revokeObjectURL=url=>{
    images.delete(url);
    return nativeRevoke(url);
  };
};
const programmePhotos = page => page.locator('#room-timeline > li[data-entry-type="programme-still"]');
const renderedPhoto = async (page,photoId) => {
  const photo = photoId ? programmePhotos(page).and(page.locator('[data-still-id="'+photoId+'"]'))
    : programmePhotos(page).filter({hasText:fixtureWords.photo});
  await photo.waitFor();
  await photo.scrollIntoViewIfNeeded();
  const image = photo.locator('img');
  await image.waitFor();
  return image.evaluate(async element => {
    await element.decode();
    const image = window.returnCheckJpegs.get(element.currentSrc);
    if (!image) throw Error('Decoded photo blob was not observed');
    const data = await image.arrayBuffer();
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',data));
    return {width:element.naturalWidth,height:element.naturalHeight,digest:Array.from(hash).join(',')};
  });
};
const fixturePhoto = page => page.evaluate(async caption => {
  const canvas=document.createElement('canvas');
  canvas.width=320;canvas.height=180;
  const context=canvas.getContext('2d');
  context.fillStyle='#18384e';context.fillRect(0,0,320,180);
  context.fillStyle='#95ddd4';context.fillRect(90,25,130,130);
  const jpeg=await new Promise(resolve => canvas.toBlob(resolve,'image/jpeg',.8));
  return !!await window.sameEndPilotTest.publishFixtureProgrammeStill({
    caption,width:320,height:180,capturedAtMs:Date.now(),bytes:new Uint8Array(await jpeg.arrayBuffer()),
  });
},fixtureWords.photo);
// This generated movie tests signed clip discovery and playback, not event recognition.
async function revealMatchClip(page,id) {
  const summary=page.locator('#story-so-far-summary');
  await page.waitForFunction(()=>document.querySelector('#story-so-far-summary')?.textContent.includes('Match clips (1)'),null,{timeout:deadline});
  if(!await page.locator('#story-so-far').evaluate(details=>details.open))await summary.click();
  const link=page.locator('#story-so-far-list button').filter({hasText:/^Possible goal · Video shared at /});
  await link.click({timeout:deadline});
  const clip=page.locator('#room-timeline > li[data-clip-id="'+id+'"]');
  assert.equal(await clip.evaluate(el=>el===document.activeElement),true,'The shortcut must reach its own signed card');
  assert.equal(await page.evaluate(()=>!document.querySelector('#clip-player')||document.querySelector('#clip-player').paused),true,
    'Opening Match clips or selecting a card must not start playback');
  const action=clip.locator('button:is([data-action="get"],[data-action="play"]):visible').first();
  await action.waitFor();
  assert(await clip.evaluate(el=>{
    const box=el.getBoundingClientRect(),live=document.getElementById('room-live-player');
    if(!live||live.hidden)return true;
    const player=live.getBoundingClientRect();
    return player.right<=box.left||player.left>=box.right||box.top>=player.bottom-1||box.bottom<=player.top;
  }),'The live player covers the requested match card');
  return clip;
}
async function playMatchClip(page,id){
  const clip=await revealMatchClip(page,id);
  const get=clip.locator('button[data-action="get"]:visible').first();
  if(await get.count())await get.click();
  await clip.locator('button[data-action="play"]:visible').first().click();
  await page.waitForFunction(clipId=>{
    const video=document.getElementById('clip-player');
    return video?.closest('li')?.dataset.clipId===clipId&&!video.paused&&video.currentTime>.5&&
      video.videoWidth>0&&video.getVideoPlaybackQuality().totalVideoFrames>3;
  },id,{timeout:deadline});
}
const committedFeed = async (page,clipId) => {
  const checked=await page.waitForFunction(async ({clipId,words}) => {
    const opened=indexedDB.open('same-end-social-feed-v1',2);
    const request=result=>new Promise((resolve,reject)=>{
      result.onsuccess=()=>resolve(result.result);
      result.onerror=()=>reject(result.error);
    });
    const database=await request(opened);
    try {
      const tx=database.transaction(['state','posts','audio'],'readonly');
      const [state,posts,media]=await Promise.all(['state','posts','audio'].map(name=>request(tx.objectStore(name).getAll())));
      const room=state.find(row=>row.feedOrder?.includes('clip:'+clipId));
      if (!room || !posts.some(row=>row.id===clipId) || !room.signedMembers?.some(raw=>raw.includes(words.guest))) return false;
      const own=room.members?.find(value=>value.entry.text===words.owner)?.entry;
      const guest=room.members?.find(value=>value.entry.text===words.guest)?.entry;
      const copies=state.flatMap(row=>row.copies??[]).map(value=>value.entry);
      const transcript=copies.find(entry=>entry.type==='automatic-transcript'&&entry.text===words.transcript);
      const editor=copies.find(entry=>entry.type==='ai-commentary'&&entry.text===words.editor);
      const score=copies.find(entry=>entry.type==='match-update'&&entry.score?.home==='Halden');
      const photo=media.find(row=>row.card?.caption===words.photo&&row.bytes?.length>0)?.card;
      if (!own || !guest || !transcript || !editor || !score || !photo) return false;
      const labels=new Map([
        ['text:'+own.author+':'+own.id,'owner'],['text:'+guest.author+':'+guest.id,'guest'],
        ['transcript:'+transcript.id,'transcript'],['commentary:'+editor.id,'editor'],
        ['match:'+score.id,'score'],['programme-still:'+photo.stillId,'photo'],['clip:'+clipId,'clip'],
      ]);
      const order=room.feedOrder.flatMap(key=>labels.has(key)?[labels.get(key)]:[]);
      return order.length===labels.size?order:false;
    } finally {database.close()}
  },{clipId,words:fixtureWords},{timeout:deadline,polling:400});
  return checked.jsonValue();
};
let control, owned, origin, trial, withdrawn = false, stage = 'setup';
let board, host, originalPhoto, originalOrder, fixtureClipId, livePhotoId;
try {
  if (release) {
    origin = 'https://www.sameend.com';
    const manifest = await fetch(origin+'/manifest.json',{cache:'no-store',signal:AbortSignal.timeout(12_000)});
    assert(manifest.ok && (await manifest.json()).sourceCommit === release,'Public manifest does not match the requested commit');
  } else {
    control = createControlServer({testMode:true,iceServers:[]});
    origin = await listen(control.server);
    const bundle = await fetch(origin+'/app.js',{signal:AbortSignal.timeout(12_000)});
    assert(bundle.ok,'Build the local family-pilot bundle first');
    await bundle.body.cancel();
  }
  const sourceOrigin = await listen(source);
  stage = 'launch managed Chrome';
  const version = process.env.PILOT_BROWSER_VERSION || execFileSync(executablePath,['--version'],{
    encoding:'utf8',timeout:12_000,stdio:['ignore','pipe','pipe'],
  }).trim().split(/\s+/).at(-1);
  owned = await launchOwnedBrowser({
    executablePath,version,label:'listed-room-return',headless:false,
    autoplayPolicy:'document-user-activation-required',
    args:['--auto-select-tab-capture-source-by-title='+sourceTitle,'--allow-loopback-in-peer-connection',
      '--disable-features=WebRtcHideLocalIpsWithMdns'],
  });
  report.browser = owned.browser.version();
  const ownerProfile = owned.browser.contexts()[0];
  const sourcePage = await ownerProfile.newPage();
  await sourcePage.goto(sourceOrigin);
  await sourcePage.evaluate(({handle,origin}) =>
    navigator.mediaDevices.setCaptureHandleConfig({handle,permittedOrigins:[origin],exposeOrigin:true}),
  {handle,origin});
  let blockedProviderCalls = 0;
  await ownerProfile.route('**/*',route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'POST' && (url.pathname === '/api/commentary' ||
      url.pathname === '/' && /\.lambda-url\.eu-west-1\.on\.aws$/.test(url.hostname))) {
      blockedProviderCalls++;
      return route.abort();
    }
    return route.continue();
  });
  const pageFor = async (context,observeCapture=false) => {
    const page = await context.newPage();
    page.setDefaultTimeout(deadline);
    if (observeCapture) await page.addInitScript(watchCapture);
    if (content || liveFeed) await page.addInitScript(watchJpegs);
    await page.goto(origin);
    if (release) assert.equal(await page.locator('meta[name="same-end-source-commit"]').getAttribute('content'),release,
      'Public page does not match the requested commit');
    return page;
  };

  stage = 'start listed room with a native capture';
  host = await pageFor(ownerProfile,true);
  await host.bringToFront();
  await host.locator('#entry-room-name').fill(title);
  await host.getByText('Hosting settings',{exact:true}).click();
  await host.locator('#entry-undertaking').check();
  await host.locator('#entry-public').check();
  for (const id of ['entry-transcript','entry-commentary','entry-captions','entry-score','entry-cloud']) {
    await host.locator('#'+id).uncheck();
  }
  const created = host.waitForResponse(response => response.request().method() === 'POST' &&
    new URL(response.url()).pathname === '/api/page' && response.request().postDataJSON()?.action === 'open' && response.ok(),{timeout:deadline})
    .then(async response => {
      const {roomId,hostToken,expiresAtMs} = await response.json();
      assert(/^[A-Za-z0-9_-]{22}$/.test(roomId) && /^[A-Za-z0-9_-]{43}$/.test(hostToken),
        'Expected an ordinary trial room');
      trial = {roomId,hostToken,expiresAtMs,control:new URL(response.url()).origin};
    });
  await Promise.all([created,host.locator('#share-create').click()]);
  await captureAttached(host,sourceOrigin);
  await host.waitForFunction(() => !!document.querySelector('#invite-output')?.value,null,{timeout:deadline});
  const invitation = await host.locator('#invite-output').inputValue();
  assert(new URLSearchParams(new URL(invitation).hash.slice(1)).get('go')?.split('.')[0] === trial.roomId,
    'Invitation was not for the trial room');
  await openRoomSettings(host,'#directory-host');
  const form = host.locator('#directory-listing');
  await form.locator('[name=title]').fill(title);
  await form.locator('[name=description]').fill('Temporary automated room return check.');
  await form.locator('[name=host]').fill('Same End');
  await form.locator('[name=listed]').check();
  await host.locator('#directory-save').click();
  const visitors = await owned.browser.newContext({viewport:{width:390,height:820},serviceWorkers:'block'});
  board = await pageFor(visitors);
  await board.locator('#se-tabs [data-tab=home]').click();
  await card(board).getByRole('button',{name:'Ask to follow'}).waitFor();
  await waitFound(board,'#directory-rooms .directory-card',title);
  const publicRoute = origin + '/?publicRoom=' + trial.roomId;
  assert.equal(await card(board).getByRole('link',{name:'Join room'}).count(),0);
  report.checks.nativeCaptureAndListingRequiresApproval = true;

  if(matchClips){
    stage = 'share a signed goal suggestion with a phone-width guest';
    // An invited browser can remember the owner. Keep the public directory
    // observer independent so it remains a stranger throughout the trial.
    const guestProfile=await owned.browser.newContext({viewport:{width:390,height:820},serviceWorkers:'block'});
    const guest=await pageFor(guestProfile);
    await guest.goto(await freshInvitation(host));
    await Promise.all([readyForChat(guest),readyForChat(host)]);
    fixtureClipId=await host.evaluate(async objects=>{
      const clip=await window.sameEndPilotTest.publishFixtureClip(
        objects.map(object=>({...object,bytes:Uint8Array.from(object.bytes)})),6000,
        'Recorded moment · about '+new Date().toISOString()+' · Possible goal detected · partial context');
      return clip.clipId;
    },fixtureMovie());
    stage = 'guest requests and plays the suggested goal';
    await playMatchClip(guest,fixtureClipId);
    assert(!(await card(board).textContent()).includes('Possible goal'),'The private suggestion leaked to the public listing');
    report.checks.matchClipGuestPlayed = true;
    await guestProfile.close();
    await waitPeople(host,1);
  }

  if (content) {
    stage = 'stage generated feed entries and close the only guest';
    const earlyVisitor = await pageFor(visitors);
    await earlyVisitor.goto(await freshInvitation(host));
    await Promise.all([readyForChat(earlyVisitor),readyForChat(host)]);
    stage = 'post both fixture chat messages';
    await say(host,fixtureWords.owner);
    await sees(earlyVisitor,fixtureWords.owner);
    await say(earlyVisitor,fixtureWords.guest);
    await sees(host,fixtureWords.guest);
    stage = 'publish the signed generated clip';
    fixtureClipId = await host.evaluate(async ({objects,caption}) => {
      const clip=await window.sameEndPilotTest.publishFixtureClip(
        objects.map(object=>({...object,bytes:Uint8Array.from(object.bytes)})),6_000,caption);
      return clip.clipId;
    },{objects:fixtureMovie(),caption:fixtureWords.clip});
    stage = 'publish and decode the signed fixture photo';
    assert(await fixturePhoto(host),'The fixture photo was not signed and published');
    originalPhoto = await renderedPhoto(host);
    stage = 'publish the signed score';
    assert(await host.evaluate(async () => !!await window.sameEndPilotTest.publishFixtureMatch({
      home:'Halden',away:'Marsh Town',homeGoals:1,awayGoals:0,minute:null,
    })),'The fixture score was not signed and published');
    stage = 'publish the signed Editor and transcript fixtures';
    await host.evaluate(async words => {
      const pilot=window.sameEndPilotTest;
      const first=await pilot.publishFixtureTranscript(words.transcript,0,6_000);
      const second=await pilot.publishFixtureTranscript('It is a cold, clear evening and the ground is full.',6_500,9_500);
      if (!first?.signature || !second?.signature) throw Error('Fixture transcripts were not signed');
      await pilot.publishFixtureCommentary({
        kind:'scene',headline:'Cup night at Harbour Road',text:words.editor,significance:2,model:'deepseek-flash',
        evidence:[first,second].map(entry=>({id:entry.id,revision:entry.revision,quote:entry.text})),
      });
    },fixtureWords);
    await sees(host,fixtureWords.editor);
    stage = 'confirm fixture content has committed';
    const originalDiskOrder=await committedFeed(host,fixtureClipId);
    originalOrder = await timelineOrder(host,fixtureClipId);
    report.fixtureOrder={before:originalOrder,beforeDisk:originalDiskOrder};
    assert(['owner','guest','photo','score','editor','clip'].every(key => originalOrder.includes(key)),
      'Fixture did not present the expected mixed feed before close');
    for (const text of Object.values(fixtureWords)) {
      assert(!(await card(board).textContent()).includes(text),'Private feed text appeared in the public card');
    }
    await earlyVisitor.close();
    await waitPeople(host,1);
    report.checks.fixtureReceivedBeforeTheLastPeerClosed = true;
  }

  if (liveFeed) {
    stage = 'capture a native programme photo and ordinary chat on the release';
    const guest = await pageFor(visitors);
    await guest.goto(await freshInvitation(host));
    assert.equal(await guest.locator('meta[name="same-end-source-commit"]').getAttribute('content'),release);
    await Promise.all([readyForChat(guest),readyForChat(host)]);
    await say(host,fixtureWords.owner);
    await sees(guest,fixtureWords.owner);
    await say(guest,fixtureWords.guest);
    await sees(host,fixtureWords.guest);
    await host.bringToFront();
    const firstPhoto=programmePhotos(host).filter({visible:true}).first();
    await firstPhoto.waitFor({timeout:135_000});
    livePhotoId=await firstPhoto.getAttribute('data-still-id');
    assert(/^[A-Za-z0-9_-]{43}$/.test(livePhotoId),'Missing signed photo row ID');
    originalPhoto=await renderedPhoto(host,livePhotoId);
    const guestPhoto=await renderedPhoto(guest,livePhotoId);
    assert.deepEqual(guestPhoto,originalPhoto,'Native photo was not delivered to the first guest');
    await guest.close();
    await waitPeople(host,1);
    report.checks.publicNativePhotoAndChatBeforeClose=true;
  }

  stage = 'close host tab and keep the public room listed as away';
  await host.close();
  await board.bringToFront();
  await card(board).getByText('Away',{exact:true}).waitFor();
  await card(board).getByText(/0 people in the room/).waitFor();
  assert.equal(await card(board).getByRole('link',{name:'Join room'}).count(),0);
  await card(board).getByRole('button',{name:'Ask to follow'}).waitFor();
  assert.equal(await board.locator('#owner-return').isVisible(),false);
  report.checks.hostAwayVisibleAtZeroWithoutJoin = true;
  const linkedVisitor = await pageFor(visitors);
  await linkedVisitor.goto(publicRoute);
  if (release) assert.equal(await linkedVisitor.locator('meta[name="same-end-source-commit"]').getAttribute('content'),release);
  await card(linkedVisitor).getByText('Away',{exact:true}).waitFor();
  assert.equal(await card(linkedVisitor).getByRole('link',{name:'Join room'}).count(),0);
  await linkedVisitor.close();
  report.checks.publicLinkWhileAway = true;

  stage = 'return as owner without requesting capture';
  host = await pageFor(ownerProfile,true);
  await host.bringToFront();
  await host.locator('#lasting-pages > summary').click();
  await host.locator('#page-return').click();
  await waitPeople(host,1);
  await host.waitForFunction(()=>!!document.querySelector('#invite-output')?.value,null,{timeout:deadline});
  assert.equal(new URLSearchParams(new URL(await host.locator('#invite-output').inputValue()).hash.slice(1)).get('go')?.split('.')[0],trial.roomId,'Owner returned to a different page');
  assert.equal(await host.evaluate(() => window.returnCheckCaptureCount),0,'Owner return opened the capture picker');
  await host.locator('#moments-start').waitFor();
  await board.bringToFront();
  await card(board).getByRole('button',{name:'Ask to follow'}).waitFor();
  await card(board).getByText(/1 person in the room/).waitFor();
  report.checks.sameOwnerWithoutCapture = true;

  if(matchClips){
    stage = 'play the same saved goal after owner return without peers';
    await playMatchClip(host,fixtureClipId);
    report.checks.matchClipOwnerRestoredAndPlayed = true;
  }

  if (content) {
    stage = 'restore mixed feed and verify the decoded photo with no peers';
    await Promise.all([sees(host,fixtureWords.owner),sees(host,fixtureWords.guest),sees(host,fixtureWords.editor)]);
    assert.deepEqual(await renderedPhoto(host),originalPhoto,'The returned JPEG did not match the original bytes');
    const restoredDiskOrder=await committedFeed(host,fixtureClipId);
    const restoredOrder = (await timelineOrder(host,fixtureClipId)).filter(key => originalOrder.includes(key));
    Object.assign(report.fixtureOrder,{after:restoredOrder,afterDisk:restoredDiskOrder});
    assert.deepEqual(restoredOrder,originalOrder,'The generated feed order changed on owner return');
    report.checks.closedOwnerRestoredMixedFeedAndPhotoBytes = true;
    const restoredPost = host.locator('#room-timeline .story-card').filter({hasText:fixtureWords.owner}).first();
    const restoredReference = await restoredPost.evaluate(card => ({kind:card.dataset.entryType,time:card.dataset.sharedAt}));
    assert.equal(restoredReference.kind,'text');
    assert(restoredReference.time,'The restored post has a displayed time');
    await restoredPost.getByRole('button',{name:'Report this post',exact:true}).click();
    await host.locator('#report-dialog').getByRole('heading',{name:/Report a post in/}).waitFor();
    await host.locator('#report-close').click();
    report.checks.restoredPostHasReportAndKindTime = true;
    if (originalOrder.includes('transcript')) report.checks.visibleTranscriptReturned = true;
    const clip = host.locator('#room-timeline > li[data-clip-id="'+fixtureClipId+'"]');
    const details = clip.locator('details').first();
    if (await details.getAttribute('open')===null) await details.locator('summary').click();
    await clip.locator('button[data-action=play]:visible').click();
    await host.waitForFunction(id => {
      const video=document.getElementById('clip-player');
      return video?.closest('li')?.dataset.clipId === id && !video.paused &&
        video.currentTime > .15 && video.getVideoPlaybackQuality().totalVideoFrames > 2;
    },fixtureClipId,{timeout:deadline});
    report.checks.savedClipDecodedWithoutPeers = true;
  }

  if (liveFeed) {
    stage = 'restore native photo and chat from the released app without peers';
    await Promise.all([sees(host,fixtureWords.owner),sees(host,fixtureWords.guest)]);
    assert.deepEqual(await renderedPhoto(host,livePhotoId),originalPhoto,
      'Returned native programme photo did not match the original JPEG');
    report.checks.publicNativePhotoAndChatReturned=true;
  }

  stage = 'join from Home before the owner shares another tab';
  await board.bringToFront();
  await board.goto(await freshInvitation(host));
  await Promise.all([waitPeople(host,2),waitPeople(board,2)]);
  await say(board,'Visitor chat after the owner returned.');
  await sees(host,'Visitor chat after the owner returned.');
  await say(host,'Owner chat before sharing again.');
  await sees(board,'Owner chat before sharing again.');
  assert.equal(await host.evaluate(() => window.returnCheckCaptureCount),0,'Chat opened the capture picker');
  report.checks.returnedOwnerAndGuestChatWithoutCapture = true;

  stage = 'share again while the visitor stays in the room';
  await host.bringToFront();
  await disableRoomProviders(host);
  await host.locator('#moments-start').click();
  await captureAttached(host,sourceOrigin);
  await waitPeople(board,2);
  report.checks.recaptureWithGuestStillConnected = true;
  if (content) {
    stage = 'receive restored photo across the peer connection';
    assert.deepEqual(await renderedPhoto(board),originalPhoto,'Fresh peer did not receive the restored photo');
    report.checks.returnedHostForwardedRestoredPhoto = true;
  }

  stage = 'withdraw the trial room from Home';
  const observer = await pageFor(matchClips?await owned.browser.newContext({serviceWorkers:'block'}):visitors);
  await observer.locator('#se-tabs [data-tab=home]').click();
  await card(observer).getByRole('button',{name:'Ask to follow'}).waitFor();
  await openRoomSettings(host,'#directory-host');
  await host.locator('#directory-unlist').click();
  await host.locator('#leave').click();
  await observer.bringToFront();
  await card(observer).waitFor({state:'detached'});
  withdrawn = true;
  assert.equal(await host.locator('#owner-return').isVisible(),false);
  assert.equal(blockedProviderCalls,0,'The trial attempted an external editor call');
  report.checks.publicListingWithdrawnOnUnlist = true;
} catch (error) {
  // Never persist URLs, response bodies, room identifiers or credentials from this trial.
  report.failure = {stage, kind:error.name};
  if (content) {
    if (host && !host.isClosed()) report.failure.visibleEntryTypes = await host.evaluate(() =>
      [...document.querySelectorAll('#room-timeline > li:not([hidden])')].map(row=>row.dataset.entryType),
    ).catch(()=>[]);
  }
  if (['AssertionError','Error','TimeoutError','TypeError'].includes(error.name)) {
    report.failure.detail = String(error.message).split('\n')[0]
      .replace(/https?:\/\/\S+/g,'[url]').replace(/[A-Za-z0-9_-]{22,}/g,'[value]').slice(0,160);
  }
} finally {
  if (trial && !withdrawn) {
    try {
      const response = await fetch(trial.control+'/api/directory',{
        method:'POST',
        headers:{Origin:origin,'Content-Type':'application/json'},
        body:JSON.stringify({action:'listing',listed:false,roomId:trial.roomId,hostToken:trial.hostToken}),
        signal:AbortSignal.timeout(12_000),
      });
      withdrawn = response.ok && (await response.json()).saved === true || Date.now() >= trial.expiresAtMs;
    } catch {}
  }
  report.cleanup = {
    trialWithdrawn: !trial || withdrawn,
    browserClosed: owned ? (await owned.close().catch(() => ({}))).passed === true : null,
  };
  if (source.listening) await new Promise(resolve => source.close(resolve));
  if (control) await control.close().catch(() => {});
  report.passed = !report.failure && report.cleanup.trialWithdrawn && report.cleanup.browserClosed === true;
  report.endedAt = new Date().toISOString();
  await writeFile(output,JSON.stringify(report,null,2)+'\n',{mode:0o600});
  console.log(JSON.stringify(report));
  if (!report.passed) process.exitCode = 1;
}
