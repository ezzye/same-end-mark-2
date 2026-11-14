import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';

const built=await build({entryPoints:[fileURLToPath(new URL('../src/media-playing-evidence.ts',import.meta.url))],bundle:true,format:'esm',platform:'neutral',write:false});
const {observeMediaPlaying}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
function setup(){
 const media=Object.assign(new EventTarget(),{src:'blob:one',currentSrc:'blob:one',currentTime:0,paused:false,muted:false,ended:false,seeking:false,volume:1,playbackRate:1,readyState:4});
 let changes=0;const evidence=observeMediaPlaying(media,()=>changes++);
 const emit=event=>media.dispatchEvent(new Event(event));
 const advance=()=>{media.currentTime+=.25;emit('timeupdate')};
 return {media,evidence,emit,advance,changes:()=>changes};
}
test('ready and unpaused is not proof of advancing sound',()=>{
 const x=setup();assert.equal(x.evidence.playing,false);x.emit('playing');assert.equal(x.evidence.playing,false);x.advance();assert.equal(x.evidence.playing,true);
});
test('mute, zero volume and native pause clear the on-air evidence immediately',()=>{
 for(const [key,value,event] of [['muted',true,'volumechange'],['volume',0,'volumechange'],['paused',true,'pause']]){
  const x=setup();x.emit('playing');x.advance();assert(x.evidence.playing);x.media[key]=value;x.emit(event);assert.equal(x.evidence.playing,false,key);
 }
});
test('waiting, stalled and ended cannot retain an earlier live indication',()=>{
 for(const event of ['waiting','stalled','ended','error','emptied','abort']){
  const x=setup();x.emit('playing');x.advance();assert(x.evidence.playing);x.emit(event);assert.equal(x.evidence.playing,false,event);
 }
});
test('sound needs new progress after unmute or seek, not a retained playing flag',()=>{
 const x=setup();x.emit('playing');x.advance();x.media.muted=true;x.emit('volumechange');x.media.muted=false;x.emit('volumechange');assert.equal(x.evidence.playing,false);x.advance();assert(x.evidence.playing);
 x.media.seeking=true;x.emit('seeking');x.media.currentTime=100;x.media.seeking=false;x.emit('seeked');assert.equal(x.evidence.playing,false);x.advance();assert(x.evidence.playing);
});
test('replacement sources do not inherit prior playback evidence',()=>{
 const x=setup();x.emit('playing');x.advance();x.media.currentSrc='blob:two';x.media.src='blob:two';assert.equal(x.evidence.playing,false);x.advance();assert.equal(x.evidence.playing,false);x.advance();assert(x.evidence.playing);
});
test('low readiness, zero speed or a closed observer cannot announce playback',()=>{
 const x=setup();x.emit('playing');x.advance();x.media.readyState=2;assert.equal(x.evidence.playing,false);x.media.readyState=4;x.media.playbackRate=0;x.emit('ratechange');assert.equal(x.evidence.playing,false);x.evidence.close();const before=x.changes();x.media.playbackRate=1;x.advance();assert.equal(x.evidence.playing,false);assert.equal(x.changes(),before);
});
