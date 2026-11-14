import test from 'node:test';
import assert from 'node:assert/strict';
import {makeAdapter} from '../infra/aws-control.mjs';
import {holderInventoryValid,replaceHolderInventory,findHolders} from '../infra/holder-directory.mjs';
const hash='a'.repeat(64),profile='semk2-room/1',roomId='0-'+ 'A'.repeat(22);
function fixture(){
 let time=100000,fail=false;const sent=[],disconnected=[],db=new Map();
 const room={roomId,profile,expiresAtMs:999999,started:true,members:{host:{id:'H',ready:true,role:'host',forwarding:true},viewer:{id:'V',ready:true,role:'viewer',forwarding:true},no:{id:'N',ready:true,role:'viewer',forwarding:false},pending:{id:'P',ready:false,role:'viewer',forwarding:true}}};
 db.set('ROOM#0',{version:1,data:room});for(const [id,p] of Object.entries(room.members))db.set('CONN#'+id,{version:1,data:{roomId,memberId:p.id,expiresAtMs:999999}});
 const store={async get(k){return structuredClone(db.get(k)||null)},async transact(ops){if(fail)throw Error('unavailable');if(ops.some(o=>db.get(o.key)?.version!==o.expected))return false;for(const o of ops)if(o.remove)db.delete(o.key);else if(!o.check)db.set(o.key,{version:(o.expected??0)+1,data:structuredClone(o.data)});return true}};
 const run=makeAdapter({store,holderLookup:true,secret:'s'.repeat(43),signalUrl:'wss://example.com',now:()=>time,post:async(id,data)=>sent.push([id,JSON.parse(data)]),disconnect:async id=>disconnected.push(id)});
 const msg=(id,m)=>run({requestContext:{routeKey:'$default',connectionId:id},body:JSON.stringify(m)});
 return {db,sent,disconnected,msg,advance:n=>time+=n,fail:v=>fail=v,disconnect:id=>run({requestContext:{routeKey:'$disconnect',connectionId:id}})};
}
test('offers are scoped to ready forwarding members, replaced, withdrawn and expired',async()=>{
 const f=fixture(),inv=hashes=>({type:'holder-inventory',hashes}),lookup={type:'holder-lookup',hash};
 await f.msg('host',inv([hash]));await f.msg('viewer',lookup);assert.deepEqual(f.sent.at(-1)[1].peers,['H']);
 await f.msg('no',inv([hash]));await f.msg('host',lookup);assert.deepEqual(f.sent.at(-1)[1].peers,[]);
 await f.msg('host',inv([]));await f.msg('viewer',lookup);assert.deepEqual(f.sent.at(-1)[1].peers,[]);
 f.advance(1000);await f.msg('host',inv([hash]));f.advance(30000);await f.msg('viewer',lookup);assert.deepEqual(f.sent.at(-1)[1].peers,[]);
 assert.deepEqual(f.disconnected,[]);
});
test('disconnection, stale identity and other rooms cannot disclose offers',async()=>{
 const f=fixture();await f.msg('host',{type:'holder-inventory',hashes:[hash]});await f.disconnect('host');await f.msg('viewer',{type:'holder-lookup',hash});assert.deepEqual(f.sent.at(-1)[1].peers,[]);
 const r=f.db.get('ROOM#0').data;r.members.host={id:'new',ready:true,role:'host',forwarding:true};f.db.set('CONN#host',{version:1,data:{roomId,memberId:'old',expiresAtMs:999999}});await f.msg('host',{type:'holder-inventory',hashes:[hash]});assert(!r.members.host.holderHashes);
 assert.deepEqual(findHolders([{id:'other',role:'host',ready:true,holderHashes:[hash],holderExpiresAt:1e6}],'V',hash,1e5),['other']);assert.deepEqual(findHolders([], 'V',hash,1e5),[]);
});
test('limits and store failures are graceful',async()=>{
 const f=fixture();assert.equal(holderInventoryValid({type:'holder-inventory',hashes:Array(65).fill(hash)}),false);assert.equal(holderInventoryValid({type:'holder-inventory',hashes:['x']}),false);
 for(let i=0;i<10;i++)assert.equal((await f.msg('viewer',{type:'holder-lookup',hash})).statusCode,200);assert.deepEqual(f.sent.at(-1)[1].peers,[]);
 f.advance(1000);f.fail(true);assert.equal((await f.msg('viewer',{type:'holder-lookup',hash})).statusCode,200);assert.deepEqual(f.sent.at(-1)[1].peers,[]);assert.deepEqual(f.disconnected,[]);
 const m={role:'host'};assert(replaceHolderInventory(m,[hash],0));assert(!replaceHolderInventory(m,['b'.repeat(64)],1));assert(replaceHolderInventory(m,[],1));
});

test('two actual coordinator rooms do not share offers',async()=>{
 const f=fixture(),other='1-'+'B'.repeat(22);f.db.set('ROOM#1',{version:1,data:{roomId:other,profile,expiresAtMs:999999,started:true,members:{outsider:{id:'O',role:'host',forwarding:true,ready:true}}}});f.db.set('CONN#outsider',{version:1,data:{roomId:other,memberId:'O',expiresAtMs:999999}});
 await f.msg('host',{type:'holder-inventory',hashes:[hash]});await f.msg('outsider',{type:'holder-lookup',hash});assert.deepEqual(f.sent.at(-1)[1].peers,[]);
});

test('local server advertises and applies room-scoped holder discovery',async()=>{
 const {createControlServer}=await import('../server.mjs'),{WebSocket}=await import('ws'),{once}=await import('node:events');const c=createControlServer({testMode:true,holderLookup:true,iceServers:[]});await new Promise(r=>c.server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${c.server.address().port}`,sockets=[];
 const receive=ws=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('timeout')),2000);ws.once('message',raw=>{clearTimeout(timer);resolve(JSON.parse(raw))})});
 try{assert.equal((await (await fetch(base+'/api/config')).json()).holderLookup,1);const sourceKey='A'.repeat(43),room=await (await fetch(base+'/api/rooms',{method:'POST',body:JSON.stringify({sourceKey,profile})})).json();
 const join=async token=>{const ws=new WebSocket(base.replace('http:','ws:')+'/signal');sockets.push(ws);await once(ws,'open');const got=receive(ws);ws.send(JSON.stringify({type:'auth',roomId:room.roomId,token,sourceKey,forwarding:true,profile,roomChatVersion:1}));return [ws,await got]};
 const [host,hw]=await join(room.hostToken),joined=receive(host),[viewer]=await join(room.viewerToken);await joined;host.send(JSON.stringify({type:'holder-inventory',hashes:[hash]}));const result=receive(viewer);viewer.send(JSON.stringify({type:'holder-lookup',hash}));assert.deepEqual((await result).peers,[hw.selfId]);
 const departed=receive(viewer);host.close();await departed;const after=receive(viewer);viewer.send(JSON.stringify({type:'holder-lookup',hash}));assert.deepEqual((await after).peers,[]);
 }finally{for(const s of sockets)s.terminate();await c.close()}
});

test('injected directory cannot return absent, expired or disconnected members and failures are harmless',async()=>{
 const {createControlServer}=await import('../server.mjs'),{WebSocket}=await import('ws'),{once}=await import('node:events');let found=[],fail=false;const c=createControlServer({testMode:true,holderLookup:true,holderDirectory:{replace:async()=>{},lookup:async()=>{if(fail)throw Error('offline');return found}},iceServers:[]});await new Promise(r=>c.server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${c.server.address().port}`,sockets=[];
 const receive=ws=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('timeout')),2000);ws.once('message',raw=>{clearTimeout(timer);resolve(JSON.parse(raw))})});
 try{const sourceKey='A'.repeat(43),room=await (await fetch(base+'/api/rooms',{method:'POST',body:JSON.stringify({sourceKey,profile})})).json();const join=async token=>{const ws=new WebSocket(base.replace('http:','ws:')+'/signal');sockets.push(ws);await once(ws,'open');const got=receive(ws);ws.send(JSON.stringify({type:'auth',roomId:room.roomId,token,sourceKey,forwarding:true,profile,roomChatVersion:1}));return [ws,await got]};const [host,hw]=await join(room.hostToken),joined=receive(host),[viewer,vw]=await join(room.viewerToken);await joined;
 host.send(JSON.stringify({type:'holder-inventory',hashes:[hash]}));found=[hw.selfId,vw.selfId,'not-in-room'];let result=receive(viewer);viewer.send(JSON.stringify({type:'holder-lookup',hash}));assert.deepEqual((await result).peers,[hw.selfId]);fail=true;result=receive(viewer);viewer.send(JSON.stringify({type:'holder-lookup',hash}));assert.deepEqual((await result).peers,[]);assert.equal(viewer.readyState,WebSocket.OPEN);
 }finally{for(const s of sockets)s.terminate();await c.close()}
});
