// Run in family-pilot with the built app. PILOT_REPORT must be a fresh private path.
// Two ordinary local peers exercise the host setting from a member's Share dialog.
import {clickChatPost} from './test-nickname.mjs';
import assert from 'node:assert/strict';
import {createHash, randomBytes} from 'node:crypto';
import {open} from 'node:fs/promises';
import {createControlServer} from '../server.mjs';
import {launchResourceBrowser} from './owned-resource-browser.mjs';
import {publicAppAssets, allowedPublicRequest} from './public-app-assets.mjs';

const {PILOT_REPORT, PILOT_BROWSER:executablePath, PILOT_VERSION:version, PILOT_APP_SHA256:digest}=process.env;
assert(/^[a-f0-9]{64}$/.test(digest));
const receipt=await open(PILOT_REPORT,'wx',0o600);
const log={passed:false, checks:{}, errors:[], appSha256:digest};
const createKey=randomBytes(24).toString('hex');
const control=createControlServer({testMode:false,createSecret:createKey,stateFile:'',iceServers:[],maxRooms:1});
let owner, watchdog;
async function reveal(page,id){
 const field=page.locator('#'+id);
 await field.evaluate(el=>{for(let p=el.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;});
 return field;
}
try{
 await new Promise((resolve,reject)=>control.server.once('error',reject).listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+control.server.address().port+'/';
 const spec=await publicAppAssets({base});
 owner=await launchResourceBrowser({executablePath,version,label:'selected-post-shared-link-settings',headless:false,
  autoplayPolicy:'document-user-activation-required',args:['--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns']});
 watchdog=setTimeout(()=>void owner.close().catch(()=>{}),75_000);
 async function peer(host){
  const context=await owner.browser.newContext({serviceWorkers:'block',viewport:{width:host?1280:390,height:844}});
  await context.route('**/*',async route=>{
   const req=route.request();
   if(allowedPublicRequest(spec,req.url(),req.method(),req.headers()))return route.continue();
   log.errors.push('Unexpected '+req.method()+' request');await route.abort();
  });
  const page=await context.newPage();page.setDefaultTimeout(12_000);
  page.on('pageerror',error=>log.errors.push(error.name));
  const [script]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname===spec.appPath),page.goto(host?base+'#host='+createKey:base)]);
  assert.equal(createHash('sha256').update(await script.body()).digest('hex'),digest);
  await page.waitForFunction(id=>document.getElementById(id)?.disabled===false,host?'start-chat':'join');
  return page;
 }
 const host=await peer(true);await host.click('#start-chat');
 await host.waitForFunction(()=>!!document.querySelector('#invite-output')?.value);
 const viewer=await peer(false);const invite=await host.locator('#invite-output').inputValue();
 await (await reveal(viewer,'invite-input')).fill(invite);await viewer.click('#join');
 await viewer.waitForFunction(()=>document.querySelector('#chat-status')?.textContent.startsWith('1 chat connection'));
 const post='A good save just before half-time.';
 await viewer.fill('#chat-text',post);await clickChatPost(viewer);
 await host.locator('#room-timeline').getByText(post,{exact:true}).first().waitFor();
 const share=viewer.locator('#room-timeline li').filter({hasText:post}).getByRole('button',{name:/share/i}).first();
 const revoke = await reveal(host,'direct-links-revoke');
 assert.equal(await revoke.getAttribute('aria-describedby'),'direct-links-help');
 assert.match(await host.locator('#direct-links-help').innerText(),/homepage visitors request an invitation/);
 await revoke.click();
 await host.waitForFunction(()=>document.querySelector('#direct-links-status').textContent.includes('links disabled'));
 await share.click();const panel=viewer.locator('dialog.selected-share[open]');
 await panel.getByText(/The host has turned off member and post links/).waitFor();
 assert.equal(await panel.locator('textarea').inputValue(),post);
 assert.equal(await panel.locator('[data-share-caption]').isVisible(),false);
 log.checks.disabledExplainedAndDraftKept=true;
 await (await reveal(host,'direct-links-enable')).click();
 await host.waitForFunction(()=>document.querySelector('#direct-links-status').textContent.includes('links enabled'));
 await panel.getByRole('button',{name:'Prepare share text'}).click();
 await panel.locator('[data-share-caption]').waitFor();
 const restored=await panel.locator('[data-share-caption]').textContent();
 assert(restored.includes(post)&&restored.includes('#room=')&&restored.includes('&share=')&&restored.includes('&post='));
 log.checks.freshSelectedPostPrepared=true;
 await panel.getByRole('button',{name:'Close',exact:true}).click();
 await (await reveal(host,'direct-links-revoke')).click();
 await host.waitForFunction(()=>document.querySelector('#direct-links-status').textContent.includes('links disabled'));
 const selectedUrl=restored.match(/https?:\/\/\S+/)?.[0];
 assert(selectedUrl);
 const newcomer=await peer(false);
 await newcomer.goto(selectedUrl);
 const reason=newcomer.locator('#tune-in-status-text');
 await newcomer.waitForFunction(()=>document.querySelector('#tune-in-status-text')?.textContent.includes('Room link unavailable'));
 assert(await reason.isVisible());
 assert.equal(await reason.evaluate(el=>getComputedStyle(el).color),'rgb(255, 255, 255)');
 assert.equal(await newcomer.locator('#tune-in-retry').innerText(),'Try again');
 log.checks.freshVisitorGetsReadableReason=true;
 assert.equal(log.errors.length,0);log.passed=true;
}catch(error){log.failure=String(error.message).replace(/(?:https?|wss?):\/\/\S+/g,'[URL]').replace(/[A-Za-z0-9_-]{28,}/g,'[id]').slice(0,340);}
finally{
 clearTimeout(watchdog);log.cleanup=(await owner?.close().catch(()=>null))?.passed===true;
 await control.close();log.passed&&=log.cleanup;
 await receipt.writeFile(JSON.stringify(log,null,2));await receipt.close();
 console.log(JSON.stringify(log));if(!log.passed)process.exitCode=1;
}
