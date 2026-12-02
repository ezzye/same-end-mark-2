// Local, synthetic check of listing approval across two browser engines.
// EDITOR_REPORT=/absolute/private/path.json node checks/directory-direct-join-browser.mjs
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {createControlServer} from '../server.mjs';
const output=process.env.EDITOR_REPORT;assert(output?.startsWith('/'));
const service=createControlServer({testMode:true,iceServers:[]});
const report={checks:{},passed:false};let chrome,fox,stage='start';
const wait={timeout:30000};
try{
 await new Promise((resolve,reject)=>service.server.once('error',reject).listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+service.server.address().port;
 chrome=await chromium.launch(process.env.PILOT_BROWSER?{executablePath:process.env.PILOT_BROWSER}:{channel:'chrome'});
 fox=await firefox.launch(process.env.PILOT_FIREFOX?{executablePath:process.env.PILOT_FIREFOX}:{});
 const host=await chrome.newPage(),guest=await fox.newPage(),other=await fox.newPage();
 stage='list with undertaking';await host.goto(base);await host.locator('#entry-room-name').fill('Generated listed room');
 await host.getByText('Hosting settings',{exact:true}).click();await host.locator('#entry-undertaking').check();await host.locator('#entry-public').check();
 await host.locator('#start-chat').click();await host.waitForFunction(()=>document.body.dataset.view==='room',null,wait);
 const card=p=>p.locator('#directory-rooms .directory-room-card').filter({has:p.getByRole('heading',{name:'Generated listed room',exact:true})});
 const ask=async(p,name)=>{await p.goto(base);await p.locator('#se-tabs [data-tab=home]').click();const c=card(p);await c.getByRole('button',{name:'Ask to follow',exact:true}).click(wait);await c.getByLabel('Your nickname').fill(name);await c.getByRole('button',{name:'Send to the host',exact:true}).click();await p.locator('#directory-pending').getByText('Waiting for the host.',{exact:true}).waitFor(wait);assert.equal(await c.locator('a.directory-join').count(),0);};
 stage='visitors ask';await ask(guest,'Visitor one');await ask(other,'Visitor two');
 assert.ok(await guest.locator('#session-panel').isHidden());assert.ok(await other.locator('#session-panel').isHidden());report.checks.listedStrangersMustAsk=true;
 stage='owner accepts one and declines one';await host.locator('#se-tabs [data-tab=people]').click();
 const request=name=>host.locator('#directory-requests article.join-request').filter({has:host.getByRole('heading',{name,exact:true})});
 await request('Visitor one').getByRole('button',{name:'Accept',exact:true}).click(wait);
 await request('Visitor two').getByRole('button',{name:'Ignore',exact:true}).click(wait);
 await guest.locator('#directory-pending').getByRole('button',{name:'Join room',exact:true}).click(wait);
 await guest.waitForFunction(()=>document.body.dataset.view==='room',null,wait);
 await other.locator('#directory-pending').getByText('The host declined this request.',{exact:true}).waitFor(wait);
 assert.equal(await other.locator('#directory-pending').getByRole('button',{name:'Join room',exact:true}).count(),0);
 report.checks.acceptAndDenyAcrossEngines=true;report.passed=true;
}catch(error){report.failure={stage,reason:String(error.message).split('\n')[0].replace(/https?:\/\/\S+/g,'[URL]').replace(/[A-Za-z0-9_-]{22,}/g,'[value]').slice(0,180)};}
finally{await chrome?.close().catch(()=>{});await fox?.close().catch(()=>{});await service.close();await writeFile(output,JSON.stringify(report,null,2)+'\n',{mode:0o600,flag:'wx'});console.log(JSON.stringify(report));if(!report.passed)process.exitCode=1;}
