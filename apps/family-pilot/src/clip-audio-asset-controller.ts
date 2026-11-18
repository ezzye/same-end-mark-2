import {extractClipAudioAsset} from './clip-audio-asset-source';
import type {ClipCard} from './clip-contract';
type Asset={bytes:Uint8Array;durationMs:number};
type Context={current:()=>boolean;card:(id:string)=>ClipCard|undefined;read:(id:string,signal:AbortSignal)=>Promise<{card:ClipCard;parts:Uint8Array[]}>;publish:(card:ClipCard,asset:Asset,signal:AbortSignal,current:()=>boolean)=>Promise<unknown>;status:(text:string)=>void};
/** One active extraction and up to four waiting clips; never delays video publication. */
export function createClipAudioAssetController(){
 let ctx:Context|undefined,enabled=false,generation=0,pending:ClipCard[]=[],active:AbortController|undefined;
 function invalidate(){generation++;pending=[];active?.abort()}
 async function run(){
  const c=ctx;if(!c||!enabled||!pending.length||active||!c.current())return;
  const card=pending.shift()!;const v=generation,a=active=new AbortController();
  const current=()=>ctx===c&&enabled&&generation===v&&!a.signal.aborted&&c.current()&&card.expiresAtMs>Date.now()&&c.card(card.clipId)?.signature===card.signature;
  const check=()=>{if(!current())throw new DOMException('Clip audio cancelled.','AbortError')};
  try{
   check();c.status('Preparing audio from the recorded clip…');const input=await c.read(card.clipId,a.signal);check();
   if(input.card.signature!==card.signature)throw Error('Clip changed.');
   const asset=await extractClipAudioAsset(card,input.parts,a.signal);check();
   if(!asset){c.status('No sound was shared for this clip.');return}
   await c.publish(card,asset,a.signal,current);check();c.status('Clip audio is available to the room.');
  }catch{if(current())c.status('Clip audio unavailable. The video remains available.')}
  finally{if(active===a)active=undefined;if(ctx&&enabled)void run()}
 }
 return {
  attach(c:Context){invalidate();ctx=c;enabled=false;c.status('Clip audio is off.')},
  enable(on:boolean){invalidate();enabled=on;ctx?.status(on?'Audio will be prepared from new recorded clips.':'Clip audio is off.')},
  enqueue(card:ClipCard){if(enabled&&ctx?.current()){pending=pending.filter(item=>item.clipId!==card.clipId);if(pending.length>=4)pending.shift();pending.push(card);void run()}},
  resetSource:invalidate,
  detach(){invalidate();ctx=undefined;enabled=false},
 };
}
