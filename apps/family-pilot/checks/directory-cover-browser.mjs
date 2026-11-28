// Run after npm run build. Set COVER_REPORT_DIR to a fresh, mode-700 absolute directory.
// Uses native Chrome tab capture of a generated scene and four isolated browser contexts.
// COVER_EXPECTED_RELEASE pins an expressly authorised www.sameend.com run instead of loopback.
import {clickChatPost} from './test-nickname.mjs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {lstat,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {join} from 'node:path';
import {createControlServer} from '../server.mjs';
import {PAGE_ASSETS} from '../photo-assets.mjs';
import {pagesIconPath} from '../scripts/prepare-pages.mjs';
import {ASR_HTTP_ASSETS} from '../asr-assets.mjs';
import {OCR_HTTP_ASSETS} from '../ocr-assets.mjs';
import {launchOwnedBrowser} from './owned-browser.mjs';
import {openRoomSettings} from './room-settings-browser-controls.mjs';

const {
  COVER_REPORT_DIR: output, COVER_EXPECTED_RELEASE: release,
  PILOT_BROWSER: executablePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
} = process.env;
assert(output?.startsWith('/'), 'Set COVER_REPORT_DIR to a private absolute directory');
const stat = await lstat(output);
assert(stat.isDirectory() && stat.uid === process.getuid() && !(stat.mode & 0o077), 'Private report directory required');

const suffix = randomUUID().slice(0,8);
const title = release ? 'Same End preview check · Generated garden '+suffix : 'Nature Watch · Garden birds';
const sourceTitle = 'Same End generated cover verification ' + suffix;
const captureHandle = randomUUID();
const guestWords = 'Private generated chat ' + suffix;
const revisionPattern = /^[A-Za-z0-9_-]{22}$/;
const coverPath = '/api/directory-cover';
const directoryPath = '/api/directory';
const timeout = 35_000;
const report = {startedAt:new Date().toISOString(),mode:release?'public exact release':'local',release:release??null,
  browser:null,checks:{},pictures:[],passed:false};
const network = {blocked:0,nonCoverImageResponses:0,coverWrites:0,requestsForApproval:0,coverReads:0,blockedRequests:[],assetRequests:[]};
const errors = [];

const source = createServer((request,response) => {
  if (request.url !== '/') return response.writeHead(404).end();
  response.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
  response.end(`<!doctype html><title>${sourceTitle}</title>
    <style>html,body,canvas{width:100%;height:100%;margin:0;display:block;overflow:hidden}</style>
    <canvas width="640" height="360"></canvas><script>
      window.coverScene = 1;
      const context = document.querySelector('canvas').getContext('2d');
      let frame = 0;
      setInterval(() => {
        const warm = coverScene === 1;
        for (let y = 0; y < 6; y++) for (let x = 0; x < 8; x++) {
          context.fillStyle = 'hsl(' + ((warm ? 10 : 130) + (x*13+y*7)%30) +
            ' 88% ' + (32+(frame*19+x*13+y*9)%37) + '%)';
          context.fillRect(x*80,y*60,80,60);
        }
        context.fillStyle = warm ? '#b31c12' : '#128317';
        context.fillRect(200,105,240,150);
        context.fillStyle = '#faf9ed';
        context.font = '26px sans-serif';
        context.fillText(warm ? 'Oak garden' : 'Meadow garden',33,310);
        frame++;
      },190);
    </script>`);
});
const listen = async server => {
  await new Promise((resolve,reject) => {
    server.once('error',reject);
    server.listen(0,'127.0.0.1',resolve);
  });
  return 'http://127.0.0.1:' + server.address().port;
};
const save = () => writeFile(join(output,'report.json'),JSON.stringify(report,null,2)+'\n',{mode:0o600});
const card = page => page.locator('#directory-rooms .directory-card')
  .filter({has:page.getByRole('heading',{name:title,exact:true})});
const link = page => card(page).getByRole('link',{name:'Join room',exact:true});
const picture = page => card(page).locator('.directory-room-visual img');
const people = (page,n) => card(page).locator('.directory-room-presence')
  .filter({hasText:new RegExp('\\b'+n+(n===1?' person in the room':' people in the room'))});
const photoSelector = '#room-timeline > li[data-entry-type="programme-still"] img';
const jpegDigest = bytes => createHash('sha256').update(bytes).digest('hex');

let owned, control, origin, controlOrigin, appPath='/app.js', trial, host, mobile, desktop, guest;
let stage = 'setup';
const step = async name => { stage=name; report.stage=name; await save(); };
const statRoom = async () => {
  const response = await fetch(controlOrigin+directoryPath+'?includeAway=1',{headers:{Origin:origin},signal:AbortSignal.timeout(10_000)});
  assert(response.ok,'Directory request failed');
  const data = await response.json();
  assert(!JSON.stringify(data).includes(guestWords),'Private chat text reached the directory');
  return data.rooms.find(room => room.roomId === trial?.roomId);
};
const readCover = (revision,init) => fetch(
  controlOrigin+coverPath+'?'+new URLSearchParams({roomId:trial.roomId,revision}),
  {headers:{Origin:origin},signal:AbortSignal.timeout(10_000),...init},
);
const markCapture = () => {
  const capture = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getDisplayMedia = async options => {
    const stream = await capture(options);
    window.coverCaptureTrack = stream.getVideoTracks()[0];
    return stream;
  };
};
const attached = (page,sourceOrigin) => page.waitForFunction(({captureHandle,sourceOrigin})=>{
  const track = window.coverCaptureTrack;
  const handle = track?.getCaptureHandle?.();
  return track?.readyState === 'live' && track.getSettings().displaySurface === 'browser' &&
    handle?.handle === captureHandle && handle?.origin === sourceOrigin;
},{captureHandle,sourceOrigin},{timeout});

async function screenshot(page,name) {
  const options = {path:join(output,name+'.png'),animations:'disabled'};
  if (release) await card(page).screenshot(options);
  else {
    await card(page).scrollIntoViewIfNeeded();
    await page.screenshot(options);
  }
}
function watchImageBlobs() {
  window.coverImageBlobs = new Map();
  const create = URL.createObjectURL.bind(URL);
  const revoke = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = value => {
    const url = create(value);
    if (value instanceof Blob && value.type==='image/jpeg') window.coverImageBlobs.set(url,value);
    return url;
  };
  URL.revokeObjectURL = url => {
    window.coverImageBlobs.delete(url);
    return revoke(url);
  };
}
async function assertRelease(page) {
  if (release) assert.equal(await page.locator('meta[name="same-end-source-commit"]').getAttribute('content'),
    release,'Browser page is not the requested release');
}
async function cardLayout(page,expectedWidth) {
  const layout = await card(page).evaluate(card => {
    const box = card.getBoundingClientRect();
    const title = card.querySelector('h3')?.getBoundingClientRect();
    const link = card.querySelector('a.directory-join')?.getBoundingClientRect();
    return {
      width:window.innerWidth,
      bodyScrollWidth:document.documentElement.scrollWidth,
      cardLeft:box.left,cardRight:box.right,
      titleWidth:title?.width ?? 0,
      joinWidth:link?.width ?? 0,joinHeight:link?.height ?? 0,
    };
  });
  assert.equal(layout.width,expectedWidth);
  assert(layout.bodyScrollWidth <= expectedWidth+1 && layout.cardLeft >= 0 &&
    layout.cardRight <= expectedWidth+1,'Home has horizontal overflow');
  assert(layout.titleWidth > 0,'Title has no readable layout');
  assert(layout.joinWidth >= 24 && layout.joinHeight >= 24,'Join action has a small target');
  return {width:layout.width,joinWidth:layout.joinWidth,joinHeight:layout.joinHeight};
}
async function pageFor(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(timeout);
  await page.addInitScript(watchImageBlobs);
  page.on('pageerror',error=>errors.push(error.name));
  page.on('response',response=>{
    if (/^image\/(jpeg|webp|png)/i.test(response.headers()['content-type'] || '')) {
      const path = new URL(response.url()).pathname;
      if (path !== coverPath && !Object.hasOwn(PAGE_ASSETS,path)) network.nonCoverImageResponses++;
    }
  });
  await page.route('**/*',async route=>{
    const request = route.request();
    const url = new URL(request.url());
    if (['blob:','data:'].includes(url.protocol)) return route.continue();
    const controlPaths = ['/api/config','/api/page','/api/socket-ticket',directoryPath,coverPath];
    const publicShellAsset = release && url.pathname===pagesIconPath && !url.search;
    const toolAsset = publicShellAsset || Object.hasOwn(ASR_HTTP_ASSETS,url.pathname) || Object.hasOwn(OCR_HTTP_ASSETS,url.pathname) ||
      /^\/rendition\/small-video-[a-f0-9]{16}\.js$/.test(url.pathname);
    const staticAsset = request.method()==='GET' && url.origin===origin &&
      (['/',appPath].includes(url.pathname) || Object.hasOwn(PAGE_ASSETS,url.pathname) || toolAsset);
    const controls = url.origin === controlOrigin && controlPaths.includes(url.pathname);
    if (release && controls && url.pathname === coverPath && request.method()==='GET' &&
        url.searchParams.get('roomId')!==trial?.roomId) return route.abort();
    const allowed = staticAsset || controls;
    if (!allowed) {
      network.blocked++;
      const localPath = /^\/[a-z-]+(?:\/[a-z-]+){0,2}$/.test(url.pathname);
      network.blockedRequests.push({stage,method:request.method(),type:request.resourceType(),
        reason:!([origin,controlOrigin].includes(url.origin))?'external origin':localPath?url.pathname:'unexpected local path'});
      return route.abort();
    }
    if (toolAsset && !network.assetRequests.includes(url.pathname)) network.assetRequests.push(url.pathname);
    if (request.method() === 'POST' && url.pathname === directoryPath &&
      ['request','status'].includes(request.postDataJSON()?.action)) network.requestsForApproval++;
    if (url.pathname === coverPath && request.method() === 'POST') network.coverWrites++;
    if (url.pathname === coverPath && request.method() === 'GET') {
      network.coverReads++;
      const headers = await request.allHeaders();
      if (Object.hasOwn(headers,'cookie') || Object.hasOwn(headers,'referer')) {
        network.blocked++;
        network.blockedRequests.push({stage,method:request.method(),reason:'cover request included cookies or referrer'});
        return route.abort();
      }
    }
    return route.continue();
  });
  return page;
}
async function coverOn(page,scene,previous=null) {
  await page.bringToFront();
  await page.waitForFunction(({previous,scene,title})=>{
    const currentCard = [...document.querySelectorAll('#directory-rooms .directory-card')]
      .find(card=>card.querySelector('h3')?.textContent===title);
    const img = currentCard?.querySelector('.directory-room-visual img');
    if (!img?.complete || !img.naturalWidth || !img.currentSrc.startsWith('blob:') ||
        img.currentSrc===previous) return false;
    // Tie each preview to the intended native capture using its pixels.
    const pixel = document.createElement('canvas');
    pixel.width=1;
    pixel.height=1;
    const context=pixel.getContext('2d');
    context.drawImage(img,img.naturalWidth/2,img.naturalHeight/2,1,1,0,0,1,1);
    const [r,g,b]=context.getImageData(0,0,1,1).data;
    return scene===1 ? r > g+35 && r > b+35 : g > r+35 && g > b+35;
  },{previous,scene,title},{timeout:145_000,polling:300});
  assert.equal(await picture(page).count(),1,'Multiple Home previews for one room');
  assert.equal(await picture(page).getAttribute('alt'),'','Decorative preview needs empty alt text');
  const displayed = await imageDetails(picture(page));
  const {src,width,height} = displayed;
  const {coverRevision:revision} = await statRoom();
  assert.match(revision,revisionPattern);
  assert(width > 0 && width <= 320 && height > 0 && height <= 240,'Unexpected public JPEG dimensions');
  const response = await readCover(revision);
  assert.equal(response.status,200);
  assert.equal(response.headers.get('content-type'),'image/jpeg');
  assert.match(response.headers.get('cache-control'),/\bno-store\b/);
  const jpeg = new Uint8Array(await response.arrayBuffer());
  assert.deepEqual([...jpeg.slice(0,2)],[0xff,0xd8]);
  assert(jpeg.length <= 32*1024,'Home JPEG exceeded the size limit');
  const digest = jpegDigest(jpeg);
  assert.equal(displayed.digest,digest,'The Home image did not match the advertised directory revision');
  report.pictures.push({scene,width,height,bytes:jpeg.length,digest});
  return {revision,digest,width,height,src};
}
const imageDetails = locator => locator.evaluate(async img=>{
  const jpeg=window.coverImageBlobs.get(img.currentSrc);
  if (!jpeg) throw Error('Rendered JPEG was not observed as a browser blob');
  const data=await jpeg.arrayBuffer();
  const hash=await crypto.subtle.digest('SHA-256',data);
  const digest=Array.from(new Uint8Array(hash),value=>value.toString(16).padStart(2,'0')).join('');
  return {src:img.currentSrc,digest,width:img.naturalWidth,height:img.naturalHeight,bytes:data.byteLength};
});
async function renderedProgrammePhoto(page) {
  await page.waitForFunction(photoSelector=>{
    return [...document.querySelectorAll(photoSelector)].some(img =>
      img.complete && img.naturalWidth > 0 && img.currentSrc.startsWith('blob:'));
  },photoSelector,{timeout:60_000,polling:300});
  const img = page.locator(photoSelector).filter({visible:true}).first();
  return imageDetails(img);
}

try {
  if (release) {
    origin = 'https://www.sameend.com';
    const response = await fetch(origin+'/manifest.json',{cache:'no-store',signal:AbortSignal.timeout(12_000)});
    assert(response.ok,'Live manifest could not be fetched');
    const manifest = await response.json();
    assert.equal(manifest.sourceCommit,release,'Live manifest is not the requested release');
    assert.match(manifest.controlOrigin,/^https:\/\/[a-z0-9-]+\.lambda-url\.[a-z0-9-]+\.on\.aws$/,
      'Live control origin was not in the expected form');
    assert.match(manifest.appPath,/^\/app-[a-f0-9]{16}\.js$/);
    const icons = manifest.assets.filter(asset=>asset.path===pagesIconPath);
    assert.equal(icons.length,1,'Live manifest must list the pinned favicon once');
    assert.equal(icons[0].sha256,PAGE_ASSETS['/favicon.ico'].sha256,'Live favicon must match the pinned asset');
    assert.equal(icons[0].bytes,PAGE_ASSETS['/favicon.ico'].bytes,'Live favicon size must match the pinned asset');
    controlOrigin = manifest.controlOrigin;
    appPath = manifest.appPath;
  } else {
    control = createControlServer({testMode:true,iceServers:[],stateFile:''});
    origin = controlOrigin = await listen(control.server);
    const bundle = await fetch(origin+appPath,{signal:AbortSignal.timeout(5_000)});
    assert(bundle.ok,'Build the local family-pilot bundle before running the browser check');
    await bundle.body.cancel();
  }
  const sourceOrigin = await listen(source);
  const version = process.env.PILOT_BROWSER_VERSION || execFileSync(executablePath,['--version'],{
    encoding:'utf8',timeout:12_000,stdio:['ignore','pipe','pipe'],
  }).trim().split(/\s+/).at(-1);
  await step('launch isolated profiles and generated source tab');
  owned = await launchOwnedBrowser({
    executablePath,version,label:'directory-cover',headless:false,
    args:['--auto-select-tab-capture-source-by-title='+sourceTitle,'--allow-loopback-in-peer-connection',
      '--disable-features=WebRtcHideLocalIpsWithMdns','--disable-renderer-backgrounding',
      '--disable-background-timer-throttling'],
  });
  report.browser = owned.browser.version();
  const ownerContext = owned.browser.contexts()[0];
  const sourcePage = await ownerContext.newPage();
  await sourcePage.goto(sourceOrigin);
  await sourcePage.evaluate(({captureHandle,origin})=>{
    navigator.mediaDevices.setCaptureHandleConfig({handle:captureHandle,permittedOrigins:[origin],exposeOrigin:true});
  },{captureHandle,origin});

  const [mobileContext,desktopContext,guestContext] = await Promise.all([
    owned.browser.newContext({viewport:{width:390,height:820},deviceScaleFactor:2,
      isMobile:true,hasTouch:true,serviceWorkers:'block'}),
    owned.browser.newContext({viewport:{width:1366,height:900},serviceWorkers:'block'}),
    owned.browser.newContext({viewport:{width:1024,height:768},serviceWorkers:'block'}),
  ]);
  [host,mobile,desktop,guest] = await Promise.all([ownerContext,mobileContext,desktopContext,guestContext].map(pageFor));
  await host.addInitScript(markCapture);
  await host.goto(origin);
  await assertRelease(host);
  await host.bringToFront();
  await step('start a listed room from a native synthetic tab');
  await host.locator('#entry-room-name').fill(title);
  await host.getByText('Hosting settings',{exact:true}).click();
  await host.locator('#entry-public').check();
  await host.locator('#entry-cover').waitFor();
  assert(await host.locator('#entry-cover').isChecked(),'New listed room should enable its disclosed preview');
  // Give the public trial its synthetic label before it ever appears to visitors.
  if (release) await host.locator('#entry-public').uncheck();
  for (const id of ['entry-transcript','entry-commentary','entry-captions','entry-score','entry-cloud']) {
    await host.locator('#'+id).uncheck();
  }
  const created = host.waitForResponse(response=>response.request().method()==='POST' &&
    new URL(response.url()).pathname==='/api/page' && response.request().postDataJSON()?.action==='open' && response.ok(),{timeout});
  await host.locator('#share-create').click();
  const {roomId,hostToken} = await (await created).json();
  trial = {roomId,hostToken};
  await attached(host,sourceOrigin);
  await host.waitForFunction(()=>!!document.querySelector('#invite-output')?.value,null,{timeout});
  const invitation = await host.locator('#invite-output').inputValue();
  await openRoomSettings(host,'#directory-host');
  const form = host.locator('#directory-listing');
  if (release) {
    assert.equal(await statRoom(),undefined,'The public trial appeared before its synthetic label was set');
    await form.locator('[name=listed]').check();
    await form.locator('[name=cover]').check();
    await form.locator('[name=description]').fill('Temporary Same End preview check using an original generated scene.');
    await form.locator('[name=host]').fill('Same End test');
  } else {
    await host.waitForFunction(()=>document.querySelector('#directory-listing [name=cover]')?.checked &&
      !document.querySelector('#directory-save')?.disabled,null,{timeout});
  }
  await form.locator('[name=title]').fill(title);
  await host.locator('#directory-save').click();
  report.checks.nativeTabCaptureAndCoverDisclosed = true;

  await step('inspect the fresh text card at phone and desktop widths');
  await Promise.all([mobile.goto(origin),desktop.goto(origin)]);
  await Promise.all([mobile,desktop].map(page=>page.locator('#se-tabs [data-tab=home]').click()));
  await mobile.bringToFront();
  for (const [page,width,name] of [[mobile,390,'01-mobile-fresh'],[desktop,1366,'02-desktop-fresh']]) {
    await assertRelease(page);
    await card(page).getByRole('heading',{name:title,exact:true}).waitFor();
    await people(page,1).waitFor();
    assert.equal(await card(page).count(),1);
    assert.equal(await card(page).locator('img').count(),0,'A fresh room displayed a photo before the feed had one');
    assert.equal(await page.locator('#session-panel').isVisible(),false,'Browsing Home took a seat');
    report.checks[name]=await cardLayout(page,width);
    await screenshot(page,name);
  }
  assert.equal((await statRoom()).coverRevision,undefined);
  assert.equal(network.coverWrites,0,'A Home cover was uploaded before an approved programme still existed');
  const publicUrl = new URL(await link(mobile).getAttribute('href'));
  assert.equal(publicUrl.origin,origin);
  assert.equal(publicUrl.hash,'');
  assert.deepEqual([...publicUrl.searchParams],[['publicRoom',roomId]]);
  assert.equal(await card(mobile).locator('form').count(),0);
  await mobile.bringToFront();
  await link(mobile).focus();
  await link(mobile).evaluate(node=>{window.coverFocusedLink=node});
  report.checks.homeIsTextOnlyAndDoesNotJoin = true;

  await step('decode the first captured cover on Home');
  const first = await coverOn(mobile,1);
  assert.equal((await statRoom()).coverRevision,first.revision);
  assert(await mobile.evaluate(()=>document.activeElement===window.coverFocusedLink &&
    window.coverFocusedLink.isConnected),'Cover update replaced the keyboard focus target');
  await screenshot(mobile,'03-mobile-first-photo');
  report.checks.firstPhotoAppearedWithoutLosingFocus = true;
  // Let the real capture scheduler choose and publish the next visually different still.
  await sourcePage.evaluate(()=>{window.coverScene=2});

  await step('join through the public route and decode the full peer photo');
  await guest.goto(publicUrl.href);
  await assertRelease(guest);
  await guest.waitForFunction(()=>document.querySelector('#chat-status')?.textContent.includes('1 chat connection') &&
    !document.querySelector('#chat-send')?.disabled,null,{timeout});
  await guest.locator('#chat-text').fill(guestWords);
  await clickChatPost(guest);
  await host.locator('#room-timeline').getByText(guestWords,{exact:true}).waitFor();
  await guest.bringToFront();
  const full = await renderedProgrammePhoto(guest);
  assert(full.digest!==first.digest && full.width>=first.width && full.height>=first.height,
    'Expected a separately encoded small Home image and a full-size in-room peer image');
  assert.equal(network.nonCoverImageResponses,0);
  assert.equal(network.requestsForApproval,0);
  report.checks.fullPhotoDeliveredPeerToPeer = {width:full.width,height:full.height,bytes:full.bytes};

  await step('verify live participation and replacement on the same Home card');
  await mobile.bringToFront();
  await people(mobile,2).waitFor();
  assert(await mobile.evaluate(()=>document.activeElement===window.coverFocusedLink &&
    window.coverFocusedLink.isConnected),'Headcount refresh replaced the focused action');
  const second = await coverOn(mobile,2,first.src);
  assert.notEqual(second.digest,first.digest);
  assert.equal((await statRoom()).coverRevision,second.revision);
  assert.equal((await readCover(first.revision)).status,404,'Previous public JPEG is still accessible');
  assert(await mobile.evaluate(()=>document.activeElement===window.coverFocusedLink &&
    window.coverFocusedLink.isConnected),'Replacement JPEG disrupted keyboard focus');
  await screenshot(mobile,'04-mobile-replacement-photo');
  await desktop.bringToFront();
  await people(desktop,2).waitFor();
  await picture(desktop).waitFor();
  await cardLayout(desktop,1366);
  await screenshot(desktop,'05-desktop-replacement-photo');
  report.checks.headcountAndLatestPhotoUpdatedInPlace = true;

  await step('close the host tab and check the remaining guest and public card');
  await host.close();
  await mobile.bringToFront();
  await card(mobile).locator('.directory-room-badge').filter({hasText:/^Earlier$/}).waitFor();
  await people(mobile,1).waitFor();
  await link(mobile).waitFor(); // A connected holder can serve the lasting room while its owner is away.
  assert.equal((await readCover(second.revision)).status,200,'Host away unexpectedly withdrew the listed cover');
  await picture(mobile).waitFor();
  assert.equal((await imageDetails(picture(mobile))).digest,second.digest);
  assert(await guest.locator('#session-panel').isVisible(),'Remaining guest lost access to their room');
  await screenshot(mobile,'06-mobile-host-away');
  report.checks.holderKeepsCoverAndActualHeadcount = true;

  await step('return in the host profile and unlist the room');
  host = await pageFor(ownerContext);
  await host.goto(origin);
  await assertRelease(host);
  await host.bringToFront();
  await host.locator('#lasting-pages > summary').click();
  await host.locator('#page-return').click();
  await host.waitForFunction(()=>!!document.querySelector('#invite-output')?.value,null,{timeout});
  assert.equal(await host.locator('#invite-output').inputValue(),invitation);
  await openRoomSettings(host,'#directory-host');
  await host.locator('#directory-unlist').click();
  await mobile.bringToFront();
  await card(mobile).waitFor({state:'detached'});
  assert.equal(await statRoom(),undefined);
  assert.equal((await readCover(second.revision)).status,404,'Unlisting left the prior cover accessible');
  const cold = await pageFor(mobileContext);
  await cold.goto(publicUrl.href);
  await assertRelease(cold);
  await cold.locator('#directory-status').filter({hasText:/no longer listed|unavailable/i}).waitFor();
  assert.equal(await cold.locator('#session-panel').isVisible(),false);
  report.checks.unlistingRemovesCardCoverAndPublicEntry = true;
  assert.equal(network.blocked,0,'The browser attempted unexpected HTTP requests');
  assert.equal(network.nonCoverImageResponses,0);
  assert.equal(network.requestsForApproval,0);
  assert(network.coverWrites >= 2,'Expected uploads through the host publication flow');
  assert(network.coverReads >= 2,'Expected visitors to fetch successive public previews');
  assert.deepEqual(errors,[],'A browser page reported unexpected errors');
  report.checks.httpWasRestrictedToMetadataStaticAssetsAndSmallCovers = true;
  await host.locator('#leave').click();
  report.passed=true;
} catch(error) {
  report.failure = {
    stage,kind:error.name,
    detail:String(error.message).split('\n')[0].replace(/https?:\/\/\S+/g,'[url]')
      .replace(/[A-Za-z0-9_-]{22,}/g,'[value]').slice(0,200),
  };
  if (mobile && !mobile.isClosed()) {
    const shot = release ? card(mobile) : mobile;
    await shot.screenshot({path:join(output,'failure-mobile.png'),timeout:5_000}).catch(()=>{});
  }
} finally {
  report.network=network;
  report.pageErrors=errors;
  if (trial) {
    if (!report.checks.unlistingRemovesCardCoverAndPublicEntry) {
      await fetch(controlOrigin+directoryPath,{
        method:'POST',headers:{'Content-Type':'application/json',Origin:origin},
        body:JSON.stringify({action:'listing',listed:false,...trial}),signal:AbortSignal.timeout(10_000),
      }).then(response=>response.body?.cancel()).catch(()=>{});
    }
    try { report.trialWithdrawn = !(await statRoom()); }
    catch { report.trialWithdrawn = false; }
  }
  report.cleanup = owned ? (await owned.close().catch(()=>({}))).passed===true : null;
  await Promise.all([control?.server,source].filter(Boolean).map(server=>new Promise(resolve=>server.close(resolve))));
  report.finishedAt=new Date().toISOString();
  report.passed=report.passed && report.cleanup===true && report.trialWithdrawn===true;
  await save();
  console.log(JSON.stringify({passed:report.passed,checks:Object.keys(report.checks),failure:report.failure,cleanup:report.cleanup}));
  process.exitCode=report.passed?0:1;
}
