/** Finite clip controls. Seeking never starts or unmutes media. */
export type ClipIdentity = {kind:'video'|'audio'; id:string; token:number; media:HTMLMediaElement; source:string};
export type MediaControls = {
  range:HTMLInputElement; time:HTMLElement; fullscreen:HTMLButtonElement;
  fullscreenTarget:HTMLElement; document:Document;
  /** Atomically adopt this exact token in coordinator AND owning clip player. */
  promoteManual:(identity:ClipIdentity)=>boolean;
};
const same=(a:ClipIdentity|undefined,b:ClipIdentity|undefined)=>!!a&&!!b&&a.kind===b.kind&&a.id===b.id&&a.token===b.token&&a.media===b.media&&a.source===b.source;
export const formatClipPosition=(seconds:number)=>{const total=Math.max(0,Math.floor(seconds));return `${Math.floor(total/60)}:${String(total%60).padStart(2,'0')}`};

export function createProgrammeMediaControls(o:MediaControls){
 let source:ClipIdentity|undefined,disposed=false,range=o.range;
 let requestGeneration=0,latestRequest:{generation:number;identity:ClipIdentity;state:'pending'|'fulfilled'|'failed';observed:boolean}|undefined,exitPending=false,managedFullscreen=false,reconcileAfterExit=false;
 const mediaEvents=['durationchange','timeupdate','progress','loadedmetadata','emptied','ended'] as const;
 const current=()=>!disposed&&!!source&&source.media.getAttribute('src')===source.source;
 const seekable=()=>{
  if(!current()||!source||!Number.isFinite(source.media.duration)||source.media.duration<=0)return [] as [number,number][];
  const ranges:[number,number][]=[];try{for(let i=0;i<source.media.seekable.length;i++){const start=Math.max(0,source.media.seekable.start(i)),end=Math.min(source.media.duration,source.media.seekable.end(i));if(Number.isFinite(start)&&Number.isFinite(end)&&end>=start)ranges.push([start,end])}}catch{return []}return ranges;
 };
 const supported=()=>!!o.fullscreenTarget.requestFullscreen&&!!o.document.exitFullscreen&&o.document.fullscreenEnabled!==false;
 function refresh(){
  const valid=current(), duration=valid?source!.media.duration:NaN, ranges=seekable(), position=valid&&Number.isFinite(source!.media.currentTime)?source!.media.currentTime:0;
  range.disabled=!valid||!ranges.length; range.min='0';range.max=Number.isFinite(duration)&&duration>0?String(duration):'0';range.step='0.1';
  range.value=String(Math.max(0,Math.min(Number.isFinite(duration)?duration:0,position)));
  range.setAttribute('aria-valuetext',Number.isFinite(duration)&&duration>0?`${formatClipPosition(position)} of ${formatClipPosition(duration)}`:'Position unavailable');
  o.time.textContent=Number.isFinite(duration)&&duration>0?`${formatClipPosition(position)} / ${formatClipPosition(duration)}`:'Position unavailable';
  const full=o.document.fullscreenElement===o.fullscreenTarget;o.fullscreen.hidden=!valid||!supported();o.fullscreen.disabled=o.fullscreen.hidden||exitPending;o.fullscreen.setAttribute('aria-pressed',String(full));o.fullscreen.setAttribute('aria-label',full?'Exit fullscreen':'Enter fullscreen');
 }
 function unbind(){if(source)for(const name of mediaEvents)source.media.removeEventListener(name,refresh);source=undefined;}
 const input=(event:Event)=>{
  // Each source has a distinct range node: queued events on the old node cannot reach the new source.
  if(event.currentTarget!==range||!current()||!source)return;
  const captured={...source},requested=Number(range.value),ranges=seekable();if(!Number.isFinite(requested)||!ranges.length)return;
  let chosen=ranges[0][0],distance=Infinity;for(const [start,end] of ranges){const point=Math.max(start,Math.min(end,requested)),d=Math.abs(point-requested);if(d<distance){chosen=point;distance=d}}
  try{if(!o.promoteManual(captured)||!current()||!same(captured,source))return;captured.media.currentTime=chosen}catch{/* A revoked source or unsupported seek is not a play command. */}finally{refresh()}
 };
 function listenRange(node:HTMLInputElement){node.addEventListener('input',input);node.addEventListener('change',input)}
 function unlistenRange(node:HTMLInputElement){node.removeEventListener('input',input);node.removeEventListener('change',input)}
 function replaceRange(){const old=range,hadFocus=o.document.activeElement===old,next=old.cloneNode(false) as HTMLInputElement;unlistenRange(old);range=next;old.replaceWith(next);listenRange(next);if(hadFocus){try{o.fullscreenTarget.focus({preventScroll:true})}catch{o.fullscreenTarget.focus()}}}
 // The fullscreen element identifies only the container, not which request
 // caused it. A newer valid request owns (or may still claim) that container.
 const currentRequest=()=>!!latestRequest&&latestRequest.state!=='failed'&&current()&&same(latestRequest.identity,source);
 const exitOwned=()=>{
  if(exitPending||o.document.fullscreenElement!==o.fullscreenTarget)return;
  exitPending=true;if(!disposed)refresh();
  try{void Promise.resolve(o.document.exitFullscreen()).then(()=>{exitPending=false;const again=reconcileAfterExit;reconcileAfterExit=false;if(again)reconcileFullscreen();else if(!disposed)refresh()},()=>{exitPending=false;reconcileAfterExit=false;if(!disposed)refresh()})}
  catch{exitPending=false;if(!disposed)refresh()}
 };
 const reconcileFullscreen=()=>{
  if(o.document.fullscreenElement===o.fullscreenTarget&&(disposed||managedFullscreen&&!currentRequest())){if(exitPending)reconcileAfterExit=true;else exitOwned()}
  else if(!disposed)refresh();
 };
 const toggle=()=>{
  if(!current()||!supported()||exitPending)return;
  if(o.document.fullscreenElement===o.fullscreenTarget){managedFullscreen=true;requestGeneration++;latestRequest=undefined;exitOwned();return}
  // Request inside the trusted click stack. Older completions reconcile against
  // the latest request, not the identity captured by the older operation.
  managedFullscreen=true;const request={generation:++requestGeneration,identity:{...source!},state:'pending' as 'pending'|'fulfilled'|'failed',observed:false};latestRequest=request;
  try{const operation=o.fullscreenTarget.requestFullscreen();void Promise.resolve(operation).then(()=>{if(latestRequest===request&&requestGeneration===request.generation)request.state='fulfilled';reconcileFullscreen()},()=>{if(latestRequest===request&&requestGeneration===request.generation)request.state='failed';reconcileFullscreen()})}
  catch{request.state='failed';reconcileFullscreen()}
 };
 const fullscreenChanged=()=>{
  // Escape or another fullscreen owner ends a fulfilled ownership; an older
  // pending request must not later reopen the container under that ownership.
  if(o.document.fullscreenElement===o.fullscreenTarget&&currentRequest()&&latestRequest)latestRequest.observed=true;
  if(o.document.fullscreenElement!==o.fullscreenTarget&&latestRequest&&(latestRequest.state==='fulfilled'||latestRequest.observed)){requestGeneration++;latestRequest=undefined}
  reconcileFullscreen();
 };
 listenRange(range);o.fullscreen.addEventListener('click',toggle);o.document.addEventListener?.('fullscreenchange',fullscreenChanged);
 refresh();
 return {
  setSource(next?:ClipIdentity){unbind();replaceRange();if(next&&next.id&&Number.isSafeInteger(next.token)&&next.source){source={...next};for(const name of mediaEvents)source.media.addEventListener(name,refresh)}reconcileFullscreen()},
  refresh,
  get range(){return range},
  dispose(){if(disposed)return;unbind();disposed=true;unlistenRange(range);o.fullscreen.removeEventListener('click',toggle);o.document.removeEventListener?.('fullscreenchange',fullscreenChanged);requestGeneration++;latestRequest=undefined;reconcileFullscreen();refresh()},
 };
}
