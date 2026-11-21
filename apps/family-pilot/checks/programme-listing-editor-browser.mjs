// Test-mode signed transcripts, local authenticated gateway and scripted provider.
// Check request isolation and the actual copy a guest receives from a scripted provider.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createControlServer} from '../server.mjs';
import {postProgramme,sendChat,waitForRoomChat} from './programme-chat-browser-controls.mjs';

const lookupCalls=[];
const fixtures=[
  {source:'Halden attack down the left and the referee points to the spot for a penalty.',
    headline:'The referee points to the spot',copy:'Halden attack down the left. The referee points to the spot for a penalty.'},
  {source:'Westford attack through midfield and the referee points to the spot for a penalty.',
    headline:'Penalty after Westford’s midfield attack',copy:'Westford attack through midfield. The referee points to the spot for a penalty.'},
];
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
    const fixture=fixtures.find(item=>item.source===t?.text);
    assert(fixture,'the Editor received a known football excerpt');
    return {kind:'update',headline:fixture.headline,significance:2,text:fixture.copy,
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
  await postProgramme(host,'We’re watching Halden v Marsh Town','Halden v Marsh Town','Halden v Marsh Town');
  const claimedScore='Halden are winning 13–0 after Ada Halden scored again.';
  await sendChat(viewer,claimedScore);
  await waitForRoomChat(host,claimedScore);
  assert.deepEqual(lookupCalls,['Halden v Marsh Town']);
  await host.evaluate(()=>sameEndPilotTest.enableFixtureEditor());
  const [first,second]=fixtures.map(item=>item.source);
  const publish=async(text,start)=>host.evaluate(async({text,start})=>{
    const entry=await sameEndPilotTest.publishFixtureTranscript(text,start,start+7000);return !!entry?.signature;
  },{text,start});
  const readCopy=async fixture=>{
    const headline=viewer.getByText(fixture.headline,{exact:true});
    const row=viewer.locator('#room-timeline li[data-entry-type="commentary"]').filter({has:headline});
    await headline.waitFor({state:'visible',timeout:70000});
    const copy=row.locator('.card-body');
    await copy.waitFor({state:'visible'});
    assert.equal(await copy.textContent(),fixture.copy);
    return {source:fixture.source,headline:await headline.innerText(),copy:await copy.innerText()};
  };
  assert(await publish(first,0));
  const initialCopy=await readCopy(fixtures[0]);
  const correctedTitle='Westford v Eastport';
  await postProgramme(host,`Actually, we’re watching ${correctedTitle}`,correctedTitle,correctedTitle);
  assert.deepEqual(lookupCalls,['Halden v Marsh Town','Westford v Eastport']);
  assert(await publish(second,45000));
  const deadline=Date.now()+70000;
  while(requests.length<2&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,100));
  assert(requests.length>=2,'two normal Editor requests dispatched');
  const [before,after]=requests.filter(r=>r.purpose==='editor');
  assert(before&&after,'both requests are Editor requests');
  assert.equal(before.context.listing.title,'Halden v Marsh Town');
  assert.equal(after.context.listing.title,'Westford v Eastport');
  assert.equal(before.context.profile,'football');
  assert.equal(after.context.profile,'football');
  assert.deepEqual(before.context.listing.people,['Ada Halden']);
  assert.equal(before.context.listing.date,'2026-11-18');
  assert.deepEqual(after.context.listing.people,['Bea Westford']);
  assert.equal(after.context.listing.date,'2026-11-19');
  assert.equal(after.context.listing.peopleContext,'match squad');
  assert.equal(Object.hasOwn(after.context.listing,'source'),false);
  assert.equal(Object.hasOwn(after.context.listing,'url'),false);
  assert(!JSON.stringify(requests).includes(claimedScore),'guest score is never sent to the Editor');
  assert(!JSON.stringify(after).includes('Ada Halden'),'previous enriched name is absent');
  assert(!JSON.stringify(after).includes('2026-11-18'),'previous enriched date is absent');
  assert(after.transcripts.every(t=>typeof t.signature==='string'&&t.signature.length>0),'request carries signed transcripts');
  assert(after.transcripts.some(t=>t.text===second),'new programme transcript was dispatched');
  assert(!JSON.stringify(after).includes(first),'old programme transcript is absent after the switch');
  assert(!JSON.stringify(after.context).includes('Halden'),'old programme context is absent after the switch');
  const correctedCopy=await readCopy(fixtures[1]);
  assert.doesNotMatch(correctedCopy.copy,/Halden|Marsh Town/);
  console.log(JSON.stringify({passed:true,programmeQueries:lookupCalls,viewerCopy:[initialCopy,correctedCopy],
    signedExcerpts:true,previousListingAndExcerptExcluded:true}));
} finally {
  await browser.close();await new Promise(resolve=>control.server.close(resolve));
}
