import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const stub=`export const extractClipStill=(...args)=>globalThis.__stillControllerTest.extract(...args);`;
const bundle=await build({entryPoints:['src/clip-still-controller.ts'],bundle:true,format:'esm',write:false,plugins:[{name:'extract-stub',setup(b){b.onResolve({filter:/^\.\/clip-still-source$/},()=>({path:'extract',namespace:'stub'}));b.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:stub,loader:'js'}))}}]});
const {createClipStillController}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const tick=()=>new Promise(r=>setImmediate(r));
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
const still={bytes:Uint8Array.of(1),width:1,height:1,atMs:4};
function fixture(){
 const cards=new Map(),calls={read:[],extract:[],publish:[],committed:[],status:[]},h={live:true};
 h.extract=async(card,parts,signal,focus)=>{calls.extract.push({card,parts,signal,focus});return still};globalThis.__stillControllerTest=h;
 const context={current:()=>h.live,card:id=>cards.get(id),read:async(id,signal)=>{calls.read.push({id,signal});return {card:cards.get(id),parts:[Uint8Array.of(2),Uint8Array.of(3)]}},publish:async(card,picture,signal,current)=>{calls.publish.push({card,picture,signal,current});if(current())calls.committed.push(card)},status:s=>calls.status.push(s)};
 const controller=createClipStillController();controller.attach(context);
 return {h,calls,cards,context,controller,add(id){const card={clipId:id,signature:`signed-${id}`,expiresAtMs:Date.now()+60000};cards.set(id,card);return card}};
}
test('starts off and enabling does not process existing cards',async()=>{const f=fixture(),card=f.add('existing');f.controller.enqueue(card);await tick();f.controller.enable(true);await tick();assert.equal(f.calls.read.length,0);assert.equal(f.calls.extract.length,0);assert.equal(f.calls.publish.length,0);f.controller.detach()});
test('new card uses verified read, exact card and shared signal through publication',async()=>{const f=fixture(),card=f.add('new');f.controller.enable(true);f.controller.enqueue(card);await tick();assert.equal(f.calls.read.length,1);assert.equal(f.calls.read[0].id,'new');assert.equal(f.calls.extract[0].card,card);assert.deepEqual(f.calls.extract[0].parts,[Uint8Array.of(2),Uint8Array.of(3)]);const p=f.calls.publish[0];assert.equal(p.card,card);assert.equal(p.picture,still);assert.equal(p.signal,f.calls.read[0].signal);assert.equal(p.signal,f.calls.extract[0].signal);assert.equal(p.current(),true);assert.deepEqual(f.calls.committed,[card]);f.controller.detach()});
test('bad verified read or changed card never reaches extraction',async()=>{for(const mode of ['failure','signature']){const f=fixture(),card=f.add(mode);f.context.read=async()=>{if(mode==='failure')throw Error('hash failure');return {card:{...card,signature:'other'},parts:[]}};f.controller.enable(true);f.controller.enqueue(card);await tick();assert.equal(f.calls.extract.length,0);assert.equal(f.calls.publish.length,0);assert.equal(f.cards.get(mode),card);assert(f.calls.status.some(s=>s.includes('clip and its caption are still ready')));f.controller.detach()}});
for(const stage of ['read','extract','publish'])test(`changes while ${stage} is pending prevent late publication`,async()=>{
 for(const mode of ['off','source','detach','membership','identity','expiry']){
  const f=fixture(),card=f.add(`${stage}-${mode}`),d=deferred();let signal,current;
  if(stage==='read')f.context.read=(id,s)=>{signal=s;return d.promise};
  if(stage==='extract')f.h.extract=(c,p,s)=>{signal=s;return d.promise};
  if(stage==='publish')f.context.publish=(c,p,s,live)=>{signal=s;current=live;f.calls.publish.push({card:c});return d.promise.then(()=>{if(!s.aborted&&live())f.calls.committed.push(c)})};
  f.controller.enable(true);f.controller.enqueue(card);await tick();assert(signal,`${stage}/${mode}`);
  if(mode==='off')f.controller.enable(false);if(mode==='source')f.controller.resetSource();if(mode==='detach')f.controller.detach();if(mode==='membership')f.h.live=false;if(mode==='identity')f.cards.set(card.clipId,{...card,signature:'other'});if(mode==='expiry')card.expiresAtMs=Date.now()-1;
  if(['off','source','detach'].includes(mode))assert(signal.aborted);
  if(stage==='read')d.resolve({card,parts:[Uint8Array.of(2),Uint8Array.of(3)]});else if(stage==='extract')d.resolve(still);else {assert.equal(current(),false);d.resolve()}
  await tick();assert.equal(f.calls.committed.length,0,`${stage}/${mode}`);if(stage!=='publish')assert.equal(f.calls.publish.length,0,`${stage}/${mode}`);f.controller.detach();
 }
});
test('retains waiting cards while a read is active',async()=>{const f=fixture(),first=f.add('first'),old=f.add('old'),latest=f.add('latest'),d=deferred();f.context.read=(id,signal)=>{f.calls.read.push({id,signal});return id==='first'?d.promise:Promise.resolve({card:f.cards.get(id),parts:[]})};f.controller.enable(true);f.controller.enqueue(first);f.controller.enqueue(old);f.controller.enqueue(latest);assert.deepEqual(f.calls.read.map(x=>x.id),['first']);d.resolve({card:first,parts:[]});await tick();await tick();assert.deepEqual(f.calls.read.map(x=>x.id),['first','old','latest']);assert.deepEqual(f.calls.committed.map(c=>c.clipId),['first','old','latest']);f.controller.detach()});
test('optional extraction or publish failure leaves clip ready and reports safe status',async()=>{for(const stage of ['extract','publish']){const f=fixture(),card=f.add(stage);if(stage==='extract')f.h.extract=async()=>{throw Error('busy')};else f.context.publish=async()=>{throw Error('failure')};f.controller.enable(true);f.controller.enqueue(card);await tick();assert.equal(f.cards.get(stage),card);assert.equal(f.calls.committed.length,0);assert(f.calls.status.some(s=>s.includes('clip and its caption are still ready')));f.controller.detach()}});

test('pending focus is cloned and stays paired with its card and signature',async()=>{
 const f=fixture(),first=f.add('first-focus'),latest=f.add('latest-focus'),d=deferred();
 f.context.read=(id,signal)=>id===first.clipId?d.promise:Promise.resolve({card:f.cards.get(id),parts:[]});
 f.controller.enable(true);const initial={startMs:1000,endMs:2000},focus={startMs:24000,endMs:36000};
 f.controller.enqueue(first,initial);f.controller.enqueue(latest,focus);initial.startMs=0;focus.startMs=0;focus.endMs=1;
 d.resolve({card:first,parts:[]});await tick();await tick();
 assert.deepEqual(f.calls.extract.map(x=>[x.card.clipId,x.focus]),[['first-focus',{startMs:1000,endMs:2000}],['latest-focus',{startMs:24000,endMs:36000}]]);
 f.controller.detach();
});

test('one verified read feeds sequential distant samples and two publications',async()=>{
 const f=fixture(),card=f.add('two');card.durationMs=30000;const calls=[];
 f.h.extract=async(_card,parts,_signal,focus)=>{calls.push({parts,focus});return {...still,atMs:calls.length===1?5000:24000}};
 f.context.publish=async(_card,picture,_signal,current,isExtra)=>{assert(current());f.calls.publish.push({picture,isExtra})};
 f.controller.enable(true);f.controller.enqueue(card);await tick();
 assert.equal(f.calls.read.length,1);assert.equal(calls.length,2);assert.equal(calls[0].parts,calls[1].parts);assert.deepEqual(calls[1].focus,{startMs:24000,endMs:24001});assert.deepEqual(f.calls.publish.map(x=>!!x.isExtra),[false,true]);f.controller.detach();
});
test('cancellation during second sample never publishes the extra frame',async()=>{
 const f=fixture(),card=f.add('cancel-second'),d=deferred();card.durationMs=30000;let n=0;
 f.h.extract=async()=>++n===1?{...still,atMs:5000}:d.promise;
 f.controller.enable(true);f.controller.enqueue(card);await tick();assert.equal(f.calls.publish.length,1);f.controller.resetSource();d.resolve({...still,atMs:24000});await tick();assert.equal(f.calls.publish.length,1);f.controller.detach();
});
test('bounded burst preserves four newest waiting pictures without parallel extractions',async()=>{
 const f=fixture(),first=f.add('first-burst'),d=deferred();f.context.read=(id,signal)=>{f.calls.read.push({id,signal});return id===first.clipId?d.promise:Promise.resolve({card:f.cards.get(id),parts:[]})};
 f.controller.enable(true);f.controller.enqueue(first);for(let i=0;i<6;i++)f.controller.enqueue(f.add(`burst-${i}`));
 assert.deepEqual(f.calls.read.map(x=>x.id),['first-burst']);d.resolve({card:first,parts:[]});await tick();await tick();
 assert.deepEqual(f.calls.read.map(x=>x.id),['first-burst','burst-2','burst-3','burst-4','burst-5']);f.controller.detach();
});

test('sparse page makes one picture per clip and shares the allowance with programme photos', async () => {
  const {outputFiles} = await build({entryPoints:['src/moment-picture-budget.ts'],bundle:true,format:'esm',write:false});
  const {createMomentPictureBudget} = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));
  let now = 0;
  const reserve = createMomentPictureBudget(120_000, () => now);
  const f = fixture();
  f.context.reservePicture = () => reserve('room');
  f.controller.enable(true);
  const standalone = reserve('room');
  f.controller.enqueue(f.add('while-photo-signs'));
  await tick();
  assert.equal(f.calls.read.length, 0);
  standalone(false);
  f.controller.enqueue(f.add('goal'));
  await tick();
  await tick();
  assert.equal(f.calls.publish.length, 1);
  now = 119_999;
  assert.equal(reserve('room'), undefined);
  f.controller.enqueue(f.add('close-chance'));
  await tick();
  assert.equal(f.calls.read.length, 1);
  now = 120_000;
  const nextPhoto = reserve('room');
  assert.equal(typeof nextPhoto,'function');
  nextPhoto(true);
  assert.equal(typeof reserve('another-room'),'function');
  f.controller.detach();
});
