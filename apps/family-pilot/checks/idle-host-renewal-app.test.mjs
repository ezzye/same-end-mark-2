import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';
const source=await readFile('src/app.ts','utf8');
const start=source.indexOf('function finishIdleHostRecovery('),end=source.indexOf('// Viewer recovery',start);
assert(start>=0&&end>start);
const prelude=`
let session=0,sourcePrivate,sourceKey,chatRoomExpiresAt=0,chatRoomDeadlineMono=0,lastInvitation='';
let hostRestore,hostLeavePending=false,storyOwner;
let idleHostOwner={roomId:'room',sourceKey:'source',privateKey:{id:'private'},token:'token',invitation:'invite',expiresAt:Date.now()+100000,deadlineMono:performance.now()+100000};
const CHAT_ROOM_PROFILE='chat',calls=[],element={value:''},moments={active:false};
const $=()=>element;
const shortenPageLink=link=>link;
let release;
const leave=async(...args)=>{calls.push(['leave',...args]);session++;if(release)await new Promise(resolve=>release(resolve))};
const connectRoom=async(...args)=>{calls.push(['connect',...args])};
const state=()=>({idleHostOwner,sourcePrivate,sourceKey,chatRoomExpiresAt,chatRoomDeadlineMono,lastInvitation,element,calls});
const stale=()=>{idleHostOwner=undefined};
const hostOwnerUnexpired=owner=>Date.now()<owner.expiresAt&&performance.now()<owner.deadlineMono;
const hold=()=>{release=fn=>globalThis.__idleRelease=fn};
const leaveRequested=()=>{hostLeavePending=true};
const expire=()=>{idleHostOwner.deadlineMono=performance.now()-1};
const startStory=()=>{storyOwner=idleHostOwner;idleHostOwner=undefined;moments.active=true;return restoreHostConnection(storyOwner,true)};
const endCapture=()=>{idleHostOwner=storyOwner;storyOwner=undefined;moments.active=false};
class RoomTicketError extends Error {constructor(status,message,code){super(message);this.status=status;this.code=code}}
`;
const restore=source.slice(source.indexOf('async function restoreHostConnection('),source.indexOf('async function renewStoryConnection('));
const recoveryBoundary="const currentPageConnection=()=>undefined;const roomShell={hostRecovery(){}};const controller=new AbortController();const withRecoverySocket=async(info,role,forwarding,key,replace)=>replace();";
const code=await transform(prelude+recoveryBoundary+restore+source.slice(start,end)+'\nexport {renewIdleHostConnection,state,stale,hold,leaveRequested,expire,startStory,endCapture};',{loader:'ts',format:'esm'});
async function app(){return import('data:text/javascript;base64,'+Buffer.from(code.code).toString('base64')+'#'+Math.random())}
test('idle host reconnects with existing identity and preserves feed without starting capture or playback',async()=>{const a=await app();await a.renewIdleHostConnection();const s=a.state();assert.deepEqual(s.calls[0],['leave',true,false,false,false]);assert.deepEqual(s.calls[1].slice(0,4),[ 'connect',{roomId:'room',sourceKey:'source',token:'token',profile:'chat',expectedExpiresAt:s.chatRoomExpiresAt,expectedDeadlineMono:s.chatRoomDeadlineMono},'host',true]);assert.equal(s.sourcePrivate.id,'private');assert.equal(s.lastInvitation,'invite');assert.equal(s.element.value,'invite');assert.equal(s.idleHostOwner,undefined);assert(s.chatRoomExpiresAt>Date.now());assert.equal(s.calls.length,2)});
test('explicit cancellation while tearing down cannot reconnect a stale host',async()=>{const a=await app();a.hold();const pending=a.renewIdleHostConnection();await new Promise(r=>setImmediate(r));a.stale();globalThis.__idleRelease();await assert.rejects(pending,e=>e.name==='AbortError');assert.deepEqual(a.state().calls,[['leave',true,false,false,false]]);delete globalThis.__idleRelease});

for(const [name,event,expected] of [
 ['explicit leave intent prevents a replacement welcome','leaveRequested','AbortError'],
 ['original monotonic expiry prevents a late welcome','expire','room-expired'],
]){
 test(name,async()=>{
  const appUnderTest=await app();
  appUnderTest.hold();
  const pending=appUnderTest.renewIdleHostConnection();
  await new Promise(resolve=>setImmediate(resolve));
  appUnderTest[event]();
  globalThis.__idleRelease();
  await assert.rejects(pending,error=>error.name===expected||error.code===expected);
  assert.deepEqual(appUnderTest.state().calls,[['leave',true,false,false,false]]);
  delete globalThis.__idleRelease;
 });
}
test('capture ends during teardown and the same handshake finishes as idle host',async()=>{
 const appUnderTest=await app();
 appUnderTest.hold();
 const pending=appUnderTest.startStory();
 await new Promise(resolve=>setImmediate(resolve));
 appUnderTest.endCapture();
 globalThis.__idleRelease();
 await pending;
 const state=appUnderTest.state();
 assert.equal(state.calls.length,2);
 assert.equal(state.calls[1][1].roomId,'room');
 assert.equal(state.idleHostOwner,undefined);
 assert.equal(state.lastInvitation,'invite');
 delete globalThis.__idleRelease;
});
