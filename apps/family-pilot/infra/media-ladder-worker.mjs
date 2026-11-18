import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {mkdtemp,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile), MAX_BYTES=32*1024*1024;
export const MEDIA_LADDER_PROFILES=Object.freeze({tiny:{width:320,height:180,fps:15,kbps:180},small:{width:640,height:360,fps:25,kbps:400},medium:{width:960,height:540,fps:30,kbps:900}});
const digest=async p=>{const h=createHash('sha256');for await(const b of createReadStream(p))h.update(b);return h.digest('hex')};
const fail=code=>{const e=new Error(code);e.code=code;throw e};
const safeHash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const sliceDigest=async(p,start,end)=>{const h=createHash('sha256');for await(const b of createReadStream(p,{start,end}))h.update(b);return h.digest('hex')};
const safeId=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);
const asJson=s=>{try{return JSON.parse(s)}catch{fail('invalid_probe')}};
/**
 * storage.head({key}) -> {bytes}; storage.download({key,path,maxBytes});
 * storage.putIfAbsent({key,path,bytes,sha256}) -> void. All use fixed private bucket.
 * Adapter must stream with size bound and conditional create; it must never
 * accept an arbitrary URL. Lambda must have timeout <=90s, memory <=4096MB,
 * reserved concurrency 1, and no function URL. This function does not deploy.
 */
export function createMediaLadderWorker({storage,ffmpeg='/opt/bin/ffmpeg',ffprobe='/opt/bin/ffprobe',execute,clock=()=>Date.now()}={}){
 if(!storage?.head||!storage?.download||!storage?.putIfAbsent)throw new Error('missing storage adapter');
 const run=execute??(async(file,args,{timeout})=>{const r=await exec(file,args,{timeout,maxBuffer:16*1024*1024,windowsHide:true});return r.stdout});
 return async function worker(job,context={}){
  if(!safeId(job?.id)||job.inputKey!==`inputs/${job.id}.mp4`||job.outputKey!==`outputs/${job.id}.mp4`||!safeHash(job.inputSha256)||!Number.isSafeInteger(job.inputBytes)||job.inputBytes<1||job.inputBytes>MAX_BYTES||!Object.hasOwn(MEDIA_LADDER_PROFILES,job.profile)||!Array.isArray(job.inputObjects)||job.inputObjects.length<2||job.inputObjects.length>96||!job.inputObjects.every(o=>o&&Number.isSafeInteger(o.lengthBytes)&&o.lengthBytes>0&&safeHash(o.sha256))||job.inputObjects.reduce((n,o)=>n+o.lengthBytes,0)!==job.inputBytes)fail('invalid_job');
  const start=clock(), localDeadline=start+78000;
  const remaining=()=>Math.min(localDeadline-clock(),typeof context.getRemainingTimeInMillis==='function'?context.getRemainingTimeInMillis()-5000:78000);
  const runChecked=async(file,args)=>{const ms=remaining();if(ms<1000)fail('deadline');return run(file,args,{timeout:Math.min(ms,75000)});};
  const head=await storage.head({key:job.inputKey});if(!head||head.bytes!==job.inputBytes)fail('input_size_mismatch');
  const dir=await mkdtemp(join(tmpdir(),'se-media-'));
  try{
   const src=join(dir,'input.mp4'),dst=join(dir,'output.mp4');await storage.download({key:job.inputKey,path:src,maxBytes:job.inputBytes});
   if((await stat(src)).size!==job.inputBytes||await digest(src)!==job.inputSha256)fail('input_integrity');
   let offset=0;for(const part of job.inputObjects){if(await sliceDigest(src,offset,offset+part.lengthBytes-1)!==part.sha256)fail('parent_object_integrity');offset+=part.lengthBytes;}if(offset!==job.inputBytes)fail('parent_object_integrity');
   const common=['-v','error','-protocol_whitelist','file,pipe'];
   const readProbe=async path=>asJson(await runChecked(ffprobe,[...common,'-show_entries','format=duration:stream=codec_type,codec_name,width,height,duration,start_time','-of','json',path]));
   const input=await readProbe(src),duration=Number(input.format?.duration);let video=(input.streams??[]).filter(s=>s.codec_type==='video'),audio=(input.streams??[]).filter(s=>s.codec_type==='audio');
   if(!Number.isFinite(duration)||duration<=0||duration>180||video.length!==1||audio.length!==1||video[0].codec_name!=='h264'||audio[0].codec_name!=='aac'||!Number.isInteger(video[0].width)||!Number.isInteger(video[0].height)||video[0].width<2||video[0].height<2||video[0].width>4096||video[0].height>4096)fail('invalid_media');
   const p=MEDIA_LADDER_PROFILES[job.profile], filter=`scale=w='min(${p.width},iw)':h='min(${p.height},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,fps=${p.fps}`;
   await runChecked(ffmpeg,['-nostdin','-hide_banner','-loglevel','error','-protocol_whitelist','file,pipe','-i',src,'-map','0:v:0','-map','0:a:0','-vf',filter,'-c:v','libx264','-preset','veryfast','-b:v',`${p.kbps}k`,'-maxrate',`${p.kbps}k`,'-bufsize',`${p.kbps*2}k`,'-g',String(p.fps*2),'-pix_fmt','yuv420p','-c:a','copy','-movflags','+faststart','-threads','2','-y',dst]);
   const bytes=(await stat(dst)).size;if(bytes<=0||bytes>=job.inputBytes)fail('not_smaller');
   const out=await readProbe(dst),v=(out.streams??[]).filter(s=>s.codec_type==='video'),a=(out.streams??[]).filter(s=>s.codec_type==='audio');
   if(v.length!==1||a.length!==1||v[0].codec_name!=='h264'||a[0].codec_name!=='aac'||v[0].width>Math.min(p.width,video[0].width)||v[0].height>Math.min(p.height,video[0].height))fail('invalid_output');
   const sourceVideoDuration=Number(video[0].duration),outputVideoDuration=Number(v[0].duration);if(!Number.isFinite(sourceVideoDuration)||!Number.isFinite(outputVideoDuration)||sourceVideoDuration<=0||Math.abs(outputVideoDuration-sourceVideoDuration)>Math.max(0.15,2/p.fps))fail('video_timing');
   // Verify every AAC compressed packet and its timestamps; prevents silent truncation or retiming.
   const packets=async path=>asJson(await runChecked(ffprobe,[...common,'-select_streams','a:0','-show_packets','-show_entries','packet=pts_time,dts_time,duration_time,data_hash','-show_data_hash','sha256','-of','json',path])).packets;
   const before=await packets(src),after=await packets(dst);
   if(!Array.isArray(before)||!Array.isArray(after)||before.length===0||before.length!==after.length)fail('audio_integrity');
   for(let i=0;i<before.length;i++){const x=before[i],y=after[i];if(JSON.stringify(x)===JSON.stringify(y))continue;const {duration_time:xd,...xp}=x,{duration_time:yd,...yp}=y;if(i!==before.length-1||JSON.stringify(xp)!==JSON.stringify(yp)||!Number.isFinite(Number(xd))||!Number.isFinite(Number(yd))||Math.abs(Number(xd)-Number(yd))>0.001)fail('audio_integrity');}
   const sha256=await digest(dst);const existing=await storage.putIfAbsent({key:job.outputKey,path:dst,bytes,sha256,inputSha256:job.inputSha256,profile:job.profile});
   const accepted=existing??{sha256,bytes};if(!safeHash(accepted.sha256)||!Number.isSafeInteger(accepted.bytes)||accepted.bytes<1||accepted.bytes>=job.inputBytes)fail('existing_output_invalid');
   return {status:'complete',key:job.outputKey,sha256:accepted.sha256,bytes:accepted.bytes,profile:job.profile,inputSha256:job.inputSha256,sourceBytes:job.inputBytes,durationSeconds:duration};
  }finally{await rm(dir,{recursive:true,force:true})}
 };
}
