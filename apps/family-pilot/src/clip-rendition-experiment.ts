import {validateClipCard,type ClipCard} from './clip-contract';
import type {MediaInput} from './contracts';

const INPUT_LIMIT=3*1024*1024, OUTPUT_LIMIT=2*1024*1024-65536;
const WORK_MS=20000, CANCEL_MS=1000, CHECK_MS=100;
let active=false,disabled=false;
export const RENDITION_FAILURE_PHASES=['manifest','media','prepare','convert','inspect','audio','remux','benefit','cleanup'] as const;
export type RenditionFailurePhase=typeof RENDITION_FAILURE_PHASES[number];
export type ExperimentResult={available:false;reason:string;failurePhase?:RenditionFailurePhase}|{available:true;objects:MediaInput[];durationMs:number};
const failurePhase=(value:unknown):RenditionFailurePhase|undefined=>typeof value==='string'&&RENDITION_FAILURE_PHASES.includes(value as RenditionFailurePhase)?value as RenditionFailurePhase:undefined;
type WorkerLike=Pick<Worker,'postMessage'|'terminate'|'addEventListener'|'removeEventListener'>;
type Timers={setTimeout:typeof setTimeout;clearTimeout:typeof clearTimeout;setInterval:typeof setInterval;clearInterval:typeof clearInterval};
// Window methods cannot receive this options record as their `this` value.
const timers:Timers={
 setTimeout:(...args)=>setTimeout(...args),clearTimeout:(...args)=>clearTimeout(...args),
 setInterval:(...args)=>setInterval(...args),clearInterval:(...args)=>clearInterval(...args)
};
const arrayLength=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype),'length')!.get!;
const arrayBuffer=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype),'buffer')!.get!;
const bufferLength=Object.getOwnPropertyDescriptor(ArrayBuffer.prototype,'byteLength')!.get!;
function copyBytes(bytes:Uint8Array,limit:number){
 if(!(bytes instanceof Uint8Array))throw Error('invalid bytes');
 const length=arrayLength.call(bytes);if(!Number.isSafeInteger(length)||length<1||length>limit)throw Error('invalid length');
 bufferLength.call(arrayBuffer.call(bytes)); // Reject shared and proxy-backed buffers.
 const copy=new Uint8Array(length);Uint8Array.prototype.set.call(copy,bytes);return copy;
}
function validOutput(value:any,parent:ClipCard):value is {objects:MediaInput[];durationMs:number}{
 if(!value||!Array.isArray(value.objects)||value.objects.length<2||value.objects.length>24||!Number.isSafeInteger(value.durationMs)||value.durationMs<1||Math.abs(value.durationMs-parent.durationMs)>250)return false;
 let size=0,end=0,mime='',config='';
 for(let i=0;i<value.objects.length;i++){
  const o=value.objects[i];if(!o||!(o.bytes instanceof Uint8Array)||!o.bytes.byteLength||!Number.isSafeInteger(o.sequence)||o.sequence!==i||o.track!=='muxed'||o.kind!==(i?'media':'init')||!Number.isSafeInteger(o.mediaStartMs)||!Number.isSafeInteger(o.durationMs)||o.mediaStartMs<0||o.durationMs<(i?1:0)||typeof o.mime!=='string'||!/^video\/mp4;\s*codecs="avc1\.[0-9a-fA-F]{6}(?:,\s*mp4a\.40\.2)?"$/.test(o.mime)||typeof o.codecConfigId!=='string'||!o.codecConfigId||o.codecConfigId.length>128)return false;
  size+=o.bytes.byteLength;if(size>OUTPUT_LIMIT)return false;
  if(!i){if(o.mediaStartMs!==0||o.durationMs!==0)return false;mime=o.mime;config=o.codecConfigId}
  else{if(o.mime!==mime||o.codecConfigId!==config||Math.abs(o.mediaStartMs-end)>100)return false;end=o.mediaStartMs+o.durationMs}
 }
 return Math.abs(end-value.durationMs)<=100&&size+65536<parent.totalBytes+parent.manifest.lengthBytes;
}
/** Isolated candidate only. A trusted factory creates one dedicated worker. */
export function createClipRenditionExperiment(factory:()=>WorkerLike,options:{now?:()=>number;timers?:Timers}={}){
 const now=options.now??Date.now,clock=options.timers??timers;
 return {
  async convert(input:{parent:ClipCard;manifestBytes:Uint8Array;parts:readonly Uint8Array[];signal:AbortSignal;current:()=>boolean}):Promise<ExperimentResult>{
   if(disabled)return {available:false,reason:'disabled'};
   if(active)return {available:false,reason:'busy'};
   active=true;
   let worker:WorkerLike|undefined,deadline:ReturnType<typeof setTimeout>|undefined,cancelDeadline:ReturnType<typeof setTimeout>|undefined,watch:ReturnType<typeof setInterval>|undefined;
   let onMessage:(event:MessageEvent)=>void=()=>{},onError:()=>void=()=>{},onAbort:()=>void=()=>{};
   let settled=false,cancelling=false,factoryStarted=false,resolveResult!:(result:ExperimentResult)=>void;
   const result=new Promise<ExperimentResult>(resolve=>{resolveResult=resolve});
   const safeCurrent=()=>{try{return input.current()&&now()<parent.expiresAtMs}catch{return false}};
   let parent:ClipCard;
   const finish=(result:ExperimentResult,disable=false)=>{
    if(settled)return;settled=true;if(disable)disabled=true;
    try {
     if(deadline!==undefined)clock.clearTimeout(deadline);if(cancelDeadline!==undefined)clock.clearTimeout(cancelDeadline);if(watch!==undefined)clock.clearInterval(watch);
     input?.signal?.removeEventListener('abort',onAbort);
     if(worker){worker.removeEventListener('message',onMessage as EventListener);worker.removeEventListener('error',onError as EventListener);worker.removeEventListener('messageerror',onError as EventListener)}
    }catch{disabled=true;result={available:false,reason:'teardown-failed'}}
    finally {
     try{worker?.terminate()}catch{disabled=true;result={available:false,reason:'teardown-failed'}}
     active=false;resolveResult(result);
    }
   };
   const cancel=(reason:string)=>{
    if(settled||cancelling)return;cancelling=true;
    if(!worker){finish({available:false,reason});return}
    try{worker.postMessage({type:'cancel'})}catch{finish({available:false,reason},true);return}
    cancelDeadline=clock.setTimeout(()=>finish({available:false,reason:'cancel-unsettled'},true),CANCEL_MS);
   };
   try{
    if(!input||!input.signal||typeof input.current!=='function'||input.signal.aborted){finish({available:false,reason:'cancelled'});return result}
    parent=structuredClone(input.parent);validateClipCard(parent,parent.roomId,parent.sourceKey,now());
    if(parent.durationMs>40300||parent.totalBytes+parent.manifest.lengthBytes>INPUT_LIMIT||parent.objectCount>24||!Array.isArray(input.parts)||input.parts.length!==parent.objectCount||!safeCurrent())throw Error('invalid input');
    const manifest=copyBytes(input.manifestBytes,parent.manifest.lengthBytes);if(manifest.length!==parent.manifest.lengthBytes)throw Error('invalid manifest');
    let size=0;const parts=input.parts.map(part=>{const copy=copyBytes(part,INPUT_LIMIT);size+=copy.length;if(size>parent.totalBytes)throw Error('invalid parts');return copy});
    if(size!==parent.totalBytes||!safeCurrent()||input.signal.aborted){finish({available:false,reason:'cancelled'});return result}
    factoryStarted=true;worker=factory();
    onMessage=(event:MessageEvent)=>{
     if(settled)return;const msg=event.data;
     if(msg?.type==='fatal'){const phase=failurePhase(msg.failurePhase);finish({available:false,reason:'worker-unsettled',...(phase?{failurePhase:phase}:{})},true);return}
     if(cancelling){if(msg?.type==='cancelled')finish({available:false,reason:'cancelled'});return}
     if(!safeCurrent()||input.signal.aborted){cancel('cancelled');return}
     if(msg?.type==='unavailable'){const phase=failurePhase(msg.failurePhase);finish({available:false,reason:'unavailable',...(phase?{failurePhase:phase}:{})});return}
     try{
      if(msg?.type!=='result'||!validOutput(msg,parent)){finish({available:false,reason:'invalid-result'},true);return}
      finish({available:true,objects:msg.objects,durationMs:msg.durationMs});
     }catch{finish({available:false,reason:'invalid-result'},true)}
    };
    onError=()=>finish({available:false,reason:'worker-failed'},true);
    onAbort=()=>cancel('cancelled');
    worker.addEventListener('message',onMessage as EventListener);worker.addEventListener('error',onError as EventListener);worker.addEventListener('messageerror',onError as EventListener);
    input.signal.addEventListener('abort',onAbort,{once:true});
    deadline=clock.setTimeout(()=>finish({available:false,reason:'worker-timeout'},true),WORK_MS);
    watch=clock.setInterval(()=>{if(!safeCurrent()||input.signal.aborted)cancel('cancelled')},CHECK_MS);
    if(input.signal.aborted||!safeCurrent()){cancel('cancelled');return result}
    worker.postMessage({type:'convert',parent,manifest,parts},[manifest.buffer as ArrayBuffer,...parts.map(p=>p.buffer as ArrayBuffer)]);
   }catch{finish({available:false,reason:'unavailable'},factoryStarted)}
   return result;
  }
 };
}
