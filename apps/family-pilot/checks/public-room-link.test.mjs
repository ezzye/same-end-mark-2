import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {createControlServer} from '../server.mjs';
const built=await build({entryPoints:[fileURLToPath(new URL('../src/public-room-link.ts',import.meta.url)),fileURLToPath(new URL('../src/room-directory.ts',import.meta.url))],bundle:true,format:'esm',platform:'neutral',outdir:'out',write:false});
const load=async name=>import('data:text/javascript;base64,'+Buffer.from(built.outputFiles.find(f=>f.path.endsWith(name+'.js')).text).toString('base64'));
const {publicRoomLink,parsePublicRoomRoute}=await load('public-room-link');
const {mountRoomDirectory}=await load('room-directory');
const id='3-'+'a'.repeat(22), other='b'.repeat(22),tick=()=>new Promise(resolve=>setImmediate(resolve));
test('public links are canonical and routes reject pollution and private authority',()=>{
 const url=publicRoomLink(id);assert.equal(url,`https://www.sameend.com/?publicRoom=${id}`);
 assert.deepEqual(parsePublicRoomRoute(new URL(url).search,''),{kind:'target',roomId:id});
 for(const [search,hash] of [[`?publicRoom=${id}&publicRoom=${other}`, ''],[`?publicRoom=${id}&join=secret`,''],['?publicRoom=bad',''],[`?publicRoom=${id}`,'#room=private&join=secret&source=secret'],[`?publicRoom=${id}`,'#host=secret']])assert.equal(parsePublicRoomRoute(search,hash).kind,'invalid');
 assert.equal(parsePublicRoomRoute('','#room=private&join=secret').kind,'none');
 assert.throws(()=>publicRoomLink(`${id}&source=secret`));
});
class Element {
 constructor(tag='div'){this.tagName=tag;this.children=[];this.textContent='';this.disabled=false;this.value='';this.elements={namedItem:()=>({checked:false})};}
 append(...nodes){for(const node of nodes)node.parent=this;this.children.push(...nodes)}
 replaceChildren(...nodes){this.children=[];this.append(...nodes)}
 replaceWith(node){const parent=this.parent;node.parent=parent;parent.children[parent.children.indexOf(this)]=node}
 remove(){if(this.parent)this.parent.children=this.parent.children.filter(node=>node!==this)}
 setAttribute(){} closest(){return null}
 querySelectorAll(){return this.fields||[]}
}
function setup(search,rooms,hash='',options={}){
 const nodes=new Map();globalThis.document=Object.assign(new EventTarget(),{hidden:false,activeElement:null,getElementById:id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id)},createElement:tag=>new Element(tag)});
 globalThis.HTMLAnchorElement=Element;globalThis.location=new URL('https://www.sameend.com/'+search+hash);let onHash;globalThis.window={addEventListener:(name,fn)=>{if(name==='hashchange')onHash=fn}};let poll;const old=globalThis.setInterval;globalThis.setInterval=fn=>{poll=fn;return 0};
 const calls=[],joins=[];let status='pending';
 const request=async body=>{calls.push(body);if(!body)return options.list?options.list():{rooms};if(body.action==='request')return {id:'request',token:'requester'};if(body.action==='status')return {status,...(status==='approved'?{sourceKey:'source'}:{})};throw Error('unexpected action')};
 mountRoomDirectory({request,host:()=>null,ready:options.ready||(()=>true),canEnter:options.canEnter||(()=>true),canAutoJoin:options.canAutoJoin,browsingFromRoom:options.browsingFromRoom,join:options.join|| (async url=>joins.push(url))});globalThis.setInterval=old;
 return {nodes,calls,joins,poll,changeHash:value=>{location.hash=value;onHash()},approve:()=>{status='approved'}};
}
const room=roomId=>({roomId,title:'Listed room',description:'Description',host:'Host',participants:1,capacity:4});
test('listed target requires a deliberate request, host approval and a separate join',async()=>{
 const f=setup(`?publicRoom=${id}`,[room(id),room(other)]);await tick();
 assert.equal(f.nodes.get('directory-rooms').children.length,1);assert.equal(f.calls.length,1);assert.equal(f.joins.length,0);
 const card=f.nodes.get('directory-rooms').children[0],form=card.children.at(-1);form.children[0].children[0].value='Visitor';await form.onsubmit({preventDefault(){}});
 assert.equal(f.calls.at(-1).action,'request');assert.equal(f.joins.length,0);
 f.nodes.get('directory-review').onclick();await tick();assert.match(f.nodes.get('directory-pending').children[0].children[1].textContent,/Waiting/);assert.equal(f.joins.length,0);
 f.approve();f.nodes.get('directory-review').onclick();await tick();const box=f.nodes.get('directory-pending').children[0];assert.match(box.children[1].textContent,/approved/);assert.equal(f.joins.length,0);box.children[2].onclick();await tick();assert.equal(f.joins.length,1);const joined=new URL(f.joins[0]);assert.equal(joined.search,'');const fragment=new URLSearchParams(joined.hash.slice(1));assert.deepEqual(Object.fromEntries(fragment),{room:id,join:'requester',source:'source'});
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
 assert(cards[1].children.some(child=>child.tagName==='form'));
 assert.deepEqual(joined,[]);

 setup(`?publicRoom=${id}`,[{...room(id),title:'Programme discussion',share:direct}],'',{join});
 await tick();
 assert.equal(joined.length,1);
 assert.equal(joined[0].title,'Programme discussion');
 assert.equal(new URLSearchParams(new URL(joined[0].url).hash.slice(1)).get('share'),direct);
});

test('changing the fragment invalidates and restores a public target',async()=>{
 const f=setup(`?publicRoom=${id}`,[room(id)]);await tick();const stale=f.nodes.get('directory-rooms').children[0].children.at(-1);f.changeHash('#host=secret');await tick();assert.equal(f.nodes.get('directory-rooms').children.length,0);await stale.onsubmit({preventDefault(){}});assert.equal(f.calls.filter(x=>x?.action==='request').length,0);f.changeHash('');await tick();assert.equal(f.nodes.get('directory-rooms').children.length,1);assert.equal(f.joins.length,0);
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
 assert.match(list.children[0].children[1].textContent,/The host is away.*2 people/);
 assert(!list.children[0].children.some(child=>['a','form'].includes(child.tagName)));
 assert.deepEqual(page.joins,[]);

 list.fields=[{value:'A message for another host'}];
 const otherCard=list.children[1];
 availability='waiting-for-share';
 page.poll();
 await tick();
 assert.match(list.children[0].children[1].textContent,/Waiting for screen sharing/);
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
