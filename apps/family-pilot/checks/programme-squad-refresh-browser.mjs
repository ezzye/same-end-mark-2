import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';
const bundle=await build({stdin:{contents:"import {createProgrammeListingController} from './src/programme-listing.ts';window.makeListing=createProgrammeListingController",resolveDir:process.cwd(),loader:'ts'},bundle:true,format:'iife',write:false});
const browser=await chromium.launch({headless:true,...(process.env.PILOT_BROWSER?{executablePath:process.env.PILOT_BROWSER}:{})});
try{
 const page=await browser.newPage();await page.route('http://listing.test/**',route=>route.fulfill({status:200,contentType:'text/html',body:'<div id="listing"></div>'}));await page.goto('http://listing.test/');await page.addScriptTag({content:bundle.outputFiles[0].text});
 await page.evaluate(()=>{
  window.calls=[];window.changes=0;window.mode='initial';
  const fixture={title:'Halden v Marsh Town',url:'https://example.com/game/1',source:'Example',kind:'football',teams:['Halden','Marsh Town'],people:[],date:new Date(Date.now()+3600000).toISOString(),competition:'Cup'};
  window.controller=window.makeListing([document.querySelector('#listing')],{scope:()=>({roomId:'one',sourceKey:'key'}),storage:sessionStorage,onChange:()=>window.changes++,lookup:async query=>{
   window.calls.push(query);
   if(window.mode==='initial')return {status:'results',results:[fixture]};
   if(window.mode==='wrong')return {status:'results',results:[{...fixture,url:'https://example.com/game/2',people:['Wrong Player'],peopleContext:'match squad',score:'9-0'}]};
   if(window.mode==='failure')throw Error('offline');
   return {status:'results',results:[{...fixture,people:['Ada Halden'],peopleContext:'match squad',score:'9-0'}]};
  }});window.controller.render();
 });
 await page.locator('summary').click();await page.locator('textarea').fill('Halden v Marsh Town');await page.getByRole('button',{name:'Find and review'}).click();
 await page.locator('li').filter({hasText:'Example'}).getByRole('button',{name:'Select Halden v Marsh Town'}).waitFor();
 await page.evaluate(()=>window.mode='wrong');await page.locator('li').filter({hasText:'Example'}).getByRole('button',{name:'Select Halden v Marsh Town'}).click();
 await page.getByText('No squad found for this fixture. Existing details were kept.').waitFor();assert.equal(await page.evaluate(()=>window.calls.length),2);assert.deepEqual((await page.evaluate(()=>window.controller.active())).people,[]);
 await page.locator('textarea').fill('Unsent note');await page.locator('textarea').focus();await page.evaluate(()=>window.mode='correct');await page.getByRole('button',{name:'Refresh squad'}).click();
 await page.getByText('Squad refreshed from the same fixture. Check the names before relying on them.').waitFor();
 const toggle=page.getByRole('checkbox',{name:/team-sheet names/});
 assert.equal(await toggle.isChecked(),true);assert.deepEqual(await page.evaluate(()=>window.controller.speechHints()),['Halden','Marsh Town','Ada Halden']);
 await page.evaluate(()=>window.previousNames=window.controller.speechHints());
 await page.getByRole('button',{name:'Refresh squad'}).click();
 await page.getByText('Squad refreshed from the same fixture. Check the names before relying on them.').waitFor();
 assert(await page.evaluate(()=>window.previousNames===window.controller.speechHints()),'an unchanged squad must not discard a live partial window');
 await toggle.uncheck();assert.deepEqual(await page.evaluate(()=>window.controller.speechHints()),[]);await toggle.check();
 const active=await page.evaluate(()=>window.controller.active());assert.deepEqual(active.people,['Ada Halden']);assert.equal(active.peopleContext,'match squad');assert.equal(Object.hasOwn(active,'score'),false);assert.equal(await page.locator('textarea').inputValue(),'Unsent note');assert.equal(await page.evaluate(()=>window.changes),1);
 await page.evaluate(()=>window.mode='failure');await page.getByRole('button',{name:'Refresh squad'}).click();await page.getByText('Could not refresh the squad. Existing details were kept.').waitFor();assert.deepEqual((await page.evaluate(()=>window.controller.active())).people,['Ada Halden']);
 await page.getByRole('button',{name:'Select Halden v Marsh Town',exact:true}).click();
 assert.deepEqual(await page.evaluate(()=>window.controller.speechHints()),[]);assert.equal(await toggle.count(),0);
 await page.locator('li').filter({hasText:'Example'}).getByRole('button',{name:'Select Halden v Marsh Town'}).click();
 assert.equal(await toggle.isChecked(),true);
 await toggle.uncheck();await page.getByRole('button',{name:'Select Halden v Marsh Town',exact:true}).click();
 await page.locator('li').filter({hasText:'Example'}).getByRole('button',{name:'Select Halden v Marsh Town'}).click();
 assert.equal(await toggle.isChecked(),false);assert.deepEqual(await page.evaluate(()=>window.controller.speechHints()),[]);
 await page.evaluate(()=>window.controller.clearView());assert.equal(await page.locator('input[type=checkbox]').first().isChecked(),false);
 console.log('Squad refresh: bounded auto trigger, exact fixture, failure retention, draft and editor reset passed.');
}finally{await browser.close()}
