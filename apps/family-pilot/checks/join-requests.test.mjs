import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const built=await build({entryPoints:['join-requests','room-directory'].map(n=>fileURLToPath(new URL('../src/'+n+'.ts',import.meta.url))),bundle:true,format:'esm',platform:'neutral',outdir:'out',write:false});
const load=name=>import('data:text/javascript;base64,'+Buffer.from(built.outputFiles.find(f=>f.path.endsWith(name+'.js')).text).toString('base64'));
const {joinRequestCards,joinRequestCopy,waitingRequests}=await load('join-requests');
const {mountRoomDirectory}=await load('room-directory');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function deferred(){
  let resolve,reject;
  const promise=new Promise((done,fail)=>{resolve=done;reject=fail;});
  return {promise,resolve,reject};
}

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
  const cards=joinRequestCards(requests,{decide:async()=>{},sendInvitation:async()=>'unavailable',say(){}});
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
test('a decision prevents a second answer until it succeeds or the owner can retry',async()=>{
  globalThis.document={createElement:tag=>new Element(tag)};
  const sent=[],said=[],response=deferred();
  const [card]=joinRequestCards(requests,{decide:async(id,decision)=>{
    sent.push([id,decision]);
    if(sent.length===1){await response.promise;throw Error('offline');}
  },sendInvitation:async()=>'unavailable',say:words=>said.push(words)});
  const letIn=card.button('approved'),decline=card.button('declined');
  const pressed=letIn.onclick();
  assert.equal(letIn.disabled,true);
  assert.equal(decline.disabled,true);
  const otherPress=decline.onclick();
  assert.deepEqual(sent,[['r1','approved']]);
  response.resolve();
  await Promise.all([pressed,otherPress]);
  assert.equal(said.at(-1),'Could not update this request. Try again.');
  assert.equal(letIn.disabled,false);
  assert.equal(decline.disabled,false);
  await letIn.onclick();
  assert.deepEqual(sent,[['r1','approved'],['r1','approved']]);
  assert.equal(said.at(-1),'They can join from their page now.');
  assert.equal(letIn.disabled,true);
  assert.equal(decline.disabled,true);
});

function ownerPage({follow=false,publish=async()=>({saved:true})}={}){
  const nodes=new Map(),calls=[],counts=[];
  let accepted=false;
  let list=[{id:'r1',name:'Sam',message:'Next door',status:'pending',...(follow?{sealed:'proof',tokenHash:'a'.repeat(64)}:{})}];
  let active={roomId:'A'.repeat(22),hostToken:'h'.repeat(43)},poll,heldReview,heldDecision,heldDecisionResponse;
  globalThis.document=Object.assign(new EventTarget(),{hidden:false,activeElement:null,createElement:tag=>new Element(tag),
    getElementById:id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id);}});
  globalThis.HTMLAnchorElement=Element;globalThis.location=new URL('https://www.sameend.com/');globalThis.window={addEventListener(){}};
  const timer=globalThis.setInterval;globalThis.setInterval=fn=>{poll=fn;return 0;};
  let directory;
  try{
    directory=mountRoomDirectory({host:()=>active,join:async()=>{},canBrowse:()=>false,requestsChanged:n=>counts.push(n),
      ...(follow?{
        approvalEntry:()=>true,
        openFollow:async()=>({person:'guest-key',seal:'guest-seal'}),
        signFollowAcceptance:async()=>'acceptance',
        follows:{load:async()=>true,has:(which,key)=>which==='followers'&&key==='guest-key'&&accepted,add:async()=>accepted=true},
        followerRooms:{publication:async()=>({handles:accepted?['test-handle']:[]})}
      }:{}),
      request:async body=>{
        calls.push(body);
        if(!body)return {rooms:[]};
        if(body.action==='followers')return publish(body);
        if(body.action!=='review')throw Error('unexpected');
        if(body.id){
          if(heldDecision){
            const hold=heldDecision;
            heldDecision=undefined;
            await hold.promise;
          }
          if(!list.some(q=>q.id===body.id&&q.status==='pending'))throw Error('Request unavailable');
          list=list.map(q=>q.id===body.id?{...q,status:body.decision}:q);
        }
        const result={requests:list};
        if(body.id&&heldDecisionResponse){
          const hold=heldDecisionResponse;
          heldDecisionResponse=undefined;
          await hold.promise;
        }else if(!body.id&&heldReview){
          const hold=heldReview;
          heldReview=undefined;
          await hold.promise;
        }
        return result;
      }});
  }finally{globalThis.setInterval=timer;}
  return {
    calls,counts,get active(){return active;},
    cards:()=>nodes.get('directory-requests')?.children??[],
    feedback:()=>nodes.get('directory-request-status').textContent,
    check:async()=>{poll();await tick();},
    holdReview(){heldReview=deferred();return heldReview;},
    holdDecision(){heldDecision=deferred();return heldDecision;},
    holdDecisionResponse(){heldDecisionResponse=deferred();return heldDecisionResponse;},
    ask(q){list=[...list,q];},leave(){active=null;},
    switchRoom(requests,host={roomId:'B'.repeat(22),hostToken:'b'.repeat(43)}){active=host;list=requests;},
    navigate:directory.navigate,clearHostReview:directory.clearHostReview,
  };
}
test('an accepted follow immediately publishes its handle and retries a transient publication failure',async()=>{
 const response=deferred();
 let attempts=0;
 const f=ownerPage({follow:true,publish:async body=>{
  if(body.handles.length&&attempts++===0)await response.promise;
  return {saved:true};
 }});
 await f.check();
 const accepting=f.cards()[0].button('approved').onclick();
 await tick();
 assert.equal(attempts,1,'publishing the new handle does not wait for the next poll');
 assert.equal(f.cards()[0].dataset.joinRequest,'pending','successful acknowledgment waits for the publication attempt');
 response.reject(Error('The service is temporarily not available'));
 await accepting;
 assert.equal(f.cards()[0].dataset.joinRequest,'approved','the accepted follow survives a transient publication error');
 await f.check();
 assert.equal(attempts,2,'the next review retries the handle publication automatically');
});
test('the owner is told on the room that someone is waiting, answers in Room settings, and the count follows',async()=>{
  const f=ownerPage();await f.check();
  assert.deepEqual(f.counts,[1]);
  const {cards}=f;
  assert.equal(cards().length,1);assert.match(cards()[0].textContent,/Sam.*Next door/);
  f.ask({id:'r2',name:'Dee',status:'pending'});await f.check();
  assert.deepEqual(f.counts,[1,2]);
  await cards()[0].button('approved').onclick();await tick();await tick();
  assert.deepEqual(f.calls.find(c=>c?.id),{roomId:f.active.roomId,hostToken:f.active.hostToken,action:'review',id:'r1',decision:'approved'});
  assert.equal(f.feedback(),'They can join from their page now.');
  assert.deepEqual(f.counts,[1,2,1],'the count drops as soon as the answer is accepted, without waiting for the next check');
  assert.equal(cards()[0].dataset.joinRequest,'approved');
  await cards()[1].button('declined').onclick();await tick();await tick();
  assert.deepEqual(f.counts,[1,2,1,0]);
  assert.equal(f.feedback(),'Request declined.');
});
test('leaving the room clears the notice',async()=>{
  const f=ownerPage();await f.check();assert.deepEqual(f.counts,[1]);
  f.leave();await f.check();
  assert.deepEqual(f.counts,[1,0]);
  assert.equal(f.cards().length,0);
});

test('an answer updates room counts and cards while a stale review is in flight',async()=>{
  const f=ownerPage();
  await f.check();
  const review=f.holdReview();
  await f.check();
  await f.cards()[0].button('approved').onclick();
  assert.deepEqual(f.counts,[1,0]);
  assert.equal(f.cards()[0].dataset.joinRequest,'approved');
  assert.equal(f.feedback(),'They can join from their page now.');
  review.resolve();
  await tick();
  assert.deepEqual(f.counts,[1,0]);
  assert.equal(f.cards()[0].dataset.joinRequest,'approved');
});

test('a late review failure cannot clear an accepted answer',async()=>{
  const f=ownerPage();
  await f.check();
  const review=f.holdReview();
  await f.check();
  await f.cards()[0].button('approved').onclick();
  review.reject(Object.assign(Error('Review unavailable'),{status:400}));
  await tick();
  assert.deepEqual(f.counts,[1,0]);
  assert.equal(f.cards()[0].dataset.joinRequest,'approved');
  assert.equal(f.feedback(),'They can join from their page now.');
});

test('a new arrival keeps an in-flight decision disabled and allows retry if it fails',async()=>{
  const f=ownerPage();
  await f.check();
  const decision=f.holdDecision();
  const answering=f.cards()[0].button('approved').onclick();
  await tick();
  f.ask({id:'r2',name:'Dee',status:'pending'});
  await f.check();
  assert.equal(f.cards().length,2);
  const sam=f.cards()[0],dee=f.cards()[1];
  assert.equal(sam.button('approved').disabled,true);
  assert.equal(sam.button('declined').disabled,true);
  assert.equal(dee.button('approved').disabled,false);
  decision.reject(Error('offline'));
  await answering;
  assert.equal(f.feedback(),'Could not update this request. Try again.');
  assert.equal(f.cards()[0].button('approved').disabled,false);
  assert.equal(f.cards()[0].button('declined').disabled,false);
  await f.cards()[0].button('approved').onclick();
  assert.equal(f.cards()[0].dataset.joinRequest,'approved');
  assert.equal(f.counts.at(-1),1);
});

test('leaving through navigation clears the previous room before a late review can return',async()=>{
  const f=ownerPage();
  await f.check();
  await f.cards()[0].button('declined').onclick();
  f.ask({id:'r2',name:'Lee',message:'For the first room only',status:'pending'});
  await f.check();
  assert.equal(f.feedback(),'Request declined.');
  const review=f.holdReview();
  await f.check();
  f.leave();
  f.navigate();
  assert.equal(f.counts.at(-1),0);
  assert.equal(f.cards().length,0);
  assert.equal(f.feedback(),'');
  f.switchRoom([{id:'r3',name:'Dee',status:'pending'}]);
  review.resolve();
  await tick();
  await f.check();
  assert.equal(f.cards().length,1);
  assert.match(f.cards()[0].textContent,/^Dee/);
  assert.equal(f.counts.at(-1),1);
});

test('reentering a room with the same credentials ignores a pre-navigation review',async()=>{
  const f=ownerPage();
  const host=f.active,review=f.holdReview();
  await f.check();
  f.leave();
  f.navigate();
  f.switchRoom([{id:'r2',name:'Dee',status:'pending'}],host);
  review.resolve();
  await tick();
  assert.equal(f.cards().length,0);
  await f.check();
  assert.equal(f.cards().length,1);
  assert.match(f.cards()[0].textContent,/^Dee/);
});

test('a decision response from before leave cannot replace the reopened room request list',async()=>{
  const f=ownerPage();
  await f.check();
  const host=f.active,response=f.holdDecisionResponse();
  const answering=f.cards()[0].button('approved').onclick();
  await tick();
  assert.equal(f.calls.filter(call=>call?.id==='r1').length,1);
  f.clearHostReview();
  f.leave();
  assert.equal(f.cards().length,0);
  f.switchRoom([{id:'r2',name:'Dee',status:'pending'}],host);
  await f.check();
  response.resolve();
  await answering;
  assert.deepEqual(f.counts,[1,0,1]);
  assert.equal(f.cards().length,1);
  assert.match(f.cards()[0].textContent,/^Dee/);
  assert.equal(f.feedback(),'');
});
