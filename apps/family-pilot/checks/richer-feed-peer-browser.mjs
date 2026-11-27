// The signed transcript, authenticated gateway, Editor, peer transport and share UI are real.
// Provider output, the encyclopedia response and public-thumbnail bytes are deterministic fixtures.
import {clickChatPost} from './test-nickname.mjs';
import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {chromium, firefox} from 'playwright';
import {createControlServer} from '../server.mjs';
import {createDeepseekCommentary} from '../deepseek-commentary.mjs';
import {backgroundCard,backgroundSource} from '../background-card.mjs';
import {postProgramme} from './programme-chat-browser-controls.mjs';

const out = process.env.EDITOR_REPORT_DIR;
assert(out?.startsWith('/'), 'Set EDITOR_REPORT_DIR to an absolute private directory.');
await mkdir(out, {recursive:true,mode:0o700});
const chromePath = process.env.PILOT_BROWSER;
const film = 'The Long Field';
const performer = 'Bea Player';
const article = (title, description, extract, file) => ({
  type:'standard',title,description,extract,
  thumbnail:{source:`https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/${file}/330px-${file}`},
});
const filmArticle = article('The Long Field (1998 film)','1998 British drama film',
  'The Long Field is a 1998 British drama film directed by Lee Grey. The review explains what happens next.','Long_Field.webp');
const castArticle = {
  ...article(performer,'British actor',
    'Bea Player is a British actor who has appeared in radio plays and theatre productions. Player trained at a drama school.','Bea_Player.webp'),
  thumbnail:{source:'https://upload.wikimedia.org/wikipedia/en/a/ab/Bea_Player.webp',width:220,height:330},
};
const fixtureImage = await readFile(new URL('../assets/photos/listening-room-960.webp',import.meta.url));
const text = [
  'The lights go down in the hall. The audience settles into their seats as the room goes quiet.',
  'A door closes at the end of the corridor. The footsteps stop and the room falls quiet again.',
  'The train pulls into the station. Its doors open and the passengers step onto the platform.',
  'The passengers are waiting on the platform. A porter walks along the platform and closes the gate.',
];
const headlines = ['The hall goes quiet','A door closes','A train arrives','Waiting on the platform'];
const opinion = 'I think the quiet makes this feel more tense.';
const requestHistory = [], lookups = [], thumbnails = [];
const result = {passed:false,scope:'Local test room, signed fixture transcripts, scripted provider and encyclopedia, real Chrome and Firefox peers',checks:{}};
const check = result.checks;
const control = createControlServer({
  testMode:true,maxPeers:4,iceServers:[],commentaryEditor:true,
  programmeLookup:async ({query}) => ({status:'results',results:[{
    title:query,source:'Synthetic Film Register',url:'https://example.com/film',kind:'programme',
    teams:[],people:[performer],peopleContext:'film cast',dateScope:'1998',
  }],sources:[{name:'Synthetic Film Register',status:'ok'}]}),
  commentaryGenerate:async input => {
    const {transcripts,freshRefs,context} = input;
    const ref = freshRefs.at(-1);
    const fresh = transcripts[ref - 1];
    const index = text.indexOf(fresh.text);
    assert(index >= 0);
    requestHistory.push({index,lookedUp:context.lookedUp,suggest:context.suggest,take:context.take,
      history:context.story.map(post=>post.headline)});
    assert(transcripts.every(part=>typeof part.signature==='string'&&part.signature.length===86));
    const fetchImpl = async (_url, init) => {
      const body = JSON.parse(init.body);
      if (body.messages[0].content.includes('only') && body.messages[1].content.includes('"take"') &&
          body.messages[1].content.includes('"report"')) return providerReply({ok:true});
      const excerpt = JSON.parse(body.messages[1].content).excerpts.find(part => part.text === fresh.text);
      assert(excerpt, 'the provider sees the fresh passage after drama narrows its references');
      return providerReply({kind:'scene',headline:headlines[index],significance:2,text:fresh.text,
        notes:[],evidence:[{ref:excerpt.ref,quote:fresh.text}],...(context.take&&index===0?{take:opinion}:{})});
    };
    const backgroundLookup = async input => {
      lookups.push({term:input.term,role:input.role,year:input.year});
      const summary = input.role === 'film' ? filmArticle : input.role === 'cast' ? castArticle : undefined;
      if (!summary) return;
      const card = backgroundCard(summary,input.term,input);
      assert(card && backgroundSource(card.text)?.picture, 'both signed cards have a vetted picture');
      assert(!card.text.includes('Image reuse:'), 'file preparation must work without a public-domain marker');
      return card;
    };
    return createDeepseekCommentary({apiKey:'fixture',standard:'gist',fetchImpl,
      entailmentCheck:async()=>({supported:true}),takeCheck:async()=>({ok:true}),backgroundLookup})(input);
  },
});
const providerReply = content => new Response(JSON.stringify({
  choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(content)}}],
}), {status:200});
const listen = () => new Promise((resolve,reject) => {
  control.server.once('error',reject);
  control.server.listen(0,'127.0.0.1',resolve);
});
const connected = page => page.waitForFunction(() =>
  /[1-9]\d* chat connections?/u.test(document.querySelector('#chat-status')?.textContent??'')
  && !document.querySelector('#chat-send')?.disabled,null,{timeout:45000});
const story = page => page.locator('#room-timeline > li[data-entry-type="commentary"]');
const background = page => story(page).and(page.locator('[data-background="wikipedia"]'));
const articles = page => background(page).locator('.card-headline');
const findArticle = (page,title) => background(page).filter({has:page.getByText(title,{exact:true})});
const waitReport = (page,heading) => story(page).getByText(heading,{exact:true}).waitFor({timeout:30000});
let chrome, fox, host, viewer, stage = 'launch';
try {
  await listen();
  const base = `http://127.0.0.1:${control.server.address().port}/`;
  chrome = await chromium.launch({headless:true,...(chromePath?{executablePath:chromePath}:{})});
  fox = await firefox.launch({headless:true});
  result.browsers = {sharer:chrome.version(),peer:fox.version()};
  const hostContext = await chrome.newContext({acceptDownloads:true,permissions:['clipboard-read','clipboard-write']});
  const peerContext = await fox.newContext({viewport:{width:440,height:800}});
  const mimeRejected = 'text/html';
  const mountThumbnails = async (context, role) => {
    await context.route(url => ['thumb.wikimedia.org','upload.wikimedia.org'].includes(url.hostname), async route => {
      const request = route.request(), url = new URL(request.url());
      const headers = await request.allHeaders();
      const headersForFixture = {'access-control-allow-origin':'*'};
      const record = {role,host:url.hostname,path:url.pathname,type:request.resourceType(),referrer:headers.referer??null,hasCredentials:!!headers.cookie||!!headers.authorization};
      thumbnails.push(record);
      if (role === 'peer' && url.pathname.includes('Bea_Player')) return route.abort('failed');
      if (role === 'sharer' && url.pathname.includes('Bea_Player') && record.type === 'fetch' &&
          thumbnails.filter(item => item.role === 'sharer' && item.type === 'fetch' && item.path === record.path).length === 1) {
        return route.fulfill({contentType:mimeRejected,headers:headersForFixture,body:'This response is not a picture.'});
      }
      return route.fulfill({contentType:'image/webp',headers:headersForFixture,body:fixtureImage});
    });
  };
  await mountThumbnails(hostContext,'sharer');await mountThumbnails(peerContext,'peer');
  await hostContext.addInitScript(() => {
    const real = performance.now.bind(performance);
    window.__editorClockOffset = 0;
    Object.defineProperty(performance,'now',{value:()=>real()+window.__editorClockOffset});
  });
  host = await hostContext.newPage();viewer = await peerContext.newPage();
  stage = 'open private room';
  await host.goto(base);
  await host.locator('#start-chat').click();
  await host.waitForFunction(()=>!!document.querySelector('#invite-output').value);
  const invitation = await host.locator('#invite-output').inputValue();
  await viewer.goto(base);await viewer.locator('#invite-input').fill(invitation);await viewer.locator('#join').click();
  await connected(viewer);await connected(host);
  check.privatePeersConnected = true;

  stage = 'name a film in chat and publish signed fixture words';
  if (!await host.locator('#room-controls').evaluate(node=>node.open)) await host.locator('#room-controls > summary').click();
  await postProgramme(host,`We’re watching the film ${film}`,film,film);
  await host.locator('#clip-ai-options > summary').click();
  assert(await host.locator('#background-opt-in').isChecked());
  assert(await host.locator('#takes-opt-in').isChecked());
  check.roomSettingsDefaultOn = true;
  await host.evaluate(()=>sameEndPilotTest.enableFixtureEditor());
  const publish = async index => {
    const signed = await host.evaluate(async ({text,start}) => !!(await sameEndPilotTest.publishFixtureTranscript(text,start,start+7000))?.signature,
      {text:text[index],start:5000+index*45000});
    assert(signed);
    await waitReport(host,headlines[index]);await waitReport(viewer,headlines[index]);
  };

  stage = 'receive a pictured programme card and a one-sentence opinion';
  await publish(0);
  const title = filmArticle.title;
  const card = findArticle(viewer,title);
  await card.waitFor();
  await card.locator('img').scrollIntoViewIfNeeded();
  await card.locator('img').evaluate(image=>image.decode());
  assert.equal(await card.locator('img').getAttribute('referrerpolicy'),'no-referrer');
  assert.equal(await card.getByText('Text from Wikipedia. From the programme listing.',{exact:true}).count(),1);
  assert.equal(await card.getByText('Programme excerpt near this card',{exact:true}).count(),1);
  assert.equal(await card.getByRole('link',{name:/Read .*Wikipedia/}).getAttribute('href'),`https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ','_'))}`);
  assert.match(await card.getByRole('link',{name:'Picture credit and licence'}).getAttribute('href'),/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/u);
  assert.equal(await card.getByText(/what happens next/u).count(),0,'film synopsis is excluded');
  assert.equal(await card.locator('[data-action="moment-clip"]').isVisible(),false);
  assert.equal(await card.locator('[data-action="share-editor"]').isVisible(),false);
  const take = story(viewer).and(viewer.locator('[data-hot-take="true"]'));
  await take.waitFor();
  assert.equal(await take.locator('.card-body').textContent(),opinion);
  assert.match(await take.locator('.card-kind').textContent(),/Hot take.*Editor’s opinion/u);
  assert.equal(await take.locator('.card-body').isVisible(),true,'single-sentence opinion stays visible');
  assert.deepEqual(await story(viewer).locator('.card-headline').allTextContents(),
    [headlines[0],'Hot take',title],'the related report introduces its opinion and background');
  await host.locator('#chat-text').fill('Anyone else watching?');
  await clickChatPost(host);
  await viewer.locator('#room-timeline li[data-entry-type=text]').filter({hasText:'Anyone else watching?'}).waitFor();
  assert.equal(await viewer.locator('#room-timeline > li:not([hidden])').first().getAttribute('data-entry-type'),'text',
    'a newer unrelated chat message stays first');
  check.reportAboveRelatedSupplements = true;
  check.programmeAndOpinionArrived = true;
  await viewer.screenshot({path:out+'/richer-feed-peer.png',fullPage:true});

  stage = 'share the signed card and save its credited picture';
  await findArticle(host,title).getByRole('button',{name:'Share',exact:true}).click();
  const dialog = host.locator('dialog.selected-share[open]');
  const prepared = dialog.locator('[data-share-caption]');
  await prepared.waitFor();
  const caption = await prepared.textContent();
  assert.match(caption,/The Long Field is a 1998 British drama film/u);
  assert.match(caption,/Wikipedia \(CC BY-SA 4\.0\) https:\/\/en\.wikipedia\.org\/wiki\//u);
  const route = caption.match(/https?:\/\/\S+$/u)?.[0];
  assert(route);
  assert.equal(new URL(route).search,'');
  assert.match(new URLSearchParams(new URL(route).hash.slice(1)).get('post'),/^ai:[A-Za-z0-9_-]{43}:[A-Za-z0-9_-]{43}$/u);
  assert.equal(thumbnails.filter(request=>request.type==='fetch').length,0,'opening Share has no Wikimedia fetch');
  await dialog.getByRole('button',{name:'Prepare picture',exact:true}).click();
  const downloadPending = host.waitForEvent('download');
  await dialog.getByRole('button',{name:'Save picture',exact:true}).click();
  const download = await downloadPending;
  assert.equal(download.suggestedFilename(),'wikipedia-picture.webp');
  assert.deepEqual(await readFile(await download.path()),fixtureImage);
  await dialog.getByRole('button',{name:'Copy caption with picture credit',exact:true}).click();
  const copied = await host.evaluate(()=>navigator.clipboard.readText());
  assert.match(copied,/Picture credit https:\/\/commons\.wikimedia\.org\/wiki\/File:Long_Field\.webp/u);
  assert(copied.endsWith(route));
  assert.match(copied,/Wikipedia \(CC BY-SA 4\.0\) https:\/\/en\.wikipedia\.org\/wiki\//u);
  check.creditedPictureDownloaded = true;
  await dialog.getByRole('button',{name:'Close',exact:true}).click();
  const newcomer = await peerContext.newPage();
  await newcomer.goto(route);
  await connected(newcomer);
  const target = findArticle(newcomer,title);
  await target.waitFor();
  await target.and(newcomer.locator('[aria-current=true]')).waitFor();
  assert.equal(await target.locator('.card-body').textContent(),await card.locator('.card-body').textContent());
  check.sharedLinkOpenedSignedCard = true;
  await newcomer.close();

  stage = 'pace both supplements';
  await publish(1);
  assert.equal(requestHistory.find(request=>request.index===1).lookedUp,undefined);
  assert.equal(requestHistory.find(request=>request.index===1).take,undefined);
  assert.equal(await background(viewer).count(),1);
  assert(!requestHistory.find(request=>request.index===1).history.includes(title));
  assert(!requestHistory.find(request=>request.index===1).history.includes('Hot take'));
  check.gapsAndStoryIsolation = true;

  stage = 'cast information survives a failed thumbnail';
  await host.evaluate(()=>{window.__editorClockOffset += 181000});
  await publish(2);
  const cast = findArticle(viewer,performer);
  await cast.waitFor();
  await cast.scrollIntoViewIfNeeded();
  await cast.locator('img').waitFor({state:'hidden'});
  const castCaption = cast.locator('.card-body');
  assert.equal(await castCaption.isVisible(),true);
  assert.equal(await cast.getByText('Text from Wikipedia. From the cast listing.',{exact:true}).count(),1);
  assert.equal(await cast.locator('[data-action="moment-clip"]').isVisible(),false);
  assert.deepEqual(lookups,[{term:film,role:'film',year:1998},{term:performer,role:'cast',year:undefined}]);
  check.failedPhotoLeftReadableCastCard = true;
  await viewer.screenshot({path:out+'/richer-feed-photo-fallback.png',fullPage:true});

  stage = 'prepare the exact small original and retain text on a bad response';
  const hostCast = findArticle(host,performer);
  await hostCast.locator('img').scrollIntoViewIfNeeded();
  await hostCast.locator('img').evaluate(image=>image.decode());
  assert.equal(await hostCast.locator('img').getAttribute('src'),castArticle.thumbnail.source);
  await hostCast.getByRole('button',{name:'Share',exact:true}).click();
  await prepared.waitFor();
  const castText = await prepared.textContent();
  const preparePicture = dialog.getByRole('button',{name:'Prepare picture',exact:true});
  const savePicture = dialog.getByRole('button',{name:'Save picture',exact:true});
  await preparePicture.click();
  await dialog.getByRole('status').filter({hasText:'The picture could not load.'}).waitFor();
  assert.equal(await savePicture.isVisible(),false);
  assert.equal(await prepared.textContent(),castText,'a wrong image type keeps the text share usable');
  await preparePicture.click();
  const originalPending = host.waitForEvent('download');
  await savePicture.click();
  assert.deepEqual(await readFile(await (await originalPending).path()),fixtureImage);
  await dialog.getByRole('button',{name:'Copy caption with picture credit',exact:true}).click();
  const castCopied = await host.evaluate(()=>navigator.clipboard.readText());
  assert.match(castCopied,/Wikipedia \(CC BY-SA 4\.0\) https:\/\/en\.wikipedia\.org\/wiki\/Bea_Player/u);
  assert.match(castCopied,/Picture credit https:\/\/en\.wikipedia\.org\/wiki\/File:Bea_Player\.webp/u);
  assert.equal(thumbnails.filter(request=>request.type==='fetch'&&request.host==='upload.wikimedia.org'&&request.path==='/wikipedia/en/a/ab/Bea_Player.webp').length,2);
  await dialog.getByRole('button',{name:'Close',exact:true}).click();
  check.smallOriginalSharedAndUnsupportedResponseKeptText = true;

  stage = 'switch both settings off';
  await host.evaluate(()=>{window.__editorClockOffset += 181000});
  await host.locator('#background-opt-in').uncheck();await host.locator('#takes-opt-in').uncheck();
  await publish(3);
  assert.equal(requestHistory.find(request=>request.index===3).lookedUp,undefined);
  assert.equal(requestHistory.find(request=>request.index===3).take,undefined);
  assert.equal(await articles(viewer).count(),2);
  assert(thumbnails.length>=3&&thumbnails.every(thumbnail=>thumbnail.referrer===null));
  const pictureFetches = thumbnails.filter(thumbnail=>thumbnail.type==='fetch');
  assert.equal(pictureFetches.length,3);
  assert(pictureFetches.every(thumbnail=>!thumbnail.hasCredentials));
  check.optOutAndNoReferrer = true;
  result.passed = true;
} catch (error) {
  result.stage = stage;
  result.failure = String(error.message).replace(/http:\/\/127\.0\.0\.1:[0-9]+\S*/g,'[local room]').slice(0,1000);
  for (const [role,page] of Object.entries({host,viewer})) {
    if (!page) continue;
    result[role] = await page.evaluate(()=>({status:document.querySelector('#commentary-status')?.textContent,
      cards:[...document.querySelectorAll('#room-timeline li[data-entry-type="commentary"]')].map(node=>({
        kind:node.dataset.editorKind,headline:node.querySelector('.card-headline')?.textContent,
        text:node.querySelector('.card-body')?.textContent,
      })),
    })).catch(()=>null);
  }
} finally {
  result.requests = requestHistory;
  result.lookups = lookups;
  result.thumbnails = thumbnails;
  await writeFile(out+'/richer-feed-peer.json',JSON.stringify(result,null,2),{mode:0o600});
  await chrome?.close();await fox?.close();await new Promise(resolve=>control.server.close(resolve));
}
console.log(JSON.stringify({passed:result.passed,checks:check,failure:result.failure}));
process.exitCode = result.passed ? 0 : 1;
