/** Selects a visible video without scrolling or turning a reading gesture into a manual play. */
export type FocusCandidate={id:string;top:number;bottom:number;visibleFraction?:number};
type Options={apply:(id:string|undefined,deliberate:boolean)=>void;isHeld?:()=>boolean;now?:()=>number;setTimer?:(fn:()=>void,ms:number)=>unknown;clearTimer?:(id:unknown)=>void};
export function createStreamVideoFocus(options:Options){
 const now=options.now??(()=>performance.now()),set=options.setTimer??((f,ms)=>setTimeout(f,ms)),clear=options.clearTimer??(id=>clearTimeout(id as ReturnType<typeof setTimeout>));
 let current:string|undefined,proposed:string|undefined,proposalDeliberate=false,timer:unknown,armed=false,latest:FocusCandidate[]=[],bounds={top:0,bottom:0},blocked=false;
 function cancel(){if(armed){clear(timer);armed=false;timer=undefined}}
 function score(c:FocusCandidate){
  const height=c.bottom-c.top,view=bounds.bottom-bounds.top;
  if(!Number.isFinite(height)||!Number.isFinite(view)||height<=0||view<=0)return 0;
  const vertical=Math.max(0,Math.min(c.bottom,bounds.bottom)-Math.max(c.top,bounds.top))/Math.min(height,view);
  if(c.visibleFraction===undefined)return vertical;
  return Number.isFinite(c.visibleFraction)?Math.min(vertical,Math.max(0,Math.min(1,c.visibleFraction))):0;
 }
 function apply(id:string|undefined,deliberate=false){if(current===id)return;current=id;options.apply(id,deliberate)}
 function run(deliberate:boolean){
  if(blocked)return;
  const existing=latest.find(x=>x.id===current),existingScore=existing?score(existing):0;
  if(current&&existingScore<.2)apply(undefined,deliberate);
  const middle=(bounds.top+bounds.bottom)/2;
  const candidates=latest.filter(c=>score(c)>=.55).sort((a,b)=>{const x=Math.abs((a.top+a.bottom)/2-middle),y=Math.abs((b.top+b.bottom)/2-middle);return x-y||a.id.localeCompare(b.id)});
  const best=candidates[0],keep=current&&existingScore>=.35&&(!best||score(best)-existingScore<.2);
  const next=keep?current:best?.id;
  if(next===current){cancel();proposed=undefined;return}
  if(armed&&proposed===next){proposalDeliberate||=deliberate;return}cancel();proposed=next;proposalDeliberate=deliberate;armed=true;
  timer=set(()=>{armed=false;timer=undefined;const wanted=proposed;proposed=undefined;const found=latest.find(c=>c.id===wanted);if(blocked||options.isHeld?.())return;if(wanted&&found&&score(found)>=.55)apply(wanted,proposalDeliberate);else if(!wanted)apply(undefined,proposalDeliberate);},300);
 }
 return {adopt(id:string|undefined){cancel();current=id},update(candidates:FocusCandidate[],viewport:{top:number;bottom:number},hold=false,deliberate=false){latest=candidates.slice(0,256);bounds=viewport;blocked=hold;if(hold){cancel();return}run(deliberate)},clear(){cancel();latest=[];blocked=false;proposed=undefined;apply(undefined)},get current(){return current}};
}
