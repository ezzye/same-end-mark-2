// Run after npm run build. An owner and a reader in separate browser profiles; synthetic words only.
// KEEP_SCREENSHOTS=/absolute/dir node checks/keep-longer-browser.mjs
import {clickChatPost} from './test-nickname.mjs';
import assert from 'node:assert/strict';
import {isAbsolute,join} from 'node:path';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';

const screenshots=process.env.KEEP_SCREENSHOTS;
assert.ok(!screenshots||isAbsolute(screenshots),'Screenshot directory must be an absolute path');
const launch={headless:true,...(process.env.PILOT_BROWSER?{executablePath:process.env.PILOT_BROWSER}:{channel:'chrome'})};
const service=createControlServer({testMode:true,iceServers:[]});
await new Promise((ok,no)=>service.server.once('error',no).listen(0,'127.0.0.1',ok));
const base='http://127.0.0.1:'+service.server.address().port;
const report={passed:false,checked:[]},timeout=30000;
let browser,stage='start';
const done=words=>{report.checked.push(words);stage=words;if(process.env.KEEP_STAGES==='1')console.error(words);};
const shot=async(page,name)=>{if(screenshots)await page.screenshot({path:join(screenshots,name+'.png')});};
const row=(page,text)=>page.locator('#room-timeline > li:visible').filter({hasText:text}).first();
const named=(scope,name)=>scope.getByRole('button',{name,exact:true});
try{
 browser=await chromium.launch(launch);
 const context=async(extra={})=>{
   const made=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,...extra});
   await made.route(request=>!request.href.startsWith(base+'/'),route=>route.abort());return made;
 };
 const open=async made=>{const page=await made.newPage();page.setDefaultTimeout(timeout);return page;};
 const owner=await context(),ownerPage=await open(owner);
 await ownerPage.goto(base);await ownerPage.locator('button[data-view-target=entry]').first().click();
 await ownerPage.locator('#lasting-pages summary').click();
 assert.equal(await ownerPage.locator('#keeper-attach-controls').isVisible(),false,'a browser is not offered the app\'s own controls');
 await ownerPage.fill('#page-name','Sunday match');await ownerPage.click('#page-create');
 await ownerPage.waitForFunction(()=>document.querySelector('#invite-output')?.value.includes('#go='));
 const link=await ownerPage.inputValue('#invite-output');
 const post=async words=>{await ownerPage.fill('#chat-text',words);await clickChatPost(ownerPage);};
 const first='The first goal went in early.',second='A long quiet spell after that.',third='Late equaliser from a corner.';
 await post(first);await post(second);await post(third);

 // The owner: Keep and Remove are plain buttons on every post and change the page for everyone.
 for(const words of [first,second,third]){
   await named(row(ownerPage,words).locator('.kept-actions'),'Keep').waitFor();
   await named(row(ownerPage,words).locator('.kept-actions'),'Remove').waitFor();
 }
 assert.equal(await ownerPage.getByText('Manage post',{exact:true}).count(),0);
 await named(row(ownerPage,first),'Keep').click();
 const kept=named(row(ownerPage,first),'Kept');await kept.waitFor();
 assert.equal(await kept.getAttribute('aria-pressed'),'true');
 done('the owner sees Keep and Remove on every post, and Keep shows as Kept');
 await ownerPage.locator('#kept-page-controls summary').click();
 await ownerPage.getByText(/MB used of a 5 GB limit\./).waitFor();
 await ownerPage.getByText('When the limit is reached, the oldest posts you have not kept make way, pictures and clips first. Kept posts are never taken.',{exact:true}).waitFor();
 await ownerPage.locator('#kept-page-controls input').fill('2');await named(ownerPage.locator('#kept-page-controls'),'Save limit').click();
 await ownerPage.getByText(/MB used of a 2 GB limit\./).waitFor();
 await shot(ownerPage,'phone-1-owner-keep-remove');
 await ownerPage.locator('#kept-page-controls summary').click();
 done('the owner sees what this device holds against its limit and can change the limit');

 // A reader: Keep and Remove change that reader's own device and nothing else.
 const reader=await context(),readerPage=await open(reader);
 await readerPage.goto(link);
 for(const words of [first,second,third])await row(readerPage,words).waitFor();
 assert.equal(await readerPage.locator('#room-timeline .kept-actions').count(),0,'a reader never gets the owner\'s controls');
 await named(row(readerPage,first).locator('.kept-here'),'Keep').click();
 await named(row(readerPage,first).locator('.kept-here'),'Kept here').waitFor();
 await named(row(ownerPage,second),'Keep').waitFor();
 done('a reader keeps a post on their own device; the owner\'s page is unchanged');
 readerPage.once('dialog',dialog=>{assert.match(dialog.message(),/off this device\? It stays in the room for everyone else\./);void dialog.accept();});
 await named(row(readerPage,second).locator('.kept-here'),'Remove').click();
 await row(readerPage,second).waitFor({state:'hidden'});
 await readerPage.getByText('Removed from this device. It is still in the room for everyone else.',{exact:true}).waitFor();
 await row(ownerPage,second).waitFor();
 await shot(readerPage,'phone-2-reader-kept-and-removed');
 done('a reader removes a post from their own device; the owner still has it');

 await readerPage.reload();
 await row(readerPage,first).waitFor();await row(readerPage,third).waitFor();
 await named(row(readerPage,first).locator('.kept-here'),'Kept here').waitFor();
 assert.equal(await row(readerPage,second).count(),0);
 done('the reader\'s choices are still there after the page is opened again');
 await readerPage.locator('#kept-page-controls summary').click();
 await readerPage.getByText('When the limit is reached, the oldest posts you have not kept here make way. This changes your device only.',{exact:true}).waitFor();
 await readerPage.locator('#kept-page-controls').scrollIntoViewIfNeeded();
 await shot(readerPage,'phone-3-reader-storage');
 await named(readerPage.locator('#kept-page-controls'),'Show the post I removed from this device').click();
 await row(readerPage,second).waitFor();
 await readerPage.locator('#kept-page-controls summary').click();
 done('the reader brings back what they removed');

 // The owner's page decides what is in the room: a post the owner removes goes from the reader too, kept or not.
 ownerPage.once('dialog',dialog=>{assert.match(dialog.message(),/goes from every device in the room/);void dialog.accept();});
 await named(row(ownerPage,first),'Kept').click();await named(row(ownerPage,first),'Keep').waitFor();
 await named(row(ownerPage,first),'Remove').click();
 await row(ownerPage,first).waitFor({state:'hidden'});
 await row(readerPage,first).waitFor({state:'hidden'});
 const saved=await readerPage.evaluate(()=>localStorage.getItem('same-end.local-keep.v1')??'');
 assert.doesNotMatch(saved,/"k":\["/,'a post the owner removed is no longer noted as kept here');
 done('a post the owner removes goes from the reader\'s device even when the reader kept it');

 // Keep a room for longer: opened from People and from About, with the choice to hold the screen on.
 await readerPage.locator('#se-tabs [data-tab=people]').click();
 await named(readerPage.locator('#people-dialog'),'Keep a room for longer').click();
 const apps=readerPage.locator('#apps-dialog');
 await apps.getByRole('heading',{name:'Keep a room for longer',exact:true}).waitFor();
 await apps.getByText(/A phone stops a page soon after its screen goes off/).waitFor();
 await apps.getByText(/In someone else's room, Keep holds a copy on this device/).waitFor();
 const awake=apps.locator('#stay-awake');
 if(await apps.locator('#stay-awake-row').isVisible()){
   await awake.check();
   await apps.locator('#stay-awake-status').filter({hasText:/screen/}).waitFor();
   assert.equal(await readerPage.evaluate(()=>localStorage.getItem('same-end.stay-awake.v1')),'on');
   done('a phone\'s browser can be asked to keep its screen on while in a room');
 }
 await shot(readerPage,'phone-4-keep-for-longer');
 await named(apps,'Close').click();
 assert(await readerPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no sideways scrolling at phone width');
 done('Keep a room for longer opens from People and says plainly what keeps a room');

 // Inside the Android app the page says "keep" with the room's name, and "stop" when the room is left.
 const phone=await context({userAgent:'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36 SameEndAndroid/0.1.0'});
 await phone.addInitScript(()=>{window.shellSaid=[];window.sameEndAndroid={postMessage:message=>window.shellSaid.push(message)};});
 const phonePage=await open(phone);
 await phonePage.goto(base);await phonePage.locator('button[data-view-target=entry]').first().click();
 await phonePage.locator('#lasting-pages summary').click();
 await phonePage.locator('#keeper-attach-controls').waitFor();
 await phonePage.fill('#keeper-invitation',link);await named(phonePage,'Keep this room in this app').click();
 await row(phonePage,third).waitFor();
 await phonePage.waitForFunction(()=>window.shellSaid.some(message=>message.startsWith('keep:')));
 await phonePage.waitForFunction(()=>window.shellSaid.includes('keep:Sunday match'),undefined,{timeout:15000});
 assert.equal(await phonePage.locator('#room-timeline .kept-here').count(),0,'the app holds the whole room, so it offers no choice post by post');
 assert.equal(await phonePage.locator('#stay-awake-row').isVisible(),false);
 await row(phonePage,third).scrollIntoViewIfNeeded();
 await shot(phonePage,'phone-5-android-app-keeping');
 await phonePage.evaluate(()=>window.dispatchEvent(new Event('same-end-shell-stop')));
 await phonePage.waitForFunction(()=>window.shellSaid.at(-1)==='stop');
 done('the Android app is told to keep the named room, and to stop when Stop keeping is pressed');
 report.passed=true;
}catch(error){report.failedAfter=stage;report.error=String(error?.stack??error);process.exitCode=1;}
finally{await browser?.close();await service.close();console.log(JSON.stringify(report,null,1));}
