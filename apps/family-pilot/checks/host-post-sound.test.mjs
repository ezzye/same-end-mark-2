import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const out=await build({entryPoints:['src/host-post-sound.ts'],bundle:true,format:'esm',write:false});
const {observePostSound}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'));
test('only actual playing media takes the source sound, including after a buffered seek',()=>{
 const media=Object.assign(new EventTarget(),{currentSrc:'a',paused:false,ended:false,seeking:false,muted:true,playbackRate:1,readyState:4});
 const playing=observePostSound(media,()=>{});
 assert.equal(playing(),false);
 media.dispatchEvent(new Event('playing'));assert.equal(playing(),true);
 media.seeking=true;media.dispatchEvent(new Event('seeking'));assert.equal(playing(),false);
 media.seeking=false;media.dispatchEvent(new Event('seeked'));assert.equal(playing(),true);
 media.dispatchEvent(new Event('waiting'));assert.equal(playing(),false);
 media.dispatchEvent(new Event('playing'));media.currentSrc='b';assert.equal(playing(),false);
 for(const event of ['pause','ended','error','emptied','abort','loadstart']){
  media.dispatchEvent(new Event('playing'));assert.equal(playing(),true);
  media.dispatchEvent(new Event(event));assert.equal(playing(),false);
 }
});
