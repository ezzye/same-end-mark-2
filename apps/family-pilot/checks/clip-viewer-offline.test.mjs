import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const b=await build({entryPoints:['src/clip-viewer.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createClipViewer}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
const tick=()=>new Promise(r=>setImmediate(r));
function rig(){
 const old=globalThis.URL,created=[],revoked=[],reads=[];globalThis.URL={createObjectURL(){const url=`blob:${created.length}`;created.push(url);return url},revokeObjectURL(url){revoked.push(url)}};
 let connected=true,authorized=true,local=true,now=1000,remote=0,plays=0;
 class Video extends EventTarget{classList={add(){},remove(){}};paused=true;ended=false;src='';currentTime=0;play(){plays++;this.paused=false;return Promise.resolve()}pause(){this.paused=true}load(){}getAttribute(){return this.src||null}removeAttribute(){this.src=''}}
 const video=new Video(),card={clipId:'one',expiresAtMs:100000,durationMs:1000,signature:'signed',manifest:{sha256:'manifest',lengthBytes:1},totalBytes:1};let read=async()=>[Uint8Array.of(1)];
 const viewer=createClipViewer({clickOnly:true,prepareOnly:true,localPlaybackCurrent:()=>authorized,current:()=>connected,cards:()=>[card],has:()=>local,available:()=>0,download:async()=>{remote++;throw Error('unexpected network')},downloadVerifiedLocal:(postId,assetId,signal)=>{reads.push({postId,assetId,signal});return read(assetId,signal)},video,status(){},transfer(){},changed(){},now:()=>now});
 viewer.start('highlights');
 return {viewer,video,card,reads,created,revoked,get remote(){return remote},get plays(){return plays},disconnect(){connected=false;viewer.suspend()},set authorized(v){authorized=v},set local(v){local=v},set now(v){now=v},set read(v){read=v},close(){viewer.stop();globalThis.URL=old}};
}
test('offline prepared clip waits for explicit play and uses verified local reader only',async()=>{const h=rig();try{h.disconnect();await tick();assert.equal(h.reads.length,0);assert.equal(h.plays,0);h.viewer.request('one','play');await tick();assert.equal(h.reads.length,1);assert.equal(h.remote,0);assert.equal(h.plays,1);assert.equal(h.created.length,1);h.video.pause();h.video.dispatchEvent(new Event('pause'));assert.equal(h.viewer.userPaused,true);h.viewer.reattach();assert.equal(h.video.paused,true);assert.equal(h.plays,1)}finally{h.close()}});
test('offline play fails closed for missing, expired or unauthorised content',async()=>{for(const failure of ['missing','expired','authority']){const h=rig();try{h.disconnect();if(failure==='missing')h.local=false;if(failure==='expired')h.now=100001;if(failure==='authority')h.authorized=false;h.viewer.request('one','play');await tick();assert.equal(h.reads.length,0,failure);assert.equal(h.created.length,0,failure);assert.equal(h.remote,0,failure)}finally{h.close()}}});
test('cancelled, expired or revoked delayed local reads cannot mount',async()=>{for(const failure of ['stop','expire','authority','changed']){const h=rig();try{h.disconnect();let resolve;h.read=()=>new Promise(r=>resolve=r);h.viewer.request('one','play');if(failure==='stop')h.viewer.stop();if(failure==='expire')h.now=100001;if(failure==='authority')h.authorized=false;if(failure==='changed')h.card.signature='changed';resolve([Uint8Array.of(1)]);await tick();assert.equal(h.created.length,0,failure);assert.equal(h.plays,0,failure);assert.equal(h.remote,0,failure)}finally{h.close()}}});
