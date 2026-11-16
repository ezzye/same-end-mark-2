type Clock = {mono:number;wall:number};
type Options = {
 current:()=>boolean;
 connected:()=>boolean;
 hasParticipants:()=>boolean;
 renew:()=>Promise<void>;
 ended:(text:string)=>void;
 status:(text:string)=>void;
 now?:()=>Clock;
 setTimer?:(fn:()=>void,ms:number)=>ReturnType<typeof setTimeout>;
 clearTimer?:(id:ReturnType<typeof setTimeout>)=>void;
 maxAttempts?:number;
 maxDelayMs?:number;
 preserveCapture?:boolean;
 retryLocal?:()=>Promise<void>;
 terminal?:(error:unknown)=>boolean;
};

/** Owns only coordinator renewal. The independent capture owner keeps the screen. */
export function createStoryConnection(options:Options){
 const now=options.now??(()=>({mono:performance.now(),wall:Date.now()}));
 const schedule=options.setTimer??((fn,ms)=>setTimeout(fn,ms));
 const clear=options.clearTimer??(id=>clearTimeout(id));
 let generation=0,start:Clock|undefined,renewed:Clock|undefined,expires=0;
 let timer:ReturnType<typeof setTimeout>|undefined,expiryTimer:ReturnType<typeof setTimeout>|undefined,running=false,again=false,attempts=0,retryFailed=false,cooldownUntil=0;
 const maxAttempts=options.maxAttempts??3,maxDelayMs=options.maxDelayMs??Number.POSITIVE_INFINITY;
 if(!Number.isSafeInteger(maxAttempts)||maxAttempts<1||!(maxDelayMs>0))throw Error('Invalid reconnect limits');
 const elapsed=(from:Clock,to:Clock)=>Math.max(0,to.mono-from.mono,to.wall-from.wall);
 const stopTimer=()=>{if(timer!==undefined)clear(timer);timer=undefined};
 function stop(){generation++;stopTimer();if(expiryTimer!==undefined)clear(expiryTimer);expiryTimer=undefined;start=renewed=undefined;running=false;again=false;attempts=0;retryFailed=false;cooldownUntil=0}
 function end(text:string){stop();options.ended(text)}
 function arm(ms:number){stopTimer();timer=schedule(()=>{timer=undefined;wake()},ms)}
 // A hung renewal must not extend permission to retain the selected screen.
 // This deadline is independent of the retry timer and is fenced by stop().
 function armExpiry(){
  if(!start||!options.preserveCapture)return;
  const clock=now(),remaining=Math.max(0,Math.min(expires-clock.wall,4*60*60*1000-elapsed(start,clock)));
  expiryTimer=schedule(()=>{expiryTimer=undefined;if(!start)return;const clock=now();if(clock.wall>=expires||elapsed(start,clock)>=4*60*60*1000)end('This room has reached its time limit. Stop and start a new room to invite people again.');else armExpiry()},Math.max(1,remaining));
 }
 function wake(lost=false){
  if(!start||!renewed||!options.current()){stop();return}
  const current=now();
  if(current.wall>=expires||elapsed(start,current)>=4*60*60*1000)return end('This room has reached its time limit. Stop and start a new room to invite people again.');
  if(running){again ||= lost;return}
  if(cooldownUntil>current.mono){arm(Math.min(60000,cooldownUntil-current.mono));return}
  if(cooldownUntil){cooldownUntil=0;attempts=0}
  if(!lost&&!retryFailed&&options.connected()&&elapsed(renewed,current)<90*60*1000)return arm(Math.min(60000,90*60*1000-elapsed(renewed,current)));
  // Closing the last member would delete the room. Do not rotate an empty room.
  if(options.connected()&&!options.hasParticipants()){
   // A capture failure must not rotate the sole socket and delete its room.
   // Wait within the same bounded retry allowance for another participant.
   if(retryFailed&&!options.retryLocal){
    if(attempts>=maxAttempts){if(options.preserveCapture){cooldownUntil=current.mono+60000;options.status('Recording is paused. The selected screen remains shared while we retry.');return arm(60000)}return end('Recording could not restart. The room is still open; stop and start sharing again.');}
    attempts++;options.status('Waiting for another participant before retrying the recording.');
    return arm(Math.min(maxDelayMs,2000*2**Math.max(0,attempts-2)));
   }
   if(!retryFailed)return arm(60000);
  }
  if(attempts>=maxAttempts&&options.preserveCapture){cooldownUntil=current.mono+60000;options.status('Room unavailable. The selected screen remains shared while we retry.');return arm(60000)}
  if(attempts>=maxAttempts)return end('The match room could not reconnect. Recording stopped; start a new room to invite people again.');
  const version=generation;running=true;again=false;attempts++;
  options.status('Reconnecting the room. Your selected screen stays active.');
  const attempt=retryFailed&&options.connected()&&!options.hasParticipants()&&options.retryLocal?options.retryLocal:options.renew;
  void attempt().then(()=>{
   if(version!==generation||!options.current())return;
   renewed=now();attempts=0;retryFailed=false;
   options.status('Room reconnected. The same screen is still selected.');
  },error=>{
   if(version!==generation||!options.current())return;
   if(options.terminal?.(error)){end('Room access ended. Sharing stopped.');return}
   retryFailed=true;
   options.status('The room is still reconnecting. Your selected screen stays active.');
  }).finally(()=>{
   if(version!==generation)return;running=false;
   if(!options.current()){stop();return}
   const retry=again||retryFailed||!options.connected();again=false;
   arm(retry?Math.min(maxDelayMs,2000*2**Math.max(0,attempts-1)):60000);
  });
 }
 return {start(expiresAt:number){stop();start=renewed=now();expires=Number.isFinite(expiresAt)?expiresAt:start.wall;armExpiry();arm(60000)},stop,lost:()=>wake(true),wake:()=>wake(),get active(){return !!start}};
}
