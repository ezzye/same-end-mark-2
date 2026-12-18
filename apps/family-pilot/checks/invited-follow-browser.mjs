// Two real browsers: a sharer starts a room and makes an invitation; a guest comes in on it. With nobody pressing
// anything, the guest should end up in the sharer's followers, under the name the sharer typed for the invitation,
// and the sharer in the guest's following.
// Run: PILOT_BROWSER=/path/to/chrome node checks/invited-follow-browser.mjs
import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright';
import { createControlServer } from '../server.mjs';
import { freshInvitation } from './fresh-invitation-browser.mjs';

const server = createControlServer({ testMode: true, iceServers: [] });
await new Promise((ok) => server.server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.server.address().port}/`;
const engine = {chromium,firefox,webkit}[process.env.INVITE_ENGINE || 'chromium'];
const browser = await engine.launch(engine===chromium?{ executablePath: process.env.PILOT_BROWSER || undefined, args: ['--allow-loopback-in-peer-connection','--use-mock-keychain'] }:{});
console.log(engine.name(),browser.version());
const people = (page) =>
  page.evaluate(async () => {
    if (!(await indexedDB.databases()).some((db) => db.name === 'same-end-follows')) return [];
    const ask = (r) => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    const db = await ask(indexedDB.open('same-end-follows'));
    try { return (await ask(db.transaction('people').objectStore('people').getAll())).filter((row) => row.list).map(({ list, nickname }) => ({ list, nickname })); }
    finally { db.close(); }
  });
const open = async () => { const page = await (await browser.newContext()).newPage(); await page.goto(base); return page; };
const problems = [];
try {
  const host = await open();
  host.on('pageerror', (error) => problems.push('host: ' + error.message));
  await host.click('#start-chat');
  await host.waitForFunction(() => !!document.querySelector('#invite-output').value, null, { timeout: 30000 });
  const guest = await open();
  guest.on('pageerror', (error) => problems.push('guest: ' + error.message));
  // The sharer says who the invitation is for before handing it over.
  let labelSent=false;
  host.on('request', request=>{ if ((request.postData()??'').includes('Aunt May')) labelSent=true; });
  for (const width of [320,390,430,768,1280]) {
    await host.setViewportSize({width,height:844});
    const fits=await host.evaluate(()=>[...document.querySelectorAll('#unified-invite-name,#unified-invite button,#leave')].every(el=>{
      const b=el.getBoundingClientRect();return b.width>0&&b.left>=0&&b.right<=innerWidth+1;
    }) && document.documentElement.scrollWidth<=innerWidth+1);
    assert.ok(fits,'Invitation controls fit at '+width);
    if(process.env.INVITE_SHOTS)await host.locator('.se-room-head').screenshot({path:process.env.INVITE_SHOTS+'/'+engine.name()+'-'+width+'.png'});
  }
  await host.fill('#unified-invite-name', 'Aunt May');
  const invitation = await freshInvitation(host);
  assert.equal(await host.inputValue('#unified-invite-name'), '', 'the name field is cleared for the next invitation');
  await guest.fill('#invite-input', invitation);
  await guest.click('#join');
  await guest.waitForFunction(() => !document.querySelector('#chat-send').disabled, null, { timeout: 30000 });
  const deadline = Date.now() + Number(process.env.FOLLOW_WAIT_MS || 90000);
  let hostPeople = [], guestPeople = [];
  while (Date.now() < deadline) {
    [hostPeople, guestPeople] = [await people(host), await people(guest)];
    if (hostPeople.some((p) => p.list === 'followers') && guestPeople.some((p) => p.list === 'following')) break;
    await new Promise((r) => setTimeout(r, 2000));
  }
  console.log(JSON.stringify({ seconds: Math.round((Date.now() - (deadline - Number(process.env.FOLLOW_WAIT_MS || 90000))) / 1000), hostPeople, guestPeople, problems }, null, 1));
  assert.equal(hostPeople.filter((p) => p.list === 'followers').length, 1, 'the sharer has one follower');
  assert.equal(guestPeople.filter((p) => p.list === 'following').length, 1, 'the guest follows one person');
  assert.equal(hostPeople.find((p) => p.list === 'followers').nickname, 'Aunt May', 'the follower is saved under the name the sharer typed');
  // Nobody was asked: no request is left waiting on the sharer's page.
  assert.equal(await host.locator('#directory-requests button').count(), 0, 'no request is waiting for an answer');
  assert.equal(labelSent,false,'the host’s private label never travels to the coordinator');
  assert.equal(await guest.locator('#unified-invite-name').isVisible(),false);
  assert.deepEqual(problems,[]);
  console.log('Checking a later private room without a second invitation');
  const later=await host.context().newPage();
  await later.goto(base);
  await later.locator('#se-tabs [data-tab=room]').click();
  await later.fill('#entry-room-name','Another private room');
  assert.equal(await later.isChecked('#entry-public'),false);
  await later.click('#start-chat');
  await later.waitForFunction(()=>!!document.querySelector('#invite-output')?.value);
  const again=await guest.context().newPage();
  await again.goto(base);
  await again.locator('#se-tabs [data-tab=home]').click();
  await again.click('#directory-refresh');
  const next=again.locator('.directory-room-card').filter({hasText:'Another private room'});
  const join=next.getByRole('button',{name:'Join room',exact:true});
  await join.waitFor();
  // The same profile really is an accepted follower with access on Home.
  // Public search and public landing links must still ignore this room.
  const search=await guest.context().newPage();
  await search.goto(new URL('rooms/',base).href);
  await search.getByText('No rooms listed right now.',{exact:true}).waitFor();
  await search.fill('#search','Another private room');
  assert.equal(await search.locator('#results article').count(),0);
  assert(!(await search.content()).includes('Another private room'));
  const privateId=await later.evaluate(()=>{
    const params=new URLSearchParams(new URL(document.querySelector('#invite-output').value).hash.slice(1));
    return params.get('room')??params.get('go')?.split('.')[0];
  });
  assert(privateId);
  await search.goto(base+'?publicRoom='+privateId);
  await search.locator('#directory-status').filter({hasText:'no longer listed'}).waitFor();
  assert.equal(await search.locator('.directory-room-card').count(),0);
  await search.close();
  await join.click();
  await again.waitForFunction(()=>document.body.dataset.view==='room'&&document.querySelector('#unified-room-name')?.textContent==='Another private room');
  assert.equal(await later.locator('#directory-requests button').count(),0);
  const stranger=await open();
  await stranger.locator('#se-tabs [data-tab=home]').click();
  await stranger.click('#directory-refresh');
  await stranger.waitForFunction(()=>document.querySelector('#directory-status')?.textContent?.includes('No rooms listed'));
  assert.equal(await stranger.locator('.directory-room-card').count(),0);
  console.log('PASS');
} finally {
  await browser.close();
  server.server.closeAllConnections?.();
  await new Promise((ok) => server.server.close(ok));
}
