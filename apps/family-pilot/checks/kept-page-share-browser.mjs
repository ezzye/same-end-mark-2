// Native handoffs are observed inside a disposable browser. Intercept external destinations.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {resolve} from 'node:path';
import {build} from 'esbuild';
import {chromium} from 'playwright';

const baseline = process.env.PILOT_SAVED_SHARE_BASELINE_APP;
const appRoot = resolve(baseline ?? '.');
const source = `
import {createPageView} from './src/kept-page-view';
import {createGridView} from './src/grid-view';
import {TEMPLATES} from './src/grid-page';
import {savedReference} from './src/kept-page-share';
import {shortPageLink} from './src/public-room-link';
import {pageContentHash} from './page-manifest.mjs';
window.fixture=async ({owner, fileShare, unlocked=true})=>{
  const room='A'.repeat(22);
  const canvas=document.createElement('canvas');
  canvas.width=320;canvas.height=180;
  const draw=canvas.getContext('2d');
  draw.fillStyle='#172f47';draw.fillRect(0,0,320,180);
  draw.fillStyle='#c8dc85';draw.fillRect(52,47,111,61);
  const photo=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.85));
  const jpeg=new Uint8Array(await photo.arrayBuffer());
  const video=Uint8Array.of(7,2,8,1,8,2,8);
  const assets=new Map();
  const put=async bytes=>{const hash=await pageContentHash(bytes);assets.set(hash,bytes);return hash;};
  const jpegParts=await Promise.all([jpeg.slice(0,200),jpeg.slice(200)].map(put));
  const videoHash=await put(video);
  const photoStory={title:'Earlier still',text:'A green block on the blue test screen.',session:'Sunday',by:'Host',mime:'image/jpeg'};
  const clipStory={title:'Earlier play',text:'One post on the family page',session:'Sunday',by:'Host',mime:'video/mp4'};
  const data={video:clipStory,photo:photoStory,missing:photoStory};
  const entries=Array.from({length:73},(_,i)=>({id:'post-'+i,kind:'text',hash:('0'.repeat(60)+String(i).padStart(4,'0')),kept:false,sessionId:null}));
  for(const [key,kind,parts] of [['video','clip',[videoHash]],['photo','photo',jpegParts],['missing','photo',['c'.repeat(64)]]]) {
    const entry={id:key,kind,hash:{video:'1',photo:'2',missing:'3'}[key].repeat(64),kept:false,sessionId:null,assets:parts};
    if(key==='video')entries.unshift(entry);else entries.push(entry);
  }
  const ref=await savedReference(room,'video');
  const manifest={roomId:room,hash:'7'.repeat(64),entries};
  window.fixtureData={payloads:[],links:0,videoReads:0,clipboard:''};
  const observed=window.fixtureData;
  Object.defineProperty(navigator,'share',{value:async d=>{
    const activation=navigator.userActivation.isActive;
    const item=d.files?.[0];
    observed.payloads.push({activation, keys:Object.keys(d), fileHash:item?await pageContentHash(new Uint8Array(await item.arrayBuffer())):null,
      mime:item?.type, text:d.text, url:d.url});
  }});
  Object.defineProperty(navigator,'canShare',{value:d=>!d.files||fileShare});
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{observed.clipboard=text;}}});
  let livePhoto=false;
  const list=document.querySelector('ol');
  const grid=createGridView({list,template:{...TEMPLATES.standard,posts:entries.length}});
  window.setSharing=value=>{
    unlocked=value;
    document.body.classList.toggle('room-private',!unlocked);
  };
  window.setSharing(unlocked);
  const view=createPageView({roomId:room,list,grid,controls:document.querySelector('aside'),owner,shareAllowed:()=>unlocked,
    postLink:async(r,f)=>{observed.links++;return shortPageLink(location.origin,r,'j'.repeat(43),f);},
    archiveSharedTarget:()=>({reference:owner?ref.slice(0,22):ref,canScroll:()=>true}),archiveOwnWords:()=>false,
    archiveExportAllowed:()=>false,archiveSendAllowed:()=>owner,
    readPost:async id=>new TextEncoder().encode(JSON.stringify(data[id]??{title:'',text:'private chat words',session:'Sunday',by:'Guest'})),
    asset:async hash=>{if(hash===videoHash)observed.videoReads++;return assets.get(hash)??null;},
    held:async()=>new Set(),reachable:()=>true,change:async()=>{},budget:async()=>{},sound(){},muted:()=>true,liveMedia:id=>livePhoto&&id==='photo'});
  await view.update(manifest);
  window.useLivePicture=()=>{
    if(!view.pictureShare.canOpen('photo')||view.pictureShare.canOpen('video'))throw Error('Only a saved picture has a picture action');
    livePhoto=true;
    const row=document.createElement('li');
    row.dataset.livePhoto='';
    const share=document.createElement('button');share.textContent='Share';
    share.onclick=()=>view.pictureShare.open('photo');
    row.append(share);
    view.live(new Map([['photo',row]]));
  };
  window.removeSelected=()=>view.update({...manifest,hash:'8'.repeat(64),entries:entries.filter(entry=>entry.id!=='video')});
  return {ref,videoHash,photoHash:await pageContentHash(jpeg),photoRef:await savedReference(room,'photo'),
    chatRef:await savedReference(room,'post-72'),missingRef:await savedReference(room,'missing')};
};`;
const app = await build({stdin: {contents: source, resolveDir: appRoot}, bundle: true, platform: 'browser', write: false});
const markup = await readFile(resolve(appRoot, 'index.html'), 'utf8');
const styles = [...markup.matchAll(/<style[^>]*>[\s\S]*?<\/style>/g)].map(match => match[0]).join('\n');
const server = createServer((req, res) => {
  if(req.url === '/app.js') {
    res.writeHead(200, {'Content-Type': 'text/javascript'});
    res.end(app.outputFiles[0].contents);
  } else {
    res.writeHead(200, {'Content-Type': 'text/html'});
    res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">' + styles +
      '<body><main><aside></aside><ol id="room-timeline"></ol></main><script src="/app.js"></script>');
  }
});
await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const dialogFor = (page, name) => page.getByRole('dialog', {name, exact: true});
const button = (container, name) => container.getByRole('button', {name, exact: true});
const saved = (page, id) => page.locator(`[data-saved-post="${id}"]`);
const close = dialog => button(dialog, 'Close').click();
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const outcomes = {};
let browser;

function exactLink(raw, ref) {
  const url = new URL(raw);
  assert.equal(url.origin, origin);
  assert.match(url.hash, /^#go=[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\.[a-f0-9]{16}$/);
  assert.equal(url.hash.split('.').at(-1), ref.slice(6, 22));
}
async function screen(profile, run) {
  const phone = profile.fileShare ? {viewport: {width: 393, height: 852}, isMobile: true, hasTouch: true} :
    {viewport: {width: 1280, height: 900}};
  const context = await browser.newContext({...phone, acceptDownloads: true});
  try {
    await context.route(/^https?:/, route => {
      const url = new URL(route.request().url());
      if(url.origin === origin) return route.continue();
      if(['https://wa.me','https://web.whatsapp.com'].includes(url.origin))
        return route.fulfill({contentType: 'text/html', body: '<!doctype html><title>External navigation intercepted</title>'});
      return route.abort();
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.name));
    page.setDefaultTimeout(6000);
    await page.goto(origin);
    const fixture = await page.evaluate(profile => window.fixture(profile), profile);
    await run(page, fixture, context);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}
async function handoff(page, control, count) {
  await control.click();
  await page.waitForFunction(count => fixtureData.payloads.length === count, count);
  return page.evaluate(() => fixtureData.payloads.at(-1));
}

try {
  browser = await chromium.launch({executablePath: process.env.PILOT_BROWSER, headless: true});
  if(baseline) {
    await screen({owner: false, fileShare: true}, async (page, fixture) => {
      assert.equal(await button(saved(page, 'video'), 'Send video').count(), 0);
      await button(saved(page, 'photo'), 'Share post').click();
      const dialog = dialogFor(page, 'Share saved post');
      const link = await handoff(page, button(dialog, 'Share post link'), 1);
      assert.deepEqual(link.keys, ['text','url']);
      exactLink(link.url, fixture.photoRef);
      assert.equal(await button(dialog, 'Share picture').count(), 0);
      assert.equal(await button(dialog, 'Include photo').count(), 0);
      outcomes.baselineReaderHadLinkButNoPictureOrVideoAction = true;
    });
  } else {
    for(const owner of [false, true]) {
      await screen({owner, fileShare: true}, async (page, fixture, context) => {
        const video = saved(page, 'video');
        await page.locator('[data-saved-post="video"][aria-current="true"]').waitFor();
        assert.equal(await video.getAttribute('aria-current'), 'true');
        assert.equal(await video.getAttribute('data-shared-post'), owner ? fixture.ref.slice(0,22) : fixture.ref);
        await button(video, 'Share post link').click();
        const words = dialogFor(page, 'Share post');
        const linkShare = await handoff(page, button(words, 'Share'), 1);
        assert.deepEqual(linkShare.keys, ['text','url']);
        assert(linkShare.text.includes('One post on the family page'));
        exactLink(linkShare.url, fixture.ref);
        assert.equal(await page.evaluate(() => fixtureData.videoReads), 0, 'Sharing a video post link did not fetch video');
        const linksBefore = await page.evaluate(() => fixtureData.links);
        await close(words);
        await button(video, 'Send video').click();
        const videoDialog = dialogFor(page, 'Send video');
        const fileShare = await handoff(page, button(videoDialog, 'Send video'), 2);
        assert.deepEqual(fileShare, {activation: true, keys: ['files'], fileHash: fixture.videoHash, mime: 'video/mp4', text: undefined, url: undefined});
        assert.equal(await page.evaluate(() => fixtureData.links), linksBefore, 'Send video did not mint a room link');
        assert.equal(await videoDialog.locator('[data-social]').count(), 0);
        await close(videoDialog);
        outcomes[owner ? 'ownerVideoFilesOnly' : 'readerVideoFilesOnly'] = true;
        if(owner) return;

        await button(saved(page, 'photo'), 'Share post').click();
        const photoDialog = dialogFor(page, 'Share post');
        const share = button(photoDialog, 'Share picture');
        const picture = await handoff(page, share, 3);
        assert.equal(await photoDialog.locator('.share-actions > button').first().textContent(), 'Share picture');
        assert.equal(await share.getAttribute('class'), 'share-primary');
        assert.equal(picture.activation, true);
        assert.deepEqual(picture.keys, ['files','text']);
        assert.equal(picture.fileHash, fixture.photoHash);
        assert.equal(picture.mime, 'image/jpeg');
        const [title, caption, url] = picture.text.split('\n\n');
        assert.equal(title, 'Earlier still');
        assert.equal(caption, 'A green block on the blue test screen.');
        exactLink(url, fixture.photoRef);
        await button(photoDialog, 'Copy words and link').click();
        assert.equal(await page.evaluate(() => fixtureData.clipboard), picture.text);
        await close(photoDialog);
        outcomes.readerPictureBytesCaptionExactLinkAndActivation = true;
        await page.evaluate(()=>useLivePicture());
        assert(await saved(page,'photo').isHidden());
        await button(page.locator('[data-live-photo]'),'Share').click();
        const fromLive=await handoff(page,button(photoDialog,'Share picture'),4);
        assert.deepEqual(fromLive,picture);
        await close(photoDialog);
        outcomes.liveRowSharesItsSignedPicture=true;

        await button(saved(page, 'missing'), 'Share post').click();
        const missing = dialogFor(page, 'Share post');
        await missing.getByText(/picture is not on this device yet/).waitFor();
        assert.equal(await button(missing, 'Share picture').count(), 0);
        const fallback = await handoff(page, button(missing, 'Share'), 5);
        assert.deepEqual(fallback.keys, ['text','url']);
        exactLink(fallback.url, fixture.missingRef);
        await close(missing);
        outcomes.missingPictureOffersWordsAndExactLink = true;

        await button(saved(page, 'post-72'), 'Share post').click();
        const chat = dialogFor(page, 'Share post');
        const shared = await handoff(page, button(chat, 'Share'), 6);
        assert.equal(shared.text, 'Open this post on Same End.');
        assert.equal(shared.fileHash, null);
        exactLink(shared.url, fixture.chatRef);
        const [popup] = await Promise.all([context.waitForEvent('page'), chat.locator('[data-social="whatsapp"]').click()]);
        await popup.waitForURL(/^https:\/\/wa\.me\//, {waitUntil: 'domcontentloaded'});
        assert.equal(await popup.title(), 'External navigation intercepted');
        assert.equal(new URL(popup.url()).searchParams.get('text'), shared.text + '\n\n' + shared.url);
        await popup.close();
        await close(chat);
        await page.evaluate(() => removeSelected());
        assert.equal(await video.count(), 0);
        outcomes.otherMemberWordsExcludedAndExactWhatsappLink = true;
        outcomes.prunedTargetRemoved = true;
      });
    }

    await screen({owner: false, fileShare: false, unlocked: false}, async (page, fixture) => {
      const sharePhoto = saved(page, 'photo').locator('[data-action="share-saved-post"]');
      const sendVideo = saved(page, 'video').locator('[data-action="send-video"]');
      await sharePhoto.waitFor({state:'attached'});
      await sendVideo.waitFor({state:'attached'});
      assert.equal(await sharePhoto.isVisible(), false);
      assert.equal(await sendVideo.isVisible(), false);
      await sharePhoto.evaluate(element=>element.click());
      await sendVideo.evaluate(element=>element.click());
      assert.equal(await page.locator('dialog[open]').count(), 0);
      assert.equal(await page.evaluate(()=>fixtureData.links+fixtureData.videoReads), 0);
      await page.evaluate(()=>setSharing(true));
      await sharePhoto.click();
      const photo = dialogFor(page, 'Share post');
      const [picture] = await Promise.all([page.waitForEvent('download'), button(photo, 'Download picture').click()]);
      assert.equal(sha(await readFile(await picture.path())), fixture.photoHash);
      await close(photo);
      outcomes.privateKeepsActionsClosedAndConfirmedAccessDownloadsExactPicture = true;
    });

    await screen({owner: false, fileShare: false}, async (page, fixture, context) => {
      await button(saved(page, 'photo'), 'Share post').click();
      const photo = dialogFor(page, 'Share post');
      const [picture] = await Promise.all([page.waitForEvent('download'), button(photo, 'Download picture').click()]);
      assert.equal(sha(await readFile(await picture.path())), fixture.photoHash);
      assert.match(picture.suggestedFilename(), /\.jpg$/);
      assert.equal(await photo.locator('.share-actions > button').first().textContent(), 'Download picture');
      assert(await photo.locator('[data-social]').count() > 0);
      await close(photo);
      outcomes.desktopReaderPictureDownloadVerified = true;

      await button(saved(page, 'video'), 'Send video').click();
      const video = dialogFor(page, 'Send video');
      const [movie] = await Promise.all([page.waitForEvent('download'), button(video, 'Download video').click()]);
      assert.equal(sha(await readFile(await movie.path())), fixture.videoHash);
      assert.match(movie.suggestedFilename(), /\.mp4$/);
      assert.equal(await video.locator('[data-social]').count(), 0);
      assert.deepEqual(await video.locator('[data-private-app]').allTextContents(), ['Open WhatsApp','Open Messages','Open Google Messages']);
      const [popup] = await Promise.all([context.waitForEvent('page'), button(video, 'Open WhatsApp').click()]);
      await popup.waitForURL('https://web.whatsapp.com/', {waitUntil: 'domcontentloaded'});
      assert.equal(await popup.title(), 'External navigation intercepted');
      await popup.close();
      await close(video);
      outcomes.desktopReaderVideoDownloadAndPrivateRouteVerified = true;
    });
  }
  console.log(JSON.stringify({passed:true,baseline:Boolean(baseline),browserVersion:browser.version(),outcomes}));
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
