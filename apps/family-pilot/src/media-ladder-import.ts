import {AppendOnlyStreamTarget,BlobSource,Conversion,Input,MP4,Mp4OutputFormat,Output} from 'mediabunny';
import {qualifyClipDecode} from './clip-decode-qualification';
import {CLIP_MAX_BYTES,CLIP_MAX_OBJECTS} from './clip-contract';
import type {MediaInput} from './contracts';

export type VideoLadderProfile={name:'tiny'|'small'|'medium';width:number;height:number;frameRate:number;codec:'avc1';mime?:string};
const bounds={tiny:{width:320,height:180,fps:15},small:{width:640,height:360,fps:30},medium:{width:960,height:540,fps:30}};
const concat=(a:Uint8Array,b:Uint8Array)=>{const out=new Uint8Array(a.length+b.length);out.set(a);out.set(b,a.length);return out};
/** Publisher-only ingestion: inspect and remux returned bytes into the ordinary
 * signed P2P object format. Cloud declarations never become peer authority. */
export async function importLadderVideo(bytes:Uint8Array,expected:{durationMs:number;originalBytes:number;audio:boolean;profile:VideoLadderProfile['name']},signal:AbortSignal,decode=true){
 if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>CLIP_MAX_BYTES||!Number.isSafeInteger(expected.durationMs)||expected.durationMs<1||expected.durationMs>180000||!Number.isSafeInteger(expected.originalBytes)||expected.originalBytes<1||!Object.hasOwn(bounds,expected.profile))throw Error('Invalid smaller-video input');
 const check=()=>{if(signal.aborted)throw new DOMException('Cancelled','AbortError')};check();
 const input=new Input({source:new BlobSource(new Blob([bytes.slice().buffer])),formats:[MP4]});let output:Output|undefined,conversion:Conversion|undefined;let expired=false;
 const abort=()=>{expired=true;void conversion?.cancel().catch(()=>{});input.dispose()};signal.addEventListener('abort',abort,{once:true});
 const timer=setTimeout(abort,30000);
 try{
  const [videos,audios,tracks]=await Promise.all([input.getVideoTracks(),input.getAudioTracks(),input.getTracks()]);check();
  if(videos.length!==1||audios.length!==(expected.audio?1:0)||tracks.length!==videos.length+audios.length||await videos[0].getCodec()!=='avc'||audios.length&&await audios[0].getCodec()!=='aac')throw Error('Unexpected smaller-video tracks');
  const [width,height,stats,videoCodec,audioCodec,duration,origin]=await Promise.all([videos[0].getDisplayWidth(),videos[0].getDisplayHeight(),videos[0].computePacketStats(),videos[0].getCodecParameterString(),audios.length?audios[0].getCodecParameterString():null,input.computeDuration(),input.getFirstTimestamp()]);check();
  const limit=bounds[expected.profile],frameRate=stats.averagePacketRate;
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<2||height<2||width>limit.width||height>limit.height||!Number.isFinite(frameRate)||frameRate<=0||frameRate>limit.fps+0.2||!videoCodec||!/^avc1\.[a-f0-9]{6}$/i.test(videoCodec)||audios.length&&audioCodec!=='mp4a.40.2'||!Number.isFinite(duration)||Math.abs(duration*1000-expected.durationMs)>250||!Number.isFinite(origin)||origin < -0.1||origin>0.25)throw Error('Smaller-video profile or clock rejected');
  let ftyp:Uint8Array|undefined,initial:Uint8Array|undefined,moof:{bytes:Uint8Array;time:number}|undefined,total=0;
  const fragments:{bytes:Uint8Array;time:number}[]=[];
  const copy=(b:Uint8Array)=>{check();if(expired)throw Error('Smaller-video import timed out');total+=b.length;if(total>CLIP_MAX_BYTES||total>=expected.originalBytes)throw Error('Smaller video did not reduce bytes');return b.slice()};
  output=new Output({format:new Mp4OutputFormat({fastStart:'fragmented',minimumFragmentDuration:1.8,
   onFtyp(b){if(ftyp||initial)throw Error('Duplicate initialization');ftyp=copy(b)},
   onMoov(b){if(!ftyp||initial)throw Error('Missing initialization');initial=concat(ftyp,copy(b));ftyp=undefined},
   onMoof(b,_pos,time){if(moof||!initial||!Number.isFinite(time)||time<0||fragments.length>=CLIP_MAX_OBJECTS-1)throw Error('Invalid fragment');moof={bytes:copy(b),time}},
   onMdat(b){if(!moof||fragments.length&&moof.time<=fragments[fragments.length-1].time)throw Error('Fragment order');fragments.push({bytes:concat(moof.bytes,copy(b)),time:moof.time});moof=undefined}
  }),target:new AppendOnlyStreamTarget(new WritableStream({write(){check()}}))});
  conversion=await Conversion.init({input,output,tracks:'all',trim:{start:Math.min(0,origin)},video:{forceTranscode:false},audio:{forceTranscode:false},showWarnings:false});
  if(!conversion.isValid||conversion.discardedTracks.length||conversion.utilizedTracks.length!==tracks.length)throw Error('Smaller video could not be imported');
  await conversion.execute();check();if(expired||!initial||moof||!fragments.length)throw Error('Incomplete smaller video');
  const durationMs=Math.round((duration-Math.min(0,origin))*1000),mime=`video/mp4; codecs="${videoCodec}${audioCodec?', '+audioCodec:''}"`,codecConfigId='media-ladder/'+expected.profile+'/2';
  if(Math.abs(durationMs-expected.durationMs)>250)throw Error('Smaller-video duration changed');
  const objects:MediaInput[]=[{kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime,codecConfigId,bytes:initial}];
  for(let i=0;i<fragments.length;i++){const start=Math.round(fragments[i].time*1000),end=i+1<fragments.length?Math.round(fragments[i+1].time*1000):durationMs;if(end<=start||!i&&start>100)throw Error('Smaller-video timing rejected');objects.push({kind:'media',track:'muxed',sequence:i+1,mediaStartMs:start,durationMs:end-start,mime,codecConfigId,bytes:fragments[i].bytes})}
  if(decode)await qualifyClipDecode(objects,signal);check();
  return {objects,durationMs,profile:{name:expected.profile,width,height,frameRate:Math.max(1,Math.round(frameRate)),codec:'avc1',mime} as VideoLadderProfile};
 }finally{clearTimeout(timer);signal.removeEventListener('abort',abort);if(conversion&&conversion.state!=='done')await conversion.cancel().catch(()=>{});if(output&&output.state!=='finalized')await output.cancel().catch(()=>{});input.dispose()}
}
