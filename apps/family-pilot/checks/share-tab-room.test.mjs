import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const built=await build({entryPoints:['src/share-tab-room.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {roomCreationError,shareTabAndCreateRoom}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
function capture(){const video={readyState:'live',stopped:0,stop(){this.stopped++;this.readyState='ended'}},audio={stopped:0,stop(){this.stopped++}};return {video,audio,stream:{getVideoTracks:()=>[video],getTracks:()=>[video,audio]}}}
test('picker runs synchronously before room creation and capture transfers once',async()=>{const c=capture(),calls=[];const p=shareTabAndCreateRoom({choose:()=>{calls.push('picker');return Promise.resolve(c.stream)},current:()=>true,create:async()=>{calls.push('create')},attach:s=>{assert.equal(s,c.stream);calls.push('attach')}});assert.deepEqual(calls,['picker']);await p;assert.deepEqual(calls,['picker','create','attach']);assert.equal(c.video.stopped,0);assert.equal(c.audio.stopped,0)});
test('picker cancellation creates no room',async()=>{let created=0;await assert.rejects(shareTabAndCreateRoom({choose:()=>Promise.reject(new DOMException('Cancelled','NotAllowedError')),current:()=>true,create:async()=>created++,attach:()=>{}}));assert.equal(created,0)});
test('cancelled operation and failed room creation release all capture tracks',async()=>{for(const cancelled of [false,true]){const c=capture();let created=0;await assert.rejects(shareTabAndCreateRoom({choose:async()=>c.stream,current:()=>!cancelled,create:async()=>{created++;throw Error('Service unavailable')},attach:()=>assert.fail('must not attach')}));assert.equal(created,cancelled?0:1);assert.equal(c.video.stopped,1);assert.equal(c.audio.stopped,1)}});
test('capture ended during room creation does not start sharing',async()=>{const c=capture();await assert.rejects(shareTabAndCreateRoom({choose:async()=>c.stream,current:()=>true,create:async()=>{c.video.readyState='ended'},attach:()=>assert.fail('must not attach')}),/Tab sharing ended/);assert.equal(c.audio.stopped,1)});

test('daily admission refusal explains the cause and local retry time while keeping other refusals specific',()=>{
 const retryAt='2026-11-15T00:00:00.000Z',error='Coordinator retry guidance';
 const reasons=['address-window','address-day'];
 const local=new Intl.DateTimeFormat(undefined,{day:'numeric',month:'short',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(new Date(retryAt));
 const notice=roomCreationError(429,{reasons,retryAt,error}).message;
 assert.match(notice,/daily limit for new rooms/);assert.ok(notice.includes(local));assert.match(notice,/room that’s already open/);
 for(const response of [{reasons,retryAt:'invalid',error},{reasons:['room-capacity'],error},{error}])assert.equal(roomCreationError(429,response).message,error);
 assert.equal(roomCreationError(503,{error,reasons,retryAt}).message,error);
});
