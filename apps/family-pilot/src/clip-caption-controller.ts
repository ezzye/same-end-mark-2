import {randomKey} from './authority';
import {decodeClipAudio,type ClipAudioFocus} from './clip-audio';
import {acquireLocalSpeechLease,localTranscriberPrepared} from './local-transcriber';
import {signClipAudioProof} from './clip-caption-room';
import {validateCommentaryResult,type CommentaryResult} from './commentary-contract';
import type {ClipAudioProof} from './clip-caption-contract';
import type {ClipCard} from './clip-contract';

type CaptionJob={card:ClipCard;clipId:string;signature:string;focus?:ClipAudioFocus};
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
  request:(body:unknown,signal:AbortSignal,purpose:'clip-caption')=>Promise<unknown>;
  publish:(card:ClipCard,result:CommentaryResult,proofs:ClipAudioProof[],current:()=>boolean)=>Promise<unknown>;
  status:(text:string)=>void;
};

/** Optional background work. Publishing the clip never waits for decoding, speech or AI. */
export function createClipCaptionController(){
  let ctx:Context|undefined,enabled=false,generation=0,pending:CaptionJob|undefined,activeJob:CaptionJob|undefined,abort:AbortController|undefined;
  const invalidate=()=>{generation++;pending=undefined;abort?.abort();abort=undefined;activeJob=undefined};
  async function run(){
    const c=ctx,job=pending;if(!c||!enabled||!job||abort||!c.current())return;
    const {card,signature,focus}=job;
    pending=undefined;activeJob=job;const v=generation,a=abort=new AbortController();
    const current=()=>ctx===c&&enabled&&v===generation&&!a.signal.aborted&&c.current()&&card.expiresAtMs>Date.now()&&card.signature===signature&&c.card(card.clipId)?.signature===signature;
    const check=()=>{if(!current())throw new DOMException('Clip caption cancelled.','AbortError')};
    let lease:ReturnType<typeof acquireLocalSpeechLease>|undefined;
    try{
      check();if(!localTranscriberPrepared())throw Error('Prepare English model before captioning.');
      c.status('Reading this clip’s sampled audio locally…');
      const input=await c.read(card.clipId,a.signal);check();
      if(input.card.signature!==signature)throw Error('Clip changed.');
      const windows=await decodeClipAudio(card,input.parts,a.signal,focus);check();
      if(!windows.length){c.status('No usable speech sample. Original clip caption kept.');return}
      lease=acquireLocalSpeechLease('clip',{signal:a.signal});await lease.ready;check();
      const proofs:ClipAudioProof[]=[];
      for(const window of windows){
        check();
        const result=await new Promise<import('./shared-speech-worker').SpeechResult>((resolve,reject)=>lease!.submit(window.pcm,{result:resolve,error:reject}));check();
        // No substitute live transcript: these words came from this completed clip's decoded sample.
        const words=result.segments.map(segment=>segment.text.trim()).filter(Boolean).join(' ').trim();
        if(!words||words.length>350||new TextEncoder().encode(words).length>500)continue;
        const proof=await signClipAudioProof({type:'clip-audio-transcript',version:'semk2-clip-audio/1',roomId:c.roomId,sourceKey:c.sourceKey,clipId:card.clipId,manifestSha256:card.manifest.sha256,durationMs:card.durationMs,sampleStartMs:window.startMs,sampleEndMs:window.endMs,id:randomKey(),revision:0,text:words},c.privateKey,card,current);check();
        if(proof)proofs.push(proof);
      }
      lease.release();lease=undefined;check();
      if(!proofs.length){c.status('No usable speech sample. Original clip caption kept.');return}
      c.status('Caption queued from this clip’s sampled speech…');
      const requestId=randomKey();
      const data=await c.request({roomId:c.roomId,sourceKey:c.sourceKey,requestId,purpose:'clip-caption',transcripts:proofs},a.signal,'clip-caption') as any;check();
      if(!data||Object.keys(data).sort().join(',')!=='requestId,result'||data.requestId!==requestId)throw Error('Invalid caption response.');
      const result=validateCommentaryResult(data.result,proofs,'clip-caption');check();
      if(result.text)await c.publish(card,result,proofs,current);check();
      c.status(result.text?'AI description added from sampled clip audio. It can be wrong.':'No supported AI description. Original clip caption kept.');
    }catch{
      if(ctx===c&&enabled&&v===generation&&c.current())c.status('AI clip description unavailable. Original caption and clip are ready.');
    }finally{
      lease?.release();if(abort===a){abort=undefined;activeJob=undefined}
      if(ctx===c&&enabled&&v===generation)void run();
    }
  }
  return {
    attach(c:Context){invalidate();ctx=c;enabled=false;c.status(c.available?'AI clip descriptions are off.':'AI clip descriptions unavailable.')},
    enable(on:boolean){invalidate();enabled=on&&!!ctx?.available;ctx?.status(enabled?'New clips will be described from sampled audio.':'AI clip descriptions are off.')},
    enqueue(card:ClipCard,focus?:ClipAudioFocus){if(!enabled||!ctx?.current())return;const job:CaptionJob={card,clipId:card.clipId,signature:card.signature,focus:focus?{startMs:focus.startMs,endMs:focus.endMs}:undefined};if((activeJob&&sameJob(activeJob,job))||(pending&&sameJob(pending,job)))return;pending=job;void run()},
    resetSource(){invalidate()},
    detach(){invalidate();ctx=undefined;enabled=false},
  };
}
