// The chat panel through the ordinary room controls: a host on a desktop, a guest on a phone
// and a second guest on a desktop, on local loopback. No provider, capture or user data.
// Run after npm run build. Set CHAT_PANEL_REPORT to a fresh private absolute path.
// CHAT_PANEL_SHOTS, an existing absolute folder, also keeps screenshots of each stage.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {build} from 'esbuild';
import {createControlServer} from '../server.mjs';
import {freshInvitation} from './fresh-invitation-browser.mjs';

const reportPath=process.env.CHAT_PANEL_REPORT,shots=process.env.CHAT_PANEL_SHOTS;
assert(reportPath?.startsWith('/'),'Set CHAT_PANEL_REPORT to an absolute private path');
assert(!shots||shots.startsWith('/'),'CHAT_PANEL_SHOTS must be an absolute folder');
const report={checks:{},passed:false};
const server=createControlServer({testMode:true,maxPeers:8,iceServers:[]});
let browser,stage='start',pages=[];
const timeout=Number(process.env.CHAT_PANEL_TIMEOUT)||30000,errors=[];
const at=name=>{stage=name;console.error(name)};
const bounded=(promise,ms=10000)=>Promise.race([promise,new Promise((_,reject)=>setTimeout(()=>reject(Error('cleanup timeout')),ms))]);
const shot=async(page,name)=>{if(shots)await page.screenshot({path:`${shots}/${name}.png`})};
const lines=page=>page.locator('#chat-log > li.chat-msg');
const line=(page,text)=>lines(page).filter({has:page.locator('.chat-text',{hasText:text})});
const say=async(page,text,{click=false}={})=>{
 await page.locator('#chat-text').fill(text);
 if(click)await page.locator('#chat-send').click();else await page.locator('#chat-text').press('Enter');
};
const logState=page=>page.evaluate(()=>{const log=document.querySelector('#chat-log');return {top:log.scrollTop,height:log.clientHeight,full:log.scrollHeight}});
const atEnd=async page=>{const s=await logState(page);return s.full-s.top-s.height<4};
try {
 await new Promise((resolve,reject)=>server.server.once('error',reject).listen(0,'127.0.0.1',resolve));
 const origin=`http://127.0.0.1:${server.server.address().port}`;
 const launch=process.env.PILOT_BROWSER?{executablePath:process.env.PILOT_BROWSER}:{channel:'chrome'};
 browser=await chromium.launch({...launch,args:['--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns']});
 at('isolated chat state regressions');
 const fixture=await browser.newPage({viewport:{width:393,height:700},hasTouch:true,isMobile:true});
 const bundle=await build({entryPoints:['src/chat-panel.ts'],bundle:true,format:'iife',globalName:'ChatTest',write:false});
 await fixture.setContent(`<meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0} #room-composer{height:180px} #chat-log{height:80px;overflow:auto} #space{height:1600px} #chat-open{position:fixed;bottom:0;left:0} .chat-full #room-composer{position:fixed;top:0}</style><div id="room-composer"><ol id="chat-log"></ol><p id="chat-empty"></p><button id="chat-latest"></button><div id="chat-replying"><span id="chat-replying-text"></span><button id="chat-reply-cancel"></button></div><div id="chat-quick"></div><button id="chat-emoji"></button><div id="chat-emoji-picker" hidden></div><button id="chat-close"></button><input id="chat-text"></div><button id="chat-open"><span id="chat-unread"></span></button><div id="space"></div>`);
 await fixture.addScriptTag({content:bundle.outputFiles[0].text});
 await fixture.evaluate(()=>{
  window.canReply=false;
  window.panel=ChatTest.createChatPanel(document.querySelector('#room-composer'),{input:document.querySelector('#chat-text'),canReply:()=>window.canReply});
  window.entries=[];window.panel.render(window.entries);
  window.makeEntry=(id,text,extra={})=>({id,author:'a'.repeat(16),name:'Ama',text,role:'viewer',own:false,recipients:[],queued:[],accepted:[],...extra});
 });
 await fixture.evaluate(()=>window.scrollTo(0,900));
 await fixture.evaluate(()=>{window.entries.push(window.makeEntry('1','first'));window.panel.render(window.entries)});
 assert.equal(await fixture.locator('#chat-unread').textContent(),'1','The first message is counted when chat is offscreen');
 assert.equal(await fixture.locator('#chat-unread').isHidden(),false);
 await fixture.evaluate(()=>window.scrollTo(0,0));
 assert(await fixture.locator('.chat-reply').isDisabled(),'Replies are unavailable without a peer');
 await fixture.evaluate(()=>{window.canReply=true;window.panel.render(window.entries)});
 assert(await fixture.locator('.chat-reply').isEnabled(),'Reply becomes available when a peer connects');
 await fixture.locator('.chat-reply').focus();
 await fixture.evaluate(()=>{window.entries.push(window.makeEntry('2','second'));window.panel.render(window.entries)});
 assert(await fixture.locator('.chat-reply').first().evaluate(e=>e===document.activeElement),'A new message preserves keyboard focus');
 await fixture.evaluate(()=>{window.entries.push(window.makeEntry('3','answer',{parent:{kind:'text',id:'1',author:'a'.repeat(16)}}));window.panel.render(window.entries)});
 assert.match(await fixture.locator('.chat-quote').textContent(),/first/);
 await fixture.evaluate(()=>{window.entries=window.entries.slice(1);window.panel.render(window.entries)});
 assert.doesNotMatch(await fixture.locator('.chat-quote').textContent(),/first/,'Removing the parent removes its cached quote');
 await fixture.locator('#chat-text').fill('abcd');
 await fixture.locator('#chat-text').evaluate(e=>e.setSelectionRange(2,2));
 await fixture.locator('#chat-quick [data-emoji="🔥"]').click();
 await fixture.locator('#chat-quick [data-emoji="👍"]').click();
 assert.equal(await fixture.locator('#chat-text').inputValue(),'ab🔥👍cd','Successive phone emoji stay at the caret');
 await fixture.evaluate(()=>window.scrollTo(0,900));
 await fixture.locator('#chat-open').click();
 assert(await fixture.evaluate(()=>document.body.classList.contains('chat-full')));
 await fixture.keyboard.press('Escape');
 assert(!await fixture.evaluate(()=>document.body.classList.contains('chat-full')),'Escape closes full-screen chat');
 await fixture.locator('#chat-open').click();
 await fixture.setViewportSize({width:1000,height:700});
 await fixture.waitForFunction(()=>!document.body.classList.contains('chat-full'),null,{timeout:5000});
 await fixture.close();report.checks.chatStateRegressions=true;
 const newPage=async(options={})=>{
  const context=await browser.newContext({serviceWorkers:'block',locale:'en-GB',...options});
  const page=await context.newPage();page.setDefaultTimeout(timeout);pages.push(page);
  page.on('pageerror',error=>errors.push(String(error.message).split('\n')[0]));
  return page;
 };
 const desktop={viewport:{width:1280,height:800}},phone={viewport:{width:393,height:852},isMobile:true,hasTouch:true};
 const ready=page=>page.waitForFunction(()=>document.body.dataset.view==='room'&&!document.querySelector('#chat-send').disabled,null,{timeout});
 const join=async(page,link,nickname)=>{
  await page.goto(link);await ready(page);
  if(await page.locator('#chat-name').isVisible())await page.locator('#chat-name').fill(nickname);
 };

 at('host opens a room and finds an empty chat');
 const host=await newPage(desktop);await host.goto(origin);
 await host.locator('#entry-room-name').fill('Chat panel check');
 await host.locator('#start-chat').click();
 await host.waitForFunction(()=>document.querySelector('#invite-output')?.value);
 await ready(host);
 if(await host.locator('#chat-name').isVisible())await host.locator('#chat-name').fill('Errol');
 assert(await host.locator('#chat-empty').isVisible(),'An empty chat says so');
 const place=await host.evaluate(()=>{
  const panel=document.querySelector('#room-composer').getBoundingClientRect(),stream=document.querySelector('#room-stream').getBoundingClientRect();
  return {besideFeed:panel.left>=stream.right-1,height:panel.height,width:panel.width,position:getComputedStyle(document.querySelector('#room-composer')).position};
 });
 assert(place.besideFeed&&place.height>=420&&place.width>=300&&place.position==='sticky','On a desktop the panel stands beside the feed, tall and pinned: '+JSON.stringify(place));
 report.checks.desktopPanelBesideFeed=true;

 at('enter sends, and the message is the sender’s own');
 await say(host,'Evening all, kick-off in ten');
 await line(host,'Evening all, kick-off in ten').waitFor();
 assert.equal(await host.locator('#chat-text').inputValue(),'','The box clears after sending');
 assert(await line(host,'Evening all').evaluate(e=>e.classList.contains('chat-own')));
 assert(await host.locator('#chat-empty').isHidden());
 await host.locator('#chat-text').press('Enter');
 assert.equal(await lines(host).count(),1,'Enter on an empty box sends nothing');
 report.checks.enterSends=true;

 at('a guest on a phone joins and the two talk');
 const ama=await newPage(phone);await join(ama,await freshInvitation(host),'Ama');
 await host.waitForFunction(()=>document.querySelector('#chat-people').textContent==='2 here',null,{timeout});
 await say(host,'Welcome in');
 await line(ama,'Welcome in').waitFor();
 const fromHost=line(ama,'Welcome in');
 assert.equal(await fromHost.locator('.chat-name').textContent(),'Errol');
 assert.equal(await fromHost.locator('.chat-host').count(),1,'The host is marked');
 assert(!await fromHost.evaluate(e=>e.classList.contains('chat-own')));
 await say(ama,'Hello from the phone',{click:true});
 await line(host,'Hello from the phone').waitFor();
 const fromAma=line(host,'Hello from the phone');
 assert.equal(await fromAma.locator('.chat-name').textContent(),'Ama');
 assert.equal(await fromAma.locator('.chat-badge').textContent(),'A');
 assert.equal(await fromAma.locator('.chat-host').count(),0);
 assert.match(await fromAma.locator('time').textContent(),/^\d{2}:\d{2}$/);
 report.checks.nicknamesBothWays=true;

 at('the inline Send control remains reachable in a phone keyboard-sized viewport');
 const viewportPolicy=await ama.locator('meta[name="viewport"]').getAttribute('content');
 assert(viewportPolicy.split(',').some(value=>value.trim()==='interactive-widget=resizes-content'));
 const draft='Sent from the smaller phone viewport',input=ama.locator('#chat-text'),send=ama.locator('#chat-send');
 await input.fill(draft);
 await ama.setViewportSize({width:393,height:435});
 await ama.waitForFunction(()=>{
  const button=document.querySelector('#chat-send'),r=button.getBoundingClientRect();
  return r.top>=0&&r.bottom<=innerHeight&&document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===button;
 },null,{timeout:5000});
 assert(await input.evaluate(e=>e===document.activeElement),'Resizing preserves the editing field');
 assert.equal(await input.inputValue(),draft);
 await send.tap();
 await line(host,draft).waitFor();
 assert.equal(await input.inputValue(),'');
 await ama.setViewportSize(phone.viewport);
 report.checks.keyboardSizedViewport=true;

 at('text that looks like markup stays text');
 await say(ama,'<img src=x onerror=window.__chatInjected=1>');
 await line(host,'<img src=x').waitFor();
 assert.equal(await host.locator('#chat-log img').count(),0);
 assert.equal(await host.evaluate(()=>window.__chatInjected),undefined);
 report.checks.textOnly=true;

 at('emoji from the quick row and the picker');
 assert.equal(await host.locator('#chat-quick [data-emoji]').count(),8);
 await host.locator('#chat-text').fill('Get in');
 await host.locator('#chat-quick [data-emoji="🔥"]').click();
 assert.equal(await host.locator('#chat-text').inputValue(),'Get in🔥');
 assert(await host.locator('#chat-text').evaluate(e=>e===document.activeElement),'With a keyboard the box keeps focus');
 await host.locator('#chat-text').press('Enter');
 await line(ama,'Get in🔥').waitFor();
 assert(await host.locator('#chat-emoji-picker').isHidden());
 await host.locator('#chat-emoji').click();
 assert(await host.locator('#chat-emoji-picker').isVisible());
 await host.waitForTimeout(100);assert(await atEnd(host),'Opening the picker keeps the newest message in view');
 assert.equal(await host.locator('#chat-emoji').getAttribute('aria-expanded'),'true');
 await host.locator('#chat-emoji-picker [data-emoji="🥳"]').click();
 await host.locator('#chat-emoji-picker [data-emoji="🏆"]').click();
 assert.equal(await host.locator('#chat-text').inputValue(),'🥳🏆');
 await shot(host,'desktop-picker');
 await host.keyboard.press('Escape');
 assert(await host.locator('#chat-emoji-picker').isHidden(),'Escape closes the picker');
 await host.locator('#chat-text').press('Enter');
 await line(ama,'🥳🏆').waitFor();
 assert(await line(ama,'🥳🏆').locator('.chat-text').evaluate(e=>e.classList.contains('chat-big')),'Emoji alone show large');
 assert(!await line(ama,'Get in🔥').locator('.chat-text').evaluate(e=>e.classList.contains('chat-big')));
 assert.equal(await host.locator('#chat-quick [data-emoji]').first().getAttribute('data-emoji'),'🏆','The last emoji used leads the quick row');
 await ama.locator('#chat-quick [data-emoji="👏"]').tap();
 assert.equal(await ama.locator('#chat-text').inputValue(),'👏');
 await ama.locator('#chat-send').tap();
 await line(host,'👏').waitFor();
 report.checks.emoji=true;

 at('reply quotes the message');
 await line(host,'Hello from the phone').getByRole('button',{name:'Reply'}).click();
 assert.match(await host.locator('#chat-replying').textContent(),/Replying to Ama: Hello from the phone/);
 await say(host,'Good to see you');
 await line(ama,'Good to see you').waitFor();
 assert.match(await line(ama,'Good to see you').locator('.chat-quote').textContent(),/Hello from the phone/);
 assert(await host.locator('#chat-replying').isHidden(),'The reply marker clears once sent');
 await line(host,'Welcome in').waitFor();
 assert.equal(await line(host,'Welcome in').getByRole('button',{name:'Reply'}).count(),0,'Nobody is offered a reply to themselves');
 await line(ama,'Welcome in').getByRole('button',{name:'Reply'}).tap();
 await ama.locator('#chat-reply-cancel').tap();
 assert(await ama.locator('#chat-replying').isHidden());
 await say(ama,'Not a reply',{click:true});
 await line(host,'Not a reply').waitFor();
 assert.equal(await line(host,'Not a reply').locator('.chat-quote').count(),0);
 report.checks.reply=true;

 at('a run from one person is grouped');
 await say(ama,'First of two',{click:true});await line(host,'First of two').waitFor();
 await say(ama,'Second of two',{click:true});await line(host,'Second of two').waitFor();
 assert.equal(await line(host,'Second of two').getAttribute('data-lead'),'false');
 assert(await line(host,'Second of two').locator('.chat-who').isHidden());
 report.checks.grouping=true;

 at('a third person sees who said what');
 const ben=await newPage(desktop);await join(ben,await freshInvitation(host),'Ben');
 await host.waitForFunction(()=>document.querySelector('#chat-people').textContent==='3 here',null,{timeout});
 await say(ben,'Ben here');
 await line(host,'Ben here').waitFor();await line(ama,'Ben here').waitFor();
 const hues=await host.evaluate(()=>[...document.querySelectorAll('#chat-log > li:not(.chat-own)')].map(e=>[e.querySelector('.chat-name')?.textContent,e.style.getPropertyValue('--chat-hue')]));
 const byName=new Map(hues);assert.notEqual(byName.get('Ama'),byName.get('Ben'),'Two people get two colours');
 report.checks.threePeople=true;

 at('the list follows new messages, and waits when someone reads back');
 await host.bringToFront();
 await host.locator('#chat-log').scrollIntoViewIfNeeded();
 for(let i=1;i<=22;i++){const text='Filler '+String(i).padStart(2,'0');await say(ben,text);await line(host,text).waitFor()}
 assert(await atEnd(host),'The list follows the newest message');
 const filled=await logState(host);assert(filled.full>filled.height+200,'A long chat scrolls inside the panel');
 assert(await host.evaluate(()=>document.scrollingElement.scrollWidth<=innerWidth+1));
 await host.locator('#chat-log').evaluate(log=>{log.scrollTop=0});
 await host.waitForTimeout(200);
 await say(ben,'While you were reading');
 await line(host,'While you were reading').waitFor({state:'attached'});
 assert.equal((await logState(host)).top,0,'Reading back is not interrupted');
 assert.equal((await host.locator('#chat-latest').textContent()).trim(),'1 new message ↓');
 await shot(host,'desktop-new-messages');
 await host.locator('#chat-latest').click();
 assert(await atEnd(host));assert(await host.locator('#chat-latest').isHidden());
 await host.locator('#chat-log').evaluate(log=>{log.scrollTop=0});await host.waitForTimeout(200);
 await say(host,'My own message brings me back');
 await line(host,'My own message brings me back').waitFor();
 assert(await atEnd(host),'Sending returns the sender to the newest message');
 await shot(host,'desktop-chat');
 if(shots){const theme=await host.evaluate(()=>document.body.dataset.theme);await host.evaluate(()=>{document.body.dataset.theme=document.body.dataset.theme==='dark'?'light':'dark'});await shot(host,'desktop-other-theme');await host.evaluate(theme=>{if(theme)document.body.dataset.theme=theme;else delete document.body.dataset.theme},theme)}
 report.checks.following=true;

 at('on a phone the panel fits the screen');
 const fit=await ama.evaluate(()=>{
  const inside=id=>{const r=document.querySelector(id).getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+.5&&r.width>0};
  return {page:document.scrollingElement.scrollWidth<=innerWidth+1,panel:inside('#room-composer'),box:inside('#chat-text'),send:inside('#chat-send'),emoji:inside('#chat-emoji'),
   log:document.querySelector('#chat-log').clientHeight,screen:innerHeight};
 });
 assert(fit.page&&fit.panel&&fit.box&&fit.send&&fit.emoji,'Nothing runs off a phone screen: '+JSON.stringify(fit));
 assert(fit.log>=110&&fit.log<=fit.screen*.4,'In the page the list keeps to part of the screen: '+JSON.stringify(fit));
 await ama.locator('#room-composer').scrollIntoViewIfNeeded();
 await shot(ama,'phone-in-page');

 at('scrolled away, a Chat button counts what arrives and opens the chat full screen');
 await ama.locator('#chat-log').evaluate(log=>{log.scrollTop=log.scrollHeight});
 await ama.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
 await ama.locator('#chat-open').waitFor();
 await say(ben,'Ama, are you there?');
 await ama.waitForFunction(()=>document.querySelector('#chat-unread').textContent==='1'&&!document.querySelector('#chat-unread').hidden,null,{timeout});
 await shot(ama,'phone-chat-button');
 const feedTopBeforeChat=await ama.locator('#room-stream').evaluate(e=>e.getBoundingClientRect().top);
 await ama.locator('#chat-open').tap();
 await ama.waitForFunction(()=>document.body.classList.contains('chat-full'));
 const full=await ama.evaluate(()=>{const r=document.querySelector('#room-composer').getBoundingClientRect(),hit=document.elementFromPoint(innerWidth/2,innerHeight-30);
  return {covers:r.left<=0&&r.top<=0&&r.right>=innerWidth&&r.bottom>=innerHeight-1,onTop:!!hit?.closest('#room-composer'),unread:document.querySelector('#chat-unread').hidden,button:document.querySelector('#chat-open').hidden}});
 assert(full.covers&&full.onTop&&full.unread&&full.button,'Full-screen chat covers the page and clears the count: '+JSON.stringify(full));
 assert(await atEnd(ama));
 await line(ama,'Ama, are you there?').waitFor();
 await say(ama,'Here, on the phone',{click:true});
 await line(ben,'Here, on the phone').waitFor();
 await ama.locator('#chat-emoji').tap();
 await ama.locator('#chat-emoji-picker [data-emoji="⚽"]').tap();
 assert.equal(await ama.locator('#chat-text').inputValue(),'⚽');
 await shot(ama,'phone-full-screen');
 await ama.locator('#chat-close').tap();
 await ama.waitForFunction(()=>!document.body.classList.contains('chat-full'));
 assert(await ama.locator('#chat-emoji-picker').isHidden());
 assert.equal(await ama.evaluate(()=>getComputedStyle(document.querySelector('#room-composer')).position),'static');
 await ama.waitForFunction(top=>Math.abs(document.querySelector('#room-stream').getBoundingClientRect().top-top)<=2,feedTopBeforeChat,{timeout:3000});
 report.checks.phoneFullScreen=true;

 at('the panel holds together from a small phone to a wide desktop');
 for(const [width,height] of [[320,640],[768,1024],[919,700],[920,700],[1280,560],[1440,900]]){
  await host.setViewportSize({width,height});await host.waitForTimeout(150);
  const g=await host.evaluate(()=>{
   const rect=id=>document.querySelector(id).getBoundingClientRect(),panel=rect('#room-composer'),stream=rect('#room-stream'),within=id=>{const r=rect(id);return r.width>0&&r.left>=panel.left-.5&&r.right<=panel.right+.5};
   return {page:document.scrollingElement.scrollWidth<=innerWidth+1,position:getComputedStyle(document.querySelector('#room-composer')).position,beside:panel.left>=stream.right-1,above:panel.bottom<=stream.top+1,
    parts:['#chat-log','#chat-quick','#chat-emoji','#chat-text','#chat-send'].filter(id=>!within(id)),log:rect('#chat-log').height,panel:panel.height,sendWidth:rect('#chat-send').width,box:rect('#chat-text').width};
  });
  const label=`${width}x${height}: ${JSON.stringify(g)}`;
  assert(g.page&&!g.parts.length&&g.log>=100&&g.box>=120,label);
  assert(await atEnd(host),'Still on the newest message at '+label+JSON.stringify(await logState(host)));
  if(width>=920)assert(g.beside&&g.position==='sticky'&&g.panel<=height,label);else assert(g.above&&g.position==='static',label);
  await shot(host,`size-${width}x${height}`);
 }
 await host.setViewportSize(desktop.viewport);
 report.checks.sizes=true;

 at('the feed keeps its own record of the same messages');
 assert(await host.locator('#room-timeline li[data-entry-type="text"]').count()>0);
 report.checks.feedKeepsChat=true;

 at('a post the owner removes from the page leaves the chat too');
 host.once('dialog',dialog=>dialog.accept());
 await host.locator('#room-timeline > li').filter({hasText:'Not a reply'}).first().getByRole('button',{name:'Remove',exact:true}).click();
 await line(host,'Not a reply').waitFor({state:'detached'});
 await line(ama,'Not a reply').waitFor({state:'detached'});
 assert.equal(await line(host,'First of two').count(),1,'Only the removed post goes');
 report.checks.ownerRemoval=true;

 at('leaving clears the chat');
 await ben.locator('#leave').click();
 await ben.waitForFunction(()=>document.body.dataset.view!=='room',null,{timeout});
 assert.equal(await ben.locator('#chat-log > li').count(),0);
 report.checks.leavingClears=true;

 assert.deepEqual(errors,[],'No page errors');
 report.passed=true;
} catch(error){for(const [index,page] of pages.entries())await bounded(shot(page,'failed-'+index),5000).catch(()=>{});report.failure={stage,reason:String(error.message).split('\n').slice(0,7).join(' | ').replace(/https?:\/\/\S+/g,'[URL]').replace(/[A-Za-z0-9_-]{22,}/g,'[value]')};report.errors=errors}
finally {await bounded(browser?.close()??Promise.resolve()).catch(()=>{report.passed=false;report.cleanup='browser timeout'});await bounded(server.close()).catch(()=>{report.passed=false;report.cleanup='server timeout'});await writeFile(reportPath,JSON.stringify(report,null,2)+'\n',{mode:0o600,flag:'wx'});console.log(JSON.stringify(report));process.exit(report.passed?0:1);}
