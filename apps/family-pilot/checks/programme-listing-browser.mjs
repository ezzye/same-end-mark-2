import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';
const bundle=await build({stdin:{contents:`import {createProgrammeListingController,splitProgrammeInput} from './src/programme-listing.ts';window.makeListing=createProgrammeListingController;window.splitListing=splitProgrammeInput`,resolveDir:process.cwd(),loader:'ts'},bundle:true,format:'iife',write:false});
const browser=await chromium.launch({headless:true,...(process.env.PILOT_BROWSER?{executablePath:process.env.PILOT_BROWSER}:{})});
try {
 const page=await browser.newPage();
 // A document with a real origin permits sessionStorage across reload.
 await page.route('http://listing.test/**',route=>route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><div id="listing"></div>'}));
 await page.goto('http://listing.test/');
 const install=async()=>{await page.addScriptTag({content:bundle.outputFiles[0].text});await page.evaluate(()=>{window.scope={roomId:'room-a',sourceKey:'host-a'};window.controller=window.makeListing([document.querySelector('#listing')],{scope:()=>window.scope,storage:sessionStorage,lookup:async query=>({status:'results',results:[{title:query+' public',source:'Example',url:'https://example.com/',kind:'football',teams:['A','B'],people:Array.from({length:46},(_,i)=>'Player '+i),peopleContext:'series cast'}]})});window.controller.render()})};
 await install();assert.deepEqual(await page.evaluate(()=>window.splitListing('England v Spain and France v Germany')),['England v Spain','France v Germany']);assert.deepEqual(await page.evaluate(()=>window.splitListing('15 November programme\n2026 World Cup')),['15 November programme','2026 World Cup']);assert.deepEqual(await page.evaluate(()=>window.splitListing('15 November 2026:\nEngland v Spain\nFrance v Germany')),['England v Spain','France v Germany']);
 await page.locator('#listing > details > summary').click();await page.locator('textarea').fill('unsent host draft');await page.evaluate(()=>window.controller.render());assert.equal(await page.locator('textarea').inputValue(),'unsent host draft');await page.locator('textarea').fill('England v Spain and France v Germany');await page.getByRole('button',{name:'Find and review'}).click();await page.getByRole('button',{name:'Select France v Germany',exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>window.controller.active()),null);
 await page.getByRole('button',{name:'Select France v Germany',exact:true}).focus();await page.keyboard.press('Enter');assert.equal((await page.evaluate(()=>window.controller.active())).title,'France v Germany');
 await page.getByRole('button',{name:'Select England v Spain public'}).click();assert.equal((await page.evaluate(()=>window.controller.active())).title,'England v Spain public');assert.equal((await page.evaluate(()=>window.controller.active())).people.length,46);assert.equal((await page.evaluate(()=>window.controller.active())).peopleContext,'series cast');assert.equal(await page.getByText('series cast (46)').count(),2);
 await page.reload();await install();assert.equal((await page.evaluate(()=>window.controller.active())).title,'England v Spain public');
 await page.evaluate(()=>{window.scope={roomId:'room-b',sourceKey:'host-b'};window.controller.render()});assert.equal(await page.evaluate(()=>window.controller.active()),null);
 await page.evaluate(()=>{window.scope=null;window.controller.render()});assert.equal(await page.locator('#listing').isHidden(),true);assert.equal(await page.evaluate(()=>window.controller.active()),null);
 await page.evaluate(()=>{window.scope={roomId:'room-a',sourceKey:'host-a'};window.controller.render()});await page.locator('#listing > details > summary').click();await page.getByRole('button',{name:'Clear listing'}).click();assert.equal(await page.evaluate(()=>window.controller.active()),null);
 await page.evaluate(()=>{window.count=0;window.controller=window.makeListing([document.querySelector('#listing')],{scope:()=>window.scope,storage:sessionStorage,onChange:()=>window.count++,lookup:async()=>{throw Error('refused')}});window.controller.render()});
 await page.locator('#listing > details > summary').click();await page.locator('textarea').fill('England v Spain and France v Germany on 18 November 2026');await page.getByRole('button',{name:'Find and review'}).click();await page.getByText('Your listing (not checked)',{exact:false}).first().waitFor();
 assert.equal(await page.getByRole('button',{name:'Select England v Spain',exact:true}).count(),1);await page.getByRole('button',{name:'Select England v Spain',exact:true}).click();assert.equal((await page.evaluate(()=>window.controller.active())).date,'18 November 2026');assert.equal(await page.evaluate(()=>window.count),1);
 await page.getByRole('button',{name:'Clear listing'}).click();assert.equal(await page.evaluate(()=>window.count),2);
 await page.locator('textarea').fill('Brian Moore introduces highlights from August 1975 including Queens Park Rangers against West Ham, Leeds United against Sheffield United, and Sunderland against Blackpool.');
 await page.getByRole('button',{name:'Find and review'}).click();
 await page.getByRole('button',{name:'Select Sunderland v Blackpool',exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:/^Select /}).count(),3);
 await page.getByRole('button',{name:'Select Leeds United v Sheffield United',exact:true}).click();
 assert.equal((await page.evaluate(()=>window.controller.active())).dateScope,'August 1975');
 await page.getByRole('button',{name:'Clear listing'}).click();

 await page.evaluate(()=>{window.controller=window.makeListing([document.querySelector('#listing')],{scope:()=>window.scope,storage:sessionStorage,lookup:async()=>({status:'results',results:Array.from({length:4},(_,i)=>({title:'Match '+(i+1),source:'ITVX',url:'https://example.com/',kind:'football',teams:[],people:[],dateScope:'June 1996'}))})});window.controller.render()});
 await page.locator('#listing > details > summary').click();await page.locator('textarea').fill('https://example.com/');await page.getByRole('button',{name:'Find and review'}).click();await page.getByRole('button',{name:'Select Match 4'}).waitFor();assert.equal(await page.getByText('Your listing (not checked)').count(),0);assert.equal(await page.getByText('Date context: June 1996',{exact:false}).count(),4);await page.getByRole('button',{name:'Select Match 4'}).click();assert.equal((await page.evaluate(()=>window.controller.active())).dateScope,'June 1996');

 console.log('Programme listing browser: selection, switch, reload, room isolation, viewer exclusion and clear passed.');
} finally {await browser.close()}
