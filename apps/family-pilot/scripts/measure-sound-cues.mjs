// Where would the sound cue cut clips in a recording? Runs the app's own listener (src/audio-excitement.ts) over a
// film, an episode or a match and prints each surge it reports. Needs ffmpeg. Nothing is uploaded.
//   node scripts/measure-sound-cues.mjs path/to/recording.webm
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
const file=process.argv[2];if(!file){console.error('Usage: node scripts/measure-sound-cues.mjs <recording>');process.exit(2)}
const decoded=spawnSync('ffmpeg',['-v','error','-i',file,'-ac','1','-ar','16000','-f','f32le','-'],{maxBuffer:2**31-1});
if(decoded.status!==0){console.error('ffmpeg could not read the recording: '+String(decoded.stderr).slice(0,300));process.exit(1)}
const bundle=await build({entryPoints:[new URL('../src/audio-excitement.ts',import.meta.url).pathname],bundle:true,format:'esm',platform:'node',write:false});
const {createAudioExcitement}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const RATE=16000,N=2048,samples=new Float32Array(decoded.stdout.buffer,decoded.stdout.byteOffset,decoded.stdout.byteLength>>2),events=[];
const listener=createAudioExcitement({rate:RATE,onEvent:event=>events.push(event)});
for(let i=0;i+N<=samples.length;i+=N)listener.push(samples.slice(i,i+N),i/RATE*1000);
const clock=ms=>`${String(Math.floor(ms/60000)).padStart(2,'0')}:${String(Math.floor(ms/1000)%60).padStart(2,'0')}`;
console.log(`${clock(samples.length/RATE*1000)} of sound, ${events.length} surge${events.length===1?'':'s'}`);
for(const e of events)console.log(`${clock(e.startMs)} to ${clock(e.endMs)}  louder by ${e.levelRiseDb} dB, pitch x${e.pitchRise}, ended by ${e.endedBy}`);
