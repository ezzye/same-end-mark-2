import {extractClipStill} from './clip-still-source';
import type {ClipCard} from './clip-contract';
import type {ClipStill} from './clip-still-source';
import type {ClipFocus} from './clip-focus';

type Context={
 reservePicture?:import('./moment-picture-budget').ReserveMomentPicture;
 current:()=>boolean;card:(id:string)=>ClipCard|undefined;
 read:(id:string,signal:AbortSignal)=>Promise<{card:ClipCard;parts:Uint8Array[]}>;
 publish:(card:ClipCard,still:ClipStill,signal:AbortSignal,current:()=>boolean,isExtra?:boolean)=>Promise<unknown>;
 status:(text:string)=>void;
};

/** Optional enrichment of new, completed clips; it never delays clip publication. */
export function createClipStillController(){
 let ctx:Context|undefined,enabled=false,generation=0,pending:{card:ClipCard;signature:string;focus?:ClipFocus}[]=[],abort:AbortController|undefined;
 function invalidate(){generation++;pending=[];abort?.abort()}
 async function run(){
  const c=ctx;if(!c||!enabled||!pending.length||abort||!c.current())return;
  const job=pending.shift()!;
  const {card,signature,focus}=job;
  const v=generation,a=abort=new AbortController();
  const current=()=>ctx===c&&enabled&&generation===v&&!a.signal.aborted&&c.current()&&card.expiresAtMs>Date.now()&&card.signature===signature&&c.card(card.clipId)?.signature===signature;
  const check=()=>{if(!current())throw new DOMException('Clip picture cancelled.','AbortError')};
  let finish:((published:boolean)=>void)|undefined;
  let published=false;
  try{
   finish=c.reservePicture?.();
   if(c.reservePicture&&!finish)return;
   check();c.status('Making a picture from this recorded clip…');
   const input=await c.read(card.clipId,a.signal);check();
   if(input.card.signature!==signature)throw Error('Clip changed.');
   const still=await extractClipStill(card,input.parts,a.signal,focus);check();
   await c.publish(card,still,a.signal,current);published=true;check();
   c.status('A picture from the clip is available to the room.');
   // Choose a distant point from the actual first decoded sample, not a claim
   // about the significance of the action. Both reads share verified clip parts.
   const target=Math.max(0,Math.min(card.durationMs-1,Math.floor(card.durationMs*(still.atMs<card.durationMs/2?0.8:0.2))));
   if(!c.reservePicture&&card.durationMs>1){
    const start=Math.min(target,card.durationMs-1),end=Math.min(card.durationMs,start+1);
    try{const second=await extractClipStill(card,input.parts,a.signal,{startMs:start,endMs:end});check();
     if(second.atMs!==still.atMs){await c.publish(card,second,a.signal,current,true);check();c.status('Two pictures from the clip are available to the room.');}
    }catch{check() /* The first picture remains available when the second fails. */}
   }

  }catch{if(ctx===c&&enabled&&generation===v&&c.current())c.status('Picture unavailable. The clip and its caption are still ready.')}
  finally{finish?.(published);if(abort===a)abort=undefined;if(ctx&&enabled)void run()}
 }
 return {
  attach(c:Context){invalidate();ctx=c;enabled=false;c.status('Clip pictures are off.')},
  enable(on:boolean){invalidate();enabled=on;ctx?.status(on?'Pictures will be made from new recorded clips.':'Clip pictures are off.')},
  enqueue(card:ClipCard,focus?:ClipFocus){if(enabled&&ctx?.current()){pending=pending.filter(item=>item.card.clipId!==card.clipId);if(pending.length>=4)pending.shift();pending.push({card,signature:card.signature,focus:focus && {startMs:focus.startMs,endMs:focus.endMs}});void run()}},
  resetSource:invalidate,
  detach(){invalidate();ctx=undefined;enabled=false},
 };
}
