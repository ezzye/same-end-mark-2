import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createControlServer} from '../server.mjs';
const built=await build({entryPoints:[new URL('../src/public-room-link.ts',import.meta.url).pathname,new URL('../src/room-directory.ts',import.meta.url).pathname],bundle:true,format:'esm',platform:'neutral',outdir:'out',write:false});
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
 append(...nodes){this.children.push(...nodes)} replaceChildren(...nodes){this.children=nodes} setAttribute(){} closest(){return null}
}
function setup(search,rooms,hash=''){
 const nodes=new Map();globalThis.document={hidden:false,activeElement:null,getElementById:id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id)},createElement:tag=>new Element(tag)};
 globalThis.location={search,hash,origin:'https://www.sameend.com'};let onHash;globalThis.window={addEventListener:(name,fn)=>{if(name==='hashchange')onHash=fn}};const old=globalThis.setInterval;globalThis.setInterval=()=>0;
 const calls=[],joins=[];let status='pending';
 const request=async body=>{calls.push(body);if(!body)return {rooms};if(body.action==='request')return {id:'request',token:'requester'};if(body.action==='status')return {status,...(status==='approved'?{sourceKey:'source'}:{})};throw Error('unexpected action')};
 mountRoomDirectory({request,host:()=>null,join:async url=>joins.push(url)});globalThis.setInterval=old;
 return {nodes,calls,joins,changeHash:value=>{location.hash=value;onHash()},approve:()=>{status='approved'}};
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
test('unlisted, malformed and unavailable targets expose no other room',async()=>{
 for(const [search,hash] of [[`?publicRoom=${id}`,''],['?publicRoom=bad',''],[`?publicRoom=${id}&publicRoom=${other}`,''],[`?publicRoom=${id}`,'#host=secret']]){
  const f=setup(search,[room(other)],hash);await tick();assert.equal(f.nodes.get('directory-rooms').children.length,0);assert.match(f.nodes.get('directory-status').textContent,/unavailable/);assert.equal(f.joins.length,0);
 }
});

test('changing the fragment invalidates and restores a public target',async()=>{
 const f=setup(`?publicRoom=${id}`,[room(id)]);await tick();const stale=f.nodes.get('directory-rooms').children[0].children.at(-1);f.changeHash('#host=secret');await tick();assert.equal(f.nodes.get('directory-rooms').children.length,0);await stale.onsubmit({preventDefault(){}});assert.equal(f.calls.filter(x=>x?.action==='request').length,0);f.changeHash('');await tick();assert.equal(f.nodes.get('directory-rooms').children.length,1);assert.equal(f.joins.length,0);
});

test('host can copy only a confirmed public listing and unlisting or failure clears it',async()=>{
 const nodes=new Map();globalThis.document={hidden:false,activeElement:null,getElementById:id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id)},createElement:tag=>new Element(tag)};
 globalThis.location={search:'',hash:'#host=private',origin:'https://www.sameend.com'};globalThis.window={addEventListener(){}};
 const oldInterval=globalThis.setInterval,oldFormData=globalThis.FormData,oldNavigator=Object.getOwnPropertyDescriptor(globalThis,'navigator');globalThis.setInterval=()=>0;globalThis.FormData=class{get(key){return {listed:'on',title:'Title',description:'About',host:'Host'}[key]}};
 let listed=false,fail=false;const copies=[];Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async text=>copies.push(text)}}});
 const request=async body=>{if(fail)throw Error('unavailable');if(!body)return {rooms:listed?[room(id)]:[]};if(body.action==='listing'){listed=body.listed;return {saved:true}};return {requests:[]}};
 try{
  mountRoomDirectory({request,host:()=>({roomId:id,hostToken:'host-private'}),join:async()=>{}});await tick();const control=nodes.get('directory-copy-public'),form=nodes.get('directory-listing');control.hidden=true;
  await form.onsubmit({preventDefault(){}});assert.equal(control.hidden,false);control.onclick();await tick();assert.deepEqual(copies,[`https://www.sameend.com/?publicRoom=${id}`]);
  nodes.get('directory-unlist').onclick();assert.equal(control.hidden,true);await tick();
  await form.onsubmit({preventDefault(){}});assert.equal(control.hidden,false);fail=true;control.onclick();await tick();assert.equal(control.hidden,true);assert.equal(copies.length,1);
  fail=false;await form.onsubmit({preventDefault(){}});assert.equal(control.hidden,false);fail=true;await form.onsubmit({preventDefault(){}});assert.equal(control.hidden,true);
 }finally{globalThis.setInterval=oldInterval;globalThis.FormData=oldFormData;if(oldNavigator)Object.defineProperty(globalThis,'navigator',oldNavigator);else delete globalThis.navigator}
});


test('local HTTP serves the queried homepage without broadening API or media routes',async t=>{
 const control=createControlServer({testMode:true,iceServers:[]});await new Promise(resolve=>control.server.listen(0,'127.0.0.1',resolve));t.after(()=>control.close());const base=`http://127.0.0.1:${control.server.address().port}`;
 const plain=await fetch(base+'/'),target=await fetch(`${base}/?publicRoom=${id}`),mixed=await fetch(`${base}/?publicRoom=${id}#host=private`);
 assert.equal(plain.status,200);assert.equal(target.status,200);assert.match(target.headers.get('content-type'),/^text\/html/);assert.equal(await target.text(),await plain.text());assert.equal(mixed.status,200);
 const mixedUrl=new URL(`${base}/?publicRoom=${id}#host=private`);assert.equal(parsePublicRoomRoute(mixedUrl.search,mixedUrl.hash).kind,'invalid');
 for(const path of ['/api/directory?publicRoom='+id,'/api/config?publicRoom='+id,'/api/rooms?publicRoom='+id,'/media/programme.mp4?publicRoom='+id,'/app.js?publicRoom='+id])assert.equal((await fetch(base+path)).status,404,path);
 assert.equal((await fetch(`${base}/?publicRoom=${id}`,{method:'POST'})).status,404);
});
