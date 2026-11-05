import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({entryPoints:['src/clip-audio-player.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createClipAudioPlayer}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
function setup(){
 const originalURL=globalThis.URL,created=[],revoked=[],calls=[],statuses=[],acquired=[],releases=[];
 globalThis.URL={createObjectURL(){const url='blob:'+created.length;created.push(url);return url},revokeObjectURL(url){revoked.push(url)}};
 class Audio extends EventTarget{src='';ended=false;playing=false;plays=0;play(){this.plays++;this.playing=true;this.dispatchEvent(new Event('play'));return Promise.resolve()}pause(){if(this.playing){this.playing=false;this.dispatchEvent(new Event('pause'))}}removeAttribute(){this.src=''}load(){}}
 const audio=new Audio(),cards=['a','b','c'].map(clipId=>({clipId,signature:clipId,expiresAtMs:Date.now()+60000,audioDescriptor:{lengthBytes:3}}));
 let current=true,usable=true,changes=0,download=async(id,signal)=>{calls.push({id,signal});return Uint8Array.of(1,2,3)};
 const player=createClipAudioPlayer({cards:()=>cards,current:()=>current,usable:()=>usable,download:(id,signal)=>download(id,signal),audio,
  acquire:id=>acquired.push(id),release:()=>releases.push(true),changed(){changes++},status:text=>statuses.push(text)});
 return {player,audio,cards,calls,statuses,created,revoked,acquired,releases,get changes(){return changes},set current(value){current=value},set usable(value){usable=value},set download(value){download=value},close(){player.stop();globalThis.URL=originalURL}};
}

test('manual selection plays only after complete retrieval; pause and resume preserve ownership',async()=>{
 const h=setup();try{const d=deferred();h.download=(id,signal)=>{h.calls.push({id,signal});return d.promise};h.player.select('a');assert(h.player.ownsPlayback);assert.equal(h.audio.plays,0);d.resolve(Uint8Array.of(1,2,3));await tick();assert.equal(h.audio.plays,1);assert.deepEqual(h.player.selection,{clipId:'a'});h.player.pause();assert(h.player.canResume);assert(h.player.ownsPlayback);h.player.resume();assert.equal(h.audio.plays,2);assert.equal(h.player.canResume,false);h.audio.ended=true;h.audio.dispatchEvent(new Event('ended'));assert.equal(h.player.ownsPlayback,false);assert.deepEqual(h.revoked,['blob:0'])}finally{h.close()}
});

test('autoplay rejection retains the clip and explicit resume retries synchronously',async()=>{
 const h=setup();try{let attempts=0;h.audio.play=()=>{attempts++;return attempts===1?Promise.reject(Error('blocked')):Promise.resolve()};h.player.select('a');await tick();assert(h.player.canResume);assert(h.player.ownsPlayback);assert.equal(h.revoked.length,0);h.player.resume();assert.equal(attempts,2);await tick();assert.equal(h.player.canResume,false)}finally{h.close()}
});

test('latest pending selection waits for ignored-abort operation and no stale URL is created',async()=>{
 const h=setup();try{const d=deferred();h.download=(id,signal)=>{h.calls.push({id,signal});return id==='a'?d.promise:Promise.resolve(Uint8Array.of(1,2,3))};h.player.select('a');h.player.select('b');h.player.select('c');assert(h.calls[0].signal.aborted);assert.deepEqual(h.calls.map(x=>x.id),['a']);d.resolve(Uint8Array.of(1,2,3));await tick();await tick();assert.deepEqual(h.calls.map(x=>x.id),['a','c']);assert.deepEqual(h.player.selection,{clipId:'c'});assert.equal(h.created.length,1)}finally{h.close()}
});

test('pause while retrieval is pending keeps completed audio ready without starting playback',async()=>{
 const h=setup();try{const d=deferred();h.download=()=>d.promise;h.player.select('a');h.player.pause();d.resolve(Uint8Array.of(1,2,3));await tick();assert.equal(h.audio.plays,0);assert(h.player.canResume);h.player.resume();assert.equal(h.audio.plays,1)}finally{h.close()}
});

test('same-room reconnect retains active choice and ignores an abort-resistant old result',async()=>{
 const h=setup();try{const d=deferred();h.download=(id,signal)=>{h.calls.push({id,signal});return h.calls.length===1?d.promise:Promise.resolve(Uint8Array.of(1,2,3))};h.player.select('a');h.player.suspend();assert(h.calls[0].signal.aborted);h.player.reattach();assert.equal(h.calls.length,1);d.resolve(Uint8Array.of(1,2,3));await tick();await tick();assert.equal(h.calls.length,2);assert.equal(h.created.length,1);assert.deepEqual(h.player.selection,{clipId:'a'})}finally{h.close()}
});

test('stop or expired metadata clears the URL and releases the playback owner',async()=>{
 const h=setup();try{h.player.select('a');await tick();h.cards[0].expiresAtMs=0;h.player.observe();assert.equal(h.player.ownsPlayback,false);assert.deepEqual(h.revoked,['blob:0']);h.player.select('b');await tick();h.player.stop();assert.deepEqual(h.revoked,['blob:0','blob:1']);assert.equal(h.audio.src,'')}finally{h.close()}
});

test('stop during an abort-resistant download prevents late playback or URL creation',async()=>{
 const h=setup();try{const d=deferred();let signal;h.download=(_id,s)=>{signal=s;return d.promise};h.player.select('a');h.player.stop();assert(signal.aborted);d.resolve(Uint8Array.of(1,2,3));await tick();assert.equal(h.created.length,0);assert.equal(h.player.ownsPlayback,false)}finally{h.close()}
});


test('waiting for a supplier only announces the transition once across repeated observations',async()=>{
 const h=setup();try{h.usable=false;h.player.select('a');const count=h.changes,statusCount=h.statuses.length;
  for(let i=0;i<20;i++)h.player.observe();assert.equal(h.changes,count);assert.equal(h.statuses.length,statusCount);assert.equal(h.calls.length,0);
  h.usable=true;h.player.observe();await tick();assert.equal(h.calls.length,1);assert.equal(h.audio.plays,1);
 }finally{h.close()}
});
