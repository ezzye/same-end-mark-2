// Run with node checks/room-search-browser.mjs after the normal build. Loopback only.
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import {createControlServer} from '../server.mjs';

const service=createControlServer({testMode:true,iceServers:[],maxRooms:6});
let browser;
try{
 await new Promise((ok,fail)=>service.server.once('error',fail).listen(0,'127.0.0.1',ok));
 const origin='http://127.0.0.1:'+service.server.address().port;
 const engine=process.env.SEARCH_WEBKIT?webkit:process.env.SEARCH_FIREFOX?firefox:chromium;
 browser=await engine.launch(process.env.SEARCH_WEBKIT||process.env.SEARCH_FIREFOX
  ?{executablePath:process.env.SEARCH_WEBKIT||process.env.SEARCH_FIREFOX}:{channel:'chrome'});
 const errors=[],traffic=[];
 const open=async(context,width=390)=>{
  const page=await (context??await browser.newContext({serviceWorkers:'block'})).newPage();
  page.setDefaultTimeout(15000);
  await page.setViewportSize({width,height:844});
  page.on('pageerror',e=>errors.push(e.message));
  await page.route(/^https?:/,route=>{
   const request=route.request(),url=new URL(request.url());
   if(url.origin!==origin){errors.push('unexpected origin');return route.abort()}
   if(request.frame().url().startsWith(origin+'/rooms/')&&!request.isNavigationRequest()){
    traffic.push({path:url.pathname+url.search,method:request.method(),referrer:request.headers().referer});
   }
   return route.continue();
  });
  return page;
 };
 const capture=async(page,key)=>{
  if(process.env.SEARCH_SHOTS){
   await page.evaluate(()=>document.fonts.ready);
   await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
   await page.screenshot({path:process.env.SEARCH_SHOTS+'/'+key+'.png'});
   assert.equal(await page.locator('header').count(),1);
  }
 };
 const listing='Café cup final',secret='Unlisted chess night';
 const owner=async(name,listed)=>{
  const page=await open(undefined,1280);
  await page.goto(origin);
  await page.fill('#entry-room-name',name);
  if(listed){
   await page.click('.se-setup summary');
   await page.check('#entry-undertaking');
   await page.check('#entry-public');
   await page.uncheck('#entry-cover');
  }
  await page.click('#start-chat');
  await page.waitForFunction(()=>document.body.dataset.view==='room'&&!!document.querySelector('#invite-output').value);
  return page;
 };
 const host=await owner(listing,true);
 const guest=await owner(secret,false);
 await host.click('#room-controls > summary');
 await host.click('#directory-host > summary');
 await host.waitForFunction(()=>document.querySelector('#directory-listing [name=listed]').checked);
 await host.fill('#directory-listing [name=description]','Sunday knockout');
 await host.fill('#directory-listing [name=host]','Kai');
 await host.click('#directory-save');
 await host.waitForFunction(async()=> (await (await fetch('/api/directory?includeAway=1')).json()).rooms.some(r=>r.host==='Kai'));
 const rows=(await (await fetch(origin+'/api/directory?includeAway=1')).json()).rooms;
 assert.equal(rows.length,1);
 const id=rows[0].roomId;
 const privateId=await guest.evaluate(()=>{
  const params=new URLSearchParams(new URL(document.querySelector('#invite-output').value).hash.slice(1));
  return params.get('room')??params.get('go')?.split('.')[0];
 });
 assert(privateId&&id!==privateId);
 const visitor=await open(guest.context());
 await visitor.goto(origin);
 await visitor.waitForSelector('#directory-rooms .directory-card');
 assert.equal(await visitor.getAttribute('#find-rooms','href'),'/rooms/');
 await capture(visitor,'home-search');
 await visitor.click('#find-rooms');
 await visitor.waitForSelector('#results article');
 assert.equal(await visitor.innerText('h2'),listing);
 assert(!((await visitor.content()).includes(secret)));
 assert(!(await visitor.content()).includes(privateId));
 for(const width of [320,390,768,1280]){
  await visitor.setViewportSize({width,height:844});
  assert(await visitor.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 }
 await visitor.setViewportSize({width:390,height:844});
 await capture(visitor,'listed-search');
 const query=visitor.getByRole('searchbox');
 await query.fill('CHESS');
 assert.equal(await visitor.locator('article').count(),0);
 assert.equal(await visitor.innerText('#status'),'No matching rooms.');
 await query.fill('  sunday   KAI  cafe  ');
 assert.equal(await visitor.innerText('h2'),listing);
 assert.equal(visitor.url(),origin+'/rooms/');
 await visitor.click('#clear');
 assert.equal(await query.inputValue(),'');
 await visitor.click('h2 a');
 await visitor.waitForSelector('#back');
 await visitor.waitForSelector('article .open');
 assert.equal(await visitor.title(),listing+' · Same End');
 assert.equal(await visitor.getAttribute('link[rel=canonical]','href'),origin+'/rooms/?publicRoom='+id);
 assert.equal(await visitor.getAttribute('.open','href'),'/?publicRoom='+id);
 await capture(visitor,'listed-detail');
 const detail=visitor.url();
 assert.equal(await visitor.getAttribute('meta[name=robots]','content'),'index, follow');
 const opened=await open();
 await opened.goto(origin+'/rooms/');
 await opened.click('article .open');
 await opened.waitForSelector('.directory-room-card .directory-join');
 assert.equal(await opened.innerText('.directory-room-card h3'),listing);
 assert.equal(await opened.getAttribute('meta[name=robots]','content'),'noindex');
 assert.equal(await opened.isVisible('#sample-open'),false);
 assert.equal(await opened.isVisible('#leave'),false);
 await opened.close();

 // An authorised browser and a stranger get the same answer for a guessed private ID.
 for(const context of [guest.context(),undefined]){
  const denied=await open(context);
  for(const suffix of ['?publicRoom='+privateId,'?publicRoom='+id+'&join=private','?publicRoom='+id+'#host=private','#go=private']){
   await denied.goto(origin+'/rooms/'+suffix);
   await denied.getByText('Room not listed.',{exact:true}).waitFor();
   assert.equal(await denied.getAttribute('meta[name=robots]','content'),'noindex, nofollow');
   assert.equal(await denied.locator('article,link[rel=canonical]').count(),0);
   assert(!(await denied.content()).includes(secret));
   assert(!(await denied.content()).includes(listing));
   assert(!(await denied.content()).includes(privateId));
  }
  await denied.close();
 }
 await host.click('#directory-unlist');
 await host.waitForFunction(async()=> (await (await fetch('/api/directory?includeAway=1')).json()).rooms.length===0);
 await visitor.bringToFront();
 await visitor.click('#retry');
 await visitor.getByText('Room not listed.',{exact:true}).waitFor();
 assert.equal(await visitor.locator('article,link[rel=canonical]').count(),0);
 assert(!(await visitor.content()).includes(listing));
 assert.equal(await visitor.getAttribute('meta[name=robots]','content'),'noindex, nofollow');
 await visitor.goto(detail);
 await visitor.getByText('Room not listed.',{exact:true}).waitFor();
 await visitor.click('#back');
 await visitor.getByText('No rooms listed right now.',{exact:true}).waitFor();
 assert.equal(await visitor.getAttribute('#try','href'),'/');
 assert(await visitor.isVisible('#try'));
 assert(traffic.some(r=>r.path==='/api/directory?includeAway=1'));
 for(const r of traffic){
  assert.equal(r.method,'GET');
  assert(!r.referrer);
  assert(r.path==='/api/directory?includeAway=1'||r.path==='/room-search.js'||r.path==='/favicon.ico'||r.path.startsWith('/fonts/')||r.path==='/photos/floodlit-stadium-960.webp',r.path);
 }
 const fixture=await open();
 let fail=false;
 const synthetic=(letter,title,fields={})=>({...rows[0],roomId:letter.repeat(22),title,...fields});
 const rooms=[synthetic('a','Garden radio',{host:'Asha',description:'Rare grooves from the record box.'}),
  synthetic('b','Sunday football',{host:'Sam',description:'Cup final',held:true}),
  synthetic('c','Cinema club',{host:'Lee',description:'The weekly film',availability:'host-away'}),
  synthetic('d',secret,{forFollowers:true}),synthetic('e',secret,{link:'private'})];
 await fixture.context().addCookies([{url:origin,name:'session',value:'private'}]);
 await fixture.route('**/api/directory**',async route=>{
  const req=route.request();
  assert.equal(req.url(),origin+'/api/directory?includeAway=1');
  assert.equal((await req.allHeaders()).cookie,undefined);
  await route.fulfill(fail?{status:503}:{json:{rooms,plans:[{title:secret}]}});
 });
 await fixture.goto(origin+'/rooms/');
 await fixture.waitForSelector('article');
 assert.equal(await fixture.locator('article').count(),3);
 assert(!(await fixture.content()).includes(secret));
 await fixture.setViewportSize({width:1100,height:780});
 await capture(fixture,'listed-desktop');
 rooms[0].title='<img src=x onerror=alert(1)>';
 await fixture.click('#retry');
 await fixture.getByText(rooms[0].title,{exact:true}).waitFor();
 assert.equal(await fixture.locator('article img').count(),0);
 fail=true;
 await fixture.click('#retry');
 await fixture.getByText(/Couldn’t load rooms/).waitFor();
 assert.equal(await fixture.locator('article').count(),0);
 await fixture.fill('#search','football');
 assert.equal(await fixture.locator('article').count(),0);
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({pass:true,engine:engine.name(),widths:4,anonymous:true,privateProfile:true,unlisted:true,search:true,approval:true,withdrawal:true,failureClears:true}));
}finally{
 await browser?.close();
 await service.close();
}
