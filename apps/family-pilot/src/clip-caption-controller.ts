import {repetitiveSpeech} from '../speech-concern.mjs';
import {randomKey} from './authority';
import {CommentaryRetryableError,CommentaryRateLimitError,CommentaryRoomDayLimitError,CommentaryUnavailableError} from './ai-request';
import {decodeClipAudio,type ClipAudioFocus} from './clip-audio';
import {acquireLocalSpeechLease,localTranscriberPrepared} from './local-transcriber';
import {signClipAudioProof} from './clip-caption-room';
import {completeRecognition,qualifiedClipSample,supportsClipCaption} from './clip-source-reading';
import {validateCommentaryResult,type CommentaryResult} from './commentary-contract';
import type {ClipAudioProof} from './clip-caption-contract';
import type {ClipCard} from './clip-contract';

type CaptionJob={card:ClipCard;clipId:string;signature:string;focus?:ClipAudioFocus};
const validFocus=(focus:ClipAudioFocus,card:ClipCard)=>Number.isSafeInteger(focus.startMs)&&Number.isSafeInteger(focus.endMs)&&focus.startMs>=0&&focus.startMs<focus.endMs&&focus.endMs<=card.durationMs;
// Match only work currently active or pending; completed jobs may be retried.
function sameJob(a:CaptionJob,b:CaptionJob){
  if(a.clipId!==b.clipId||a.signature!==b.signature)return false;
  if(!a.focus||!b.focus)return !a.focus&&!b.focus;
  return a.focus.startMs===b.focus.startMs&&a.focus.endMs===b.focus.endMs;
}

type Context={
  roomId:string;sourceKey:string;privateKey:CryptoKey;available:boolean;current:()=>boolean;
  card:(id:string)=>ClipCard|undefined;
  read:(id:string,signal:AbortSignal)=>Promise<{card:ClipCard;parts:Uint8Array[]}>;
  request:(body:unknown,signal:AbortSignal,purpose:'clip-caption',current?:()=>boolean,options?:{recovery?:boolean})=>Promise<unknown>;
  publish:(card:ClipCard,result:CommentaryResult,proofs:ClipAudioProof[],current:()=>boolean)=>Promise<unknown>;
  publishRecognition?:(card:ClipCard,proof:ClipAudioProof,current:()=>boolean)=>unknown;
  publishPassages?:(card:ClipCard,primary:ClipAudioProof,secondary:ClipAudioProof,current:()=>boolean)=>unknown;
  status:(text:string)=>void;
};

/** Release decoded bytes and the speech lease before any gateway request. */
async function prepareProofs(c:Context,card:ClipCard,signature:string,focus:ClipAudioFocus|undefined,signal:AbortSignal,current:()=>boolean,check:()=>void):Promise<ClipAudioProof[]>{
 check();if(!localTranscriberPrepared())throw Error('Prepare English model before captioning.');
 c.status('Reading this clip’s sampled audio locally…');
 const input=await c.read(card.clipId,signal);check();
 if(input.card.signature!==signature)throw Error('Clip changed.');
 const windows=await decodeClipAudio(card,input.parts,signal,focus);check();
 if(!windows.length)return [];
 const lease=acquireLocalSpeechLease('clip',{signal});
 try{
  await lease.ready;check();const proofs:ClipAudioProof[]=[];
  for(const window of windows){
   check();const result=await new Promise<import('./shared-speech-worker').SpeechResult>((resolve,reject)=>lease.submit(window.pcm,{result:resolve,error:reject}));check();
   // Proofs are based only on this completed clip's decoded sample.
   if(result.omittedSegments>0)continue;
   const words=result.segments.map(segment=>segment.text.trim()).filter(Boolean).join(' ').trim();
   if(repetitiveSpeech(words)||!words||words.length>350||new TextEncoder().encode(words).length>500)continue;
   const proof=await signClipAudioProof({type:'clip-audio-transcript',version:'semk2-clip-audio/1',roomId:c.roomId,sourceKey:c.sourceKey,clipId:card.clipId,manifestSha256:card.manifest.sha256,durationMs:card.durationMs,sampleStartMs:window.startMs,sampleEndMs:window.endMs,id:randomKey(),revision:0,text:words},c.privateKey,card,current);check();if(proof)proofs.push(proof);
  }
  return proofs;
 }finally{lease.release()}
}

/** Optional background work. Publishing the clip never waits for decoding, speech or AI. */
export function createClipCaptionController(){
  let ctx:Context|undefined,enabled=false,generation=0,pending:CaptionJob|undefined,activeJob:CaptionJob|undefined,abort:AbortController|undefined;
  const invalidate=()=>{generation++;pending=undefined;abort?.abort();abort=undefined;activeJob=undefined};
  // Re-check the accepted card and source before protecting or starting pending
  // work. Callbacks can synchronously invalidate or replace this generation.
  const live=(job:CaptionJob,c:Context,v:number)=>{
    if(ctx!==c||!enabled||generation!==v||!c.current()||ctx!==c||!enabled||generation!==v)return false;
    const current=c.card(job.clipId);
    return ctx===c&&enabled&&generation===v&&!!current&&current.signature===job.signature&&job.card.signature===job.signature&&current.expiresAtMs>Date.now()&&job.card.expiresAtMs>Date.now();
  };
  async function run(){
    const c=ctx,job=pending,v=generation;if(!c||!enabled||!job||abort)return;
    if(!live(job,c,v)){if(ctx===c&&generation===v&&pending===job)pending=undefined;return}
    if(ctx!==c||generation!==v||pending!==job||abort)return;
    const {card,signature,focus}=job;
    pending=undefined;activeJob=job;const a=abort=new AbortController();
    const current=()=>ctx===c&&enabled&&v===generation&&!a.signal.aborted&&c.current()&&card.expiresAtMs>Date.now()&&card.signature===signature&&c.card(card.clipId)?.signature===signature;
    const check=()=>{if(!current())throw new DOMException('Clip caption cancelled.','AbortError')};
    let recognitionPublished=false;
    try{
      const proofs=await prepareProofs(c,card,signature,focus,a.signal,current,check);check();
      if(!proofs.length){c.status('No usable speech sample, or repetitive speech needs review. Original clip caption kept.');return}
      const qualified=qualifiedClipSample(proofs);
      const recognition=qualified ?? proofs.find(p=>completeRecognition(p.text));
      if(recognition&&completeRecognition(recognition.text)&&c.publishRecognition){recognitionPublished=!!(await c.publishRecognition(card,recognition,current));check()}
      // The companion is separately authenticated and only follows the first
      // sample in this job. Missing/omitted or separated windows cannot join.
      if(recognitionPublished&&!qualified&&c.publishPassages&&proofs.length===2&&recognition===proofs[0]&&proofs[0].sampleEndMs===proofs[1].sampleStartMs){await c.publishPassages(card,proofs[0],proofs[1],current);check()}
      if(qualified||!c.available){c.status(recognitionPublished?'Speech recognition added from sampled clip audio. It may be wrong.':'No transcript was added. The original clip caption remains available.');return}
      c.status('Caption queued from this clip’s sampled speech…');
      let requestId=randomKey(),data:unknown,result:CommentaryResult|undefined;
      const publishResult=async(value:any,id:string,fence:()=>boolean)=>{
        if(!fence())throw new DOMException('Clip caption cancelled.','AbortError');
        if(!value||Object.keys(value).sort().join(',')!=='requestId,result'||value.requestId!==id)throw Error('Invalid caption response.');
        const validated=validateCommentaryResult(value.result,proofs,'clip-caption');
        const cited=validated.evidence.map(ref=>({quote:ref.quote,transcript:proofs.find(p=>p.id===ref.id&&p.revision===ref.revision)!}));
        if(!supportsClipCaption(validated.text,cited))return {text:'',evidence:[],model:validated.model};

        if(!fence())throw new DOMException('Clip caption cancelled.','AbortError');
        if(validated.text)await c.publish(card,validated,proofs,fence);
        if(!fence())throw new DOMException('Clip caption cancelled.','AbortError');
        return validated;
      };
      try{data=await c.request({roomId:c.roomId,sourceKey:c.sourceKey,requestId,purpose:'clip-caption',transcripts:proofs},a.signal,'clip-caption',current);check()}
      catch(error){
        check();if(!(error instanceof CommentaryRetryableError)&&!(error instanceof CommentaryRateLimitError))throw error;
        const child=new AbortController(),deadline=performance.now()+90000;
        const retryCurrent=()=>current()&&performance.now()<deadline&&!child.signal.aborted;
        const cancel=()=>child.abort();a.signal.addEventListener('abort',cancel,{once:true});if(a.signal.aborted)cancel();
        const timer=setTimeout(cancel,Math.max(0,Math.min(90000,card.expiresAtMs-Date.now())));
        let onAbort:()=>void=()=>{};
        try{
          requestId=randomKey();c.status(error instanceof CommentaryRateLimitError?'Another sharer is writing. Retrying once…':'Retrying the clip description once…');
          if(error instanceof CommentaryRateLimitError){
            const delay=Math.min(61500,error.retryAfterMs+Math.floor(Math.random()*1501));
            await new Promise<void>((resolve,reject)=>{const stop=()=>{clearTimeout(timer);child.signal.removeEventListener('abort',stop);reject(new DOMException('Clip caption retry cancelled.','AbortError'))};const timer=setTimeout(()=>{child.signal.removeEventListener('abort',stop);resolve()},delay);child.signal.addEventListener('abort',stop,{once:true});if(child.signal.aborted)stop()});
          }
          if(!retryCurrent())throw new DOMException('Clip caption retry cancelled.','AbortError');
          const interrupted=new Promise<never>((_,reject)=>{onAbort=()=>reject(new DOMException('Clip caption retry cancelled.','AbortError'));child.signal.addEventListener('abort',onAbort,{once:true});if(child.signal.aborted)onAbort()});
          const retryWork=async()=>{if(!retryCurrent())throw new DOMException('Clip caption retry cancelled.','AbortError');const response=await c.request({roomId:c.roomId,sourceKey:c.sourceKey,requestId,purpose:'clip-caption',transcripts:proofs},child.signal,'clip-caption',retryCurrent,{recovery:true});return publishResult(response,requestId,retryCurrent)};
          result=await Promise.race([retryWork(),interrupted]);
          if(!retryCurrent())throw new DOMException('Clip caption retry cancelled.','AbortError');
        }finally{clearTimeout(timer);a.signal.removeEventListener('abort',cancel);child.signal.removeEventListener('abort',onAbort)}
      }
      if(!result)result=await publishResult(data,requestId,current);
      c.status(result.text?'Caption written from the clip\'s sound.':recognitionPublished?'No caption could be written. The clip\'s transcript remains available.':'No caption could be written. Original clip caption kept.');
    }catch(error){
      if(ctx===c&&enabled&&v===generation&&c.current())c.status(error instanceof CommentaryUnavailableError||error instanceof CommentaryRoomDayLimitError?error.message:recognitionPublished?'Caption writing unavailable. The clip\'s transcript remains available.':'Caption writing unavailable. Original caption and clip are ready.');
    }finally{
      if(abort===a){abort=undefined;activeJob=undefined}
      if(ctx===c&&enabled&&v===generation)void run();
    }
  }
  return {
    attach(c:Context){invalidate();ctx=c;enabled=false;c.status(c.available?'Written clip captions are off.':'Written clip captions unavailable.')},
    enable(on:boolean){invalidate();enabled=on&&!!ctx&&(ctx.available||!!ctx.publishRecognition);ctx?.status(enabled?(ctx.available?'New clips will get a transcript and a written caption.':'New clips can get a transcript; written captions are unavailable.'):'Clip transcripts and written captions are off.')},
    enqueue(card:ClipCard,focus?:ClipAudioFocus){
      const c=ctx,v=generation,initialPending=pending;if(!c||!enabled)return;
      const sourceCurrent=c.current();if(ctx!==c||!enabled||generation!==v||pending!==initialPending)return;
      if(!sourceCurrent){if(pending===initialPending)pending=undefined;return}
      // Malformed focus is rejected, rather than silently promoted or sampled as a regular clip.
      if(focus!==undefined&&(!focus||!validFocus(focus,card)))return;
      const job:CaptionJob={card,clipId:card.clipId,signature:card.signature,focus:focus?{startMs:focus.startMs,endMs:focus.endMs}:undefined};
      const prior=pending;
      if(prior){const priorLive=live(prior,c,v);if(ctx!==c||generation!==v||pending!==prior)return;if(!priorLive)pending=undefined}
      if(ctx!==c||generation!==v)return;
      const checkedPending=pending;if(!live(job,c,v)||pending!==checkedPending)return;
      if((activeJob&&sameJob(activeJob,job))||(pending&&sameJob(pending,job)))return;
      // First valid focused pending work is protected until it starts. Regular
      // work is still latest-wins; a focused arrival replaces a regular one.
      if(pending?.focus)return;
      pending=job;void run();
    },
    resetSource(){invalidate()},
    detach(){invalidate();ctx=undefined;enabled=false},
  };
}
