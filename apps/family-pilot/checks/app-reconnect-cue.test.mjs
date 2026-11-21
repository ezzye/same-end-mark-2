import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './clip-app-fixture.mjs';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function selected(){
 const f=await fixture({defaults:true}),v=f.elements('clip-player');f.api.connect();f.api.authenticatePlayback();
 const card={clipId:'video',durationMs:30000,signature:'video',expiresAtMs:Date.now()+60000,totalBytes:1,manifest:{lengthBytes:1,sha256:'a'.repeat(64)}};f.room.list=()=>[card];f.room.available=()=>1;f.room.download=async()=>[Uint8Array.of(1)];
 let plays=0;v.play=()=>{plays++;v.paused=false;return Promise.resolve()};f.api.request('video','play');await tick();await tick();assert(v.src);v.currentSrc=v.src;v.readyState=3;v.duration=30;v.dispatchEvent(new Event('canplay'));await tick();await tick();v.paused=false;v.dispatchEvent(new Event('playing'));v.currentTime=8;return {f,v,plays:()=>plays};
}
test('reconnection announces only a retained paused clip, and explicit Play clears it',async()=>{
 const {f,v,plays}=await selected(),cue=f.elements('clip-reconnect-cue');assert.equal(cue.textContent,'');
 f.elements('watch-pause-current').onclick();assert(v.paused);f.api.viewer.suspend();f.api.viewer.reattach();assert.equal(cue.textContent,'Reconnected. Clip paused at 0:08. Play this clip to continue.');assert.equal(cue.hidden,false);
 const text=cue.textContent;f.api.viewer.reattach();assert.equal(cue.textContent,text);const before=plays();f.elements('watch-resume').onclick();assert.equal(cue.textContent,'');assert.equal(cue.hidden,true);assert.equal(plays(),before+1);
});
test('global pause names the visible Resume stream action and does not start video',async()=>{
 const {f,v,plays}=await selected(),cue=f.elements('clip-reconnect-cue');f.elements('watch-stop').onclick();assert(v.paused);const before=plays();f.api.viewer.suspend();f.api.viewer.reattach();assert.equal(cue.textContent,'Reconnected. Clip paused at 0:08. Resume stream to continue.');assert.equal(f.elements('watch-start').textContent,'Resume stream');assert.equal(plays(),before);f.elements('watch-start').onclick();assert.equal(cue.textContent,'');
});
test('initial attach and reconnecting an unpaused player do not announce a pause',async()=>{
 const {f,v}=await selected(),cue=f.elements('clip-reconnect-cue');f.api.viewer.reattach();assert.equal(cue.textContent,'');assert.equal(v.paused,false);f.api.viewer.suspend();f.api.viewer.reattach();assert.equal(cue.textContent,'');
});
test('unknown media time is not presented as a saved position',async()=>{
 const {f,v}=await selected(),cue=f.elements('clip-reconnect-cue');f.elements('watch-pause-current').onclick();v.currentTime=NaN;f.api.viewer.suspend();f.api.viewer.reattach();assert.equal(cue.textContent,'Reconnected. Clip paused. Play this clip to continue.');
});
test('a clip paused before the whole stream names both actions',async()=>{
 const {f}=await selected(),cue=f.elements('clip-reconnect-cue');f.elements('watch-pause-current').onclick();f.elements('watch-stop').onclick();f.api.viewer.suspend();f.api.viewer.reattach();assert.equal(cue.textContent,'Reconnected. Clip paused at 0:08. Resume stream, then choose Play this clip.');
});
test('removing the selected player clears the recovery cue',async()=>{
 const {f}=await selected(),cue=f.elements('clip-reconnect-cue');f.elements('watch-pause-current').onclick();f.api.viewer.suspend();f.api.viewer.reattach();assert.equal(cue.hidden,false);f.api.viewer.stop();assert.equal(cue.textContent,'');assert.equal(cue.hidden,true);
});
test('room expiry removes the cue and the selected player',async()=>{
 const original=Date.now;let now=original();Date.now=()=>now;
 try{
  const {f,v}=await selected(),cue=f.elements('clip-reconnect-cue');
  location.hash='#example-room';
  f.elements('watch-pause-current').onclick();f.api.viewer.suspend();f.api.viewer.reattach();
  assert.equal(cue.hidden,false);
  now+=60000;v.dispatchEvent(new Event('timeupdate'));
  assert.equal(cue.hidden,true);assert.equal(cue.textContent,'');assert.equal(f.api.viewer.selection,undefined);
  await f.waitForExpiry();
 }finally{Date.now=original}
});
test('a later global pause updates the cue and a seek updates its position',async()=>{
 const {f,v}=await selected(),cue=f.elements('clip-reconnect-cue');f.elements('watch-pause-current').onclick();f.api.viewer.suspend();f.api.viewer.reattach();f.elements('watch-stop').onclick();assert.equal(cue.textContent,'Reconnected. Clip paused at 0:08. Resume stream, then choose Play this clip.');v.currentTime=12;v.dispatchEvent(new Event('seeked'));assert.equal(cue.textContent,'Reconnected. Clip paused at 0:12. Resume stream, then choose Play this clip.');
});
test('idle audio cannot overwrite the retained video recovery cue with a conflicting status',async()=>{
 const {f}=await selected(),cue=f.elements('clip-reconnect-cue'),status=f.elements('watch-status');f.elements('clip-playback').closest=()=>({});f.elements('watch-pause-current').onclick();f.api.audioPlayer.suspend();assert.notEqual(status.textContent,'Reconnected media is paused. Press Play to resume.');f.api.viewer.suspend();f.api.viewer.reattach();assert.equal(cue.textContent,'Reconnected. Clip paused at 0:08. Play this clip to continue.');assert.equal(cue.hidden,false);assert.equal(status.hidden,true);f.api.viewer.stop();assert.equal(cue.hidden,true);assert.equal(status.hidden,false);
});
