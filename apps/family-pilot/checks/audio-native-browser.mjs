// Native AAC compatibility: run from apps/family-pilot with node checks/audio-native-browser.mjs.
// Generated media only; this does not test physical audio devices or separate networks.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {mkdir, writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

const entry = `
import {startPublisher} from './src/media-source.ts';
import {createPlayout} from './src/playout.ts';
import {enableTrace,traceSnapshot} from './src/pipeline-trace.ts';
import {Input,BufferSource,ALL_FORMATS,EncodedPacketSink} from 'mediabunny';
const limit=(p,label,ms=15000)=>{let timer;return Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label+' timed out')),ms)})]).finally(()=>clearTimeout(timer))};
window.runAudioCase=async ({rate,channels,settingsMode})=>{
 const errors=[],objects=[],abort=new AbortController();let sourceContext,playContext,stream,publisher,playback,osc,drawTimer,element,input,offline,url;
 try {
  enableTrace();
  sourceContext=new AudioContext({sampleRate:rate});await sourceContext.resume();
  const destination=sourceContext.createMediaStreamDestination();destination.channelCount=channels;destination.channelCountMode='explicit';
  osc=sourceContext.createOscillator();const gain=sourceContext.createGain();osc.frequency.value=440;gain.gain.value=.15;osc.connect(gain).connect(destination);osc.start();
  const audio=destination.stream.getAudioTracks()[0],originalSettings=audio.getSettings.bind(audio),settings=originalSettings(),reported={sampleRate:settings.sampleRate,channelCount:settings.channelCount};
  if(settingsMode==='missing')audio.getSettings=()=>({});
  if(settingsMode==='misleading')audio.getSettings=()=>({...settings,sampleRate:8000,channelCount:channels===1?2:1});
  const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;const ctx=canvas.getContext('2d');let frame=0;
  const draw=()=>{ctx.fillStyle='#163927';ctx.fillRect(0,0,320,180);ctx.fillStyle='#ffca51';ctx.fillRect((frame++*4)%290,30,30,70)};draw();drawTimer=setInterval(draw,50);
  stream=canvas.captureStream(20);stream.addTrack(audio);
  element=document.createElement('video');element.playsInline=true;document.body.append(element);
  playContext=new AudioContext();const analyser=playContext.createAnalyser();analyser.fftSize=2048;playContext.createMediaElementSource(element).connect(analyser);analyser.connect(playContext.destination);await playContext.resume();
  playback=createPlayout({element,onState:(state,detail)=>{if(state==='error')errors.push(detail||state)}});
  const began=performance.now();
  publisher=await limit(startPublisher(stream,{signal:abort.signal,width:320,height:180,frameRate:20,videoBitrate:300000,audioBitrate:64000,fragmentSeconds:2,onState:(state,detail)=>{if(state==='error')errors.push(detail||state)},onObject:async o=>{objects.push(o);const d={...o,lengthBytes:o.bytes.length,infoHash:'',sha256:''};delete d.bytes;await playback.append(d,o.bytes);if(o.kind==='media' && element.paused)void playback.play().catch(e=>errors.push(e.message));}}),'publisher startup',20000);
  const startupMs=performance.now()-began;
  const samples=[];for(let i=0;i<5;i++){await new Promise(r=>setTimeout(r,2000));const f=new Float32Array(analyser.frequencyBinCount);analyser.getFloatFrequencyData(f);const b=Math.round(440*analyser.fftSize/playContext.sampleRate);const ranges=[];for(let j=0;j<element.buffered.length;j++)ranges.push([element.buffered.start(j),element.buffered.end(j)]);samples.push({at:performance.now(),frames:playback.stats().presentedFrames,time:element.currentTime,readyState:element.readyState,paused:element.paused,ranges,tone:Math.max(...f.slice(b-1,b+2))});}
  const data=new Float32Array(analyser.frequencyBinCount);analyser.getFloatFrequencyData(data);const bin=Math.round(440*analyser.fftSize/playContext.sampleRate);const tone=Math.max(...data.slice(bin-1,bin+2));
  const beforeStop=objects.length;const stopStarted=performance.now();await limit(publisher.stop(),'publisher stop',20000);publisher=undefined;const stopMs=performance.now()-stopStarted,elapsed=(stopStarted-began)/1000;const firstAudio=traceSnapshot().find(e=>e.event==='audio-packet');const sourceElapsed=firstAudio?(performance.timeOrigin+stopStarted-firstAudio.at+(firstAudio.mediaMs||0))/1000:null;
  const live={frames:playback.stats().presentedFrames,playhead:element.currentTime,paused:element.paused,readyState:element.readyState,buffered:element.buffered.length?element.buffered.end(element.buffered.length-1)-element.currentTime:0,tone};
  const media=objects.filter(o=>o.kind==='media');const size=objects.reduce((n,o)=>n+o.bytes.length,0);const bytes=new Uint8Array(size);let offset=0;for(const o of objects){bytes.set(o.bytes,offset);offset+=o.bytes.length;}
  input=new Input({source:new BufferSource(bytes),formats:ALL_FORMATS});const audioTrack=await input.getPrimaryAudioTrack();if(!audioTrack)throw Error('no encoded audio track');
  const encoded={rate:await audioTrack.getSampleRate(),channels:await audioTrack.getNumberOfChannels()};
  const videoTrack=await input.getPrimaryVideoTrack();if(!videoTrack)throw Error('no encoded video track');
  const packetSummary=async track=>{const packets=[];for await(const p of new EncodedPacketSink(track).packets()){packets.push({t:p.timestamp,d:p.duration,type:p.type});if(packets.length>20000)throw Error('packet limit exceeded')};const presentation=[...packets].sort((a,b)=>a.t-b.t),gaps=[];let end=-Infinity;for(const p of presentation){if(end!==-Infinity&&p.t-end>.08)gaps.push({from:end,to:p.t});end=Math.max(end,p.t+p.d)};return {count:packets.length,first:packets.slice(0,12),throughSix:packets.filter(p=>p.t<=6),gaps,duration:await track.computeDuration(),firstTimestamp:await track.getFirstTimestamp()}};
  const packets={audio:await packetSummary(audioTrack),video:await packetSummary(videoTrack)};
  const config=traceSnapshot().find(e=>e.event==='audio-config');
  offline=document.createElement('video');offline.playsInline=true;document.body.append(offline);const offlineAnalyser=playContext.createAnalyser();offlineAnalyser.fftSize=2048;playContext.createMediaElementSource(offline).connect(offlineAnalyser);offlineAnalyser.connect(playContext.destination);url=URL.createObjectURL(new Blob([bytes],{type:'video/mp4'}));offline.src=url;await limit(offline.play(),'recording playback');await new Promise(r=>setTimeout(r,3000));const spectrum=new Float32Array(offlineAnalyser.frequencyBinCount);offlineAnalyser.getFloatFrequencyData(spectrum);const offlineTone=Math.max(...spectrum.slice(bin-1,bin+2));
  const stats=playback.stats();
  return {requested:{rate,channels},contextRate:sourceContext.sampleRate,reported,settingsMode,actual:config||null,encoded,elapsed,sourceElapsed,startupMs,stopMs,media:media.map(o=>({seq:o.sequence,start:o.mediaStartMs,duration:o.durationMs})),lastAddedAtStop:objects.length>beforeStop,frames:offline.getVideoPlaybackQuality().totalVideoFrames,playhead:offline.currentTime,tone:offlineTone,live,samples,packets,events:traceSnapshot().filter(e=>['waiting','playing','audio-packet','video-packet','mdat','append-end'].includes(e.event)),errors};
 } finally {
  const cleanupErrors=[];const clean=async(label,fn)=>{try{await limit(Promise.resolve().then(fn),label,15000)}catch{cleanupErrors.push(label)}};
  abort.abort();if(publisher)await clean('publisher cleanup',()=>publisher.stop());
  if(offline){offline.pause();offline.removeAttribute('src');offline.load();offline.remove()}if(url)URL.revokeObjectURL(url);if(playback)await clean('playout cleanup',()=>playback.close());if(input)input.dispose();if(drawTimer)clearInterval(drawTimer);try{osc?.stop()}catch{};stream?.getTracks().forEach(t=>t.stop());if(sourceContext)await clean('source audio cleanup',()=>sourceContext.close());if(playContext)await clean('playback audio cleanup',()=>playContext.close());element?.remove();if(cleanupErrors.length)throw Error('cleanup failed: '+cleanupErrors.join(', '));
 }
};`;
const bounded = (p, label, ms = 15000) => {
  let timer;
  return Promise.race([
    p,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error(label + ' timed out')), ms);
    }),
  ]).finally(() => clearTimeout(timer));
};
const bundle = (
  await build({
    stdin: {
      contents: entry,
      resolveDir: process.cwd(),
      sourcefile: 'audio-native-check.ts',
      loader: 'ts',
    },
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
let browser, context;
const results = [],
  failures = [];
try {
  await bounded(
    new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    }),
    'server startup',
  );
  browser = await bounded(
    chromium.launch({
      headless: true,
      channel: 'chrome',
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
  const page = await context.newPage(),
    pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  for (const [rate, channels, settingsMode] of process.env.AUDIO_MONO_REVERSED === '1'
    ? [
        [48000, 1, 'normal'],
        [44100, 1, 'normal'],
      ]
    : [
        [44100, 1, 'normal'],
        [44100, 2, 'missing'],
        [48000, 1, 'misleading'],
        [48000, 2, 'normal'],
      ]) {
    const result = await bounded(
      page.evaluate((args) => window.runAudioCase(args), {rate, channels, settingsMode}),
      `audio ${rate}/${channels}`,
      60000,
    );
    results.push(result);
    console.log(
      JSON.stringify({
        case: {rate, channels, settingsMode},
        actual: result.actual,
        encoded: result.encoded,
        live: result.live,
        frames: result.frames,
        tone: result.tone,
      }),
    );
    try {
      assert.deepEqual(result.errors, []);
      assert(result.actual, 'first actual audio-sample configuration was not traced');
      assert.equal(
        result.encoded.rate,
        result.actual.sampleRate,
        'encoded sample rate must match actual encoder sample rate',
      );
      assert.equal(
        result.encoded.channels,
        result.actual.channels,
        'encoded channels must match actual encoder channels',
      );
      assert.equal(result.actual.sampleRate, rate, 'browser did not produce requested rate');
      assert.equal(
        result.actual.channels,
        channels,
        'browser did not produce requested channel count',
      );
      assert(result.media.length >= 3, 'continuous media fragments');
      assert(result.lastAddedAtStop, 'final fragment was not delivered on stop');
      assert(result.media.at(-1).duration > 0, 'final fragment duration');
      const end = (result.media.at(-1).start + result.media.at(-1).duration) / 1000;
      assert(
        result.sourceElapsed !== null && Math.abs(end - result.sourceElapsed) < 2,
        'media duration drift from active source wall time',
      );
      assert(!result.packets.video.gaps.some((g) => g.from < 6), 'initial video packet gap');
      assert(!result.packets.audio.gaps.some((g) => g.from < 6), 'initial audio packet gap');
      assert(
        result.frames > 30 && result.playhead > 2,
        'finalized recording decoded video progress',
      );
      assert(result.tone > -60, 'finalized recording decoded 440 Hz tone');
      const first = result.samples[0],
        last = result.samples.at(-1);
      assert(last.time - first.time > 4, 'live playhead progress over eight seconds');
      assert(last.frames - first.frames > 40, 'live decoded frames over eight seconds');
      assert(last.tone > -60, 'live decoded 440 Hz tone');
    } catch (error) {
      failures.push({rate, channels, settingsMode, reason: error.message});
    }
  }
  assert.deepEqual(pageErrors, []);
  if (failures.length) process.exitCode = 1;
  console.log(
    JSON.stringify({
      scope: 'Chrome generated Web Audio and canvas on one Mac',
      failures,
      unsupportedFormatAndMidstreamChange: 'not injected',
    }),
  );
} finally {
  const cleanupErrors = [];
  const clean = async (label, fn) => {
    try {
      await bounded(Promise.resolve().then(fn), label);
    } catch {
      cleanupErrors.push(label);
    }
  };
  if (context) await clean('context cleanup', () => context.close());
  if (browser) await clean('browser cleanup', () => browser.close());
  if (server.listening)
    await clean('server cleanup', () => new Promise((resolve) => server.close(resolve)));
  await mkdir('.local/pilot', {recursive: true});
  await writeFile(
    process.env.AUDIO_NATIVE_REPORT || '.local/pilot/audio-native-result.json',
    JSON.stringify(
      {results, failures, cleanupErrors, unsupportedFormatAndMidstreamChange: 'not injected'},
      null,
      2,
    ) + '\n',
    {mode: 0o600},
  );
  if (cleanupErrors.length) {
    console.error('Cleanup failed:', cleanupErrors.join(', '));
    process.exitCode = 1;
  }
}
