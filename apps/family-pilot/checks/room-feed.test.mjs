import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import Module from 'node:module';
import {webcrypto} from 'node:crypto';
const {outputFiles}=await build({entryPoints:['src/room-feed.ts'],bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/feed-test.cjs');mod.filename=process.cwd()+'/feed-test.cjs';mod._compile(outputFiles[0].text,mod.filename);const {createRoomFeed}=mod.exports;
if(!globalThis.crypto)globalThis.crypto=webcrypto;
test('receipts report queued and accepted recipients, ignoring duplicates and strangers',()=>{
 let now=0;const wires=[];const f=createRoomFeed((id,raw)=>{wires.push([id,raw]);return id!=='b'},()=>{},()=>now);
 assert(f.send('name','hello',['a','b'],'viewer'));const e=f.entries[0];assert.deepEqual(e.recipients,['a','b']);assert.deepEqual(e.queued,['a']);
 const ack=JSON.stringify({type:'ack',id:e.id});f.receive('b','viewer',ack);f.receive('a','viewer',ack);f.receive('a','viewer',ack);assert.deepEqual(e.accepted,['a']);
});
test('incoming text is bounded, deduplicated and attributed to its link',()=>{
 let now=0;const sent=[];const f=createRoomFeed((id,raw)=>{sent.push([id,raw]);return true},()=>{},()=>now);const id=crypto.randomUUID();const raw=JSON.stringify({type:'text',id,name:'<b>',text:'<img>'});
 f.receive('peer','host',raw);f.receive('peer','host',raw);assert.equal(f.entries.length,1);assert.equal(f.entries[0].role,'host');assert.equal(f.entries[0].text,'<img>');assert.equal(sent.length,2);
 f.receive('peer','viewer',JSON.stringify({type:'text',id:crypto.randomUUID(),name:'',text:'x'.repeat(1001)}));assert.equal(f.entries.length,1);
});
test('send rate and storage stay bounded; empty destinations preserve draft',()=>{
 let now=0;const f=createRoomFeed(()=>true,()=>{},()=>now);assert.equal(f.send('','hello',[],'viewer'),false);
 for(let i=0;i<205;i++){now+=1000;assert(f.send('','text',['a'],'viewer'))}assert.equal(f.entries.length,200);
 let successes=0;for(let i=0;i<20;i++)successes+=Number(f.send('','text',['a'],'viewer'));assert(successes<=9);f.clear();assert.equal(f.entries.length,0);
});
test('UTF-8 and wire size limits are enforced',()=>{
 const f=createRoomFeed(()=>true,()=>{});assert.equal(f.send('','😀'.repeat(280),['a'],'viewer'),true);assert.equal(f.send('','😀'.repeat(281),['a'],'viewer'),false);
 const legacy='x'.repeat(900);f.receive('peer','host',JSON.stringify({type:'text',id:crypto.randomUUID(),name:'',text:legacy}));assert.equal(f.entries.at(-1).text,legacy);assert.equal(f.send('','\u0001'.repeat(1000),['a'],'viewer'),false);
});

test('oversized input is rejected before UTF-8 allocation',()=>{const f=createRoomFeed(()=>true,()=>{}),old=globalThis.TextEncoder;globalThis.TextEncoder=class{encode(){throw Error('unexpected allocation')}};try{assert.doesNotThrow(()=>f.receive('peer','viewer','x'.repeat(4097)))}finally{globalThis.TextEncoder=old}});


test('solo host post is local first, replayed only by its live author, and acknowledged honestly',()=>{
 const hostId='abcdefghijklmnop',guestId='qrstuvwxyzABCDEF',wires=[];
 const host=createRoomFeed((peer,raw)=>{wires.push([peer,raw]);return true},()=>{});
 assert.equal(host.send('Host','Welcome to the match',[],'host',undefined,hostId),true);
 const post=host.entries[0];assert.equal(post.own,true);assert.deepEqual(post.recipients,[]);assert.deepEqual(post.queued,[]);assert.deepEqual(post.accepted,[]);
 host.ready(guestId,'otheridentity123');assert.equal(wires.length,0);
 host.ready(guestId,hostId);assert.equal(wires.length,1);assert.deepEqual(post.queued,[guestId]);assert.deepEqual(post.accepted,[]);
 const acknowledgements=[];const guest=createRoomFeed((peer,raw)=>{acknowledgements.push([peer,raw]);return true},()=>{});
 guest.receive(hostId,'host',wires[0][1]);assert.equal(guest.entries[0].text,post.text);assert.equal(guest.entries[0].author,hostId);
 host.receive(guestId,'viewer',acknowledgements[0][1]);assert.deepEqual(post.accepted,[guestId]);host.ready(guestId,hostId);assert.equal(wires.length,1);
});
test('restored observations cannot become own posts or be replayed',()=>{
 const hostId='abcdefghijklmnop',guestId='qrstuvwxyzABCDEF',wires=[],feed=createRoomFeed((...args)=>{wires.push(args);return true},()=>{});
 feed.restore([{id:crypto.randomUUID(),author:hostId,name:'Host',text:'Old observation',role:'host',own:true,recipients:[],queued:[],accepted:[]}]);
 assert.equal(feed.entries[0].own,false);feed.ready(guestId,hostId);assert.equal(wires.length,0);
 assert.equal(feed.send('','no identity',[],'host'),false);assert.equal(feed.send('','viewer',[],'viewer',undefined,hostId),false);
});
test('solo replay is bounded and failed queue is not an acceptance',()=>{
 let now=0,success=false;const hostId='abcdefghijklmnop',guestId='qrstuvwxyzABCDEF',frames=[];
 const f=createRoomFeed((peer,raw)=>{frames.push(raw);return success},()=>{},()=>now);
 for(let i=0;i<12;i++){now+=1000;assert(f.send('',`post ${i}`,[],'host',undefined,hostId))}
 f.ready(guestId,hostId);assert.equal(frames.length,8);assert.equal(f.entries[4].notSent[0],guestId);assert.deepEqual(f.entries[4].accepted,[]);
 success=true;f.ready(guestId,hostId);assert.equal(frames.length,16);assert.deepEqual(f.entries[4].queued,[guestId]);assert.deepEqual(f.entries[4].notSent,[]);assert.deepEqual(f.entries[4].accepted,[]);
});

test('unacknowledged solo replay may retry after a channel goes away',()=>{
 const hostId='abcdefghijklmnop',guestId='qrstuvwxyzABCDEF',frames=[];
 const f=createRoomFeed((peer,raw)=>{frames.push(raw);return true},()=>{});
 assert(f.send('','Awaiting receipt',[],'host',undefined,hostId));f.ready(guestId,hostId);f.ready(guestId,hostId);assert.equal(frames.length,1);
 f.unready(guestId);f.ready(guestId,hostId);assert.equal(frames.length,2);assert.deepEqual(f.entries[0].accepted,[]);
});

test('identity change and eight-post limit expose non-replayable states',()=>{
 let now=0;const a='abcdefghijklmnop',b='qrstuvwxyzABCDEF',peer='1234567890abcdef',wires=[];const f=createRoomFeed((p,raw)=>{wires.push(raw);return true},()=>{},()=>now);
 for(let i=0;i<9;i++){now+=1000;assert(f.send('',`Post ${i}`,[],'host',undefined,a))}
 assert.equal(f.replayState(f.entries[0],a),'older');assert.equal(f.replayState(f.entries[1],a),'eligible');assert.equal(f.replayState(f.entries[1],b),'identity');
 f.ready(peer,b);assert.equal(wires.length,0);f.ready(peer,a);assert.equal(wires.length,8);
});
test('manual retry works on a ready connection after enqueue failure or discard',()=>{
 let success=false;const self='abcdefghijklmnop',peer='qrstuvwxyzABCDEF',wires=[];const f=createRoomFeed((p,raw)=>{wires.push(raw);return success},()=>{});
 assert(f.send('','Retry me',[],'host',undefined,self));const e=f.entries[0];f.ready(peer,self);assert.deepEqual(e.notSent,[peer]);assert(f.canRetry(self,[peer]));
 success=true;f.retry(self,[peer]);assert.deepEqual(e.queued,[peer]);assert.deepEqual(e.accepted,[]);f.markNotSent(peer,e.id);f.retry(self,[peer]);assert.equal(wires.length,3);
});
test('duplicate exact live text can be acknowledged again, conflicting duplicate cannot',()=>{
 const sent=[],f=createRoomFeed((peer,raw)=>{sent.push(raw);return true},()=>{}),id=crypto.randomUUID(),raw=JSON.stringify({type:'text',id,name:'Host',text:'Original'});
 f.receive('host','host',raw);f.receive('host','host',raw);assert.equal(f.entries.length,1);assert.equal(sent.length,2);
 f.receive('host','host',JSON.stringify({type:'text',id,name:'Host',text:'Changed'}));assert.equal(sent.length,2);assert.equal(f.entries[0].text,'Original');
});

test('receipt bookkeeping is bounded to concurrent peers and released on departure',()=>{
 const self='abcdefghijklmnop',peers=Array.from({length:9},(_,i)=>String(i).repeat(16)),sent=[];
 const f=createRoomFeed((peer,raw)=>{sent.push(peer);return true},()=>{});assert(f.send('','A bounded post',[],'host',undefined,self));const e=f.entries[0];
 for(const peer of peers)f.ready(peer,self);
 assert.deepEqual(sent,peers);assert.deepEqual(e.recipients,peers);
 f.unready(peers[0]);assert.deepEqual(e.recipients,peers.slice(1));
 f.ready(peers[0],self);assert.equal(sent.length,10);assert.equal(e.recipients.length,9);
 assert(f.send('','Everyone gets this one',peers,'host',undefined,self));assert.deepEqual(sent.slice(-9),peers);
});
test('live original viewer posts and replies replay only from the original authenticated identity',()=>{
 const a='abcdefghijklmnop',b='qrstuvwxyzABCDEF',c='1234567890abcdef',frames=[];const f=createRoomFeed((peer,raw)=>{frames.push([peer,JSON.parse(raw)]);return true},()=>{});const parent={kind:'text',id:crypto.randomUUID(),author:b};
 assert(f.send('Alice','Reply',[b],'viewer',parent,a));frames.length=0;f.ready(c,a);assert.equal(frames.length,1);assert.equal(frames[0][1].type,'reply');assert.deepEqual(frames[0][1].parent,parent);f.ready(b,'1111111111111111');assert.equal(frames.length,1);
});
test('signed originals lose own and export authority when their session ends',()=>{
 const self='abcdefghijklmnop',peer='qrstuvwxyzABCDEF',f=createRoomFeed(()=>true,()=>{});f.setSigner(()=>'{"type":"member-post/1"}',()=>{},true);assert(f.send('Alice','Own words',[peer],'viewer',undefined,self));const post=f.entries[0];assert.equal(post.own,true);assert(f.isSigned(post));f.demoteSigned();assert.equal(post.own,false);assert.deepEqual(post.recipients,[]);assert.deepEqual(post.accepted,[]);
});
test('required signing unavailable preserves the composer contract',()=>{
 const f=createRoomFeed(()=>true,()=>{});f.setSigner(()=>undefined,()=>{},true);assert.equal(f.send('','draft',['peer'],'viewer',undefined,'abcdefghijklmnop'),false);assert.equal(f.entries.length,0);
});


test('the first verified issue time upgrades a live observation and cannot move afterwards',()=>{
 const author='A'.repeat(16),id='12345678-1234-1234-1234-123456789abc';
 const feed=createRoomFeed(()=>true,()=>{},()=>5000);
 assert(feed.receive(author,'viewer',JSON.stringify({type:'text',id,name:'Alice',text:'An older message.'})));
 const before=feed.entries[0];
 assert(before);
 assert.equal(before.issuedAtMs,undefined);
 assert(feed.acceptVerified({...before,issuedAtMs:1800}));
 assert.equal(feed.entries[0],before,'keep the same live row identity');
 assert.equal(before.issuedAtMs,1800);
 assert(feed.acceptVerified({...before,issuedAtMs:1800}));
 assert.equal(feed.acceptVerified({...before,issuedAtMs:1200}),false);
 assert.equal(before.issuedAtMs,1800);
});
