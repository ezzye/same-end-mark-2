// Baseline reproduction and fixed-release acceptance for the same late-join journey.
// A private host signs generated fixture cards. The first fresh guest runs the
// original served bundle and ordinary room UI with no injected page code.
import {clickChatPost} from './test-nickname.mjs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {readFile,writeFile} from 'node:fs/promises';
import {createControlServer} from '../server.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';

const {
  FRESH_FEED_PEER_ONLY, FRESH_FEED_REPORT: output, FRESH_FEED_LIVE_SHA: commit, FRESH_FEED_APP_SHA256: expectedHash,
  FRESH_FEED_EXPECT: expected='ordered',
  PILOT_BROWSER: executablePath='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
} = process.env;
assert(output?.startsWith('/') && ['diverges','ordered'].includes(expected));
assert(!commit || /^[a-f0-9]{40}$/.test(commit));
assert(!expectedHash || /^[a-f0-9]{64}$/.test(expectedHash));
await writeFile(output, '{"state":"running"}\n', {mode:0o600,flag:'wx'});

const result = {mode:commit?'production':'loopback', commit, expected, passed:false, checks:{}, order:{}, settlement:{}, playback:{}, errors:[]};
const words = {
  first:'Fresh feed fixture: the host opened the thread.',
  olderPhoto:'A turquoise square on the older signed programme photo.',
  guest:'Fresh feed fixture: the witness replied.',
  score:'Harbour Town 1 – 0 Marsh Athletic',
  clip:'A generated football fixture clip with a tone.',
  raw:'The referee points to the centre circle. The players move into position around the ball.',
  editor:'The referee signals for the restart. Both teams are ready to play.',
  revised:'The referee signals for a restart near midfield. Both teams are back in position.',
  recentPhoto:'An orange square on the newer signed programme photo.',
  latest:'Fresh feed fixture: a new post after the phone joined.',
};
const kinds = {first:'text', olderPhoto:'programme-still', guest:'text', score:'match', clip:'clip',
  raw:'transcript', editor:'commentary', revised:'commentary', recentPhoto:'programme-still', latest:'text'};
const initial = ['recentPhoto','editor','raw','clip','score','guest','olderPhoto','first'];
const afterEdit = ['latest','recentPhoto','revised','raw','clip','score','guest','olderPhoto','first'];
const observedKeys = (loc, includeRaw) => includeRaw ? loc : loc.filter(key => key!=='raw');
const errorText = error => String(error?.message??error).split('\n')[0].replace(/(?:https?|wss?):\/\/[^\s)]+/g,'[URL]')
  .replace(/[A-Za-z0-9_-]{22,}/g,'[id]').slice(0,200);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const pages = [], contexts = [], photoIds = {};
let control, owned, fixtureRoom, clipId, roomCreations=0, stage='setup';

const author = `
  Object.defineProperty(window, 'publishOwnedFreshFeedFixture', {value: async (kind, input) => {
    if (!matchCurrent() || !chatReady.size || document.querySelector('#directory-listing input[name="listed"]')?.checked !== false)
      throw Error('Unlisted fixture host with a peer required');
    const generation = session, current = () => generation === session && matchCurrent();
    if (kind === 'photo') {
      const canvas = document.createElement('canvas');
      canvas.width = 320; canvas.height = 180;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#18384e'; ctx.fillRect(0,0,320,180);
      ctx.fillStyle = input.color; ctx.fillRect(90,25,130,130);
      const jpeg = await new Promise(resolve => canvas.toBlob(resolve,'image/jpeg',.8));
      const card = await publishProgrammePhoto({caption:input.caption, width:320, height:180, capturedAtMs:Date.now(),
        bytes:new Uint8Array(await jpeg.arrayBuffer())}, controller.signal, current);
      return card.stillId;
    }
    if (kind === 'score') return !!await matchRoom.publishScore({home:'Harbour Town', away:'Marsh Athletic', homeGoals:1, awayGoals:0, minute:null});
    if (kind === 'clip') {
      const objects = input.objects.map(object => ({...object, bytes:Uint8Array.from(object.bytes)}));
      return (await publishClip(input.caption, objects, 6000, controller.signal, current)).clipId;
    }
    if (kind === 'raw') return !!(await transcripts.publish(input.text,70000,79000,current))?.signature;
    if (kind === 'commentary') {
      const transcript = await transcripts.publish(input.raw, 150000, 156000, current);
      if (!transcript?.signature) throw Error('Transcript signing failed');
      await commentary.publish({kind:'scene', headline:'The restart', text:input.text, significance:2, model:'deepseek-flash',
        evidence:[{id:transcript.id, revision:transcript.revision, quote:transcript.text}]}, [transcript], current);
      return !!commentary.list().find(entry => entry.text === input.text)?.signature;
    }
    throw Error('Unexpected fixture card type');
  }});
`;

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
    init.subarray(codec+5,codec+8).toString('hex')+', mp4a.40.2"',codecConfigId:'order-fixture'};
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

function holdPhoto(caption) {
  const prop = Object.getOwnPropertyDescriptor(RTCDataChannel.prototype,'onmessage');
  if (!prop?.set) throw Error('The native data-channel event handler is unavailable');
  const held = [];
  let released = false;
  Object.defineProperty(RTCDataChannel.prototype,'onmessage',{
    ...prop,
    set(handler) {
      if (typeof handler !== 'function' || !this.label.includes('room-chat')) return prop.set.call(this,handler);
      return prop.set.call(this,function(event) {
        if (!released && typeof event.data === 'string') {
          let msg;
          try { msg = JSON.parse(event.data); } catch {}
          if (msg?.type === 'programme-still-card' && (msg.card?.caption ?? msg.caption) === caption) {
            if (held.length < 24) held.push(() => handler.call(this,event));
            return;
          }
        }
        return handler.call(this,event);
      });
    },
  });
  window.heldFreshFeedPhoto = {
    count:() => held.length,
    release() {
      released = true;
      for (const deliver of held.splice(0)) deliver();
    },
  };
}

const wait = (page, fn, value, timeout=25000) => page.waitForFunction(fn,value,{timeout});
const roomReady = (page, connected=true) => wait(page, ready =>
  !document.querySelector('#chat-send')?.disabled &&
  (!ready || /[1-9] chat connection/.test(document.querySelector('#chat-status')?.textContent)), connected);
const rows = page => page.locator('#room-timeline > li[data-entry-type]:not([hidden])');
const card = (page, key) => rows(page).and(page.locator(`[data-entry-type="${kinds[key]}"]`)).filter({hasText:words[key]});
const sees = (page,key) => card(page,key).waitFor({state:'visible',timeout:25000});
const post = async (page,text) => {
  await page.locator('#chat-text').fill(text);
  await clickChatPost(page);
};
const order = (page, clipId) => page.evaluate(({words,kinds,clipId}) =>
  [...document.querySelectorAll('#room-timeline > li[data-entry-type]:not([hidden])')].flatMap(row => {
    if (!row.checkVisibility()) return [];
    if (row.dataset.entryType==='clip' && row.dataset.clipId===clipId) return ['clip'];
    return Object.entries(words).filter(([key,text]) => key!=='clip' &&
      row.dataset.entryType===kinds[key] && row.textContent.includes(text)).map(([key])=>key);
  }), {words,kinds,clipId});
async function displayPhoto(page,key, request=true) {
  const image = card(page,key).locator('img');
  if (request && !await image.isVisible()) {
    const id=photoIds[key];
    const recovery=page.locator('[data-programme-still-recovery]');
    const select=recovery.getByRole('combobox');
    const choice = recovery.locator(`option[value="${id}"]`);
    await Promise.any([
      image.waitFor({state:'visible',timeout:20000}),
      choice.waitFor({state:'attached',timeout:20000}),
    ]).catch(() => { throw Error('The requested photo neither decoded nor appeared in Load photo'); });
    // The automatic load may finish while the user-facing recovery UI is open.
    if (!await image.isVisible()) {
      if (await select.isVisible() && await choice.count()) await select.selectOption(id);
      const load=recovery.getByRole('button',{name:'Load photo',exact:true});
      if (await load.isEnabled()) await load.click();
    }
  }
  await image.waitFor({state:'visible',timeout:30000});
  return image.evaluate(async el => {
    await el.decode();
    return {width:el.naturalWidth,height:el.naturalHeight,peerBlob:el.currentSrc.startsWith('blob:')};
  });
}
async function measureSettlement(page, expectedOrder, first, ignore=[]) {
  const started=performance.now();
  const project = keys => keys.filter(key => !ignore.includes(key));
  let visible=project(first);
  for (;;) {
    const matched=JSON.stringify(visible)===JSON.stringify(expectedOrder);
    const elapsedMs=Math.round(performance.now()-started);
    if (matched || elapsedMs>=20000 || expected==='diverges') return {matched,elapsedMs,visible};
    await sleep(100);
    visible=project(await order(page,clipId));
  }
}
async function videoAttempt(page, clipId) {
  const clip = rows(page).and(page.locator(`[data-clip-id="${clipId}"]`));
  try {
    const stopped = async () => page.locator('#clip-player').evaluate(video =>
      video.paused && video.getVideoPlaybackQuality().totalVideoFrames===0);
    const before = await stopped();
    const play = clip.locator('[data-action=play]:visible');
    if (!await play.count()) {
      const get = clip.locator('[data-action=get]:visible');
      await get.click({timeout:2500});
    }
    await play.waitFor({timeout:9000});
    const afterGet = await stopped();
    await play.click({timeout:3000});
    await wait(page, () => {
      const video=document.querySelector('#clip-player');
      return video && !video.paused && video.currentTime>1 && video.getVideoPlaybackQuality().totalVideoFrames>5;
    },null,13000);
    return {framesAndPlayhead:true,didNotAutoplay:before && afterGet};
  } catch (error) { return {framesAndPlayhead:false,reason:errorText(error)}; }
}

try {
  let base='https://www.sameend.com/', coordinator, appPath='/app.js', app;
  if (!commit) {
    control=createControlServer({testMode:true,maxRooms:1,iceServers:[]});
    await new Promise((resolve,reject) => {
      control.server.once('error',reject);
      control.server.listen(0,'127.0.0.1',resolve);
    });
    base=`http://127.0.0.1:${control.server.address().port}/`;
    coordinator=base;
    app=await readFile('dist/app.js');
  } else {
    const response=await fetch(base,{redirect:'error',signal:AbortSignal.timeout(15000)});
    assert(response.ok,'Could not fetch production index');
    const html=await response.text();
    assert(html.includes(`<meta name="same-end-source-commit" content="${commit}">`),'Unexpected deployed source commit');
    appPath=html.match(/<script[^>]*\bsrc="(\/app-[a-f0-9]{16}\.js)"/)?.[1];
    coordinator=html.match(/<meta name="same-end-control-origin" content="(https:\/\/[^"/]+)">/)?.[1];
    assert(appPath && coordinator,'Missing pinned bundle or coordinator');
    const script=await fetch(new URL(appPath,base),{redirect:'error',signal:AbortSignal.timeout(15000)});
    assert(script.ok,'Could not fetch production bundle');
    app=Buffer.from(await script.arrayBuffer());
    assert.equal(appPath,`/app-${hash(app).slice(0,16)}.js`);
  }
  result.appSha256=hash(app);
  if (expectedHash) assert.equal(result.appSha256,expectedHash);
  const origin=new URL(base).origin, controlOrigin=new URL(coordinator).origin;
  const configResponse=await fetch(new URL('/api/config',coordinator),{
    redirect:'error',signal:AbortSignal.timeout(15000),headers:{Origin:origin},
  });
  assert(configResponse.ok,'Could not fetch room configuration');
  const config=await configResponse.json();
  assert.equal(config.testMode,!commit);
  assert.equal(config.chatRoomProfile,'semk2-room/1');
  const signal=new URL(config.signalUrl||config.signalPath,base);
  if (!config.signalUrl) signal.protocol=commit?'wss:':'ws:';
  assert.equal(signal.protocol,commit?'wss:':'ws:');
  const marker='  function matchCurrent() {';
  assert.equal(app.toString().split(marker).length,2,'Expected one fixture author hook');
  const authApp=app.toString().replace(marker,() => author+marker);
  new Function(authApp);

  owned=await launchOwnedBrowser({executablePath,version:process.env.PILOT_BROWSER_VERSION ||
    execFileSync('/usr/libexec/PlistBuddy',['-c','Print :CFBundleShortVersionString',executablePath.split('/Contents/MacOS/')[0]+'/Contents/Info.plist'],{encoding:'utf8'}).trim(),
    label:'fresh-feed-order',autoplayPolicy:'document-user-activation-required'});
  async function open({host=false, delayed=false, href=base, mobile=false}={}) {
    const context=await owned.browser.newContext({serviceWorkers:'block',
      ...(mobile?{viewport:{width:390,height:844},isMobile:true,hasTouch:true}:{viewport:{width:1200,height:900}})});
    contexts.push(context);
    if (delayed) await context.addInitScript(holdPhoto,words.recentPhoto);
    await context.route('**/*', async route => {
      const request=route.request(), url=new URL(request.url()), method=request.method();
      if (host && url.href===new URL(appPath,base).href && method==='GET') {
        return route.fulfill({contentType:'text/javascript',body:authApp});
      }
      if (['GET','HEAD','OPTIONS'].includes(method) && [origin,controlOrigin].includes(url.origin)) return route.continue();
      if (method==='POST' && url.origin===controlOrigin) {
        if (url.pathname==='/api/rooms' && host && roomCreations===0) {
          roomCreations++;
          return route.continue();
        }
        if (url.pathname==='/api/socket-ticket') return route.continue();
        if (url.pathname==='/api/directory') {
          const data=request.postDataJSON();
          if (['cover-status','direct-status'].includes(data.action) ||
              (data.action==='review' && !Object.hasOwn(data,'id') && !Object.hasOwn(data,'decision')) ||
              (data.action==='listing' && !data.listed && host && data.roomId===fixtureRoom)) {
            return route.continue();
          }
        }
      }
      result.errors.push('Unexpected HTTP request: '+method+' '+url.pathname);
      return route.abort();
    });
    await context.routeWebSocket('**/*',socket => {
      const url=new URL(socket.url());
      if (url.origin===signal.origin && url.pathname===signal.pathname) return socket.connectToServer();
      result.errors.push('Unexpected websocket');
      return socket.close({code:1008});
    });
    const page=await context.newPage();
    pages.push(page);
    page.setDefaultTimeout(12000);
    page.on('pageerror',error=>result.errors.push(errorText(error)));
    const received=page.waitForResponse(r=>r.url()===new URL(appPath,base).href);
    await page.goto(href);
    assert.equal(hash(await (await received).body()),host?hash(authApp):result.appSha256);
    if (commit) assert.equal(await page.locator('meta[name="same-end-source-commit"]').getAttribute('content'),commit);
    assert.equal(await page.evaluate(() => typeof window.publishOwnedFreshFeedFixture),host?'function':'undefined');
    return page;
  }
  const publish=(page,kind,input={})=>page.evaluate(({kind,input})=>window.publishOwnedFreshFeedFixture(kind,input),{kind,input});

  stage='create unlisted origin room';
  const host=await open({host:true});
  if (!await host.locator('#start-chat').isVisible()) await host.getByRole('button',{name:'Start a room',exact:true}).click();
  await host.locator('#entry-public').uncheck();
  await host.locator('#host-start-controls .se-setup > summary').click();
  for (const id of ['entry-cloud','entry-transcript','entry-commentary','entry-captions','entry-score','entry-export']) {
    const option = host.locator('#'+id);
    if (await option.isVisible() && await option.isChecked()) await option.uncheck();
  }
  await host.locator('#start-chat').click();
  await wait(host,()=>!!document.querySelector('#invite-output')?.value);
  const invite=await host.locator('#invite-output').inputValue();
  fixtureRoom=new URLSearchParams(new URL(invite).hash.slice(1)).get('room');
  assert(fixtureRoom);
  const witness=await open({href:invite});
  await Promise.all([roomReady(host),roomReady(witness)]);
  stage='interleave chat and signed cards before a first-time join';
  await post(host,words.first);
  await sees(witness,'first');
  stage='publish first signed photo';
  photoIds.olderPhoto=await publish(host,'photo',{caption:words.olderPhoto,color:'#95ddd4'});
  await sees(host,'olderPhoto');
  await post(witness,words.guest);
  await sees(host,'guest');
  stage='publish signed score';
  assert(await publish(host,'score'));
  await sees(host,'score');
  stage='publish generated signed clip';
  clipId=await publish(host,'clip',{objects:fixtureMovie(),caption:words.clip});
  await rows(host).and(host.locator(`[data-clip-id="${clipId}"]`)).waitFor();
  stage='show independent source words on the host';
  assert(await publish(host,'raw',{text:words.raw}));
  result.checks.hostRawBeforeEditor = await card(host,'raw').isVisible();
  await sees(host,'raw');
  stage='publish signed Editor card with independent evidence';
  assert(await publish(host,'commentary',{raw:'The referee blows the whistle for the restart. Both teams have returned to the centre circle.',text:words.editor}));
  await sees(host,'editor');
  stage='publish newer signed photo';
  photoIds.recentPhoto=await publish(host,'photo',{caption:words.recentPhoto,color:'#f5ab31'});
  await sees(host,'recentPhoto');
  result.order.origin=await order(host,clipId);
  assert(JSON.stringify(result.order.origin) === JSON.stringify(initial), 'Origin order mismatch: '+result.order.origin.join(','));

  stage='compare phone-width first-time guest after P2P catch-up';
  const firstJoinStarted=performance.now();
  const newcomer=await open({href:invite,mobile:true});
  await roomReady(newcomer);
  assert(await newcomer.locator('#forwarding').isChecked(), 'The retained guest must be opted into forwarding');
  result.checks.retainedViewerForwarding=true;
  const ordinary = initial.filter(key => !['raw','clip','olderPhoto'].includes(key));
  const ordinaryCards = ordinary.map(key => [key, card(newcomer,key)]);
  const clipRow = page => rows(page).and(page.locator(`[data-clip-id="${clipId}"]`));
  ordinaryCards.push(['clip',clipRow(newcomer)]);
  result.checks.firstGuestCards = Object.fromEntries(await Promise.all(ordinaryCards.map(async ([key, row]) => [
    key, await row.waitFor({timeout:12000}).then(() => true, () => false),
  ])));
  result.order.firstGuestAutoVisible=await order(newcomer,clipId);
  result.checks.firstGuestAutoSampleFromJoinMs=Math.round(performance.now()-firstJoinStarted);
  result.settlement.firstGuestAuto=await measureSettlement(newcomer,initial.filter(key=>key!=='olderPhoto'),
    result.order.firstGuestAutoVisible,['olderPhoto']);
  result.checks.firstGuestAutoSettlementFromJoinMs=Math.round(performance.now()-firstJoinStarted);
  stage='load the older offered photo on the phone';
  result.checks.firstGuestPhoto=await displayPhoto(newcomer,'olderPhoto');
  if (expected==='ordered') await sees(newcomer,'raw');
  result.order.firstGuest=await order(newcomer,clipId);
  result.checks.firstGuestSampleFromJoinMs=Math.round(performance.now()-firstJoinStarted);
  result.checks.firstGuestHasRaw=result.order.firstGuest.includes('raw');
  const relativeOrderDiffers = (actual, target) =>
    JSON.stringify(actual.filter(key=>target.includes(key))) !== JSON.stringify(target.filter(key=>actual.includes(key)));
  result.checks.firstGuestInversion = relativeOrderDiffers(result.order.firstGuest,initial);
  [result.playback.firstGuest,result.settlement.firstGuest]=await Promise.all([
    videoAttempt(newcomer,clipId),measureSettlement(newcomer,initial,result.order.firstGuest),
  ]);

  stage='keep a revised Editor card anchored while a new chat post arrives';
  host.once('dialog',dialog => dialog.accept(words.revised));
  await card(host,'editor').getByRole('button',{name:'Edit',exact:true}).click();
  await sees(host,'revised');
  await post(newcomer,words.latest);
  await Promise.all([sees(host,'latest'),sees(witness,'latest')]);
  result.order.originAfterUpdate=await order(host,clipId);
  assert(JSON.stringify(result.order.originAfterUpdate) === JSON.stringify(afterEdit), 'Origin after update: '+result.order.originAfterUpdate.join(','));

  stage='join a later guest with the newer authenticated photo held back on P2P';
  const delayed=await open({href:invite,mobile:true,delayed:true});
  await roomReady(delayed);
  await wait(delayed,()=>window.heldFreshFeedPhoto.count()>0);
  await Promise.all(afterEdit.filter(key=>!['raw','clip','olderPhoto','recentPhoto'].includes(key)).map(key=>sees(delayed,key)));
  await clipRow(delayed).waitFor();
  await displayPhoto(delayed,'olderPhoto');
  result.playback.delayedGuest=await videoAttempt(delayed,clipId);
  const draft='Draft kept while a delayed photo arrives.';
  const composer=delayed.locator('#chat-text');
  await composer.fill(draft);
  await composer.evaluate(input=>input.setSelectionRange(6,10));
  result.order.beforeDelayedPhoto=await order(delayed,clipId);
  assert(!result.order.beforeDelayedPhoto.includes('recentPhoto'));
  result.checks.photoMessagesHeld=await delayed.evaluate(()=>window.heldFreshFeedPhoto.count());
  const media=await delayed.locator('#clip-player').elementHandle();
  const beforePhoto=await media.evaluate(video=>({time:video.currentTime,playing:!video.paused,source:video.currentSrc}));
  const releaseAt=performance.now();
  await delayed.evaluate(()=>window.heldFreshFeedPhoto.release());
  result.checks.delayedPhoto=await displayPhoto(delayed,'recentPhoto',false);
  result.checks.delayedPhotoVisibleAfterMs=Math.round(performance.now()-releaseAt);
  result.order.delayedGuest=await order(delayed,clipId);
  result.checks.delayedGuestHasRaw=result.order.delayedGuest.includes('raw');
  result.checks.draftSurvivedPhoto=await composer.evaluate((input,text)=>input===document.activeElement &&
    input.value===text && input.selectionStart===6 && input.selectionEnd===10,draft);
  const afterPhoto=await media.evaluate((video,source)=>({time:video.currentTime,playing:!video.paused,
    samePlayer:document.querySelector('#clip-player')===video && video.currentSrc===source}),beforePhoto.source);
  result.playback.delayedPhotoTransition={beforeSeconds:beforePhoto.time,afterSeconds:afterPhoto.time,
    playingBefore:beforePhoto.playing,playingAfter:afterPhoto.playing,samePlayer:afterPhoto.samePlayer};
  result.checks.delayedMediaSurvivedPhoto=beforePhoto.playing && afterPhoto.samePlayer && afterPhoto.time>beforePhoto.time;
  if (expected==='ordered') await sees(delayed,'raw');
  result.settlement.delayedGuest=await measureSettlement(delayed,afterEdit,result.order.delayedGuest);
  result.checks.draftSurvivedSettlement=await composer.evaluate((input,text)=>input===document.activeElement &&
    input.value===text && input.selectionStart===6 && input.selectionEnd===10,draft);

  if (FRESH_FEED_PEER_ONLY==='1') {
    stage='join from one retained viewer after the host and other peers close';
    result.checks.retainedViewerHadPlayableClip=result.playback.firstGuest.framesAndPlayhead;
    for (const page of [host,witness,delayed]) await page.close();
    await wait(newcomer,()=>document.querySelector('#room-people')?.textContent==='1 person in the room');
    const peerOnly=await open({href:invite,mobile:true});
    await roomReady(peerOnly);
    await Promise.all(['first','guest','latest'].map(key=>sees(peerOnly,key)));
    // Signed words and photos can follow the member chat replay. Record each
    // actual displayed row even on a baseline which failed to offer it.
    const recovered = ['recentPhoto','raw','revised','score'];
    if (expected==='ordered') {
      await Promise.all(recovered.map(key=>sees(peerOnly,key)));
      result.checks.retainedPeerPhoto=await displayPhoto(peerOnly,'olderPhoto');
      await clipRow(peerOnly).waitFor();
    } else {
      await Promise.all(recovered.map(key=>card(peerOnly,key).waitFor({state:'visible',timeout:6000}).catch(()=>{})));
    }
    result.order.retainedPeer=await order(peerOnly,clipId);
    result.playback.retainedPeer=await videoAttempt(peerOnly,clipId);
    result.checks.retainedPeerOrderMatch=JSON.stringify(result.order.retainedPeer)===JSON.stringify(afterEdit);
  }

  assert.equal(roomCreations,1);
  result.checks.orderMatchesFirstGuest=result.settlement.firstGuest.matched;
  result.checks.orderMatchesDelayedGuest=result.settlement.delayedGuest.matched;
  result.checks.orderWithoutRawMatchesFirstGuest=
    JSON.stringify(observedKeys(result.order.firstGuest,false))===JSON.stringify(observedKeys(initial,false));
  result.checks.orderWithoutRawMatchesDelayedGuest=
    JSON.stringify(observedKeys(result.order.delayedGuest,false))===JSON.stringify(observedKeys(afterEdit,false));
  result.checks.baselineOrderInversion=result.checks.firstGuestInversion ||
    relativeOrderDiffers(result.order.delayedGuest,afterEdit);
  result.checks.expectedOutcome=expected==='ordered'
    ? result.settlement.firstGuestAuto.matched && result.checks.orderMatchesFirstGuest && result.checks.orderMatchesDelayedGuest &&
      result.playback.firstGuest.framesAndPlayhead && result.playback.firstGuest.didNotAutoplay &&
      result.checks.draftSurvivedPhoto && result.checks.draftSurvivedSettlement && result.checks.delayedMediaSurvivedPhoto &&
      (FRESH_FEED_PEER_ONLY!=='1'||(result.checks.retainedPeerOrderMatch &&
        result.playback.retainedPeer.framesAndPlayhead && result.playback.retainedPeer.didNotAutoplay))
    : result.checks.baselineOrderInversion;
} catch (error) {
  result.errors.push(stage+': '+errorText(error));
  const lastPage=pages.at(-1);
  if (clipId && lastPage && !lastPage.isClosed()) {
    try {result.order.activePageAtFailure=await order(lastPage,clipId);} catch {}
  }
} finally {
  for (const page of [...pages].reverse()) {
    try {
      if (page.isClosed()) continue;
      const leave=page.locator('#leave');
      if (!await leave.isVisible()) continue;
      await leave.click({timeout:4000});
      await wait(page,()=>['board','entry'].includes(document.body.dataset.view),null,4000);
    } catch (error) {result.errors.push('Leave room: '+errorText(error));}
  }
  for (const context of contexts) {
    try { await context.close(); } catch (error) {result.errors.push('Context cleanup: '+errorText(error));}
  }
  try { if (owned) result.checks.browserCleanup=(await owned.close()).passed; }
  catch (error) {result.errors.push('Browser cleanup: '+errorText(error));}
  try { await control?.close(); } catch (error) {result.errors.push('Loopback cleanup: '+errorText(error));}
  result.passed= !result.errors.length && result.checks.browserCleanup===true && result.checks.expectedOutcome===true;
  result.scope='One temporary unlisted generated room on one Mac. The first visitor used the original browser bundle. On the later guest, only delivery of one signed programme photo message was delayed.';
  await writeFile(output,JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify(result));
  if (!result.passed) process.exitCode=1;
}
