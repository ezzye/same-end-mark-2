import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import Module from 'node:module';
import {webcrypto} from 'node:crypto';
import {bindingFrames} from '../infra/membership-frames.mjs';
import {registerMemberBinding,memberBindingSnapshot} from '../infra/member-bindings.mjs';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const {outputFiles}=await build({entryPoints:['src/member-history.ts'],bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/member-history-test.cjs');mod.filename=process.cwd()+'/member-history-test.cjs';mod._compile(outputFiles[0].text,mod.filename);const {createMemberHistory}=mod.exports;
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
