// Generated video-only publisher; inspect actual muxed bytes in an independent Input.
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
const entry = `import {startPublisher} from './src/media-source.ts'; import {Input,BufferSource,MP4} from 'mediabunny';
window.run=async()=>{const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;const ctx=canvas.getContext('2d');let n=0;const timer=setInterval(()=>{ctx.fillStyle=n++%2?'red':'blue';ctx.fillRect(0,0,320,180)},50);const stream=canvas.captureStream(20);const fixtureAudio=new AudioContext(), dest=fixtureAudio.createMediaStreamDestination();const extra=dest.stream.getAudioTracks()[0]; const AE=window.AudioEncoder,AC=window.AudioContext,probe=VideoEncoder.isConfigSupported.bind(VideoEncoder);let called=0,release;VideoEncoder.isConfigSupported=(...a)=>{if(!called++){window.__held=true;return new Promise(r=>release=()=>probe(...a).then(r))}return probe(...a)};window.AudioEncoder=class {constructor(){throw Error('unexpected AudioEncoder')}};window.AudioContext=class {constructor(){throw Error('unexpected AudioContext')}};const objects=[];let publisher;
try {const pending=startPublisher(stream,{signal:new AbortController().signal,width:320,height:180,frameRate:20,fragmentSeconds:2,onObject:o=>objects.push(o),onState(){}});while(!window.__held)await new Promise(r=>setTimeout(r,10));stream.addTrack(extra);release();publisher=await pending;await new Promise(r=>setTimeout(r,5000));await publisher.stop();publisher=undefined;const init=objects.find(o=>o.kind==='init'),media=objects.filter(o=>o.kind==='media');if(!init||!media.length)throw Error('missing output');const size=init.bytes.length+media.reduce((n,o)=>n+o.bytes.length,0), bytes=new Uint8Array(size);let at=0;for(const o of [init,...media]){bytes.set(o.bytes,at);at+=o.bytes.length}const input=new Input({source:new BufferSource(bytes),formats:[MP4]});try{const v=await input.getVideoTracks(),a=await input.getAudioTracks();return {video:v.length,audio:a.length,mime:init.mime,mediaObjects:media.length,addedStillLive:extra.readyState==='live'}}finally{input.dispose()}}finally{if(publisher)await publisher.stop().catch(()=>{});clearInterval(timer);stream.getTracks().forEach(t=>t.stop());window.AudioEncoder=AE;window.AudioContext=AC;VideoEncoder.isConfigSupported=probe;await fixtureAudio.close()}};`;
const bundle = (await build({ stdin: { contents: entry, resolveDir: process.cwd(), loader: 'ts' }, bundle: true, write: false, platform: 'browser', format: 'iife' })).outputFiles[0].text;
const server = createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end('<script>' + bundle + '</script>'); });
await new Promise(r => server.listen(0, '127.0.0.1', r));
let browser;
try {
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    const result = await page.evaluate(() => window.run());
    console.log(JSON.stringify(result));
    assert.equal(result.video, 1);
    assert.equal(result.audio, 0);
    assert(result.mediaObjects > 0);
    assert.equal(result.addedStillLive, true);
    assert.match(result.mime, /^video\/mp4;\s*codecs="avc1\.[0-9a-f]+"$/i);
}
finally {
    await browser?.close();
    await new Promise(r => server.close(r));
}
