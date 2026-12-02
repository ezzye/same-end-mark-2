// Run after npm run build. This uses two separate Chrome processes and synthetic text only.
// EXPECTED_SOURCE_COMMIT=<sha> node checks/join-requests-browser.mjs --published
import {clickChatPost} from './test-nickname.mjs';
import {freshInvitation} from './fresh-invitation-browser.mjs';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {isAbsolute,join} from 'node:path';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';
import {openRoomSettings} from './room-settings-browser-controls.mjs';

const published = process.argv.includes('--published');
const expectedCommit = process.env.EXPECTED_SOURCE_COMMIT;
const screenshots = process.env.JOIN_REQUEST_SCREENSHOTS;
assert.ok(!screenshots || isAbsolute(screenshots),'Screenshot directory must be an absolute path');
const service = published ? null : createControlServer({testMode:true,iceServers:[]});
const report = {published,passed:false,checked:[],mobile:{}};
const title = 'Release check '+randomUUID().slice(0,12);
const launch = {headless:true,...(process.env.PILOT_BROWSER
  ? {executablePath:process.env.PILOT_BROWSER} : {channel:'chrome'})};
const text = (locator,words) => locator.getByText(words,{exact:true});
const eventually = {timeout:25_000};
const immediate = {timeout:6_000};
let stage;
function begin(label) {
  stage = label;
  process.stderr.write(label+'\n');
}
let hostBrowser, guestBrowser, hostServer, guestServer, owner, host, makePage, roomId;
const closeAudit={host:{},guest:{}}, exits={};
function trackServer(label,server){
  const process=server.process(),record=closeAudit[label];
  record.pid=process.pid;record.launchedAt=Date.now();
  exits[label]=new Promise(resolve=>{
    const done=(code,signal)=>{if(record.exitedAt)return;Object.assign(record,{exitedAt:Date.now(),exitCode:code,signal});resolve();};
    process.once('exit',done);
    if(process.exitCode!==null||process.signalCode!==null)done(process.exitCode,process.signalCode);
  });
}
async function closeServer(label,server){
  if(!server)return;const record=closeAudit[label];record.closeStartedAt=Date.now();
  // Do not wait for Playwright's close promise after its exact owned process has exited.
  // Attach its rejection handler immediately and prove exit with the listener installed at launch.
  const closing=server.close().then(()=>{record.closeResolvedAt=Date.now()},()=>{record.closeRejectedAt=Date.now()});
  try{await finishClose(label,()=>exits[label],30_000)}catch(error){
    record.forcedAt=Date.now();void server.kill().catch(()=>{});
    try{await finishClose(label+' forced exit',()=>exits[label],5_000)}catch{record.exitUnverified=true}
    throw error;
  }
  void closing;
}


function pendingCard(page) {
  return page.locator('#directory-pending .directory-card').filter({has:page.getByRole('heading',{name:title,exact:true})});
}

async function ask(page,name,note='',prefilled=false) {
  const card = page.locator('#directory-rooms .directory-room-card')
    .filter({has:page.getByRole('heading',{name:title,exact:true})});
  await card.waitFor(eventually);
  assert.equal(await card.locator('a.directory-join').count(),0,'A request room offers no direct directory link');
  await card.getByRole('button',{name:/^Ask to (join|follow)$/,exact:true}).click();
  const nickname = card.getByLabel('Your nickname');
  await nickname.waitFor(eventually);
  if(prefilled) assert.equal(await nickname.inputValue(),name,'The form starts with the saved nickname');
  else await nickname.fill(name);
  if(note) await card.getByLabel('A note or how to reach you (optional)').fill(note);
  await card.getByRole('button',{name:'Send to the host',exact:true}).click();
  await card.getByRole('button',{name:'Asked to follow',exact:true}).waitFor(eventually);
  assert.ok(await card.getByRole('button',{name:'Asked to follow',exact:true}).isDisabled());
  await text(pendingCard(page),'Waiting for the host.').waitFor(eventually);
}

function requestCard(page,name) {
  return page.locator('#directory-requests article.join-request')
    .filter({has:page.getByRole('heading',{name,exact:true})});
}

async function chat(from,to,message) {
  await from.locator('#chat-text').fill(message);
  await clickChatPost(from);
  await text(to.locator('#room-timeline'),message).first().waitFor(eventually);
}

async function mobileReadability(page,theme,includeCard=false) {
  await page.waitForFunction(value=>document.body.dataset.theme===value,theme);
  if (!includeCard) await page.evaluate(()=>window.scrollTo(0,0));
  const measure = await page.evaluate(cardMeasurements=>{
    const notice = document.getElementById('room-join-requests');
    const title = document.getElementById('unified-room-name').getBoundingClientRect();
    const box = notice.getBoundingClientRect();
    const luminance = value=>{
      const rgb = value.match(/[\d.]+/g).slice(0,3).map(c=>Number(c)/255)
        .map(c=>c<=0.04045 ? c/12.92 : ((c+0.055)/1.055)**2.4);
      return 0.2126*rgb[0]+0.7152*rgb[1]+0.0722*rgb[2];
    };
    const contrast = (foreground,background)=>{
      const [light,dark] = [luminance(foreground),luminance(background)].sort((a,b)=>b-a);
      return Number(((light+0.05)/(dark+0.05)).toFixed(2));
    };
    if(cardMeasurements){
      const card = document.querySelector('#directory-requests .join-request[data-join-request="pending"]');
      const background = getComputedStyle(card).backgroundColor;
      const children = [...card.querySelectorAll(':scope > h3, :scope > p, :scope > button, summary')];
      const ratios = children.map(element=>{
        const style = getComputedStyle(element);
        return contrast(style.color,style.backgroundColor==='rgba(0, 0, 0, 0)' ? background : style.backgroundColor);
      });
      return {minimumCardContrast:Math.min(...ratios),cardWidth:Math.round(card.getBoundingClientRect().width)};
    }
    const style = getComputedStyle(notice);
    return {
      belowTitle:box.top>=title.bottom,
      withinViewport:box.left>=0 && box.right<=innerWidth && box.bottom<=innerHeight,
      buttonWidth:Math.round(box.width),
      buttonHeight:Math.round(box.height),
      contrast:contrast(style.color,style.backgroundColor),
    };
  },includeCard);
  Object.assign(report.mobile[theme] ??= {},measure);
  if (includeCard) {
    assert.ok(measure.cardWidth>0 && measure.cardWidth<=390 && measure.minimumCardContrast>=4.5,
      'All visible pending-card text meets 4.5:1 contrast');
  } else {
    assert.ok(measure.belowTitle && measure.withinViewport && measure.buttonWidth>0 && measure.buttonHeight>=44);
    assert.ok(measure.contrast>=4.5,'The request notice meets 4.5:1 contrast');
  }
  if (screenshots) {
    // Capture only the fixture's header or pending cards. No invitation or other room can enter these crops.
    const subject = page.locator(includeCard ? '#directory-requests' : '.se-room-head');
    const name = 'join-requests-'+(includeCard?'cards':'notice')+'-'+theme+'.png';
    await subject.screenshot({path:join(screenshots,name),timeout:8_000});
  }
}

function safeFailure(error) {
  const message = String(error?.message || error);
  if(message.includes('Timeout')) return message.split('\n')[0].slice(0,150);
  // Playwright call logs and mismatch values can carry fixture credentials.
  return /^[^\r\n]+$/.test(message) && !/[a-zA-Z0-9_-]{22,}/.test(message)
    ? message.slice(0,150) : error?.name || 'Error';
}

async function finishClose(label,close,ms=10000) {
  const timeout = Promise.withResolvers();
  const timer = setTimeout(()=>timeout.reject(new Error(label+' did not close')),ms);
  try {
    await Promise.race([close(),timeout.promise]);
  } finally {
    clearTimeout(timer);
  }
}

async function cleanUp() {
  if (!roomId) return;
  // Closing the active owner tab releases its session. Delete using its same fresh owner profile.
  await host.close();
  const page = await makePage(owner);
  await page.locator('header [data-view-target="entry"]').click();
  await page.locator('#saved-pages').waitFor(eventually);
  const option = page.locator('#saved-pages option');
  assert.equal(await option.count(),1,'Fresh profile should own exactly one fixture room');
  const match = await option.evaluate((element,expected)=>element.value===expected.roomId && element.textContent===expected.title,{roomId,title});
  assert.ok(match,'The saved page must be the exact created fixture');
  await page.selectOption('#saved-pages',roomId);
  await Promise.all([
    page.waitForEvent('dialog').then(async dialog=>{
      const matches = dialog.type()==='confirm' && dialog.message().includes(title);
      await (matches ? dialog.accept() : dialog.dismiss());
      assert.ok(matches,'Deletion dialog must name the exact fixture');
    }),
    page.locator('#page-delete').click(),
  ]);
  await option.waitFor({state:'detached',...eventually});
  const observer = await makePage(await guestBrowser.newContext({serviceWorkers:'block'}));
  await observer.waitForFunction(()=>{
    return !document.querySelector('#directory-status')?.textContent.includes('Loading rooms') &&
      /listed|right now/.test(document.querySelector('#directory-status')?.textContent||'');
  });
  assert.equal(await observer.locator('#directory-rooms').getByRole('heading',{name:title,exact:true}).count(),0);
  report.checked.push('Deleted the exact synthetic page and verified its listing disappeared.');
}

try {
  begin('start coordinator');
  if (service) await new Promise((resolve,reject)=>service.server.once('error',reject).listen(0,'127.0.0.1',resolve));
  const origin = service ? 'http://127.0.0.1:'+service.server.address().port : 'https://www.sameend.com';
  const allowed = new Set([origin]);
  if (published) {
    assert.match(expectedCommit||'',/^[a-f0-9]{40}$/,'Set EXPECTED_SOURCE_COMMIT to the verified release SHA');
    const response = await fetch(origin+'/manifest.json',{cache:'no-store',signal:AbortSignal.timeout(15_000)});
    assert.ok(response.ok,'The public release manifest loaded');
    const manifest = await response.json();
    assert.equal(manifest.sourceCommit,expectedCommit,'Public client must be the qualified release');
    const controlOrigin = new URL(manifest.controlOrigin);
    assert.equal(controlOrigin.protocol,'https:');
    allowed.add(controlOrigin.origin);
    report.sourceCommit = expectedCommit;
  }
  begin('launch separate Chrome processes');
  hostServer=await chromium.launchServer({...launch,timeout:20_000});trackServer('host',hostServer);
  hostBrowser=await chromium.connect(hostServer.wsEndpoint(),{timeout:20_000});
  guestServer=await chromium.launchServer({...launch,timeout:20_000});trackServer('guest',guestServer);
  guestBrowser=await chromium.connect(guestServer.wsEndpoint(),{timeout:20_000});
  report.chrome = hostBrowser.version();
  makePage = async context=>{
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    await page.route(/^https?:/,route=>allowed.has(new URL(route.request().url()).origin)?route.continue():route.abort());
    await page.goto(origin);
    if (published) assert.equal(await page.locator('meta[name="same-end-source-commit"]').getAttribute('content'),expectedCommit);
    return page;
  };
  owner = await hostBrowser.newContext({serviceWorkers:'block'});
  const newGuest = async()=>makePage(await guestBrowser.newContext({serviceWorkers:'block'}));

  begin('owner starts a lasting page with people asking first');
  host = await makePage(owner);
  await host.setViewportSize({width:390,height:844});
  await host.locator('header [data-view-target="entry"]').click();
  await host.locator('#lasting-pages summary').click();
  await host.locator('#page-name').fill(title);
  const homeChoice = host.locator('#page-join');
  await homeChoice.waitFor({state:'hidden'});
  await host.locator('#page-undertaking').check();
  await host.locator('#page-list-public').check();
  assert.match(await homeChoice.textContent(),/People who find it on Home ask to follow you/);
  await host.locator('#page-create').click();
  await host.waitForFunction(()=>document.querySelector('#invite-output')?.value.includes('#go='));
  const invitation = new URL(await host.locator('#invite-output').inputValue());
  const compact = /^#go=([\w-]{22})\.[\w-]{43}$/.exec(invitation.hash);
  assert.ok(invitation.origin===origin && compact,'Fixture creation returned its private invitation');
  roomId = compact[1];
  const notice = host.locator('#room-join-requests');
  assert.ok(await notice.isHidden(),'An empty request list has no notice');
  await openRoomSettings(host,'#directory-host');
  await host.getByText('Member and post links enabled.',{exact:true}).waitFor(eventually);
  await host.getByText('Listed on Home. Nobody gets in from Home until you accept them under People.',{exact:true}).waitFor(eventually);
  assert.match(await host.locator('#directory-join-setting').textContent(),/People who find it on Home ask to follow you/);
  await host.locator('#room-controls > summary').click();

  const invited = await newGuest();
  await invited.goto(await freshInvitation(host));
  await invited.locator('#chat-send').waitFor(eventually);
  await invited.waitForFunction(()=>/\d+ chat connection/.test(document.querySelector('#chat-status')?.textContent||''));
  assert.ok(await notice.isHidden(),'The private invitation does not file a request');
  await invited.context().close();
  report.checked.push('The lasting-page form fit at phone width, listed the page as ask-first and left the private invitation and member links enabled.');

  begin('first guest asks from the homepage and owner sees a notice without refreshing');
  const admittedContext = await guestBrowser.newContext({serviceWorkers:'block'});
  let admitted = await makePage(admittedContext);
  const firstNote = 'Here for the synthetic conversation.';
  await admitted.locator('#se-tabs [data-tab="people"]').click();
  await admitted.getByRole('button',{name:'Pick a nickname',exact:true}).click();
  await admitted.locator('#person-nickname').fill('Test guest One');
  await admitted.locator('#person-form').getByRole('button',{name:'Save',exact:true}).click();
  await admitted.getByText('You are Test guest One.',{exact:true}).waitFor(eventually);
  await admitted.locator('#se-tabs [data-tab="home"]').click();
  await ask(admitted,'Test guest One',firstNote,true);
  await admitted.reload();
  await text(pendingCard(admitted),'Waiting for the host.').waitFor(eventually);
  await host.getByRole('button',{name:'1 person is asking to join',exact:true}).waitFor(eventually);
  assert.ok(await host.locator('#room-controls').getAttribute('open')===null);
  assert.ok(await admitted.locator('#session-panel').isHidden());
  await admitted.close();
  report.checked.push('The request form reused the saved nickname and the owner saw a singular notice with Room settings closed.');

  begin('second request and the notice in both mobile themes');
  const refusedContext = await guestBrowser.newContext({serviceWorkers:'block'});
  let refused = await makePage(refusedContext);
  await ask(refused,'Test guest Two');
  await refused.close();
  const noticePlural = host.getByRole('button',{name:'2 people are asking to join',exact:true});
  await host.getByRole('button',{name:'People, 2 requests waiting',exact:true}).waitFor(eventually);
  await noticePlural.waitFor(eventually);
  await host.setViewportSize({width:390,height:844});
  await mobileReadability(host,'dark');
  await host.locator('[data-theme-toggle]').click();
  await mobileReadability(host,'light');
  report.checked.push('The plural notice was below the room name and within a 390px mobile viewport in both themes.');

  begin('notice opens People and identifies both requests');
  await noticePlural.click();
  const heading = host.getByRole('heading',{name:'People asking to join',exact:true});
  await heading.waitFor();
  assert.ok(await heading.evaluate(element=>document.activeElement===element));
  const firstCard = requestCard(host,'Test guest One'), secondCard = requestCard(host,'Test guest Two');
  await text(firstCard,firstNote).waitFor();
  await text(firstCard,'Wants to follow you').waitFor();
  await text(secondCard,'No note').waitFor();
  await text(secondCard,'Wants to follow you').waitFor();
  const sharing = firstCard.locator('summary').filter({hasText:/^Send them the link$/});
  await sharing.click();
  assert.ok(await firstCard.locator('details button').first().isVisible());
  await sharing.click();
  await mobileReadability(host,'light',true);
  // People is in front of the header, so the owner goes back to the room to change appearance.
  await host.locator('#se-tabs [data-tab=room]').click();
  await host.locator('#people-dialog').waitFor({state:'hidden'});
  await host.locator('[data-theme-toggle]').click();
  await noticePlural.click();
  await heading.waitFor();
  await mobileReadability(host,'dark',true);
  report.checked.push('The notice opened People and focused People asking to join. Each card showed the right name, note, state and actions.');

  begin('owner retries a failed approval');
  const admit = firstCard.getByRole('button',{name:'Accept',exact:true});
  if (!published) {
    let blocked = 0;
    const directory = '**/api/directory';
    const failFirst = route=>{
      const body = route.request().method()==='POST' ? route.request().postDataJSON() : null;
      if (!blocked && body?.roomId===roomId && body.action==='review' && body.decision==='approved' && body.id) {
        blocked++;
        return route.abort('connectionreset');
      }
      return route.fallback();
    };
    await host.route(directory,failFirst);
    try {
      await admit.click();
      await host.getByText('Could not update this request. Try again.',{exact:true}).waitFor(immediate);
      assert.equal(blocked,1);
      await text(firstCard,firstNote).waitFor();
      await text(firstCard,'Wants to follow you').waitFor();
      assert.ok(await admit.isEnabled());
      assert.ok(await noticePlural.isVisible());
    } finally {
      await host.unroute(directory,failFirst);
    }
    report.checked.push('An interrupted answer preserved the waiting card, note, count and retry button.');
  }

  begin('approval changes the count and visitor chooses to join');
  await admit.click();
  await text(firstCard,'Let in').waitFor(immediate);
  await host.getByRole('button',{name:'1 person is asking to join',exact:true}).waitFor(immediate);
  admitted = await makePage(admittedContext);
  const invite = pendingCard(admitted);
  // The owner's browser has a person key, so being let in also makes this visitor a follower.
  await invite.getByText(/^You follow .+ now\. Your invitation is approved\.$/).waitFor(eventually);
  assert.ok(await admitted.locator('#session-panel').isHidden(),'Approval alone does not enter the room');
  await invite.getByRole('button',{name:'Join room',exact:true}).click();
  for(const page of [admitted,host]) {
    await page.waitForFunction(()=>/1 chat connection ready/.test(document.getElementById('chat-status')?.textContent||''),null,eventually);
  }
  assert.ok(await admitted.locator('#room-join-requests').isHidden(),'Only the owner gets the request notice');
  await chat(admitted,host,'Hello from the approved browser.');
  await host.locator('#se-tabs [data-tab=room]').click();
  await chat(host,admitted,'Hello from the owner browser.');
  report.checked.push('Approval survived reload and tab closure, enabled deliberate entry and led to two-way browser chat.');

  begin('decline reaches the other guest and clears the owner notice');
  await host.getByRole('button',{name:'1 person is asking to join',exact:true}).click();
  await secondCard.getByRole('button',{name:'Ignore',exact:true}).click();
  await text(secondCard,'Declined').waitFor(immediate);
  await notice.waitFor({state:'hidden',...immediate});
  await host.locator('#se-tabs [data-tab=room]').click();
  refused = await makePage(refusedContext);
  const decline = pendingCard(refused);
  await text(decline,'The host declined this request.').waitFor(eventually);
  assert.equal(await decline.getByRole('button',{name:'Join room',exact:true}).count(),0);
  assert.ok(await refused.locator('#session-panel').isHidden());
  report.checked.push('A second visitor reopened Home and saw the decline without an entry button. The owner notice disappeared at zero.');

  if (process.argv.includes('--held')) {
  begin('accepted follower returns while a guest keeps the page and the owner is away');
  const keeper = await newGuest();
  begin('keeper opens a fresh invitation');
  await keeper.goto(await freshInvitation(host));
  const keeperDiagnostic=async error=>{report.keeperDiagnostic=await keeper.evaluate(()=>({view:document.body.dataset.view,chat:document.querySelector('#chat-status')?.textContent,people:document.querySelector('#room-people')?.textContent,notice:document.querySelector('#home-ended-notice')?.hidden?null:document.querySelector('#home-ended-notice')?.textContent,tuning:document.querySelector('#tune-in')?.classList.contains('hidden')?'hidden':document.querySelector('#tune-in-status-text')?.textContent}));throw error};
  await keeper.waitForFunction(()=>document.body.dataset.view==='room',null,eventually).catch(keeperDiagnostic);
  await keeper.waitForFunction(()=>/\d+ chat connection/.test(document.querySelector('#chat-status')?.textContent||''),null,eventually).catch(keeperDiagnostic);
  begin('owner and follower close while keeper remains');
  await admitted.close();
  await host.close();
  admitted = await makePage(admittedContext);
  await admitted.locator('#se-tabs [data-tab=home]').click();
  const awayCard = admitted.locator('#directory-rooms .directory-room-card').filter({has:admitted.getByRole('heading',{name:title,exact:true})});
  // A kept page remains available rather than being labelled Away.
  await awayCard.getByText(/1 person in the room/).waitFor(eventually);
  report.followReturnTraffic=[];
  admitted.on('response',async response=>{try{const u=new URL(response.url());if(!['/api/directory','/api/page'].includes(u.pathname))return;const request=response.request();const body=request.method()==='POST'?request.postDataJSON():{};const data=await response.json();report.followReturnTraffic.push({path:u.pathname,action:body?.action,http:response.status(),status:data?.status,code:data?.code,followerGrant:data?.followerGrant,handleCount:Array.isArray(body?.followerHandles)?body.followerHandles.length:0,hasHandle:typeof body?.handle==='string'});}catch{}});
  admitted.on('websocket',socket=>socket.on('framereceived',frame=>{try{const m=JSON.parse(frame.payload);if(m.type==='error'||m.type==='joined')report.followReturnTraffic.push({socket:m.type,code:m.code});}catch{}}));
  await awayCard.getByRole('button',{name:'Join room',exact:true}).click();
  begin('accepted follower rejoins');
  await admitted.waitForFunction(()=>document.body.dataset.view==='room',null,eventually).catch(async error=>{report.followReturnDiagnostic=await admitted.evaluate(()=>({view:document.body.dataset.view,directory:document.querySelector('#directory-status')?.textContent,pending:document.querySelector('#directory-pending')?.innerText,card:[...document.querySelectorAll('#directory-rooms .directory-room-card')].find(e=>e.querySelector('h3')?.textContent===document.querySelector('#unified-room-name')?.textContent)?.innerText,notice:document.querySelector('#home-ended-notice')?.hidden?null:document.querySelector('#home-ended-notice')?.textContent}));throw error});
  await chat(admitted,keeper,'A follower returned while the owner was away.');
  begin('stranger asks while owner is away');
  const stranger = await newGuest();
  await ask(stranger,'Away stranger');
  assert.ok(await stranger.locator('#session-panel').isHidden());
  report.checked.push('A previously accepted follower rejoined the kept page while the owner was away; a stranger could only ask.');
  begin('owner returns to review stranger');
  host = await makePage(owner);
  await host.locator('header [data-view-target="entry"]').click();
  await host.locator('#page-return').click();
  await host.waitForFunction(()=>document.body.dataset.view==='room',null,eventually);
  await host.getByRole('button',{name:'1 person is asking to join',exact:true}).click();
  await requestCard(host,'Away stranger').getByRole('button',{name:'Ignore',exact:true}).click();
  await host.locator('#se-tabs [data-tab=room]').click();
  await stranger.context().close();

  begin('unlisted member link with a keeper and the owner away');
  begin('keeper copies member link');
  await openRoomSettings(keeper);
  const memberLink = await freshInvitation(keeper);
  begin('owner removes listing');
  await openRoomSettings(host,'#directory-host');
  await host.locator('#directory-unlist').click();
  await host.waitForFunction(()=>document.querySelector('#room-visibility')?.textContent==='Off the homepage',null,eventually);
  await admitted.close();await host.close();
  begin('follower opens unlisted member link');
  admitted = await makePage(admittedContext);
  await admitted.goto(memberLink);
  const memberCard=admitted.locator('#directory-rooms .directory-room-card').filter({has:admitted.getByRole('heading',{name:title,exact:true})});
  await memberCard.getByRole('button',{name:'Join room',exact:true}).click(eventually);
  await admitted.waitForFunction(()=>document.body.dataset.view==='room',null,eventually);
  await chat(admitted,keeper,'A follower returned through the unlisted member link.');
  begin('stranger opens unlisted member link');
  const linkStranger=await newGuest();await linkStranger.goto(memberLink);
  const linkCard=linkStranger.locator('#directory-rooms .directory-room-card').filter({has:linkStranger.getByRole('heading',{name:title,exact:true})});
  await linkCard.getByRole('button',{name:'Ask to follow',exact:true}).click();
  await linkCard.getByLabel('Your nickname').fill('Link stranger');
  await linkCard.getByRole('button',{name:'Send to the host',exact:true}).click();
  await linkStranger.locator('#directory-pending').getByText('Waiting for the host.',{exact:true}).waitFor(eventually);
  assert.ok(await linkStranger.locator('#session-panel').isHidden());
  report.checked.push('Off Home, an accepted follower returned through a member link while a stranger had to ask.');
  begin('owner returns to unlisted page');
  host=await makePage(owner);await host.locator('header [data-view-target="entry"]').click();await host.locator('#page-return').click();
  await host.waitForFunction(()=>document.body.dataset.view==='room',null,eventually);
  await host.getByRole('button',{name:'1 person is asking to join',exact:true}).click();
  await requestCard(host,'Link stranger').getByRole('button',{name:'Ignore',exact:true}).click();
  await host.locator('#se-tabs [data-tab=room]').click();
  if(process.argv.includes('--removed')){
    begin('remove a follower while a keeper and the follower remain connected');
    await host.locator('#se-tabs [data-tab=people]').click();
    const updated=host.waitForResponse(response=>{const request=response.request();return request.method()==='POST'&&new URL(response.url()).pathname==='/api/directory'&&request.postDataJSON()?.action==='followers'},{timeout:25000});
    await host.getByRole('button',{name:'Remove Test guest One',exact:true}).click();
    const acknowledgement=await updated;assert(acknowledgement.ok()&&(await acknowledgement.json()).saved===true);
    await host.locator('#follower-removal-retry').waitFor({state:'hidden',...eventually});
    assert.match(await host.locator('#follower-removal-status').textContent(),/follower list is updated/);
    await chat(admitted,keeper,'A connected follower can still chat after removal.');
    await admitted.close();await host.close();
    admitted=await makePage(admittedContext);await admitted.goto(memberLink);
    const removedCard=admitted.locator('#directory-rooms .directory-room-card').filter({has:admitted.getByRole('heading',{name:title,exact:true})});
    await removedCard.getByRole('button',{name:'Join room',exact:true}).click(eventually);
    await admitted.locator('#directory-pending').getByText('Waiting for the host.',{exact:true}).waitFor(eventually);
    assert.ok(await admitted.locator('#session-panel').isHidden());
    report.checked.push('An acknowledged removal preserved the existing session, then prevented automatic return while a keeper remained.');
  }
  await keeper.context().close();await linkStranger.context().close();
  } else {
  begin('leaving clears a nonzero request notice and list');
  const outstanding = await newGuest();
  await ask(outstanding,'Test guest Three');
  await host.getByRole('button',{name:'1 person is asking to join',exact:true}).waitFor(eventually);
  await host.locator('#leave').click();
  await host.locator('#session-panel').waitFor({state:'hidden',...eventually});
  assert.ok(await notice.evaluate(element=>element.hidden),'Leaving clears the notice itself');
  assert.equal(await host.locator('#directory-requests article').count(),0);
  report.checked.push('Leaving with an outstanding request cleared the notice and cards.');
  }
  report.passed = true;
} catch (error) {
  report.failure = {stage,message:safeFailure(error)};
} finally {
  begin('delete the synthetic fixture');
  try {
    await cleanUp();
  } catch (error) {
    report.cleanupFailure = safeFailure(error);
    report.passed = false;
  }
  begin('close the test browser processes and coordinator');
  const contextAudit=[];
  try {
    const work=[['host',hostBrowser],['guest',guestBrowser]].flatMap(([label,browser])=>(browser?.contexts()??[]).map(context=>{const item={browser:label,startedAt:Date.now()};contextAudit.push(item);return context.close().then(()=>{item.resolvedAt=Date.now()},error=>{item.failedAt=Date.now();throw error})}));
    await finishClose('Contexts',()=>Promise.all(work),30_000);
  } catch (error) {
    report.teardownFailure = safeFailure(error);report.passed = false;
  }
  report.contextCloseAudit=contextAudit;
  try {
    const outcomes=await Promise.allSettled([closeServer('host',hostServer),closeServer('guest',guestServer)]);
    const failure=outcomes.find(value=>value.status==='rejected');if(failure)throw failure.reason;
  } catch (error) {
    report.teardownFailure = safeFailure(error);report.passed = false;
  }
  try {
    service?.server.closeAllConnections();
    await finishClose('Coordinator',()=>service?.close());
  } catch (error) {
    report.teardownFailure = safeFailure(error);report.passed = false;
  }
  report.closeAudit=closeAudit;
  await new Promise(resolve=>process.stdout.write(JSON.stringify(report)+'\n',resolve));
  process.exit(report.passed ? 0 : 1);
}
