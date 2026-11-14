import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
const built=await build({stdin:{contents:"export {remuxClipWindow} from './src/clip-window-source';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {remuxClipWindow}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
// Actual fragmented H.264/AAC: last moof has only AAC packets.
function fixture(audioDuration=4.096){
 const dir=mkdtempSync(join(tmpdir(),'clip-tail-'));
 try{
  const path=join(dir,'input.mp4');
  execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=160x90:rate=10:duration=4','-f','lavfi','-i',`sine=frequency=440:sample_rate=48000:duration=${audioDuration}`,'-c:v','libx264','-pix_fmt','yuv420p','-g','20','-bf','0','-c:a','aac','-movflags','empty_moov+default_base_moof+frag_keyframe','-frag_duration','2000000','-y',path]);
  const b=readFileSync(path),boxes=[];for(let p=0;p<b.length;){const n=b.readUInt32BE(p);assert(n>=8&&p+n<=b.length);boxes.push({type:b.toString('ascii',p+4,p+8),bytes:b.subarray(p,p+n)});p+=n}
  const init=Buffer.concat(boxes.filter(x=>['ftyp','moov'].includes(x.type)).map(x=>x.bytes));const fragments=[];
  for(let i=0;i<boxes.length;i++)if(boxes[i].type==='moof'){assert.equal(boxes[i+1].type,'mdat');fragments.push(Buffer.concat([boxes[i].bytes,boxes[i+1].bytes]))}
  const metadata=fragments.map((fragment,i)=>{const p=join(dir,`${i}.mp4`);writeFileSync(p,Buffer.concat([init,fragment]));const result=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','packet=stream_index,pts_time,duration_time','-of','json',p]));const packets=result.packets.map(x=>({stream:x.stream_index,start:+x.pts_time,duration:+x.duration_time}));assert(packets.length);return {packets,start:Math.min(...packets.map(x=>x.start)),end:Math.max(...packets.map(x=>x.start+x.duration))}});
  assert(metadata.length>=3);assert(metadata.at(-1).packets.every(x=>x.stream===1),'fixture must end with audio-only fragment');
  const base={track:'muxed',mime:'video/mp4; codecs="avc1.64000a, mp4a.40.2"',codecConfigId:'same'};
  const objects=[{...base,kind:'init',sequence:0,mediaStartMs:0,durationMs:0,bytes:new Uint8Array(init)},...fragments.map((bytes,i)=>{const start=Math.round(metadata[i].start*1000),end=Math.round((metadata[i+1]?.start??metadata[i].end)*1000);return {...base,kind:'media',sequence:i+1,mediaStartMs:start,durationMs:end-start,bytes:new Uint8Array(bytes)}})];
  return objects;
 }finally{rmSync(dir,{recursive:true,force:true})}
}
test('accepts a short terminal audio-only fragment with genuine AVC and AAC',async()=>{
 const f=fixture();const output=await remuxClipWindow(f,new AbortController().signal);assert(output.objects.length>=2);assert(output.durationMs>=4000&&output.durationMs<4300);
});
test('rejects duplicated, missing, and oversized audio-only tail fragments',async()=>{
 const f=fixture();const tail=f.at(-1),previous=f.at(-2);
 const duplicate=[...f.slice(0,-1),{...tail,sequence:previous.sequence+1}, {...tail,sequence:previous.sequence+2,mediaStartMs:tail.mediaStartMs+tail.durationMs}];
 await assert.rejects(remuxClipWindow(duplicate,new AbortController().signal),/Gap or overlap|Unsupported packet timing|Fragment packet mismatch|Unsupported trailing audio fragment/);
 const middle=[f[0],f[1],{...tail,sequence:2,mediaStartMs:f[1].mediaStartMs+f[1].durationMs}, {...f[2],sequence:3,mediaStartMs:f[1].mediaStartMs+f[1].durationMs+tail.durationMs}];
 await assert.rejects(remuxClipWindow(middle,new AbortController().signal),/Clip does not start at a verified video keyframe|Gap or overlap|Unsupported packet timing|Fragment packet mismatch/);
 const long=fixture(4.501333333333333);await assert.rejects(remuxClipWindow(long,new AbortController().signal),/Unsupported trailing audio fragment/);
});
