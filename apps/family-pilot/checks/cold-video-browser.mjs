// Cold startup diagnostic: generated canvas/audio, fresh Chrome for every variant.
// This records timing and queue depth only. Run from apps/family-pilot.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {mkdir, writeFile} from 'node:fs/promises';

const entry = `
import {AppendOnlyStreamTarget,MediaStreamVideoTrackSource,MediaStreamAudioTrackSource,Mp4OutputFormat,Output,canEncodeVideo} from 'mediabunny';
const limit=(p,label,ms=15000)=>{let timer;return Promise.race([p,new Promise((_,reject)=>timer=setTimeout(()=>reject(Error(label+' timeout')),ms))]).finally(()=>clearTimeout(timer))};
window.coldVideo=async options=>{
 const started=performance.now(),events=[],record=(event,data={})=>{if(events.length<5000)events.push({at:performance.now()-started,event,...data})};
 const Native=window.VideoEncoder;
 // Observe public WebCodecs calls without changing encoder behavior or frame data.
 window.VideoEncoder=new Proxy(Native,{get(Target,key){if(key==='isConfigSupported')return async config=>{record('support-start');try{return await Target.isConfigSupported(config)}finally{record('support-end')}};return Reflect.get(Target,key,Target)},construct(Target,args){const enc=Reflect.construct(Target,args),configure=enc.configure.bind(enc),encode=enc.encode.bind(enc);enc.configure=config=>{record('configure',{width:config.width,height:config.height,hardware:config.hardwareAcceleration||'default',latency:config.latencyMode||'default'});return configure(config)};enc.encode=(frame,options)=>{record('encode',{mediaMs:frame.timestamp/1000,queue:enc.encodeQueueSize,key:!!options?.keyFrame});return encode(frame,options)};enc.addEventListener('dequeue',()=>record('dequeue',{queue:enc.encodeQueueSize}));return enc;}});
 let ac,osc,stream,timer,output,poller;const errors=[];
 try {
  if(options.warm){
   const config={codec:'avc1.42001e',width:320,height:180,bitrate:300000,framerate:20,latencyMode:'realtime',avc:{format:'avc'}};
   const supported=await Native.isConfigSupported(config);if(!supported.supported)return {unsupported:'warmup config'};
   const encoder=new Native({output:()=>{},error:e=>errors.push(e.message)});encoder.configure(config);
   const frame=new VideoFrame(new Uint8Array(320*180*4),{format:'RGBA',codedWidth:320,codedHeight:180,timestamp:0});encoder.encode(frame,{keyFrame:true});frame.close();await limit(encoder.flush(),'warmup');encoder.close();record('warmup-complete');
  }
  const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;const ctx=canvas.getContext('2d');let n=0;
  const draw=()=>{ctx.fillStyle='#173b2e';ctx.fillRect(0,0,320,180);ctx.fillStyle='#ffcf42';ctx.fillRect((n++*5)%280,50,40,70)};draw();timer=setInterval(draw,50);
  ac=new AudioContext();await ac.resume();osc=ac.createOscillator();const gain=ac.createGain(),dest=ac.createMediaStreamDestination();osc.frequency.value=440;gain.gain.value=.1;osc.connect(gain).connect(dest);osc.start();
  stream=canvas.captureStream(20);stream.addTrack(dest.stream.getAudioTracks()[0]);
  record('preflight-start');const videoSupported=await canEncodeVideo('avc',{width:320,height:180,frameRate:20,bitrate:300000});record('preflight-end',{supported:videoSupported});if(!videoSupported)return {options,unsupported:'video preflight',events,errors};
  const transform=options.transform?{width:320,height:180,fit:'contain'}:undefined;
  const cfg={codec:'avc',bitrate:300000,keyFrameInterval:2,...(transform?{transform}:{}),...(options.software?{hardwareAcceleration:'prefer-software'}:{}),onEncoderConfig:c=>record('candidate',{width:c.width,height:c.height,hardware:c.hardwareAcceleration||'default',latency:c.latencyMode||'default'}),onEncodedSample:s=>record('sample',{mediaMs:Math.round(s.timestamp*1000)}),onEncodedPacket:p=>record('packet',{mediaMs:Math.round(p.timestamp*1000),key:p.type==='key'})};
  const video=new MediaStreamVideoTrackSource(stream.getVideoTracks()[0],cfg,{frameRate:options.frameRate===null?null:20,timestampBase:'synced-zero'});
  const audio=new MediaStreamAudioTrackSource(stream.getAudioTracks()[0],{codec:'aac',bitrate:64000},{timestampBase:'synced-zero'});
  void video.errorPromise.catch(e=>errors.push(e.message));void audio.errorPromise.catch(e=>errors.push(e.message));
  const fmt=new Mp4OutputFormat({fastStart:'fragmented',minimumFragmentDuration:2,onMoof:(_,__,t)=>record('moof',{mediaMs:Math.round(t*1000)}),onMdat:()=>record('mdat')});
  output=new Output({format:fmt,target:new AppendOnlyStreamTarget(new WritableStream({write(){}}))});output.addVideoTrack(video,{frameRate:20});output.addAudioTrack(audio);
  await limit(output.start(),'output start');record('started');await new Promise(r=>setTimeout(r,7500));await limit(output.finalize(),'finalize',20000);output=undefined;return {options,events,errors};
 } finally {
  if(output)await limit(output.cancel(),'output cancel').catch(()=>{});if(poller)clearInterval(poller);if(timer)clearInterval(timer);try{osc?.stop()}catch{};stream?.getTracks().forEach(t=>t.stop());if(ac)await limit(ac.close(),'audio cleanup');window.VideoEncoder=Native;
 }
};`;
const bounded = (p, label, ms = 15000) => {
  let timer;
  return Promise.race([
    p,
    new Promise((_, reject) => (timer = setTimeout(() => reject(Error(label + ' timeout')), ms))),
  ]).finally(() => clearTimeout(timer));
};
const bundle = (
  await build({
    stdin: {contents: entry, resolveDir: process.cwd(), sourcefile: 'cold-video.ts', loader: 'ts'},
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
  })
).outputFiles[0].contents;
const server = createServer((req, res) => {
  if (req.url === '/') {
    res.setHeader('content-type', 'text/html');
    res.end('<!doctype html><script src="/bundle.js"></script>');
  } else if (req.url === '/bundle.js') {
    res.setHeader('content-type', 'text/javascript');
    res.end(bundle);
  } else {
    res.statusCode = 404;
    res.end();
  }
});
const variants = [
    {name: 'baseline', transform: true, frameRate: 20},
    {name: 'no-transform', transform: false, frameRate: 20},
    {name: 'native-frames', transform: true, frameRate: null},
    {name: 'software', transform: true, frameRate: 20, software: true},
    {name: 'prewarm', transform: true, frameRate: 20, warm: true},
  ],
  results = [],
  cleanupErrors = [];
try {
  await bounded(
    new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    }),
    'server startup',
  );
  for (const options of variants) {
    let browser, context;
    try {
      browser = await bounded(
        chromium.launch({
          channel: 'chrome',
          headless: true,
          ignoreDefaultArgs: ['--mute-audio'],
          args: [
            '--autoplay-policy=no-user-gesture-required',
            '--disable-background-timer-throttling',
            '--disable-renderer-backgrounding',
          ],
        }),
        'browser startup',
      );
      context = await browser.newContext();
      const page = await context.newPage();
      await page.goto(`http://127.0.0.1:${server.address().port}/`);
      const result = await bounded(
        page.evaluate((x) => window.coldVideo(x), options),
        options.name,
        45000,
      );
      results.push(result);
      const packets = result.events?.filter((x) => x.event === 'packet') || [],
        samples = result.events?.filter((x) => x.event === 'sample') || [],
        encodes = result.events?.filter((x) => x.event === 'encode') || [];
      const gaps = (arr) =>
        arr
          .slice(1)
          .map((e, i) => e.mediaMs - arr[i].mediaMs)
          .filter((x) => x > 200);
      console.log(
        JSON.stringify({
          name: options.name,
          unsupported: result.unsupported,
          errors: result.errors,
          packets: packets.length,
          sampleGaps: gaps(samples),
          packetGaps: gaps(packets),
          maxQueue: Math.max(0, ...encodes.map((x) => x.queue)),
        }),
      );
    } catch (e) {
      results.push({options, failure: e.message});
      process.exitCode = 1;
    } finally {
      for (const [name, fn] of [
        ['context', () => context?.close()],
        ['browser', () => browser?.close()],
      ])
        try {
          await bounded(Promise.resolve().then(fn), name);
        } catch {
          cleanupErrors.push(options.name + ':' + name);
          process.exitCode = 1;
        }
    }
  }
} finally {
  if (server.listening)
    try {
      await bounded(new Promise((resolve) => server.close(resolve)), 'server cleanup');
    } catch {
      cleanupErrors.push('server');
      process.exitCode = 1;
    }
  await mkdir('.local/pilot', {recursive: true});
  await writeFile(
    '.local/pilot/cold-video-result.json',
    JSON.stringify({results, cleanupErrors}, null, 2) + '\n',
    {mode: 0o600},
  );
}
