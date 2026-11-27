import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import Module from 'node:module';
import {webcrypto} from 'node:crypto';
import {bindingFrames} from '../infra/membership-frames.mjs';
import {registerMemberBinding,memberBindingSnapshot} from '../infra/member-bindings.mjs';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const {outputFiles}=await build({stdin:{resolveDir:process.cwd(),contents:`
 export {createMemberHistory} from './src/member-history';
 export {createRoomFeed} from './src/room-feed';
 export {createRoomWritingHistory} from './src/room-writing-history';
 export {orderRoomHistory} from './src/room-feed-order';
`},bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/member-history-test.cjs');mod.filename=process.cwd()+'/member-history-test.cjs';mod._compile(outputFiles[0].text,mod.filename);const {createMemberHistory,createRoomFeed,createRoomWritingHistory,orderRoomHistory}=mod.exports;
const a='AAAAAAAAAAAAAAAA',b='BBBBBBBBBBBBBBBB',c='CCCCCCCCCCCCCCCC',until=100000,roomId='room';
function fixture(selfId,role='viewer') {const wires=[],delivered=[],persisted=[];let time=1000,active=true,relay=true,selected;const h=createMemberHistory({roomId,selfId,role,expiresAtMs:until,current:()=>active,send:(p,r)=>{wires.push([p,r]);return true},peers:()=>[],selected:()=>selected,canRelay:()=>relay,deliver:e=>{delivered.push(e);return true},persist:r=>persisted.push(r),persistPin:()=>{},sync:()=>{},now:()=>time});return {h,wires,delivered,persisted,setTime:v=>time=v,stop:()=>active=false,relay:v=>relay=v,select:v=>selected=v}}
function snapshot(...items){const room={roomId,expiresAtMs:until};for(const x of items)registerMemberBinding(room,{id:x.id,role:x.role??'viewer'},x.h.key,1000);return memberBindingSnapshot(room)}
function entry(author=a,parent){return {id:crypto.randomUUID(),author,name:'Alice',text:'A complete thought',role:'viewer',...(parent?{parent}:{}),own:true,recipients:[],queued:[],accepted:[]}}
test('departed author: holder relays the signed original for a selected link without acquiring authorship',()=>{
 const alice=fixture(a),bob=fixture(b),carol=fixture(c),snap=snapshot({id:a,...alice},{id:b,...bob},{id:c,...carol});for(const x of [alice,bob,carol])assert(x.h.snapshot(snap));
 const post=entry(a,{kind:'text',id:crypto.randomUUID(),author:b}),raw=alice.h.create(post);assert(raw);assert(alice.h.remember(raw));assert(bob.h.receive(a,raw));assert.equal(bob.delivered[0].own,false);alice.h.close();
 const target=`text:${a}:${post.id}`;carol.select(target);carol.h.ready(b);const req=carol.wires.pop()[1];assert(bob.h.receive(c,req));const relayed=bob.wires.find(([p,r])=>p===c&&JSON.parse(r).type==='member-post/1')[1];assert.equal(relayed,raw);assert(carol.h.receive(b,relayed));assert.equal(carol.delivered[0].author,a);assert.equal(carol.delivered[0].own,false);assert.deepEqual(carol.delivered[0].parent,post.parent);
});
test('forged payloads, room and binding changes, expired records and obsolete sessions fail closed',()=>{
 const alice=fixture(a),bob=fixture(b),snap=snapshot({id:a,...alice},{id:b,...bob});assert(alice.h.snapshot(snap));assert(bob.h.snapshot(snap));const post=entry(),raw=alice.h.create(post),obj=JSON.parse(raw);
 for(const patch of [{text:'forged'},{author:b},{roomId:'other'},{parent:{kind:'text',id:'bad',author:a}},{expiresAtMs:until+1},{signature:'A'.repeat(86)}]){bob.h.receive(a,JSON.stringify({...obj,...patch}));assert.equal(bob.delivered.length,0)}
 assert.equal(bob.h.snapshot({...snap,revision:0,records:[]}),false);assert.equal(bob.h.snapshot({...snap,records:snap.records.map(x=>x.peerId===a?{...x,key:bob.h.key}:x)}),false);
 bob.setTime(until);bob.h.receive(a,raw);assert.equal(bob.delivered.length,0);bob.setTime(2000);bob.stop();bob.h.receive(a,raw);assert.equal(bob.delivered.length,0);
});
test('an Editor answer carries consent only in its authenticated signed room message',()=>{
 const viewer=fixture(a),host=fixture(b,'host'),snap=snapshot({id:a,...viewer},{id:b,role:'host',...host});
 assert(viewer.h.snapshot(snap));assert(host.h.snapshot(snap));
 const question={...entry(b),role:'host',name:'Room',text:'Who has just joined the game?',editor:'question'};
 const questionWire=host.h.create(question);
 assert(viewer.h.receive(b,questionWire));assert.equal(viewer.delivered[0].editor,'question');
 const parent={kind:'text',id:question.id,author:b};
 const send=[];
 const outgoing=createRoomFeed((_peer,wire)=>{send.push(wire);return true},()=>{});
 assert.equal(outgoing.send('Alice','Morata',[b],'viewer',parent,a,'answer'),false,'consent cannot be sent unsigned');
 outgoing.setSigner(post=>viewer.h.create(post),undefined,true);
 assert(outgoing.send('Alice','Morata',[b],'viewer',parent,a,'answer'));
 const [signed,legacy]=send;
 assert.equal(JSON.parse(signed).editor,'answer');
 assert.deepEqual(Object.keys(JSON.parse(legacy)).sort(),['id','name','parent','text','type']);
 const incoming=createRoomFeed(()=>true,()=>{});
 assert(incoming.receive(a,'viewer',legacy));assert.equal(incoming.entries[0].editor,undefined);
 assert(host.h.receive(a,signed));assert.equal(host.delivered[0].editor,'answer');
 assert(incoming.acceptVerified(host.delivered[0]));
 assert.equal(incoming.entries[0].editor,'answer','the earlier legacy frame can be upgraded after verification');
 const forgedLegacy=JSON.stringify({...JSON.parse(legacy),id:crypto.randomUUID(),editor:'answer'});
 incoming.receive(a,'viewer',forgedLegacy);
 assert.equal(incoming.entries.length,1);
 const ordinary=JSON.parse(viewer.h.create(entry(a,parent)));
 assert(host.h.receive(a,JSON.stringify({...ordinary,editor:'answer'})));
 assert.equal(host.delivered.length,1,'appending an opt-in invalidates the signature');
});
test('local storage bytes require fresh coordinator binding, and relay opt-out is honored',()=>{
 const alice=fixture(a),bob=fixture(b),carol=fixture(c),snap=snapshot({id:a,...alice},{id:b,...bob},{id:c,...carol});assert(alice.h.snapshot(snap));const post=entry(),raw=alice.h.create(post);bob.h.restore(raw);assert.equal(bob.delivered.length,0);assert(bob.h.snapshot(snap));bob.h.restore(raw);assert.equal(bob.delivered[0].own,false);bob.relay(false);bob.h.receive(c,JSON.stringify({type:'member-history-request/1',selected:`text:${a}:${post.id}`}));assert.equal(bob.wires.filter(([p,r])=>p===c&&JSON.parse(r).type==='member-post/1').length,0);
});
test('coordinator binding is immutable and pages retain departed authors beyond 64 registrations',()=>{
 const alice=fixture(a),room={roomId,expiresAtMs:until},member={id:a,role:'viewer'};assert(registerMemberBinding(room,member,alice.h.key,1000));assert.equal(registerMemberBinding(room,member,alice.h.key,1001),false);assert.throws(()=>registerMemberBinding(room,member,fixture(b).h.key,1001));const snap=memberBindingSnapshot(room);assert.equal(snap.records[0].peerId,a);assert.equal(snap.records[0].key,alice.h.key);assert(!JSON.stringify(snap).includes('private'));
 for(let i=0;i<63;i++)registerMemberBinding(room,{id:i.toString(16).padStart(16,'0'),role:'viewer'},alice.h.key,1001);
 const bob=fixture(b);
 assert(registerMemberBinding(room,{id:b,role:'viewer'},bob.h.key,1001));
 const [first,second]=bindingFrames(memberBindingSnapshot(room),true);
 assert.equal(first.records.length,64);
 assert.equal(second.records.length,1);
 assert.equal(bob.h.snapshot(second),false,'no partial signing authority');
 assert(bob.h.snapshot(first),'pages can arrive out of order');
 assert(bob.h.isReady());
 assert.equal(alice.h.snapshot(first),false);
 assert(alice.h.snapshot(second));
 alice.h.receive(b,bob.h.create(entry(b)));
 assert.equal(alice.delivered[0].author,b);
 bob.h.receive(a,alice.h.create(entry(a)));
 assert.equal(bob.delivered[0].author,a);
});
test('selected signed item survives bounded churn and is sent before recent posts',()=>{
 const alice=fixture(a),bob=fixture(b),snap=snapshot({id:a,...alice},{id:b,...bob});assert(alice.h.snapshot(snap));assert(bob.h.snapshot(snap));const first=entry(),original=alice.h.create(first);assert(alice.h.remember(original));const ref=`text:${a}:${first.id}`;assert(alice.h.pin(ref));for(let i=0;i<45;i++){const e=entry();e.text=`message ${i}`;assert(alice.h.remember(alice.h.create(e)))}assert(alice.h.retained().length<=40);assert(alice.h.has(ref));bob.select(ref);bob.h.ready(a);alice.h.receive(b,bob.wires.pop()[1]);const offered=alice.wires.filter(([p,r])=>p===b&&JSON.parse(r).type==='member-post/1');assert.equal(offered[0][1],original);assert(offered.length<=9);
});

test('a shared reply recovers its exact signed parent and uses the remaining history slots for the latest posts', () => {
 const alice=fixture(a), bob=fixture(b), holder=fixture(c);
 const directory=snapshot({id:a,...alice},{id:b,...bob},{id:c,...holder});
 for(const member of [alice,bob,holder])assert(member.h.snapshot(directory));

 const question=entry(a), questionWire=alice.h.create(question);
 const sameId=entry(b);
 sameId.id=question.id;
 const unrelated=bob.h.create(sameId);
 const answer=entry(b,{kind:'text',author:a,id:question.id});
 const answerWire=bob.h.create(answer), selected=`text:${b}:${answer.id}`;
 for(const raw of [questionWire,unrelated,answerWire])assert(holder.h.remember(raw));
 holder.h.pin(selected);

 const later=[];
 for(let i=0;i<45;i++){
  const message=entry(a);
  message.text=`Later post ${i}`;
  const raw=alice.h.create(message);
  assert(holder.h.remember(raw));
  later.push(raw);
 }
 assert.equal(holder.h.retained().length,40);
 assert.deepEqual(holder.h.pins(),[selected]);
 assert(holder.h.has(`text:${a}:${question.id}`));
 holder.h.receive(b,JSON.stringify({type:'member-history-request/1',selected}));
 const offered=holder.wires.map(([,raw])=>raw);
 assert.deepEqual(offered,[questionWire,answerWire,...later.slice(-7)]);
});

test('a reply author who has disabled forwarding serves their selected reply alone', () => {
 const alice=fixture(a), bob=fixture(b);
 const directory=snapshot({id:a,...alice},{id:b,...bob});
 for(const member of [alice,bob])assert(member.h.snapshot(directory));
 const question=entry(a), answer=entry(b,{kind:'text',author:a,id:question.id});
 assert(bob.h.remember(alice.h.create(question)));
 const answerWire=bob.h.create(answer);
 assert(bob.h.remember(answerWire));
 bob.relay(false);
 bob.h.receive(a,JSON.stringify({type:'member-history-request/1',selected:`text:${b}:${answer.id}`}));
 assert.deepEqual(bob.wires.map(([,raw])=>raw),[answerWire]);
});


test('paged retained writer history reaches beyond eight and keeps exact signed issue times and replies', {timeout:8000}, async () => {
 const alice=fixture(a),holder=fixture(b),guest=fixture(c);
 const directory=snapshot({id:a,...alice},{id:b,...holder},{id:c,...guest});
 for(const member of [alice,holder])assert(member.h.snapshot(directory));
 const originals=[];
 for(let index=0;index<12;index++){
  const issuedAtMs=1000+index*100;
  alice.setTime(issuedAtMs);
  const parent=index===1?{kind:'text',author:a,id:originals[0].id}:undefined;
  const original=entry(a,parent);
  original.text='Historical message '+index;
  const raw=alice.h.create(original);
  assert(raw);
  originals.push({id:original.id,issuedAtMs,raw});
  holder.h.restore(raw);
 }
 assert.equal(holder.h.writingRecords(),holder.h.writingRecords(),'cache the parsed records held for the inventory');
 assert.equal(holder.h.writingRecords()[0].issuedAtMs,1000);
 holder.h.receive(c,JSON.stringify({type:'member-history-request/1',selected:null}));
 const recent=holder.wires.map(([,raw])=>JSON.parse(raw)).filter(m=>m.type==='member-post/1');
 assert.equal(recent.length,8);
 assert(!recent.some(m=>m.id===originals[0].id));

 let authorHistory,guestHistory;
 const records=member=>member.h.writingRecords().map(entry=>({entry,position:entry.issuedAtMs}));
 authorHistory=createRoomWritingHistory({current:p=>p===c,canServe:()=>true,canRead:()=>false,
  records:()=>records(holder),send:(_,raw)=>guestHistory.receive(b,raw),position(){},accept(){}});
 guestHistory=createRoomWritingHistory({current:p=>p===b,canServe:()=>false,canRead:()=>guest.h.isReady(),
  records:()=>records(guest),send:(_,raw)=>authorHistory.receive(c,raw),position(){},
  accept:message=>guest.h.restoreHistorical(message)});
 try{
  guestHistory.ready(b);
  assert.equal(guest.delivered.length,0,'wait for coordinator bindings');
  assert(guest.h.snapshot(directory));
  guestHistory.ready(b);
  for(let tick=0;guest.delivered.length<originals.length&&tick<120;tick++)
   await new Promise(resolve=>setTimeout(resolve,30));
  const chronological=[...guest.delivered].sort((a,b)=>a.issuedAtMs-b.issuedAtMs);
  assert.deepEqual(chronological.map(({id,issuedAtMs})=>({id,issuedAtMs})),
   originals.map(({id,issuedAtMs})=>({id,issuedAtMs})));
  assert.deepEqual(chronological[1].parent,{kind:'text',author:a,id:originals[0].id});
  assert.equal(chronological[0].own,false);
  assert(guest.persisted.includes(originals[0].raw));
  assert.equal(guest.wires.length,0,'historical deliveries do not emit live acknowledgements');
  const photo={type:'programme-still',key:'photo',value:{capturedAtMs:1050}};
  const rows=guest.delivered.map(value=>({type:'text',key:value.id,value}));
  assert.deepEqual(orderRoomHistory([photo,...rows],()=>undefined).slice(0,3).map(row=>row.key),
   [originals[0].id,'photo',originals[1].id]);
  guest.h.receive(b,JSON.stringify({type:'member-history-request/1',selected:null}));
  assert.deepEqual(guest.wires.map(([,raw])=>JSON.parse(raw).id),originals.slice(-8).map(post=>post.id));
 }finally{
  authorHistory.close();guestHistory.close();
  for(const member of [alice,holder,guest])member.h.close();
 }
});

test('waiting for a new author binding retains only validated history and emits no live acknowledgement',()=>{
 const alice=fixture(a),guest=fixture(c);
 const partial=snapshot({id:c,...guest});
 const complete=snapshot({id:c,...guest},{id:a,...alice});
 assert(alice.h.snapshot(complete));
 assert(guest.h.snapshot(partial));
 const raw=alice.h.create(entry(a));
 const signed=JSON.parse(raw),forged={...signed,issuedAtMs:signed.issuedAtMs-1};
 assert.equal(guest.h.restoreHistorical(forged),false);
 assert.equal(guest.h.restoreHistorical(signed),false);
 assert.equal(guest.delivered.length,0);
 assert(guest.h.snapshot(complete));
 assert.equal(guest.delivered.length,1);
 assert.equal(guest.delivered[0].issuedAtMs,signed.issuedAtMs);
 assert.deepEqual(guest.persisted,[raw]);
 assert.equal(guest.h.restoreHistorical(signed),true);
 assert.equal(guest.h.restoreHistorical(forged),false);
 assert.equal(guest.delivered.length,1);
 assert.equal(guest.wires.length,0);
});
