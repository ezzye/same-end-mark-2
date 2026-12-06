import type {SpeechResult} from './shared-speech-worker';

export type ProgrammeTranscriptionConfig = {available:true; url:string; maxDurationMs:number};
export type ProgrammeSpeechResult = SpeechResult & {recogniser?:'openai'; timing?:'window'};
export type Recognise = (pcm:Float32Array, signal:AbortSignal) => Promise<ProgrammeSpeechResult>;
const RATE = 16_000;
const NETWORK_TIMEOUT_MS = 10_000;

export function programmeTranscriptionConfig(value:unknown, aiUrl:string|undefined, pageOrigin:string):ProgrammeTranscriptionConfig|undefined {
 if (!value || typeof value!=='object')return;
 const {available,url,maxDurationMs}=value as Record<string,unknown>;
 if(available!==true || typeof url!=='string' || !Number.isSafeInteger(maxDurationMs) || Number(maxDurationMs)<3000 || Number(maxDurationMs)>15000)return;
 try{
  const endpoint=new URL(url);
  const aiOrigin=aiUrl?new URL(aiUrl,pageOrigin).origin:undefined;
  if(endpoint.pathname!=='/api/transcription'||endpoint.search||endpoint.hash||endpoint.username||endpoint.password)return;
  if(endpoint.origin!==pageOrigin && (endpoint.protocol!=='https:'||endpoint.origin!==aiOrigin))return;
  return {available,url:endpoint.href,maxDurationMs:Number(maxDurationMs)};
 }catch{return}
}

function wav(pcm:Float32Array):ArrayBuffer {
 const bytes=new ArrayBuffer(44+2*pcm.length), view=new DataView(bytes);
 const tag=(offset:number,value:string)=>{for(let i=0;i<value.length;i++)view.setUint8(offset+i,value.charCodeAt(i))};
 tag(0,'RIFF');view.setUint32(4,bytes.byteLength-8,true);tag(8,'WAVE');tag(12,'fmt ');view.setUint32(16,16,true);
 view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,RATE,true);view.setUint32(28,RATE*2,true);
 view.setUint16(32,2,true);view.setUint16(34,16,true);tag(36,'data');view.setUint32(40,bytes.byteLength-44,true);
 for(let i=0;i<pcm.length;i++)view.setInt16(44+i*2,Math.round(pcm[i]*(pcm[i]<0?32768:32767)),true);
 return bytes;
}

function responseSpeech(value:unknown,requestId:string,duration:number):ProgrammeSpeechResult {
 if(!value||typeof value!=='object')throw Error('Invalid hosted speech result.');
 const {requestId:id,text,model,words}=value as Record<string,unknown>;
 if(id!==requestId||typeof text!=='string'||text.length>500||typeof model!=='string'||!model)throw Error('Invalid hosted speech result.');
 const base={recogniser:'openai' as const,omittedSegments:0,adjustedSegments:0};
 if(!text.trim())return {...base,segments:[]};
 // Only use actual offsets that account for the complete result. The fallback
 // bounds are the captured audio itself, with no inferred word positions.
 if(Array.isArray(words)&&words.length>0&&words.length<=150){
  let startMs:number|undefined,endMs=0;
  let valid=true;
  const spoken:string[]=[];
  for(const word of words){
   if(!word||typeof word.text!=='string'||!word.text.trim()||typeof word.startMs!=='number'||typeof word.endMs!=='number'||
      !Number.isFinite(word.startMs)||!Number.isFinite(word.endMs)||word.startMs<endMs||word.endMs<=word.startMs||word.endMs>duration){valid=false;break}
   startMs??=word.startMs;endMs=word.endMs;spoken.push(word.text);
  }
  const normal=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
  if(valid&&startMs!==undefined&&normal(spoken.join(' '))===normal(text))
   return {...base,segments:[{text:text.trim(),startMs,endMs}]};
 }
 return {...base,timing:'window',segments:[{text:text.trim(),startMs:0,endMs:duration}]};
}

class HostedSpeechError extends Error {
 constructor(readonly status:number,readonly retryAfter:number){super('Hosted transcription unavailable.')}
}

export function requestProgrammeSpeech(endpoint:ProgrammeTranscriptionConfig, host:{roomId:string;sourceKey:string;token:string},
 requestId:()=>string, request=fetch):Recognise {
 return async(pcm,signal)=>{
  signal.throwIfAborted();
  const duration=pcm.length/(RATE/1000);
  if(duration>endpoint.maxDurationMs)throw Error('Hosted transcription window exceeds its allowance.');
  const id=requestId();
  const response=await request(endpoint.url,{method:'POST',headers:{
   Authorization:'Bearer '+host.token,'Content-Type':'audio/wav','X-Room-Id':host.roomId,'X-Source-Key':host.sourceKey,'X-Request-Id':id,
  },
   body:wav(pcm),signal,credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'});
  if(!response.ok)throw new HostedSpeechError(response.status,Number(response.headers.get('Retry-After')));
  const result=await responseSpeech(await response.json(),id,duration);
  signal.throwIfAborted();
  return result;
 };
}

type Job = {pcm:Float32Array; local:Recognise; result:(result:ProgrammeSpeechResult)=>void; error:(error:Error)=>void};
const cancelled = () => new DOMException('Transcription cancelled.','AbortError');

/** Keep one shared-host request active and at most one new window waiting. */
export function createProgrammeRecognizer(options:{
 hosted:Recognise; state:(state:string)=>void; signal?:AbortSignal; now?:()=>number; timeoutMs?:number;
}) {
 const now=options.now??(()=>performance.now());
 let active:AbortController|undefined, pending:Job|undefined, stopped=false, retryAt=0, failures=0;
 async function pump(){
  if(stopped||active||!pending)return;
  const job=pending;pending=undefined;
  const controller=active=new AbortController();
  try{
   let result:ProgrammeSpeechResult|undefined;
   if(now()>=retryAt){
    const hosted=new AbortController(), cancel=()=>hosted.abort();
    controller.signal.addEventListener('abort',cancel,{once:true});
    let timer:ReturnType<typeof setTimeout>|undefined, rejectTimeout:((error:Error)=>void)|undefined;
    const onCancel=()=>rejectTimeout?.(cancelled());
    const deadline=now()+(options.timeoutMs??NETWORK_TIMEOUT_MS);
    try{
     result=await Promise.race([options.hosted(job.pcm,hosted.signal),new Promise<never>((_,reject)=>{
      rejectTimeout=reject;
      hosted.signal.addEventListener('abort',onCancel,{once:true});
      timer=setTimeout(cancel,Math.max(0,deadline-now()));
     })]);
     if(hosted.signal.aborted||now()>deadline)throw Error('Hosted transcription timed out.');
     retryAt=failures=0;
    }catch(error){
     result=undefined;
     controller.signal.throwIfAborted();
     const status=error instanceof HostedSpeechError?error.status:0;
     const limit=error instanceof HostedSpeechError&&Number.isFinite(error.retryAfter)&&error.retryAfter>0
       ?Math.max(30_000,Math.min(86400,error.retryAfter)*1000):15*60_000;
     const backoff=[30_000,120_000,300_000][Math.min(failures++,2)];
     const delay=status===401?Infinity:status===403?300_000:status===429?limit:backoff;
     retryAt=now()+delay;
    }finally{
     clearTimeout(timer);
     hosted.signal.removeEventListener('abort',onCancel);
     controller.signal.removeEventListener('abort',cancel);
     hosted.abort();
    }
   }
   controller.signal.throwIfAborted();
   options.state(result?'hosted':'local-fallback');
   result??=await job.local(job.pcm,controller.signal);
   if(!stopped)job.result(result);
  }catch(error){
   if(!stopped)job.error(error instanceof Error?error:Error('Programme transcription failed.'));
  }finally{
   if(active===controller)active=undefined;
   void pump();
  }
 }
 function stop(){
  stopped=true;pending=undefined;
  options.signal?.removeEventListener('abort',stop);
  active?.abort();
 }
 if(options.signal?.aborted)stop();
 else options.signal?.addEventListener('abort',stop,{once:true});
 return {
  submit(job:Job){
   if(stopped)return;
   const skipped=pending;pending=job;
   if(skipped)skipped.error(Error('Speech window superseded.'));
   void pump();
  },
  stop,
 };
}
