// Run after npm run build. An owner and a follower in separate browser contexts; synthetic text only.
// The follower's browser runs the real notification worker. A local server stands in for the browser's push service,
// because a headless browser cannot subscribe to a real one.
// TELL_SCREENSHOTS=/absolute/dir node checks/tell-me-browser.mjs
import assert from 'node:assert/strict';
import {createDecipheriv,createECDH,createPublicKey,hkdfSync,randomBytes,verify as verifySignature} from 'node:crypto';
import {createServer} from 'node:http';
import {isAbsolute,join} from 'node:path';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';

const screenshots = process.env.TELL_SCREENSHOTS;
assert.ok(!screenshots || isAbsolute(screenshots),'Screenshot directory must be an absolute path');
const launch = {headless:true,...(process.env.PILOT_BROWSER ? {executablePath:process.env.PILOT_BROWSER} : {channel:'chrome'})};
const report = {passed:false,checked:[]};
const wait = {timeout:40_000};
const traffic = [], directoryCalls = [], trafficReads = [], pushes = [];
let browser, service, pushService, stage = 'start';
const at = label => { stage = label; if (process.env.TELL_STAGES === '1') console.error(stage); };
async function bounded(work,description) {
  let timer;
  try { return await Promise.race([work,new Promise((_,reject) => { timer = setTimeout(() => reject(Error(`Timed out ${description}`)),10_000); })]); }
  finally { clearTimeout(timer); }
}
const until = async (test,description) => {
  for (let tries = 0; tries < 80; tries++) { if (await test()) return; await new Promise(resolve => setTimeout(resolve,250)); }
  throw Error('Never happened: '+description);
};

const tab = (page,name) => page.locator(`#se-tabs [data-tab=${name}]`);
const shot = async (page,name) => { if (screenshots) await page.screenshot({path:join(screenshots,name+'.png')}); };
const card = (page,title) => page.locator('#directory-rooms .directory-room-card').filter({has:page.getByRole('heading',{name:title,exact:true})});
const asked = (page,name) => page.locator('#directory-requests article.join-request').filter({has:page.getByRole('heading',{name,exact:true})});
const inRoom = (page,title) => page.waitForFunction(expected => document.body.dataset.view === 'room' &&
  document.querySelector('#unified-room-name')?.textContent === expected,title,wait);
const refresh = page => page.locator('#directory-refresh').click();
async function nickname(page,name) {
  await tab(page,'people').click();
  await page.getByRole('button',{name:'Pick a nickname',exact:true}).click();
  await page.locator('#person-nickname').fill(name);
  await page.getByRole('button',{name:'Save',exact:true}).click();
  await page.getByText(`You are ${name}.`,{exact:true}).waitFor();
}
async function start(page,title,{listed = true} = {}) {
  await tab(page,'room').click();
  await page.locator('#entry-room-name').fill(title);
  if (!listed) await page.locator('#entry-public').uncheck();
  else await page.locator('input[name=entry-join][value=ask]').check();
  await page.locator('#start-chat').click();
  await inRoom(page,title);
}

// The keys the follower's browser would hold for its subscription, and how it opens what arrives (RFC 8291).
const keys = createECDH('prime256v1');
keys.generateKeys();
const auth = randomBytes(16);
function open(bytes) {
  const salt = bytes.subarray(0,16), length = bytes[20], sender = bytes.subarray(21,21+length);
  const input = Buffer.from(hkdfSync('sha256',keys.computeSecret(sender),auth,Buffer.concat([Buffer.from('WebPush: info\0'),keys.getPublicKey(),sender]),32));
  const key = Buffer.from(hkdfSync('sha256',input,salt,Buffer.from('Content-Encoding: aes128gcm\0'),16));
  const nonce = Buffer.from(hkdfSync('sha256',input,salt,Buffer.from('Content-Encoding: nonce\0'),12));
  const sealed = bytes.subarray(21+length), cipher = createDecipheriv('aes-128-gcm',key,nonce);
  cipher.setAuthTag(sealed.subarray(-16));
  return Buffer.concat([cipher.update(sealed.subarray(0,-16)),cipher.final()]).subarray(0,-1);
}

try {
  at('a stand-in push service');
  pushService = createServer((request,response) => {
    const parts = [];
    request.on('data',part => parts.push(part)).on('end',() => {
      pushes.push({path:request.url,method:request.method,headers:request.headers,body:Buffer.concat(parts)});
      response.writeHead(201).end();
    });
  });
  await new Promise((resolve,reject) => pushService.once('error',reject).listen(0,'127.0.0.1',resolve));
  const pushOrigin = 'http://127.0.0.1:'+pushService.address().port;
  const endpoint = pushOrigin+'/push/'+randomBytes(12).toString('base64url');
  service = createControlServer({testMode:true,iceServers:[],pushOrigins:[pushOrigin]});
  await new Promise((resolve,reject) => service.server.once('error',reject).listen(0,'127.0.0.1',resolve));
  const origin = 'http://127.0.0.1:'+service.server.address().port;
  browser = await chromium.launch({...launch,timeout:20_000});
  const person = async (who,options = {}) => {
    const context = await browser.newContext({serviceWorkers:options.worker ? 'allow' : 'block',viewport:{width:390,height:844},locale:'en-GB'});
    await context.route(/^https?:/,route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    context.on('request',sent => { if (sent.postData()) traffic.push({who,way:'sent',text:sent.postData()}); });
    context.on('requestfinished',request => {
      const path = new URL(request.url()).pathname;
      if (!path.startsWith('/api/')) return;
      trafficReads.push((async () => {
        const heard = await request.response(), raw = await heard.text();
        traffic.push({who,way:'received',text:raw});
        if (path !== '/api/directory') return;
        const body = request.method() === 'POST' ? request.postDataJSON() : null;
        directoryCalls.push({who,action:body?.action ?? request.method(),body,status:heard.status(),data:JSON.parse(raw)});
      })().catch(() => {}));
    });
    return context;
  };
  const visit = async context => {
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    await page.goto(origin);
    await page.locator('#se-tabs').waitFor();
    return page;
  };

  at('the owner starts a room');
  const ada = await person('owner'), owner = await visit(ada);
  await nickname(owner,'Ada');
  await start(owner,'Tell check one');

  at('the follower turns Tell me on');
  const kit = await person('follower',{worker:true});
  await kit.grantPermissions(['notifications'],{origin});
  // The page registers the real worker. Only the subscription is stood in for, with keys this check holds.
  await kit.addInitScript(({endpoint,p256dh,auth}) => {
    let subscribed = sessionStorage.getItem('fake-push') === '1', made = Number(sessionStorage.getItem('fake-push-made') ?? 0);
    const subscription = key => ({endpoint:endpoint+(made > 1 ? '-'+made : ''),options:{applicationServerKey:key},toJSON() { return {endpoint:this.endpoint,keys:{p256dh,auth}}; },
      async unsubscribe() { subscribed = false; sessionStorage.setItem('fake-push','0'); return true; }});
    let lastKey;
    PushManager.prototype.subscribe = async function(options) {
      subscribed = true; made++; lastKey = options.applicationServerKey.buffer ?? options.applicationServerKey;
      sessionStorage.setItem('fake-push','1'); sessionStorage.setItem('fake-push-made',String(made));
      sessionStorage.setItem('fake-push-key',btoa(String.fromCharCode(...new Uint8Array(lastKey))));
      return subscription(lastKey);
    };
    PushManager.prototype.getSubscription = async function() {
      if (!subscribed) return null;
      const saved = sessionStorage.getItem('fake-push-key');
      return subscription(lastKey ?? Uint8Array.from(atob(saved),letter => letter.charCodeAt(0)).buffer);
    };
  },{endpoint,p256dh:keys.getPublicKey().toString('base64url'),auth:auth.toString('base64url')});
  const visitor = await visit(kit);
  await nickname(visitor,'Kit9');
  const button = visitor.locator('#tell-me');
  await button.waitFor();
  assert.equal(await button.textContent(),'Tell me when someone I follow starts a room');
  assert.equal(await button.getAttribute('aria-pressed'),'false');
  const box = await button.boundingBox();
  assert.ok(box.height >= 44,'The switch is big enough to press');
  await visitor.getByText('This browser shows a notification when someone you follow starts a room. Nothing is sent until you turn it on.',{exact:true}).waitFor();
  await button.click();
  await visitor.getByRole('button',{name:'Stop telling me',exact:true}).waitFor(wait);
  assert.equal(await button.getAttribute('aria-pressed'),'true');
  await visitor.getByText('On. Someone you follow can tell you once this browser has seen one of their rooms on Home.',{exact:true}).waitFor();
  await shot(visitor,'phone-1-tell-me-on');
  assert.ok(await visitor.evaluate(async () => !!(await navigator.serviceWorker.getRegistration('/notify/sw.js'))),'The notification worker is registered');
  assert.equal(await visitor.evaluate(() => navigator.serviceWorker.controller),null,'It controls no page');
  await tab(visitor,'home').click();
  await refresh(visitor);
  await card(visitor,'Tell check one').waitFor(wait);
  await visitor.waitForTimeout(1500);
  await bounded(Promise.all(trafficReads.slice()),'collecting replies');
  assert.equal(directoryCalls.filter(call => call.action === 'tell').length,0,'Nothing goes to someone who is not followed');
  report.checked.push('Tell me turned on from one press under People, registered a worker that controls no page, and sent nothing while nobody was followed.');

  at('following hands the address to the owner, sealed');
  await card(visitor,'Tell check one').locator('.directory-ask > button').filter({hasText:/^Ask to follow$/}).click(wait);
  await card(visitor,'Tell check one').getByRole('button',{name:'Send to the host',exact:true}).click();
  await tab(owner,'people').click();
  await owner.locator('#directory-review').click();
  await asked(owner,'Kit9').getByRole('button',{name:'Accept',exact:true}).click(wait);
  await refresh(visitor);
  await visitor.locator('#directory-pending').getByText('You follow Ada now. Your invitation is approved.',{exact:true}).waitFor(wait);
  await until(async () => { await refresh(visitor); await visitor.waitForTimeout(400); return directoryCalls.some(call => call.who === 'follower' && call.action === 'tell' && call.status === 200); },'the sealed note left for the owner');
  await until(async () => { await owner.locator('#directory-review').click(); await owner.waitForTimeout(400); return directoryCalls.some(call => call.who === 'owner' && call.action === 'tells' && call.data.tells?.length === 1); },'the owner collecting the note');
  await owner.waitForTimeout(1500);
  assert.equal(pushes.length,0,'The room the follower was looking at is not announced to them');
  const leftBehind = await (await fetch(origin+'/api/directory',{method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify({action:'followed',handles:[]})})).text();
  assert.equal(leftBehind.includes(endpoint),false);
  report.checked.push('After the follow was accepted, the follower\'s browser left one sealed note on the owner\'s room and the owner\'s browser collected it. No notification went out for the room the follower was already looking at.');

  at('the owner starts another room and the follower is told');
  const owner2 = await visit(ada);
  await start(owner2,'Film night',{listed:false});
  await until(async () => { await tab(owner2,'people').click().catch(() => {}); await owner2.locator('#directory-review').click().catch(() => {}); await owner2.waitForTimeout(400); return pushes.length > 0; },'a notification reaching the push service');
  assert.equal(pushes.length,1);
  const [arrived] = pushes;
  assert.equal(arrived.method,'POST');
  assert.equal(pushOrigin+arrived.path,endpoint,'It went to the follower\'s address');
  assert.equal(arrived.headers['content-encoding'],'aes128gcm');
  assert.equal(arrived.headers.ttl,'3600');
  const [,token,serverKey] = /^vapid t=([^,]+), k=(.+)$/.exec(arrived.headers.authorization);
  const [header,claims,signature] = token.split('.'), point = Buffer.from(serverKey,'base64url');
  assert.equal(JSON.parse(Buffer.from(claims,'base64url')).aud,pushOrigin);
  assert.equal(verifySignature('sha256',Buffer.from(header+'.'+claims),{dsaEncoding:'ieee-p1363',key:createPublicKey({format:'jwk',key:{kty:'EC',crv:'P-256',
    x:point.subarray(1,33).toString('base64url'),y:point.subarray(33).toString('base64url')}})},Buffer.from(signature,'base64url')),true,'The coordinator signed for the push service');
  assert.equal(serverKey,(await (await fetch(origin+'/api/config')).json()).pushKey);
  assert.equal(arrived.body.includes(Buffer.from('Film night')),false,'The push service cannot read the message');
  const plain = open(arrived.body), said = JSON.parse(plain.toString());
  assert.equal(said.t,'Film night');
  assert.match(said.o,/^[A-Za-z0-9_-]{43}$/);

  at('the real worker shows it');
  const cdp = await kit.newCDPSession(visitor);
  const registrations = [];
  cdp.on('ServiceWorker.workerRegistrationUpdated',event => registrations.push(...event.registrations));
  await cdp.send('ServiceWorker.enable');
  await until(async () => registrations.some(found => found.scopeURL === origin+'/notify/'),'the worker registration');
  const registrationId = registrations.find(found => found.scopeURL === origin+'/notify/').registrationId;
  await cdp.send('ServiceWorker.deliverPushMessage',{origin,registrationId,data:plain.toString()});
  const notices = async () => visitor.evaluate(async () => (await (await navigator.serviceWorker.getRegistration('/notify/sw.js')).getNotifications()).map(({title,body,tag}) => ({title,body,tag})));
  await until(async () => (await notices()).length === 1,'the notification');
  assert.deepEqual(await notices(),[{title:'Ada started a room',body:'Film night',tag:'same-end-'+said.r}]);
  await cdp.send('ServiceWorker.deliverPushMessage',{origin,registrationId,data:JSON.stringify({...said,t:'Changed on the way'})});
  await until(async () => (await notices()).length === 2,'a second notification');
  assert.deepEqual((await notices()).find(notice => notice.tag === 'same-end-room'),{title:'Same End',body:'A room has started.',tag:'same-end-room'},'A message that fails its signature names nobody');
  report.checked.push('When the owner started a room kept off Home, one encrypted message reached the stand-in push service, signed by the coordinator and unreadable there. Opened with the follower\'s keys and given to the real worker, it showed "Ada started a room: Film night". A tampered copy showed only plain words.');

  at('what the coordinator saw and kept');
  await bounded(Promise.all(trafficReads.slice()),'collecting replies');
  const withAddress = traffic.filter(row => row.text.includes(endpoint));
  assert.ok(withAddress.length >= 1 && withAddress.every(row => row.who === 'owner' && row.way === 'sent' && JSON.parse(row.text).action === 'notify'),
    'The address crosses the coordinator only inside the owner\'s request to pass a notification on');
  assert.equal(traffic.some(row => row.way === 'received' && row.text.includes(endpoint)),false,'The coordinator never sends the address to anyone');
  assert.equal(traffic.some(row => row.text.includes(keys.getPublicKey().toString('base64url')) || row.text.includes(auth.toString('base64url'))),false,'The keys that open a message never reach the coordinator');
  const notify = directoryCalls.filter(call => call.action === 'notify');
  assert.deepEqual(notify.map(call => [call.who,call.status,call.data]),[['owner',200,{sent:true,gone:false}]]);
  assert.equal(JSON.stringify(notify[0].body).includes('Film night'),false,'The coordinator cannot read the message it passes on');
  report.checked.push('The follower\'s address crossed the coordinator once, inside the owner\'s request to pass the notification on. It was in no reply, and the keys that open a message never reached the coordinator.');

  at('the same room is not announced twice, and Tell me turns off');
  await owner2.reload();
  await owner2.waitForTimeout(2500);
  assert.equal(pushes.length,1);
  await tab(visitor,'people').click();
  await visitor.getByRole('button',{name:'Stop telling me',exact:true}).click();
  await visitor.getByRole('button',{name:'Tell me when someone I follow starts a room',exact:true}).waitFor(wait);
  assert.equal(await visitor.evaluate(async () => (await (await navigator.serviceWorker.getRegistration('/notify/sw.js')).pushManager.getSubscription())),null);
  await shot(visitor,'phone-2-tell-me-off');
  report.checked.push('Reloading the owner\'s room sent nothing more, and Stop telling me ended the subscription.');
  report.passed = true;
} catch (error) {
  report.failure = {stage,message:String(error?.message || error).split('\n')[0].slice(0,300)};
} finally {
  if (service?.server.listening) await bounded(service.close(),'closing the coordinator').catch(() => {});
  if (pushService?.listening) await bounded(new Promise(resolve => { pushService.closeAllConnections?.(); pushService.close(resolve); }),'closing the push service').catch(() => {});
  if (browser) await bounded(browser.close(),'closing the browser').catch(() => {});
}
console.log(JSON.stringify(report));
process.exit(report.passed ? 0 : 1);
