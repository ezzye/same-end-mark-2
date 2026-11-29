import {build} from 'esbuild';
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import assert from 'node:assert/strict';

const entry = `
import {startPublisher} from './src/media-source.ts';
import {createPlayout} from './src/playout.ts';
window.runMediaCheck = async () => {
 const errors = [], objects = [], element = document.createElement('video'); document.body.append(element); element.playsInline = true;
 const context = new AudioContext(); const analyser = context.createAnalyser(); analyser.fftSize = 2048;
 context.createMediaElementSource(element).connect(analyser); analyser.connect(context.destination);
 const playback = createPlayout({element, onState: (state, detail) => { if (state === 'error') errors.push(detail); }});
 const canvas = document.createElement('canvas'); canvas.width=320; canvas.height=180; const c=canvas.getContext('2d');
 let counter=0; const draw=()=>{c.fillStyle='black';c.fillRect(0,0,320,180);c.fillStyle='white';c.fillRect((counter++ * 7)%300,40,20,60);};draw(); const drawTimer=setInterval(draw,50);
 const osc=context.createOscillator(), gain=context.createGain(), dest=context.createMediaStreamDestination(); osc.frequency.value=440;gain.gain.value=.25;osc.connect(gain).connect(dest);osc.start();
 const capture=canvas.captureStream(20); capture.addTrack(dest.stream.getAudioTracks()[0]);
 const controller=new AbortController();
 const publisher=await startPublisher(capture,{signal:controller.signal,width:320,height:180,frameRate:20,videoBitrate:300000,audioBitrate:64000,fragmentSeconds:2,onState:(state,detail)=>{if(state==='error')errors.push(detail);},onObject:async o=>{objects.push(o); const d={...o,lengthBytes:o.bytes.length,infoHash:'',sha256:''}; delete d.bytes; await playback.append(d,o.bytes);}});
 const silentElement=document.createElement('video');document.body.append(silentElement);
 const silentAnalyser=context.createAnalyser();silentAnalyser.fftSize=2048;context.createMediaElementSource(silentElement).connect(silentAnalyser);silentAnalyser.connect(context.destination);
 const silentObjects=[];const silentPlayback=createPlayout({element:silentElement,onState:(state,detail)=>{if(state==='error')errors.push(detail);}});
 const silentPublisher=await startPublisher(new MediaStream([capture.getVideoTracks()[0]]),{signal:new AbortController().signal,width:320,height:180,frameRate:20,videoBitrate:300000,fragmentSeconds:2,onState:(state,detail)=>{if(state==='error')errors.push(detail);},onObject:async o=>{silentObjects.push(o);const d={...o,lengthBytes:o.bytes.length,infoHash:'',sha256:''};delete d.bytes;await silentPlayback.append(d,o.bytes);}});
 void playback.play().catch(e=>errors.push(e.message));void silentPlayback.play().catch(e=>errors.push(e.message));
 await new Promise(r=>setTimeout(r,${Number(process.env.MEDIA_TEST_MS || 30000)}));
 await publisher.stop();await silentPublisher.stop();
 const silentBefore=silentPlayback.stats();const silentFrequency=new Float32Array(silentAnalyser.frequencyBinCount);silentAnalyser.getFloatFrequencyData(silentFrequency);const silentTone=Math.max(-160,...silentFrequency);await silentPlayback.close();
 const before=playback.stats();
 const frequency = new Float32Array(analyser.frequencyBinCount); analyser.getFloatFrequencyData(frequency); const bin=Math.round(440*analyser.fftSize/context.sampleRate); const tone=Math.max(...frequency.slice(bin-1,bin+2));
 playback.pause(); const paused=element.paused;
 const descriptor=o=>{const d={...o,lengthBytes:o.bytes.length,infoHash:'',sha256:''}; delete d.bytes;return d;};
 const lateElement=document.createElement('video');document.body.append(lateElement);
 const late=createPlayout({element:lateElement,onState:()=>{}}); await late.append(descriptor(objects[0]),objects[0].bytes);
 const tail=objects.filter(o=>o.kind==='media').slice(-3); for(const o of tail) await late.append(descriptor(o),o.bytes);
 const lateStart=lateElement.buffered.length ? lateElement.buffered.start(0) : -1;
 const bad={...descriptor(tail[tail.length-1]),sequence:tail[tail.length-1].sequence+2}; let gapRejected=false; try {await late.append(bad,tail[tail.length-1].bytes);}catch {gapRejected=true;} await late.close();
 let missingVideoRejected=false,endedVideoRejected=false;
 try {await startPublisher(new MediaStream([capture.getAudioTracks()[0]]),{signal:new AbortController().signal,onObject:async()=>{},onState:()=>{}});} catch {missingVideoRejected=true;}
 const endedTrack=capture.getVideoTracks()[0].clone();endedTrack.stop();
 try {await startPublisher(new MediaStream([endedTrack]),{signal:new AbortController().signal,onObject:async()=>{},onState:()=>{}});} catch {endedVideoRejected=true;}
 playback.end(); await new Promise(r=>setTimeout(r,200)); await playback.close();
 clearInterval(drawTimer); osc.stop(); capture.getTracks().forEach(t=>t.stop()); await context.close();
 return {errors,lateStart,gapRejected,missingVideoRejected,endedVideoRejected,silentBefore,silentTone,silentMimes:silentObjects.map(o=>o.mime),counts:objects.map(o=>({kind:o.kind,sequence:o.sequence,start:o.mediaStartMs,duration:o.durationMs,bytes:o.bytes.length,mime:o.mime})),before,tone,paused};
};`;
const result=await build({stdin:{contents:entry,resolveDir:process.cwd(),sourcefile:'media-check.ts',loader:'ts'},bundle:true,write:false,format:'iife',platform:'browser'});
const bundle=result.outputFiles[0].contents;
const server=createServer((req,res)=>{if(req.url==='/') {res.setHeader('content-type','text/html');res.end('<!doctype html><script src="/bundle.js"></script>');} else if(req.url==='/bundle.js'){res.setHeader('content-type','text/javascript');res.end(bundle);}else{res.statusCode=404;res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r)); let browser;
try {
 browser=await chromium.launch({headless:true,channel:process.env.LAB_BROWSER_CHANNEL||'chrome',args:['--autoplay-policy=no-user-gesture-required']});
 const page=await browser.newPage(); const failures=[]; page.on('pageerror',e=>failures.push(e.message));
 await page.goto(`http://127.0.0.1:${server.address().port}/`); const out=await page.evaluate(()=>window.runMediaCheck());
 console.log(JSON.stringify(out,null,2)); assert.deepEqual(failures,[]); assert.deepEqual(out.errors,[]); assert.equal(out.counts[0].kind,'init'); assert.ok(out.counts.filter(x=>x.kind==='media').length>=10); assert.ok(out.counts.every(x=>x.bytes>0)); assert.ok(out.before.presentedFrames>100); assert.ok(out.before.lastFrameTime>10); assert.ok(out.tone>-60); assert.equal(out.paused,true); assert.ok(out.lateStart>0); assert.equal(out.gapRejected,true); assert.equal(out.missingVideoRejected,true);assert.equal(out.endedVideoRejected,true);assert.ok(out.silentBefore.presentedFrames>100);assert.ok(out.silentBefore.lastFrameTime>10);assert.ok(out.silentMimes.length>1);assert.ok(out.silentMimes.every(m=>!m.includes('mp4a')));assert.ok(out.silentTone<-90);
} finally {await browser?.close(); await new Promise(r=>server.close(r));}
