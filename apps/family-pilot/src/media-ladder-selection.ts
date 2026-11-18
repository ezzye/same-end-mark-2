/** Shared selection rules for finite media representations. A candidate is
 * eligible only after its media-specific signature/manifest validation. */
export type MediaRung={id:string;kind:'video'|'audio'|'image';bytes:number;savedBytes?:number;durationMs?:number;width?:number;height?:number;quality:number;tinyVideo?:boolean;local:boolean;available:boolean;compatible:boolean};
export type MediaPreference='auto'|'less-data'|'best-picture';
export type LadderConditions={preference:MediaPreference;screenWidth:number;screenHeight:number;pixelRatio:number;compactScreen?:boolean;slowConnection?:boolean;bytesPerSecond?:number;audioReserveBytesPerSecond?:number;saveData?:boolean;criticalAudio?:boolean};
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0;
// Saved bytes predict transfer cost; a partial file still needs a reachable holder and final verification.
function remainingBytes(rung:MediaRung):number{
 if(rung.local)return 0;
 const saved=rung.savedBytes;
 return saved!==undefined&&Number.isSafeInteger(saved)&&saved>=0&&saved<=rung.bytes?rung.bytes-saved:rung.bytes;
}
/** Select at the start of a request. The player keeps that asset identity while
 * playing, so resize/throughput fluctuations cannot replace an active file. */
export function selectMediaRung(candidates:readonly MediaRung[],conditions:LadderConditions):MediaRung|undefined{
 const eligible=candidates.filter(c=>c&&typeof c.id==='string'&&c.id.length>0&&finite(c.bytes)&&Number.isSafeInteger(c.bytes)&&Number.isFinite(c.quality)&&c.compatible&&(c.local||c.available));
 if(!eligible.length)return;
 const kind=eligible[0].kind;
 const ordered=eligible.filter(c=>c.kind===kind).sort((a,b)=>a.quality-b.quality||a.bytes-b.bytes||a.id.localeCompare(b.id));
 const local=ordered.filter(c=>c.local);
 const list=local.length?local:ordered;
 const cheapest=list.reduce((a,b)=>remainingBytes(b)<remainingBytes(a)?b:a);
 // Preserve live sound, then honour the viewer's explicit picture choice.
 if(conditions.criticalAudio)return cheapest;
 if(conditions.preference==='best-picture')return ordered[ordered.length-1];
 if(conditions.preference==='less-data')return cheapest;
 // When one partially received file takes fewer remaining bytes than every
 // alternative, finish it before starting a different quality from scratch.
 if(!local.length&&remainingBytes(cheapest)<cheapest.bytes&&list.every(c=>c===cheapest||remainingBytes(c)>remainingBytes(cheapest)))return cheapest;
 const speed=finite(conditions.bytesPerSecond)?Math.max(0,conditions.bytesPerSecond-Math.max(0,conditions.audioReserveBytesPerSecond||0)):undefined;
 if(kind==='video'){
  const largest=ordered[ordered.length-1];
  const slow=conditions.saveData||conditions.slowConnection||speed!==undefined&&finite(largest.durationMs)&&largest.bytes/(largest.durationMs/1000)>speed*0.6;
  if(conditions.compactScreen||slow){
   // A ready tiny copy takes priority even when a high-density phone could fit a larger one.
   const tiny=ordered.filter(rung=>rung.tinyVideo).sort((a,b)=>remainingBytes(a)-remainingBytes(b))[0];
   if(tiny)return tiny;
  }
 }
 if(conditions.saveData)return cheapest;
 const ratio=finite(conditions.pixelRatio)?Math.min(2,conditions.pixelRatio):1;
 const width=finite(conditions.screenWidth)?conditions.screenWidth*ratio:640,height=finite(conditions.screenHeight)?conditions.screenHeight*ratio:360;
 // Large displays start with the original until real delivery evidence warrants a downgrade.
 if(kind==='video'&&!finite(conditions.bytesPerSecond)&&width>=800&&height>=450)return list[list.length-1];
 const coversScreen=kind!=='audio'&&list.some(c=>finite(c.width)&&finite(c.height)&&c.width<=width*1.25&&c.height<=height*1.25&&c.width>=width*0.8&&c.height>=height*0.8);
 const matching=kind==='audio'?list:list.filter(c=>finite(c.width)&&finite(c.height)?c.width<=width*1.25&&c.height<=height*1.25:!coversScreen);
 const sized=matching.length?matching:[list[0]];
 const safe=sized.filter(c=>c.local||speed!==undefined&&(kind==='image'?c.bytes<=speed*2:c.durationMs!==undefined&&finite(c.durationMs)&&c.bytes/(c.durationMs/1000)<=speed*0.6));
 if(safe.length)return safe[safe.length-1];
 // Unknown or weak delivery starts with the least expensive available file.
 return sized.reduce((a,b)=>remainingBytes(b)<remainingBytes(a)?b:a);
}
