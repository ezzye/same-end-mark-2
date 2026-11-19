// How much of each clip's sound is silence that should not be there? (ADR-079)
// Sound that the capture lost is replaced by exact silence, so stretches of 5 ms or more at zero inside a programme's
// sound are the trace it leaves. Needs ffmpeg.  node scripts/measure-clip-silence.mjs clip1.mp4 clip2.mp4 ...
import {execFileSync} from 'node:child_process';
import {statSync} from 'node:fs';
const files=process.argv.slice(2);if(!files.length){console.error('Give one or more clip files.');process.exit(2)}
console.log('silent%  holes  longest_ms  seconds  saved             file');
for(const file of files){
 try{
  const pcm=execFileSync('ffmpeg',['-v','error','-i',file,'-vn','-ac','1','-ar','44100','-f','s16le','pipe:1'],{maxBuffer:1<<29}),n=pcm.length>>1;let run=0,silent=0,holes=0,longest=0;
  const close=()=>{if(run>=220){holes++;silent+=run;longest=Math.max(longest,run)}run=0};
  for(let i=0;i<n;i++){if(Math.abs(pcm.readInt16LE(i*2))<=2)run++;else close()}close();
  console.log(`${(100*silent/Math.max(1,n)).toFixed(1).padStart(6)}  ${String(holes).padStart(5)}  ${String(Math.round(longest/44.1)).padStart(10)}  ${(n/44100).toFixed(1).padStart(7)}  ${statSync(file).mtime.toISOString().slice(0,16)}  ${file}`);
 }catch(error){console.log(`     ?      ?           ?        ?                    ${file}: ${String(error?.message??error).slice(0,80)}`)}
}
