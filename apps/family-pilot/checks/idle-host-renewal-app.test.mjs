import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';
const source=await readFile('src/app.ts','utf8');
const start=source.indexOf('async function renewIdleHostConnection(){'),end=source.indexOf('// Viewer recovery',start);
assert(start>=0&&end>start);
const prelude=`let session=0,sourcePrivate,sourceKey,chatRoomExpiresAt=0,chatRoomDeadlineMono=0,lastInvitation='';let idleHostOwner={roomId:'room',sourceKey:'source',privateKey:{id:'private'},token:'token',invitation:'invite',expiresAt:Date.now()+100000,deadlineMono:performance.now()+100000};const CHAT_ROOM_PROFILE='chat',calls=[],element={value:''};const $=()=>element;let release;const leave=async(...args)=>{calls.push(['leave',...args]);session++;if(release)await new Promise(resolve=>release(resolve))};const connectRoom=async(...args)=>{calls.push(['connect',...args])};const state=()=>({idleHostOwner,sourcePrivate,sourceKey,chatRoomExpiresAt,chatRoomDeadlineMono,lastInvitation,element,calls});const stale=()=>{idleHostOwner=undefined};const hold=()=>{release=fn=>globalThis.__idleRelease=fn};`;
const restore=source.slice(source.indexOf('async function restoreHostConnection('),source.indexOf('async function renewStoryConnection('));
const recoveryBoundary="const controller=new AbortController();const withRecoverySocket=async(info,role,forwarding,key,replace)=>replace();";
const code=await transform(prelude+recoveryBoundary+restore+source.slice(start,end)+'\nexport {renewIdleHostConnection,state,stale,hold};',{loader:'ts',format:'esm'});
async function app(){return import('data:text/javascript;base64,'+Buffer.from(code.code).toString('base64')+'#'+Math.random())}
test('idle host reconnects with existing identity and preserves feed without starting capture or playback',async()=>{const a=await app();await a.renewIdleHostConnection();const s=a.state();assert.deepEqual(s.calls[0],['leave',true,false,false,false]);assert.deepEqual(s.calls[1].slice(0,4),[ 'connect',{roomId:'room',sourceKey:'source',token:'token',profile:'chat'},'host',true]);assert.equal(s.sourcePrivate.id,'private');assert.equal(s.lastInvitation,'invite');assert.equal(s.element.value,'invite');assert.equal(s.idleHostOwner,undefined);assert(s.chatRoomExpiresAt>Date.now());assert.equal(s.calls.length,2)});
test('explicit cancellation while tearing down cannot reconnect a stale host',async()=>{const a=await app();a.hold();const pending=a.renewIdleHostConnection();await new Promise(r=>setImmediate(r));a.stale();globalThis.__idleRelease();await assert.rejects(pending,e=>e.name==='AbortError');assert.deepEqual(a.state().calls,[['leave',true,false,false,false]]);delete globalThis.__idleRelease});
