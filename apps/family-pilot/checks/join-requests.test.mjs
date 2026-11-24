import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const built=await build({entryPoints:['join-requests','room-directory'].map(n=>fileURLToPath(new URL('../src/'+n+'.ts',import.meta.url))),bundle:true,format:'esm',platform:'neutral',outdir:'out',write:false});
const load=name=>import('data:text/javascript;base64,'+Buffer.from(built.outputFiles.find(f=>f.path.endsWith(name+'.js')).text).toString('base64'));
const {joinRequestCards,joinRequestCopy,waitingRequests}=await load('join-requests');
const {mountRoomDirectory}=await load('room-directory');
const tick=()=>new Promise(resolve=>setImmediate(resolve));

class Element{
  constructor(tag='div'){this.tagName=tag;this.children=[];this.dataset={};this._text='';this.disabled=false;this.hidden=false;}
  get textContent(){return this._text+this.children.map(c=>c.textContent).join(' ');}
  set textContent(words){this._text=words;this.children=[];}
  append(...nodes){this.children.push(...nodes);} replaceChildren(...nodes){this._text='';this.children=nodes;}
  setAttribute(){} querySelectorAll(){return [];} querySelector(){return null;}
  find(test){return [...(test(this)?[this]:[]),...this.children.flatMap(c=>c.find(test))];}
  button(decision){return this.find(e=>e.dataset.joinDecision===decision)[0];}
}
const requests=[{id:'r1',name:'Sam',message:'It is Sam from next door',status:'pending'},{id:'r2',name:'Dee',status:'approved'},{id:'r3',name:'Pat',message:'Hello',status:'declined'}];

test('each person asking has a card; only a waiting one can be answered',()=>{
  globalThis.document={createElement:tag=>new Element(tag)};
  const cards=joinRequestCards(requests,{decide:async()=>{},invitation:()=>'',say(){}});
  assert.deepEqual(cards.map(c=>c.dataset.joinRequest),['pending','approved','declined']);
  assert.match(cards[0].textContent,/Sam.*It is Sam from next door.*Waiting for you/);
  assert.match(cards[1].textContent,/Dee.*No note.*Let in/);
  assert.match(cards[2].textContent,/Pat.*Declined/);
  assert.deepEqual(cards[0].find(e=>e.tagName==='button'&&e.dataset.joinDecision).map(b=>b.textContent),['Let them in here','Decline']);
  assert.ok(cards[0].find(e=>e.dataset.inviteApp==='whatsapp').length,'the link can be sent privately instead');
  for(const done of cards.slice(1))assert.equal(done.find(e=>e.tagName==='button').length,0);
  assert.equal(waitingRequests(requests),1);
  assert.equal(joinRequestCopy.asking(1),'1 person is asking to join');assert.equal(joinRequestCopy.asking(3),'3 people are asking to join');
});
test('Let them in and Decline send the owner’s answer, say what happened, and survive a failure',async()=>{
  globalThis.document={createElement:tag=>new Element(tag)};
  const sent=[],said=[];let fail=false;
  const [card]=joinRequestCards(requests,{decide:async(id,decision)=>{if(fail)throw Error('offline');sent.push([id,decision]);},invitation:()=>'',say:words=>said.push(words)});
  const letIn=card.button('approved'),decline=card.button('declined');
  const pressed=letIn.onclick();assert.equal(letIn.disabled,true,'no second press while it is sent');await pressed;
  assert.deepEqual(sent,[['r1','approved']]);assert.equal(said.at(-1),'They can join from their page now.');assert.equal(letIn.disabled,false);
  await decline.onclick();assert.deepEqual(sent.at(-1),['r1','declined']);assert.equal(said.at(-1),'Request declined.');
  fail=true;await decline.onclick();
  assert.equal(sent.length,2);assert.equal(said.at(-1),'Could not update this request. Try again.');assert.equal(decline.disabled,false);
});

function ownerPage(){
  const nodes=new Map(),calls=[],counts=[];let list=[{id:'r1',name:'Sam',message:'Next door',status:'pending'}],active={roomId:'A'.repeat(22),hostToken:'h'.repeat(43)},poll;
  globalThis.document=Object.assign(new EventTarget(),{hidden:false,activeElement:null,createElement:tag=>new Element(tag),
    getElementById:id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id);}});
  globalThis.HTMLAnchorElement=Element;globalThis.location=new URL('https://www.sameend.com/');globalThis.window={addEventListener(){}};
  const timer=globalThis.setInterval;globalThis.setInterval=fn=>{poll=fn;return 0;};
  mountRoomDirectory({host:()=>active,join:async()=>{},canBrowse:()=>false,invitation:()=>'https://www.sameend.com/#go=x',requestsChanged:n=>counts.push(n),
    request:async body=>{calls.push(body);if(!body)return {rooms:[]};
      if(body.action==='review'){if(body.id)list=list.map(q=>q.id===body.id?{...q,status:body.decision}:q);return {requests:list};}
      throw Error('unexpected');}});
  globalThis.setInterval=timer;
  return {nodes,calls,counts,active,check:async()=>{poll();await tick();await tick();},ask(q){list=[...list,q];},leave(){active=null;}};
}
test('the owner is told on the room that someone is waiting, answers in Room settings, and the count follows',async()=>{
  const f=ownerPage();await f.check();
  assert.deepEqual(f.counts,[1]);
  const cards=()=>f.nodes.get('directory-requests').children;
  assert.equal(cards().length,1);assert.match(cards()[0].textContent,/Sam.*Next door/);
  f.ask({id:'r2',name:'Dee',status:'pending'});await f.check();
  assert.deepEqual(f.counts,[1,2]);
  await cards()[0].button('approved').onclick();await tick();await tick();
  assert.deepEqual(f.calls.find(c=>c?.id),{roomId:f.active.roomId,hostToken:f.active.hostToken,action:'review',id:'r1',decision:'approved'});
  assert.equal(f.nodes.get('directory-request-status').textContent,'They can join from their page now.');
  assert.deepEqual(f.counts,[1,2,1],'the count drops as soon as the answer is accepted, without waiting for the next check');
  assert.equal(cards()[0].dataset.joinRequest,'approved');
  await cards()[1].button('declined').onclick();await tick();await tick();
  assert.deepEqual(f.counts,[1,2,1,0]);
  assert.equal(f.nodes.get('directory-request-status').textContent,'Request declined.');
});
test('leaving the room clears the notice',async()=>{
  const f=ownerPage();await f.check();assert.deepEqual(f.counts,[1]);
  f.leave();await f.check();
  assert.deepEqual(f.counts,[1,0]);
});
