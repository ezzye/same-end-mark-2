// Test-mode signed transcripts, local authenticated gateway and scripted provider.
// This checks request isolation, not editorial quality or real provider behaviour.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';

const lookupCalls=[];
const control=createControlServer({
  testMode:true,maxPeers:4,iceServers:[],commentaryEditor:true,
  programmeLookup:async({query})=>{
    lookupCalls.push(query);
    const first=query==='Halden v Marsh Town';
    return {status:'results',results:[{title:query,source:'Synthetic Registry',url:'https://example.com/listing',
      kind:'football',teams:first?['Halden','Marsh Town']:['Westford','Eastport'],
      people:[first?'Ada Halden':'Bea Westford'],peopleContext:'match squad',date:first?'2026-11-18':'2026-11-19'}],
      sources:[{name:'Synthetic Registry',status:'ok'}]};
  },
  commentaryGenerate:async({transcripts,freshRefs=[]})=>{
    const t=transcripts[(freshRefs.at(-1)??transcripts.length)-1];
    return {kind:'update',headline:'A passage of play',significance:2,
      text:'The teams are playing on the near side. The speakers describe the action as it develops.',
      model:'deepseek-flash',usage:{},notes:[],evidence:[{id:t.id,revision:t.revision,quote:t.text}]};
  }
});
await new Promise((resolve,reject)=>{control.server.once('error',reject);control.server.listen(0,'127.0.0.1',resolve)});
const base=`http://127.0.0.1:${control.server.address().port}/`;
const browser=await chromium.launch({headless:true,...(process.env.PILOT_BROWSER?{executablePath:process.env.PILOT_BROWSER}:{})});
const requests=[];
try {
  const host=await browser.newPage();
  host.on('request',request=>{
    if(new URL(request.url()).pathname==='/api/commentary'&&request.method()==='POST')requests.push(request.postDataJSON());
  });
  await host.goto(base);
  await host.waitForFunction(()=>!document.querySelector('#start-chat').disabled);
  await host.click('#start-chat');
  await host.waitForFunction(()=>!!document.querySelector('#invite-output').value);
  const invite=await host.locator('#invite-output').inputValue();
  const viewer=await browser.newPage();await viewer.goto(base);await viewer.fill('#invite-input',invite);await viewer.click('#join');
  await host.waitForFunction(()=>document.querySelector('#chat-status').textContent.startsWith('1 chat connection'),null,{timeout:30000});
  if(!await host.locator('#room-controls').evaluate(e=>e.open))await host.locator('#room-controls > summary').click();
  const panel=host.locator('#host-programme-listing');await panel.locator(':scope > details > summary').click();
  await panel.locator('textarea').fill('Halden v Marsh Town\nWestford v Eastport');
  await panel.getByRole('button',{name:'Find and review'}).click();
  const firstResult=panel.locator('li').filter({hasText:'Synthetic Registry'}).filter({hasText:'Halden v Marsh Town'});
  await firstResult.getByRole('button',{name:'Select Halden v Marsh Town',exact:true}).click();
  assert.deepEqual(lookupCalls.sort(),['Halden v Marsh Town','Westford v Eastport'].sort(),
    'both host-authorised lookup requests reached the server lookup');
  await host.evaluate(()=>sameEndPilotTest.enableFixtureEditor());
  const first='Halden attack down the left and the referee points to the spot for a penalty.';
  const second='Westford attack through midfield and the referee points to the spot for a penalty.';
  const publish=async(text,start)=>host.evaluate(async({text,start})=>{
    const entry=await sameEndPilotTest.publishFixtureTranscript(text,start,start+7000);return !!entry?.signature;
  },{text,start});
  assert(await publish(first,0));
  await host.waitForFunction(()=>document.querySelectorAll('#room-timeline li[data-entry-type="commentary"]').length>0,null,{timeout:70000});
  const secondResult=panel.locator('li').filter({hasText:'Synthetic Registry'}).filter({hasText:'Westford v Eastport'});
  await secondResult.getByRole('button',{name:'Select Westford v Eastport',exact:true}).click();
  assert(await publish(second,45000));
  const deadline=Date.now()+70000;
  while(requests.length<2&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,100));
  assert(requests.length>=2,'two normal Editor requests dispatched');
  const [before,after]=requests.filter(r=>r.purpose==='editor');
  assert(before&&after,'both requests are Editor requests');
  assert.equal(before.context.listing.title,'Halden v Marsh Town');
  assert.equal(after.context.listing.title,'Westford v Eastport');
  assert.deepEqual(before.context.listing.people,['Ada Halden']);
  assert.equal(before.context.listing.date,'2026-11-18');
  assert.deepEqual(after.context.listing.people,['Bea Westford']);
  assert.equal(after.context.listing.date,'2026-11-19');
  assert.equal(after.context.listing.peopleContext,'match squad');
  assert.equal(Object.hasOwn(after.context.listing,'source'),false);
  assert.equal(Object.hasOwn(after.context.listing,'url'),false);
  assert(!JSON.stringify(after).includes('Ada Halden'),'previous enriched name is absent');
  assert(!JSON.stringify(after).includes('2026-11-18'),'previous enriched date is absent');
  assert(after.transcripts.every(t=>typeof t.signature==='string'&&t.signature.length>0),'request carries signed transcripts');
  assert(after.transcripts.some(t=>t.text===second),'new programme transcript was dispatched');
  assert(!JSON.stringify(after).includes(first),'old programme transcript is absent after the switch');
  assert(!JSON.stringify(after.context).includes('Halden'),'old programme context is absent after the switch');
  console.log('Signed Editor requests: selected listing and transcript isolation after switch passed.');
} finally {
  await browser.close();await new Promise(resolve=>control.server.close(resolve));
}
