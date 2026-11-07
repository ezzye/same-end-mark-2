import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({entryPoints:['src/programme-status.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {finishedPictureStatus}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
const playing={ownsLive:true,muted:false,volume:1,paused:false,ended:false,readyState:4,nativeState:'playing',sourceState:'running',stalled:false};
test('finished picture reports reason and observed sound accurately',()=>{
 assert.equal(finishedPictureStatus('ended',playing),'Earlier clip finished · live sound continues');
 assert.equal(finishedPictureStatus('error',playing),'Earlier clip unavailable · live sound continues');
 assert.equal(finishedPictureStatus('skipped',playing),'Earlier clip skipped · live sound continues');
 for(const change of [{muted:true},{volume:0}]) assert.match(finishedPictureStatus('ended',{...playing,...change}),/sound is muted/);
 for(const change of [{paused:true},{ended:true},{readyState:2},{nativeState:'ready'},{stalled:true},{ownsLive:false}]) assert.match(finishedPictureStatus('ended',{...playing,...change}),/not currently playing/);
 assert.match(finishedPictureStatus('ended',{...playing,sourceState:'ended'}),/final shared sound continues/);
 assert.match(finishedPictureStatus('ended',{...playing,sourceState:'ended',nativeState:'ended'}),/shared sound has ended/);
});
