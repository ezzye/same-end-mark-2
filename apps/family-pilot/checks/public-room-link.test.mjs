import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {createControlServer} from '../server.mjs';
import {CHAT_ROOM_PROFILE} from '../room-profile.mjs';
import {syntheticFollowOwner} from './follow-request-fixture.mjs';
const built=await build({entryPoints:[fileURLToPath(new URL('../src/public-room-link.ts',import.meta.url)),fileURLToPath(new URL('../src/room-directory.ts',import.meta.url))],bundle:true,format:'esm',platform:'neutral',outdir:'out',write:false});
const load=async name=>import('data:text/javascript;base64,'+Buffer.from(built.outputFiles.find(f=>f.path.endsWith(name+'.js')).text).toString('base64'));
const {publicRoomLink,parsePublicRoomRoute,roomEntryUrl}=await load('public-room-link');
const {mountRoomDirectory}=await load('room-directory');
const id='3-'+'a'.repeat(22), other='b'.repeat(22),tick=()=>new Promise(resolve=>setImmediate(resolve));
test('public links are canonical and routes reject pollution and private authority',()=>{
 const url=publicRoomLink(id);assert.equal(url,`https://www.sameend.com/?publicRoom=${id}`);
 assert.deepEqual(parsePublicRoomRoute(new URL(url).search,''),{kind:'target',roomId:id});
 for(const [search,hash] of [[`?publicRoom=${id}&publicRoom=${other}`, ''],[`?publicRoom=${id}&join=secret`,''],['?publicRoom=bad',''],[`?publicRoom=${id}`,'#room=private&join=secret&source=secret'],[`?publicRoom=${id}`,'#host=secret']])assert.equal(parsePublicRoomRoute(search,hash).kind,'invalid');
 assert.equal(parsePublicRoomRoute('','#room=private&join=secret').kind,'none');
 assert.throws(()=>publicRoomLink(`${id}&source=secret`));
});
test('a pasted apex link uses the canonical browser origin without losing its fragment',()=>{
 const href='https://sameend.com/#go='+other+'.'+'A'.repeat(43),origin='https://www.sameend.com';
 assert.equal(roomEntryUrl(href,origin).href,href.replace('://sameend','://www.sameend'));
 for(const alternative of ['https://www.sameend.com.bad.example','http://sameend.com','https://someone@www.sameend.com'])
  assert.throws(()=>roomEntryUrl(alternative+new URL(href).hash,origin),/original website/);
});
class Element {
 constructor(tag='div'){this.tagName=tag;this.children=[];this.textContent='';this.disabled=false;this.value='';this.attributes={};this.elements={namedItem:()=>({checked:false})};}
 append(...nodes){for(const node of nodes)node.parent=this;this.children.push(...nodes)}
 insertBefore(node,before){const remaining=this.children.filter(c=>c!==node);const i=before?remaining.indexOf(before):remaining.length;remaining.splice(i,0,node);this.children=remaining;node.parent=this}
 replaceChildren(...nodes){this.children=[];this.append(...nodes)}
 replaceWith(node){const parent=this.parent;node.parent=parent;parent.children[parent.children.indexOf(this)]=node}
 remove(){if(this.parent)this.parent.children=this.parent.children.filter(node=>node!==this)}
 setAttribute(name,value){this.attributes[name]=value;} focus(){} closest(){return null}
 querySelector(selector){
  if(selector==='.directory-ask > button')return this.children.find(child=>child.className==='directory-ask')?.querySelector('button')??null;
  return this.children.find(child=>child.tagName===selector)||null;
 }
 querySelectorAll(){return this.fields||[]}
}
class MemoryStorage {
 entries=new Map();
 get length(){return this.entries.size;}
 key(index){return [...this.entries.keys()][index]??null;}
 getItem(key){return this.entries.get(key)??null;}
 setItem(key,value){this.entries.set(key,String(value));}
 removeItem(key){this.entries.delete(key);}
}
const requestId='R'.repeat(16),requestToken='Q'.repeat(42)+'A';
function setup(search,rooms,hash='',options={}){
 const nodes=new Map();globalThis.document=Object.assign(new EventTarget(),{hidden:false,activeElement:null,getElementById:id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id)},createElement:tag=>new Element(tag)});
 globalThis.HTMLAnchorElement=Element;globalThis.location=new URL('https://www.sameend.com/'+search+hash);
 const events=new EventTarget();globalThis.window=events;
 let poll;const old=globalThis.setInterval;globalThis.setInterval=fn=>{poll=fn;return 0};
 const calls=[],joins=[];let status='pending';
 const request=async body=>{calls.push(body);if(!body)return options.list?options.list():{rooms};
  if(body.action==='request')return {id:requestId,token:options.requestToken??requestToken};
  if(body.action==='status')return options.status?options.status(body):{status,...(status==='approved'?options.approved??{sourceKey:'source'}:{})};
  throw Error('unexpected action');
 };
 const originalStorage=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 Object.defineProperty(globalThis,'localStorage',{value:options.storage??new MemoryStorage(),configurable:true});
 let directory;
 try {
  directory=mountRoomDirectory({request,host:options.host||(()=>null),follows:options.follows,followerRooms:options.followerRooms,resumeOwn:options.resumeOwn,canBrowse:options.canBrowse,ready:options.ready||(()=>true),canEnter:options.canEnter||(()=>true),canAutoJoin:options.canAutoJoin,browsingFromRoom:options.browsingFromRoom,approvalEntry:options.approvalEntry,
   sealFollow:options.sealFollow,viewerSessionKey:options.viewerSessionKey,join:options.join|| (async url=>{joins.push(url);return true;})});
 } finally {
  globalThis.setInterval=old;
  if(originalStorage)Object.defineProperty(globalThis,'localStorage',originalStorage);
  else delete globalThis.localStorage;
 }
 return {nodes,calls,joins,poll,directory,changeHash:value=>{location.hash=value;events.dispatchEvent(new Event('hashchange'));},
  storageChange:key=>events.dispatchEvent(Object.assign(new Event('storage'),{key,storageArea:options.storage})),
  approve:()=>{status='approved';}};
}
const room=roomId=>({roomId,title:'Listed room',description:'Description',host:'Host',participants:1,capacity:4});
const requestCards=page=>page.nodes.get('directory-pending').children;
const requestState=page=>requestCards(page)[0]?.children[1].textContent;
const askControls=page=>page.nodes.get('directory-rooms').children[0].children.at(-1).children;
test('approval-aware Home ignores an old entry token and explains unsigned cards',async()=>{
 const f=setup(`?publicRoom=${id}`,[{...room(id),share:'A'.repeat(43)}],'',{approvalEntry:()=>true});
 await tick();
 assert.equal(f.joins.length,0);
 const card=f.nodes.get('directory-rooms').children[0];
 assert.equal(card.children.some(child=>child.tagName==='a'||child.className==='directory-ask'),false);
 assert.equal(card.children.at(-1).textContent,'Invitation required.');
});
test('a sealed follow request is tied to the requesting browser key without putting that key in its receipt',async()=>{
 const owner=syntheticFollowOwner(),storage=new MemoryStorage(),viewerKey='D'.repeat(42)+'A';
 const f=setup('',[{...room(id),...owner.identity(id)}],'',{
  approvalEntry:()=>true,storage,viewerSessionKey:roomId=>{assert.equal(roomId,id);return viewerKey},
  sealFollow:async()=>({...owner.request(),requestToken})
 });
 for(let remaining=100;remaining>0&&!f.nodes.get('directory-rooms')?.children.length;remaining--)
  await new Promise(resolve=>setTimeout(resolve,5));
 assert.equal(askControls(f)[0].textContent,'Ask to follow');
 await askToJoin(f);
 const request=f.calls.find(call=>call?.action==='request');
 assert.equal(request.viewerSessionKey,viewerKey);
 assert.equal(storage.length,1);
 assert(!storage.getItem(storage.key(0)).includes(viewerKey));
});
test('a reopened receipt can restore a previously signed sealing key before Home loads',async()=>{
 const owner=syntheticFollowOwner(),identity=owner.identity(id);
 const unrelatedSeal=syntheticFollowOwner().identity(id).personSeal;
 for(const seal of [identity.personSeal,unrelatedSeal]){
  const storage=new MemoryStorage(),saved=[];
  storage.setItem('same-end:join-request:'+id,JSON.stringify({
   roomId:id,id:requestId,token:requestToken,title:'Listed room',expiresAtMs:Date.now()+60_000,
   followOwner:{key:identity.person,nickname:'Host',seal,sealProof:identity.personProof}
  }));
  const f=setup('',[],'',{
   approvalEntry:()=>true,storage,
   follows:{load:async()=>true,has:()=>false,rememberFollowing:async(...args)=>{saved.push(args);return true;}},
   status:()=>({status:'approved',sourceKey:'source',followAcceptance:owner.acceptance(id,requestToken)})
  });
  for(let remaining=100;remaining>0&&!saved.length;remaining--)await new Promise(resolve=>setTimeout(resolve,5));
  assert.equal(saved.length,1);
  assert.deepEqual(saved[0].slice(0,3),[identity.person,'Host',requestId]);
  assert.equal(saved[0][4],seal===identity.personSeal?identity.personSeal:undefined);
  assert.equal(f.joins.length,0,'approval still waits for the deliberate Join action');
 }
});
test('a valid linked card retains its provenance even if it is listed on Home',async()=>{
 const f=setup('',[room(id)],'',{approvalEntry:()=>true});
 await tick();
 f.directory.linked({roomId:id,title:'Name from link',host:'Host',participants:1},'A'.repeat(43),other);
 f.directory.navigate();await tick();
 assert.doesNotMatch(f.nodes.get('directory-rooms').children[0].children[1].textContent,/From a link/);
 f.directory.linked({roomId:id,title:'Name from link',host:'Host',participants:1},'A'.repeat(43),id);
 f.directory.navigate();await tick();
 const card=f.nodes.get('directory-rooms').children[0];
 assert.match(card.children[1].textContent,/From a link you opened/);
 assert.equal(card.children[0].textContent,'Listed room');
 assert.equal(f.joins.length,0);
});
async function askToJoin(page){
 const [ask,form]=askControls(page);
 ask.onclick();
 form.children[1].children[0].value='Visitor';
 form.children[2].children[0].value='Private note';
 await form.onsubmit({preventDefault(){}});
}
test('listed target requires a deliberate request, host approval and a separate join',async()=>{
 const f=setup(`?publicRoom=${id}`,[room(id),room(other)]);await tick();
 assert.equal(f.nodes.get('directory-rooms').children.length,1);assert.equal(f.calls.length,1);assert.equal(f.joins.length,0);
 const card=f.nodes.get('directory-rooms').children[0],[ask,form,sent]=card.children.at(-1).children;assert.equal(ask.textContent,'Ask to join');assert.equal(form.hidden,true,'the note to the host stays folded until asked for');ask.onclick();assert.equal(form.hidden,false);form.children[1].children[0].value='Visitor';await form.onsubmit({preventDefault(){}});
 assert.equal(ask.textContent,'Asked to join');assert.equal(ask.disabled,true);assert.equal(sent.textContent,'Request sent.');
 assert.equal(f.calls.filter(call=>call?.action==='request').length,1);assert.equal(f.joins.length,0);
 f.nodes.get('directory-review').onclick();await tick();assert.match(f.nodes.get('directory-pending').children[0].children[1].textContent,/Waiting/);assert.equal(f.joins.length,0);
 f.approve();f.nodes.get('directory-review').onclick();await tick();const box=f.nodes.get('directory-pending').children[0];assert.match(box.children[1].textContent,/approved/);assert.equal(f.joins.length,0);box.children[2].onclick();await tick();assert.equal(f.joins.length,1);const joined=new URL(f.joins[0]);assert.equal(joined.search,'');const fragment=new URLSearchParams(joined.hash.slice(1));assert.deepEqual(Object.fromEntries(fragment),{room:id,join:requestToken,source:'source'});
});
test('the approved guest opens a lasting page using the request grant in the URL fragment',async()=>{
 const roomId='b'.repeat(21)+'Q',sourceKey='S'.repeat(42)+'A',token='R'.repeat(42)+'A';
 const f=setup('?publicRoom='+roomId,[{...room(roomId),pageSource:sourceKey}],'',{
  requestToken:token,approved:{sourceKey,persistentPage:true}
 });
 await tick();
 const [ask,form]=f.nodes.get('directory-rooms').children[0].children.at(-1).children;
 ask.onclick();form.children[1].children[0].value='Visitor';await form.onsubmit({preventDefault(){}});
 f.approve();f.nodes.get('directory-review').onclick();await tick();
 f.nodes.get('directory-pending').children[0].children[2].onclick();await tick();
 assert.equal(f.joins.length,1);
 const url=new URL(f.joins[0]);
 assert.equal(url.search,'');
 assert.deepEqual(Object.fromEntries(new URLSearchParams(url.hash.slice(1))),{
  page:'1',room:roomId,source:sourceKey,join:token,mode:CHAT_ROOM_PROFILE
 });
});

test('Home reload restores pending and decided requests without retaining the name or note',async()=>{
 for(const [decision,words] of [
  ['approved','Your invitation is approved.'],['declined','The host declined this request.'],
 ]) {
  const storage=new MemoryStorage();
  const page=setup('',[room(id)],'',{storage});
  await tick();await askToJoin(page);
  assert.equal(storage.length,1);
  const saved=storage.getItem(storage.key(0));
  assert.doesNotMatch(saved,/Visitor|Private note/);

  let status='pending';
  const options={storage,status:()=>({status,sourceKey:'source'})};
  const waiting=setup('',[room(id)],'',options);
  await tick();
  assert.equal(requestState(waiting),'Waiting for the host.');
  assert.equal(askControls(waiting)[0].disabled,true);
  assert.deepEqual(waiting.calls.filter(Boolean),[{action:'status',roomId:id,id:requestId,token:requestToken}]);

  status=decision;
  const decided=setup('',[],'',options);
  await tick();
  assert.equal(requestState(decided),words,'the request is visible without a directory listing');
  assert.equal(decided.joins.length,0,'approval alone does not enter the room');
  const action=requestCards(decided)[0].children[2];
  assert.equal(action.textContent,decision==='approved'?'Join room':'Dismiss');
  const rendered=JSON.stringify(requestCards(decided),(key,value)=>key==='parent'?undefined:value);
  assert.equal(rendered.includes(requestToken),false,'the receipt token is absent from the rendered request card');
 }
});

test('approval survives a failed join and is consumed only after successful entry',async()=>{
 const storage=new MemoryStorage();
 const waiting=setup('',[room(id)],'',{storage});
 await tick();await askToJoin(waiting);
 const options={storage,status:()=>({status:'approved',sourceKey:'source'})};
 const failing=setup('',[room(id)],'',{...options,join:async()=>false});
 await tick();
 requestCards(failing)[0].children[2].onclick();await tick();
 assert.equal(requestState(failing),'Your invitation is approved.');
 assert.equal(requestCards(failing)[0].children[2].disabled,false);
 assert.equal(storage.length,1);

 const joining=setup('',[room(id)],'',options);
 await tick();
 requestCards(joining)[0].children[2].onclick();await tick();
 assert.equal(joining.joins.length,1);
 assert.equal(requestCards(joining).length,0);
 assert.equal(storage.length,0);
 const returned=setup('',[room(id)],'',options);
 await tick();
 assert.equal(requestCards(returned).length,0);
 assert.equal(askControls(returned)[0].disabled,false);
});

test('a temporary polling error preserves the request and confirmed expiry removes it',async()=>{
 const storage=new MemoryStorage();
 let status=()=>{throw Error('offline');};
 const page=setup('',[room(id)],'',{storage,status:()=>status()});
 await tick();await askToJoin(page);
 page.poll();await tick();
 assert.equal(requestCards(page).length,1);
 assert.equal(storage.length,1);
 status=()=>({status:'pending'});page.poll();await tick();
 assert.equal(requestState(page),'Waiting for the host.');
 status=()=>{throw Object.assign(Error('Gone'),{status:410});};page.poll();await tick();
 assert.equal(requestCards(page).length,0);
 assert.equal(storage.length,0);
 const [ask,form]=askControls(page);
 assert.equal(ask.disabled,false);
 ask.onclick();
 assert.equal(form.children.at(-1).disabled,false,'the room accepts a new request in the same page');
});

test('a held status response cannot apply an old decision to a replacement request',async()=>{
 const storage=new MemoryStorage();
 const initial=setup('',[room(id)],'',{storage});
 await tick();await askToJoin(initial);
 const key=storage.key(0),previous=JSON.parse(storage.getItem(key));
 const replacement={...previous,id:'S'.repeat(16),token:'V'.repeat(42)+'A'};
 const held=Promise.withResolvers();
 const page=setup('',[room(id)],'',{storage,status:({id})=>id===previous.id?held.promise:{status:'pending'}});
 await tick();
 assert.equal(page.calls.filter(call=>call?.action==='status').length,1);
 storage.setItem(key,JSON.stringify(replacement));
 page.storageChange(key);
 held.resolve({status:'approved',sourceKey:'source'});
 await tick();
 assert.doesNotMatch(requestState(page),/approved/);
 page.poll();await tick();
 assert.equal(requestState(page),'Waiting for the host.');
 assert.deepEqual(JSON.parse(storage.getItem(key)),replacement);
 assert.equal(page.joins.length,0);
});

test('storage write failure keeps the active request and explains the limitation',async()=>{
 const storage=new MemoryStorage();
 storage.setItem=()=>{throw Error('blocked');};
 const page=setup('',[room(id)],'',{storage});
 await tick();await askToJoin(page);
 assert.match(askControls(page)[2].textContent,/could not save the request. Keep this tab open/);
 assert.equal(requestState(page),'Waiting for the host.');
 assert.equal(storage.length,0);
});

test('malformed public routes expose no room and do not join',async()=>{
 for(const [search,hash] of [['?publicRoom=bad',''],[`?publicRoom=${id}&publicRoom=${other}`,''],[`?publicRoom=${id}`,'#host=secret']]){
  const f=setup(search,[room(other)],hash);await tick();assert.equal(f.nodes.get('directory-rooms').children.length,0);assert.equal(f.nodes.get('directory-status').textContent,'This room link is invalid.');assert.equal(f.joins.length,0);
 }
});

test('an unlisted target offers other rooms, while a listed direct target joins using its saved title',async()=>{
 const direct='C'.repeat(43),joined=[];
 const join=async (url,title)=>joined.push({url,title});
 const unlisted=setup(`?publicRoom=${id}`,[{...room(other),share:direct},room('c'.repeat(22))],'',{join});
 await tick();
 assert.equal(unlisted.nodes.get('directory-status').textContent,'This room is no longer listed. Choose another room.');
 const cards=unlisted.nodes.get('directory-rooms').children;
 assert.equal(cards.length,2);
 assert.equal(cards[0].children.find(child=>child.tagName==='a').href,`https://www.sameend.com/?publicRoom=${other}`);
 assert.equal(cards[1].children.at(-1).children[0].textContent,'Ask to join','a room that is not open offers one button to ask');
 assert.deepEqual(joined,[]);

 setup(`?publicRoom=${id}`,[{...room(id),title:'Programme discussion',share:direct}],'',{join});
 await tick();
 assert.equal(joined.length,1);
 assert.equal(joined[0].title,'Programme discussion');
 assert.equal(new URLSearchParams(new URL(joined[0].url).hash.slice(1)).get('share'),direct);
});

test('changing the fragment invalidates and restores a public target',async()=>{
 const f=setup(`?publicRoom=${id}`,[room(id)]);await tick();const stale=f.nodes.get('directory-rooms').children[0].children.at(-1).children[1];f.changeHash('#host=secret');await tick();assert.equal(f.nodes.get('directory-rooms').children.length,0);await stale.onsubmit({preventDefault(){}});assert.equal(f.calls.filter(x=>x?.action==='request').length,0);f.changeHash('');await tick();assert.equal(f.nodes.get('directory-rooms').children.length,1);assert.equal(f.joins.length,0);
});

test('shareable room links are fragment-only and reject authority pollution',async()=>{
 const {directRoomLink,parseDirectRoomLink}=await load('public-room-link');const capability='C'.repeat(43),url=new URL(directRoomLink('https://www.sameend.com',id,capability));
 assert.equal(url.search,'');assert.deepEqual(parseDirectRoomLink(url.hash),{roomId:id,capability});
 for(const suffix of ['&host=secret','&source=secret','&join=secret','&share='+capability])assert.equal(parseDirectRoomLink(url.hash+suffix),undefined);
 assert.throws(()=>directRoomLink(url.origin,id,'bad'));
});

test('private links support every reserved pilot slot and reject higher slots',async()=>{
 const {directRoomLink,parseDirectRoomLink}=await load('public-room-link');
 const share='C'.repeat(43), suffix='R'.repeat(22);
 for(const slot of [32,33,34]){
  const roomId=slot+'-'+suffix;
  const url=new URL(directRoomLink('https://www.sameend.com',roomId,share));
  assert.equal(parseDirectRoomLink(url.hash)?.roomId,roomId);
 }
 assert.equal(parseDirectRoomLink('#room=35-'+suffix+'&share='+share),undefined);
});

test('a delayed direct join is cancelled on navigation or starting another room',async()=>{
 let ready=false,allowed=true;const f=setup(`?publicRoom=${id}`,[{...room(id),share:'C'.repeat(43)}],'',{ready:()=>ready,canEnter:()=>allowed});await tick();f.changeHash('#other');ready=true;await new Promise(r=>setTimeout(r,300));assert.equal(f.joins.length,0);
 ready=false;const g=setup(`?publicRoom=${id}`,[{...room(id),share:'C'.repeat(43)}],'',{ready:()=>ready,canEnter:()=>allowed});await tick();allowed=false;ready=true;await new Promise(r=>setTimeout(r,300));assert.equal(g.joins.length,0);
});
test('direct card exposes a room-name link and failed automatic entry can be retried',async()=>{
 let calls=0;const f=setup(`?publicRoom=${id}`,[{...room(id),share:'C'.repeat(43)}],'',{join:async()=>{if(++calls===1)throw Error('temporary')}});await tick();const card=f.nodes.get('directory-rooms').children[0],link=card.children.find(x=>x.tagName==='a');assert.equal(link.href,`https://www.sameend.com/?publicRoom=${id}`);assert.equal(calls,1);await link.onclick({button:0,preventDefault(){}});await tick();assert.equal(calls,2);
});


test('joined viewers do not poll the homepage directory and browsing resumes after Leave',async()=>{
 let browsing = false;
 const page = setup('', [room(id)], '', {canEnter:()=>browsing});
 await tick();
 page.poll();
 page.poll();
 await tick();
 assert.equal(page.calls.length, 0);
 browsing = true;
 page.poll();
 await tick();
 assert.deepEqual(page.calls, [undefined]);
 assert.equal(page.nodes.get('directory-rooms').children.length, 1);
});

test('background occupancy updates preserve an invitation request being drafted',async()=>{
 let resolveRead, failRead;
 const list = () => new Promise((resolve,reject)=>{resolveRead=resolve;failRead=reject});
 const page = setup('', [], '', {list});
 resolveRead({rooms:[room(id)]});
 await tick();
 const listNode = page.nodes.get('directory-rooms');
 const card = listNode.children[0];
 const metadata = card.children.find(child=>child.className==='directory-room-presence');
 assert.match(metadata.textContent,/1 person in the room/);
 for (const fails of [false,true]) {
  listNode.fields = [];
  page.poll();
  listNode.fields = [{value:'Please let me in'}];
  if(fails) failRead(Error('Service unavailable'));
  else resolveRead({rooms:[{...room(id),participants:13},room(other)]});
  await tick();
  assert.equal(listNode.children[0],card);
  assert.equal(listNode.fields[0].value,'Please let me in');
  assert.match(metadata.textContent,fails?/Room count unavailable/:/13 people in the room/);
 }
 page.poll();
 assert.equal(page.calls.length,4,'the next poll can refresh occupancy while the draft stays open');
 resolveRead({rooms:[{...room(id),participants:0}]});
 await tick();
 assert.equal(listNode.children[0],card);
 assert.match(metadata.textContent,/0 people in the room/);
});

test('an older directory read cannot open a room after navigation or entry into another room',async()=>{
 const reads = [];
 let browsing = true;
 const page = setup('?publicRoom='+id, [], '', {
  canEnter:()=>browsing,
  list:()=>new Promise(resolve=>reads.push(resolve)),
 });
 page.changeHash('#stop');
 page.changeHash('');
 reads.shift()({rooms:[{...room(id),share:'C'.repeat(43)}]});
 await tick();
 assert.equal(page.joins.length, 0);
 assert.equal(reads.length, 1);
 browsing = false;
 reads.shift()({rooms:[{...room(id),share:'C'.repeat(43)}]});
 await tick();
 assert.equal(page.joins.length, 0);
 assert.equal(page.nodes.get('directory-rooms').children.length, 0);
});

test('a public link preserves other rows while its host is absent or awaiting screen sharing', async () => {
 const share='C'.repeat(43);
 let availability='host-away';
 const page=setup('?publicRoom='+id,[],'',{list:()=>({
  rooms:[{...room(id),participants:2,availability,share},room(other)]
 })});
 await tick();
 const list=page.nodes.get('directory-rooms');
 assert.equal(list.children.length,2);
 const badge=()=>list.children[0].children.find(n=>n.className==='directory-room-visual').children.find(n=>n.className==='directory-room-badge').textContent;
 assert.equal(badge(),'Away');
 assert.match(list.children[0].children[1].textContent,/2 people/);
 assert(!list.children[0].children.some(child=>['a','form'].includes(child.tagName)));
 assert.deepEqual(page.joins,[]);

 list.fields=[{value:'A message for another host'}];
 const otherCard=list.children[1];
 availability='waiting-for-share';
 page.poll();
 await tick();
 assert.equal(badge(),'Live now');
 assert.equal(list.children[1],otherCard);
 assert.equal(list.fields[0].value,'A message for another host');
 assert.deepEqual(page.joins,[]);

 availability=undefined;
 list.fields=[];
 page.poll();
 await tick();
 assert.equal(page.joins.length,1);
});

test('a saved owner opening their public link can decline automatic guest admission',async()=>{
 const page=setup('?publicRoom='+id,[{...room(id),share:'C'.repeat(43)}],'',{canAutoJoin:async()=>false});
 await tick();
 assert.equal(page.joins.length,0);
 const join=page.nodes.get('directory-rooms').children[0].children.find(child=>child.tagName==='a');
 join.onclick({button:0,preventDefault(){}});
 await tick();
 assert.equal(page.joins.length,1);
});

test('Home inside a room lists both rooms without joining the original public URL again', async () => {
 const share='C'.repeat(43);
 const rooms=[id,other].map(roomId=>({...room(roomId),share,expiresAtMs:Date.now()+60*60*1000}));
 const page=setup('?publicRoom='+id,rooms,'',{browsingFromRoom:()=>true});
 await tick();
 const cards=page.nodes.get('directory-rooms').children;
 assert.equal(cards.length,2);
 assert.equal(page.joins.length,0);
 assert.match(cards[0].children.map(child=>child.textContent).join(' '),/1 hr left/);
 const link=cards[1].children.find(child=>child.textContent==='Join room');
 link.onclick({preventDefault(){}});
 await tick();
 assert.equal(new URLSearchParams(new URL(page.joins[0]).hash.slice(1)).get('room'),other);
});


test('directory previews are bounded, update in place, and discard stale responses',async()=>{
 const previousFetch=globalThis.fetch, previousCreate=URL.createObjectURL, previousRevoke=URL.revokeObjectURL;
 const reads=[],revoked=[];let serial=0;
 globalThis.fetch=(url,options)=>new Promise(resolve=>reads.push({url:new URL(url),options,resolve}));
 URL.createObjectURL=()=>`blob:test-${++serial}`;URL.revokeObjectURL=url=>revoked.push(url);
 const response=(type='image/jpeg',size=8)=>({ok:true,headers:{get:()=>type},blob:async()=>new Blob([new Uint8Array(size)],{type})});
 try {
  let revision='A'.repeat(22);
  const page=setup('',[],'',{list:()=>({rooms:[{...room(id),share:'C'.repeat(43),coverRevision:revision}]})});
  await tick();const card=page.nodes.get('directory-rooms').children[0], visual=card.children.find(c=>c.className==='directory-room-visual');
  assert.equal(reads.length,1);assert.equal(reads[0].url.searchParams.get('revision'),revision);assert.equal(reads[0].options.credentials,'omit');
  page.poll();await tick();assert.equal(reads.length,1,'same revision is not fetched again');
  revision='B'.repeat(22);page.poll();await tick();assert.equal(reads.length,2);assert.equal(page.nodes.get('directory-rooms').children[0],card);
  reads[0].resolve(response());await tick();assert.equal(visual.querySelector('img'),null,'superseded response is discarded');
  reads[1].resolve(response());await tick();assert.equal(visual.querySelector('img').src,'blob:test-1');
  revision=undefined;page.poll();await tick();assert.equal(visual.querySelector('img'),null);assert.deepEqual(revoked,['blob:test-1']);
  revision='D'.repeat(22);page.poll();await tick();reads[2].resolve(response('image/jpeg',32769));await tick();assert.equal(visual.querySelector('img'),null);
 } finally {globalThis.fetch=previousFetch;URL.createObjectURL=previousCreate;URL.revokeObjectURL=previousRevoke}
});

test('a transient preview error retries on the next poll and leaves the join action in place',async()=>{
  const original=globalThis.fetch;
  let count=0;
  globalThis.fetch=async()=>{if(++count===1) throw Error('offline');return new Response(new Uint8Array([1,2]),{headers:{'Content-Type':'image/jpeg'}})};
  try {
    const page=setup('',[{...room(id),share:'C'.repeat(43),coverRevision:'A'.repeat(22)}]);
    await tick();
    const card=page.nodes.get('directory-rooms').children[0];
    assert(card.children.some(c=>c.textContent==='Join room'));
    page.poll();await tick();
    assert.equal(count,2);
    assert(card.children.find(c=>c.className==='directory-room-visual').querySelector('img'));
    page.poll();await tick();assert.equal(count,2);
  } finally {globalThis.fetch=original;}
});

test('Home puts joinable rooms before away rooms and preserves the same cards when the order changes',async()=>{
 let firstAway=true;
 const page=setup('',[],'',{list:()=>({rooms:[{...room(id),availability:firstAway?'host-away':undefined},room(other)]})});
 await tick();
 const list=page.nodes.get('directory-rooms');
 const otherCard=list.children[0];
 assert.equal(otherCard.children[0].textContent,room(other).title);
 firstAway=false;page.poll();await tick();
 assert.equal(list.children[1],otherCard);
});

test('a host answers a request by sending the room invitation in a private app of their choice',async()=>{
 const built=await build({entryPoints:[fileURLToPath(new URL('../src/invite-send.ts',import.meta.url))],bundle:true,format:'esm',platform:'neutral',write:false});
 const {inviteSend}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
 const opened=[],said=[],copied=[];let link='';
 globalThis.document={createElement:tag=>Object.assign(new Element(tag),{dataset:{}})};
 globalThis.window={open:(...args)=>opened.push(args),location:{assign:href=>opened.push(['assign',href])}};
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async text=>{copied.push(text)}}}});
 const row=inviteSend(async send=>{if(!link)return 'unavailable';await send(link,()=>true);return 'sent'},text=>said.push(text)),app=id=>row.children.find(child=>child.dataset?.inviteApp===id);
 assert.deepEqual(row.children.slice(1).map(child=>child.textContent),['WhatsApp','Messages','Google Messages','Telegram','Email']);
 await app('whatsapp').onclick();
 assert.deepEqual(opened,[],'nothing opens before the room has an invitation');assert.match(said.at(-1),/Could not make an invitation/);
 link='https://www.sameend.com/#room=r&join=j&source=s';
 const words='Join my room on Same End: '+link;
 await app('whatsapp').onclick();assert.equal(opened.at(-1)[0],'https://wa.me/?text='+encodeURIComponent(words));
 await app('messages').onclick();assert.deepEqual(opened.at(-1),['assign','sms:?&body='+encodeURIComponent(words)]);
 await app('email').onclick();assert.deepEqual(opened.at(-1),['assign','mailto:?body='+encodeURIComponent(words)]);
 assert.match(said.at(-1),/Choose the recipient in Email/);
 await app('google-messages').onclick();assert.deepEqual(copied,[words],'an app that cannot be given words gets them on the clipboard');
 assert.match(said.at(-1),/Invitation copied\. Paste it into your message in Google Messages/);
});

test('an owner looking at Home from their room sees the rooms, goes back by their own card and cannot join another',async()=>{
 const mine='m'.repeat(21)+'Q',share='C'.repeat(43);let returned=0;
 const page=setup('',[{...room(other),share},{...room(mine),share}],'',{host:()=>({roomId:mine,hostToken:'t'}),
  browsingFromRoom:()=>true,canBrowse:()=>true,canEnter:()=>false,resumeOwn:()=>{returned++},
  status:()=>({status:'pending'})});
 await tick();
 const cards=page.nodes.get('directory-rooms').children;
 assert.equal(cards.length,2,'the owner sees Home while hosting');
 const own=cards.find(card=>card.children.at(-1).textContent==='Back to your room');
 assert(own,'their own room leads back to it');
 own.children.at(-1).onclick();assert.equal(returned,1);
 const theirs=cards.find(card=>card!==own),link=theirs.children.find(child=>child.tagName==='a'),status=theirs.children.at(-1);
 link.onclick({preventDefault(){}});await tick();
 assert.equal(status.textContent,'You are hosting a room. Leave it to join this one.');
 assert.deepEqual(page.joins,[]);
});
test('a held room is Earlier and the cards say Live now',async()=>{
 const share='C'.repeat(43);
 const page=setup('',[{...room(id),share,held:true},{...room(other),share}]);
 await tick();
 const badge=card=>card.children.find(n=>n.className==='directory-room-visual').children.find(n=>n.className==='directory-room-badge').textContent;
 const cards=page.nodes.get('directory-rooms').children;
 assert.deepEqual(cards.map(badge),['Live now','Earlier'],'live rooms come before earlier ones');
 assert(cards[1].children.some(child=>child.tagName==='a'),'an Earlier room can still be opened');
});

test('a public target never resolves from a previously opened member link or a follower lookup',async()=>{
 let lookups=0;
 const page=setup('?publicRoom='+id,[],'',{
  list:()=>({rooms:[room(other)],followers:1}),
  follows:{load:async()=>true,has:()=>true,list:()=>[]},
  followerRooms:{lookups:async()=>{lookups++;return []}},
 });
 page.directory.linked({...room(id),title:'Private card'},'A'.repeat(43),id);
 page.directory.navigate();
 await tick();await tick();
 assert.equal(lookups,0);
 assert.equal(page.nodes.get('directory-status').textContent,'This room is no longer listed. Choose another room.');
 const cards=page.nodes.get('directory-rooms').children;
 assert.deepEqual(cards.map(card=>card.children[0].textContent),['Listed room']);
 assert.deepEqual(page.joins,[]);
});
