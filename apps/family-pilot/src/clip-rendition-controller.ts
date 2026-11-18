import type {ClipCard} from './clip-contract';
import type {ExperimentResult} from './clip-rendition-experiment';
import type {MediaInput} from './contracts';
import type {VideoLadderProfile} from './media-ladder-import';
type LadderResult={available:true;renditions:{objects:MediaInput[];durationMs:number;profile:VideoLadderProfile}[]};

type Input={card:ClipCard;parts:Uint8Array[];manifestBytes:Uint8Array};
type Context={
 limits?:{bytes:number;durationMs:number;objects:number};current:()=>boolean;card:(id:string)=>ClipCard|undefined;read:(id:string,signal:AbortSignal)=>Promise<Input>;
 convert:(input:{parent:ClipCard;parts:readonly Uint8Array[];manifestBytes:Uint8Array;signal:AbortSignal;current:()=>boolean})=>Promise<ExperimentResult|LadderResult>;
 publish:(parent:ClipCard,objects:MediaInput[],durationMs:number,signal:AbortSignal,current:()=>boolean,profile?:VideoLadderProfile)=>Promise<unknown>;
};
/** Optional work: one active conversion and only the newest waiting moment.
 * It never blocks publication of the original or retries a poisoned encoder.
 */
export function createClipRenditionController(now:()=>number=()=>performance.now()){
 let ctx:Context|undefined,generation=0,pending:ClipCard|undefined,active:AbortController|undefined;
 let held=false,disabled=false,lastStart=-Infinity,timer:ReturnType<typeof setTimeout>|undefined;
 function clearTimer(){if(timer!==undefined)clearTimeout(timer);timer=undefined}
 function invalidate(){generation++;pending=undefined;clearTimer();active?.abort()}
 function schedule(ms:number){if(timer!==undefined)return;timer=setTimeout(()=>{timer=undefined;void run()},ms)}
 async function run(){
  const c=ctx,card=pending;if(!c||disabled||held||!card||active||!c.current())return;
  if(card.expiresAtMs<=Date.now()||c.card(card.clipId)?.signature!==card.signature){pending=undefined;return}
  const at=now();if(!Number.isFinite(at)||at<lastStart){pending=undefined;return}
  if(at-lastStart<60000){schedule(Math.min(60000,Math.max(1,60000-at+lastStart)));return}
  pending=undefined;
  const limits=c.limits??{durationMs:40300,bytes:3*1024*1024,objects:24};
  if(card.durationMs>limits.durationMs||card.totalBytes+card.manifest.lengthBytes>limits.bytes||card.objectCount>limits.objects)return;
  const v=generation,a=active=new AbortController();lastStart=at;
  const current=()=>ctx===c&&v===generation&&!held&&!a.signal.aborted&&c.current()&&card.expiresAtMs>Date.now()&&c.card(card.clipId)?.signature===card.signature;
  try{
   const input=await c.read(card.clipId,a.signal);if(!current()||input.card.signature!==card.signature)return;
   const result=await c.convert({parent:card,parts:input.parts,manifestBytes:input.manifestBytes,signal:a.signal,current});
   if(!result.available){
    if(['disabled','worker-unsettled','worker-timeout','cancel-unsettled','worker-failed','invalid-result','teardown-failed'].includes(result.reason)){disabled=true;pending=undefined;clearTimer()}
    return;
   }
   if('renditions' in result){for(const child of result.renditions){if(!current())break;await c.publish(card,child.objects,child.durationMs,a.signal,current,child.profile)}}
   else if(current())await c.publish(card,result.objects,result.durationMs,a.signal,current);
  }catch{/* Optional preparation cannot undo an already published original. */}
  finally{if(active===a)active=undefined;if(ctx&&!disabled)void run()}
 }
 return {
  attach(c:Context){invalidate();ctx=c;held=false},
  enqueue(card:ClipCard){if(ctx?.current()&&!disabled){pending=card;void run()}},
  setHeld(value:boolean){if(held===value)return;held=value;if(value){clearTimer();active?.abort()}else void run()},
  resetSource:invalidate,
  detach(){invalidate();ctx=undefined;held=false},
 };
}
