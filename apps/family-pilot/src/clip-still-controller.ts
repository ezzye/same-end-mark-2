import {extractClipStill} from './clip-still-source';
import type {ClipCard} from './clip-contract';
import type {ClipStill} from './clip-still-source';
import type {ClipFocus} from './clip-focus';

type Context={
 current:()=>boolean;card:(id:string)=>ClipCard|undefined;
 read:(id:string,signal:AbortSignal)=>Promise<{card:ClipCard;parts:Uint8Array[]}>;
 publish:(card:ClipCard,still:ClipStill,signal:AbortSignal,current:()=>boolean)=>Promise<unknown>;
 status:(text:string)=>void;
};

/** Optional enrichment of new, completed clips; it never delays clip publication. */
export function createClipStillController(){
 let ctx:Context|undefined,enabled=false,generation=0,pending:{card:ClipCard;signature:string;focus?:ClipFocus}|undefined,abort:AbortController|undefined;
 function invalidate(){generation++;pending=undefined;abort?.abort();abort=undefined}
 async function run(){
  const c=ctx,job=pending;if(!c||!enabled||!job||abort||!c.current())return;
  const {card,signature,focus}=job;
  pending=undefined;const v=generation,a=abort=new AbortController();
  const current=()=>ctx===c&&enabled&&generation===v&&!a.signal.aborted&&c.current()&&card.expiresAtMs>Date.now()&&card.signature===signature&&c.card(card.clipId)?.signature===signature;
  const check=()=>{if(!current())throw new DOMException('Clip picture cancelled.','AbortError')};
  try{
   check();c.status('Making a picture from this recorded clip…');
   const input=await c.read(card.clipId,a.signal);check();
   if(input.card.signature!==signature)throw Error('Clip changed.');
   const still=await extractClipStill(card,input.parts,a.signal,focus);check();
   await c.publish(card,still,a.signal,current);check();
   c.status('A picture from the clip is available to the room.');
  }catch{if(ctx===c&&enabled&&generation===v&&c.current())c.status('Picture unavailable. The clip and its caption are still ready.')}
  finally{if(abort===a)abort=undefined;if(ctx===c&&enabled&&generation===v)void run()}
 }
 return {
  attach(c:Context){invalidate();ctx=c;enabled=false;c.status('Clip pictures are off.')},
  enable(on:boolean){invalidate();enabled=on;ctx?.status(on?'Pictures will be made from new recorded clips.':'Clip pictures are off.')},
  enqueue(card:ClipCard,focus?:ClipFocus){if(enabled&&ctx?.current()){pending={card,signature:card.signature,focus:focus && {startMs:focus.startMs,endMs:focus.endMs}};void run()}},
  resetSource:invalidate,
  detach(){invalidate();ctx=undefined;enabled=false},
 };
}
