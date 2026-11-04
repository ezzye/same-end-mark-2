import type {ClipCard} from './clip-contract';
import type {ClipProgress} from './clip-room';

type Mode='pictures'|'highlights';
type Request={id:string; action:'get'|'play'|'auto'};
type Context={cards:()=>ClipCard[]; has:(id:string)=>boolean; available:(id:string)=>number; download:(id:string,signal:AbortSignal,onProgress?:(progress:ClipProgress)=>void)=>Promise<Uint8Array[]>; current:()=>boolean; busy?:()=>boolean; beforeClear?:()=>void; video:HTMLVideoElement; status:(text:string)=>void; transfer:(text:string)=>void; changed:()=>void; now?:()=>number; monotonic?:()=>number};
const MIB=1024*1024;

/** A single owner for clip retrieval and playback. Downloads return fully verified clips. */
export function createClipViewer(ctx:Context){
 const now=ctx.now||Date.now, mono=ctx.monotonic||(ctx.now?ctx.now:()=>performance.now()), video=ctx.video;
 const clock=()=>({wall:now(),mono:mono()});
 const elapsed=(start:{wall:number;mono:number})=>Math.max(0,now()-start.wall,mono()-start.mono);
 let epoch=0, enabled=false, mode:Mode='pictures', suspended=false, paused=false, blocked=false;
 let active:{request:Request;abort:AbortController;idleTimer?:ReturnType<typeof setTimeout>;totalTimer?:ReturnType<typeof setTimeout>;expiryTimer?:ReturnType<typeof setTimeout>}|undefined, pending:Request|undefined, scheduled=false;
 let current:{id:string;url:string;expires:number;timer:ReturnType<typeof setTimeout>;handlers:Array<[string,EventListener]>}|undefined;
 let consumed=new Set<string>(), seen=new Set<string>(), failed=new Map<string,number>(), reservations:{at:number;bytes:number}[]=[];
 let lastTransfer='',progressTransfer='';
 const showTransfer=()=>ctx.transfer([progressTransfer,lastTransfer].filter(Boolean).join(' '));
 let suppressPause=false, playAttempt=0, deferredAuto:Request|undefined, budgetTimer:ReturnType<typeof setTimeout>|undefined;
 const say=(text:string)=>ctx.status(text);
 const notify=()=>ctx.changed();
 const card=(id:string)=>ctx.cards().find(x=>x.clipId===id&&x.expiresAtMs>now());
 const valid=(stamp:number,id:string,signal?:AbortSignal)=>stamp===epoch&&!suspended&&ctx.current()&&!signal?.aborted&&!!card(id);
 function clearPlayer(){
  playAttempt++;const old=current;current=undefined;if(!old)return;ctx.beforeClear?.();
  clearTimeout(old.timer);for(const [name,handler] of old.handlers)video.removeEventListener(name,handler);
  suppressPause=true;try{video.pause();video.removeAttribute('src');video.load()}catch{}suppressPause=false;
  video.classList.add('hidden');URL.revokeObjectURL(old.url);
 }
 function invalidate(){epoch++;if(active){clearTimeout(active.idleTimer);clearTimeout(active.totalTimer);clearTimeout(active.expiryTimer);active.abort.abort()}progressTransfer='';showTransfer();pending=undefined;deferredAuto=undefined;if(budgetTimer)clearTimeout(budgetTimer);budgetTimer=undefined;clearPlayer()}
 function schedule(){if(scheduled)return;scheduled=true;queueMicrotask(()=>{scheduled=false;pump()})}
 function observe(){
  if(!enabled||mode!=='highlights'||suspended||!ctx.current())return;
  const list=ctx.cards().filter(c=>c.expiresAtMs>now());
  const live=new Set(list.map(c=>c.clipId));for(const id of seen)if(!live.has(id))seen.delete(id);for(const id of consumed)if(!live.has(id))consumed.delete(id);for(const id of failed.keys())if(!live.has(id))failed.delete(id);
  const fresh=list.filter(c=>!seen.has(c.clipId));for(const c of list)seen.add(c.clipId);
  if(fresh.length){const newest=fresh[fresh.length-1];if(fresh.length>1||pending?.action==='auto')say('Showing the latest highlight; older highlights remain in the timeline.');if(!pending||pending.action==='auto')pending={id:newest.clipId,action:'auto'};else deferredAuto={id:newest.clipId,action:'auto'}}
  if(!pending&&!current&&!active&&!paused&&!blocked){const retry=list.filter(c=>!consumed.has(c.clipId)&&failed.has(c.clipId)&&ctx.available(c.clipId)!==failed.get(c.clipId)).at(-1);if(retry)pending={id:retry.clipId,action:'auto'}}
  schedule();
 }
 function request(id:string,action:'get'|'play'|'skip'){
  if(!ctx.current()||!card(id))return;
  if(action==='skip'){consumed.add(id);if(pending?.id===id)pending=undefined;if(deferredAuto?.id===id)deferredAuto=undefined;if(active?.request.id===id){epoch++;active.abort.abort();progressTransfer='';showTransfer()}if(current?.id===id){epoch++;clearPlayer();paused=false;blocked=false}say('Skipped. The clip remains in the timeline.');schedule();return}
  // Adopt an in-flight transfer for the same clip; its verified bytes serve
  // the manual choice without aborting an attached peer link.
  if(active?.request.id===id&&!active.abort.signal.aborted){
   if(active.request.action==='auto'){clearTimeout(active.idleTimer);clearTimeout(active.totalTimer);active.idleTimer=active.totalTimer=undefined;active.request.action=action;say(action==='get'?'Getting selected clip…':'Preparing selected clip…');notify()}
   else if(action==='play'&&active.request.action==='get'){active.request.action='play';say('Preparing selected clip…');notify()}
   return;
  }
  epoch++;active?.abort.abort();progressTransfer='';showTransfer();clearPlayer();blocked=false;paused=false;pending={id,action};say(action==='get'?'Getting selected clip…':'Preparing selected clip…');schedule();
 }
 function pump(){
  if(active||suspended||!ctx.current()||!pending||ctx.busy?.())return;
  const request=pending;if(request.action==='auto'&&(!enabled||mode!=='highlights'||paused||blocked||current))return;
  const c=card(request.id);if(!c){pending=undefined;schedule();return}
  if(request.action==='auto'){
   if(consumed.has(c.clipId)){pending=undefined;return}
   if(c.totalBytes>3*MIB){pending=undefined;consumed.add(c.clipId);say('Highlight is over 3 MiB. Choose it in the timeline to retrieve it.');return}
   if(!ctx.has(c.clipId)&&!ctx.available(c.clipId)){say('Waiting for a participant with the latest highlight.');return}
   reservations=reservations.filter(x=>x.at>now()-300000);
   if(!ctx.has(c.clipId)&&(reservations.length>=128||reservations.reduce((n,x)=>n+x.bytes,0)+c.totalBytes>6*MIB)){say('Automatic highlight allowance reached. Pictures and chat continue; choose a clip manually or wait.');if(!budgetTimer){const wait=Math.max(1,reservations[0].at+300001-now());budgetTimer=setTimeout(()=>{budgetTimer=undefined;schedule()},wait)}return}
   if(!ctx.has(c.clipId))reservations.push({at:now(),bytes:c.totalBytes});
  }
  pending=undefined;const abort=new AbortController(),stamp=epoch,start=clock(),wasLocal=ctx.has(c.clipId),signature=JSON.stringify(c);const stillValid=()=>valid(stamp,c.clipId,abort.signal)&&JSON.stringify(card(c.clipId))===signature;active={request,abort};notify();
  let timeout=false,lastProgress=clock(),verified=0,idleGeneration=0;
  const timedOut=(reason:'idle'|'total')=>{if(!stillValid()||request.action!=='auto')return;timeout=true;failed.set(c.clipId,ctx.available(c.clipId));abort.abort();progressTransfer='';showTransfer();say(reason==='idle'?'Highlight stopped making verified progress for 45 seconds. Pictures and chat continue; try it manually.':'Highlight exceeded the five-minute automatic limit. Pictures and chat continue; try it manually.')};
  const armIdle=()=>{if(!active||active.abort!==abort)return;clearTimeout(active.idleTimer);const timerGeneration=++idleGeneration;active.idleTimer=setTimeout(()=>{if(timerGeneration===idleGeneration)timedOut('idle')},45000)};
  if(request.action==='auto'){armIdle();active.totalTimer=setTimeout(()=>timedOut('total'),300000)}
  active.expiryTimer=setTimeout(()=>{if(active?.abort!==abort||stamp!==epoch||abort.signal.aborted)return;abort.abort();progressTransfer='';showTransfer();say('Clip expired before retrieval finished.')},Math.max(0,c.expiresAtMs-now()));
  const progress=(p:ClipProgress)=>{if(!stillValid()||p.clipId!==c.clipId||p.totalBytes!==c.totalBytes||!Number.isSafeInteger(p.verifiedBytes)||p.verifiedBytes<=verified||p.verifiedBytes>c.totalBytes||(p.source!=='peer'&&p.source!=='local'))return;
   if(request.action==='auto'&&(elapsed(start)>=300000||elapsed(lastProgress)>=45000)){timedOut(elapsed(start)>=300000?'total':'idle');return}
   verified=p.verifiedBytes;lastProgress=clock();progressTransfer=`${p.source==='local'?'Local clip ready':'Piece hashes checked; whole clip verification pending'}: ${(verified/MIB).toFixed(2)} of ${(c.totalBytes/MIB).toFixed(2)} MiB.`;showTransfer();if(request.action==='auto')armIdle();
  };
  // Keep the slot occupied until the underlying operation settles, even if it ignores abort.
  void (async()=>{try{
   const chunks=await ctx.download(c.clipId,abort.signal,progress);if(!stillValid())return;if(request.action==='auto'&&(elapsed(start)>=300000||elapsed(lastProgress)>=45000)){timedOut(elapsed(start)>=300000?'total':'idle');return}
   const bytes=chunks.reduce((n,x)=>n+x.byteLength,0),ms=Math.max(1,elapsed(start));if(!wasLocal)lastTransfer=`Last completed clip: ${(bytes/MIB).toFixed(2)} MiB of application payload in ${(ms/1000).toFixed(1)} seconds (about ${(bytes*8/ms/1000).toFixed(2)} Mbit/s). May include cached objects; this is not line capacity, total network traffic or a speed test.`;else lastTransfer=`Last completed clip: ${(bytes/MIB).toFixed(2)} MiB read from a local copy in ${(ms/1000).toFixed(1)} seconds. No network throughput measured.`;
   progressTransfer='';showTransfer();
   if(request.action==='get'){say('Clip ready. Press Play in the timeline.');return}
   const url=URL.createObjectURL(new Blob(chunks as BlobPart[],{type:'video/mp4'}));if(!stillValid()){URL.revokeObjectURL(url);return}
   clearPlayer();const handlers:Array<[string,EventListener]>=[];
   const on=(name:string,fn:EventListener)=>{handlers.push([name,fn]);video.addEventListener(name,fn)};
   const owned=()=>current?.url===url&&valid(stamp,c.clipId)&&JSON.stringify(card(c.clipId))===signature;
   on('ended',()=>{if(!owned())return;consumed.add(c.clipId);blocked=false;clearPlayer();say('Highlight finished.');observe();schedule()});
   on('pause',()=>{if(owned()&&!suppressPause&&!video.ended){playAttempt++;paused=true;say('Playback paused. Press Play this clip to continue.');notify()}});
   on('error',()=>{if(!owned())return;blocked=true;say('Clip could not play. Choose another clip or try again.');notify()});
   const expiry=setTimeout(()=>{if(current?.url!==url||stamp!==epoch)return;consumed.add(c.clipId);clearPlayer();say('Clip expired.');observe();schedule()},Math.max(0,c.expiresAtMs-now()));
   current={id:c.clipId,url,expires:c.expiresAtMs,timer:expiry,handlers};video.src=url;video.classList.remove('hidden');
   try{const attempt=++playAttempt,playing=video.play();void Promise.resolve(playing).then(()=>{if(owned()&&attempt===playAttempt){paused=false;blocked=false;say('Playing clip.');notify()}},()=>{if(owned()&&attempt===playAttempt){blocked=true;paused=true;say('Playback needs your permission. Press Play this clip to play this ready clip.');notify()}})}catch{if(owned()){blocked=true;paused=true;say('Playback needs your permission. Press Play this clip to play this ready clip.')}}
  }catch{if(stillValid()){failed.set(c.clipId,ctx.available(c.clipId));say(request.action==='auto'?'Highlight unavailable. Pictures and chat continue; choose a clip manually to retry.':'Clip could not be retrieved. Try again when a participant has it.')}else if(timeout&&stamp===epoch)failed.set(c.clipId,ctx.available(c.clipId))}
  finally{if(active?.abort===abort){clearTimeout(active.idleTimer);clearTimeout(active.totalTimer);clearTimeout(active.expiryTimer);active=undefined;progressTransfer='';showTransfer()}if(!pending&&deferredAuto){pending=deferredAuto;deferredAuto=undefined}notify();schedule()}})();
 }
 function resume(){
  if(!ctx.current())return;if(!current){paused=false;blocked=false;observe();schedule();notify();return}if(!card(current.id))return;
  const owned=current,stamp=epoch,attempt=++playAttempt;paused=false;blocked=false;
  // Called directly by the button handler, before any await or microtask.
  let play:Promise<void>;try{play=video.play()}catch{paused=true;blocked=true;say('Playback needs your permission. Press Play this clip to try again.');notify();return}
  void Promise.resolve(play).then(()=>{if(current===owned&&stamp===epoch&&attempt===playAttempt){say('Playing clip.');notify()}},()=>{if(current===owned&&stamp===epoch&&attempt===playAttempt){paused=true;blocked=true;say('Playback needs your permission. Press Play this clip to try again.');notify()}});
 }
 return {
  start(selected:Mode){invalidate();enabled=true;mode=selected;suspended=false;paused=false;blocked=false;seen=new Set();consumed=new Set();failed.clear();say(selected==='highlights'?'Watching the latest highlights automatically.':'Pictures are on; choose clips in the timeline.');observe();notify()},
  stop(){invalidate();enabled=false;suspended=false;paused=false;blocked=false;seen.clear();consumed.clear();failed.clear();say('Automatic viewing is off.');notify()},
  suspend(){const interrupted=current?.id||active?.request.id||pending?.id;if(interrupted&&!consumed.has(interrupted))seen.delete(interrupted);suspended=true;invalidate();say('Reconnecting to the same room…');notify()},
  reattach(){suspended=false;if(enabled){say(paused?'Reconnected. Playback is paused; choose a clip to resume.':'Reconnected. Watching for highlights.');observe()}notify()},
  request, resume, observe, clearTransfer(){progressTransfer='';lastTransfer='';showTransfer()},
  get enabled(){return enabled},get mode(){return mode},get busy(){return !!active},get canResume(){return (paused||blocked)&&(!!current||enabled&&!suspended)},get suspended(){return suspended}
 };
}
