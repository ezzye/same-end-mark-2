import {ROOM_LIFETIME_MS} from '../room-lifetime.mjs';

export type HostRetryPhase = 'connecting' | 'waiting' | 'restored';
type Clock = {mono:number;wall:number};
type Options = {
 current:()=>boolean;
 connected:()=>boolean;
 hasParticipants:()=>boolean;
 renew:()=>Promise<void>;
 ended:(text:string,reason:'expired'|'denied'|'exhausted')=>void;
 status:(text:string,phase:HostRetryPhase)=>void;
 now?:()=>Clock;
 setTimer?:(fn:()=>void,ms:number)=>ReturnType<typeof setTimeout>;
 clearTimer?:(id:ReturnType<typeof setTimeout>)=>void;
 maxAttempts?:number;
 maxDelayMs?:number;
 retryUntilExpiry?:boolean;
 retryLocal?:()=>Promise<void>;
 terminal?:(error:unknown)=>boolean|'expired'|'denied'|undefined;
};

/** Owns only coordinator renewal. The independent capture owner keeps the screen. */
export function createStoryConnection(options:Options){
 const now=options.now??(()=>({mono:performance.now(),wall:Date.now()}));
 const schedule=options.setTimer??((fn,ms)=>setTimeout(fn,ms));
 const clear=options.clearTimer??(id=>clearTimeout(id));
 let generation=0,start:Clock|undefined,renewed:Clock|undefined,expires=0,deadlineMono=Infinity;
 let timer:ReturnType<typeof setTimeout>|undefined,expiryTimer:ReturnType<typeof setTimeout>|undefined,running=false,again=false,attempts=0,retryFailed=false,cooldownUntil=0;
 const maxAttempts=options.maxAttempts??3,maxDelayMs=options.maxDelayMs??Number.POSITIVE_INFINITY;
 if(!Number.isSafeInteger(maxAttempts)||maxAttempts<1||!(maxDelayMs>0))throw Error('Invalid reconnect limits');
 const elapsed=(from:Clock,to:Clock)=>Math.max(0,to.mono-from.mono,to.wall-from.wall);
 const stopTimer=()=>{if(timer!==undefined)clear(timer);timer=undefined};
 function stop(){generation++;stopTimer();if(expiryTimer!==undefined)clear(expiryTimer);expiryTimer=undefined;start=renewed=undefined;running=false;again=false;attempts=0;retryFailed=false;cooldownUntil=0}
 function end(text:string,reason:'expired'|'denied'|'exhausted'){stop();options.ended(text,reason)}
 function arm(ms:number){stopTimer();timer=schedule(()=>{timer=undefined;wake()},ms)}
 // A hung renewal must not extend permission to retain the selected screen.
 // This deadline is independent of the retry timer and is fenced by stop().
 const remaining=(from:Clock,to:Clock)=>Math.min(expires-to.wall,deadlineMono-to.mono, Math.min(ROOM_LIFETIME_MS,expires-from.wall)-elapsed(from,to));
 const expiryMessage='This room has reached its time limit. Start a new room to invite people again.';
 function armExpiry(){
  if(!start||!options.retryUntilExpiry)return;
  expiryTimer=schedule(()=>{expiryTimer=undefined;if(!start)return;if(remaining(start,now())<=0)end(expiryMessage,'expired');else armExpiry()},Math.max(1,remaining(start,now())));
 }
 function wake(lost=false){
  if(!start||!renewed||!options.current()){stop();return}
  const current=now();
  if(remaining(start,current)<=0)return end(expiryMessage,'expired');
  if(running){again ||= lost;return}
  if(cooldownUntil>current.mono){arm(Math.min(60000,cooldownUntil-current.mono));return}
  if(cooldownUntil){cooldownUntil=0;attempts=0}
  if(!lost&&!retryFailed&&options.connected()&&elapsed(renewed,current)<90*60*1000)return arm(Math.min(60000,90*60*1000-elapsed(renewed,current)));
  // Avoid reconnecting a healthy room while there are no other participants.
  if(options.connected()&&!options.hasParticipants()){
   // A capture failure can retry locally without rotating the sole socket.
   // Wait within the same bounded retry allowance for another participant.
   if(retryFailed&&!options.retryLocal){
    if(attempts>=maxAttempts){if(options.retryUntilExpiry){cooldownUntil=current.mono+60000;options.status('Recording is paused. The selected screen remains shared while we retry.','waiting');return arm(60000)}return end('Recording could not restart. The room is still open; stop and start sharing again.','exhausted');}
    attempts++;options.status('Waiting for another participant before retrying the recording.','waiting');
    return arm(Math.min(maxDelayMs,2000*2**Math.max(0,attempts-2)));
   }
   if(!retryFailed)return arm(60000);
  }
  if(attempts>=maxAttempts&&options.retryUntilExpiry){cooldownUntil=current.mono+60000;options.status('Room unavailable. The selected screen remains shared while we retry.','waiting');return arm(60000)}
  if(attempts>=maxAttempts)return end('The match room could not reconnect. Recording stopped; start a new room to invite people again.','exhausted');
  const version=generation;running=true;again=false;attempts++;
  options.status('Reconnecting the room. Your selected screen stays active.','connecting');
  const attempt=retryFailed&&options.connected()&&!options.hasParticipants()&&options.retryLocal?options.retryLocal:options.renew;
  void attempt().then(()=>{
   if(version!==generation||!options.current())return;
   renewed=now();attempts=0;retryFailed=false;
   options.status('Room reconnected. The same screen is still selected.','restored');
  },error=>{
   if(version!==generation||!options.current())return;
   const terminal=options.terminal?.(error);
   if(terminal){end(terminal==='expired'?expiryMessage:'Room access ended. Sharing stopped.',terminal==='expired'?'expired':'denied');return}
   retryFailed=true;
   options.status('The room is still reconnecting. Your selected screen stays active.','waiting');
  }).finally(()=>{
   if(version!==generation)return;running=false;
   if(!options.current()){stop();return}
   const retry=again||retryFailed||!options.connected();again=false;
   arm(retry?Math.min(maxDelayMs,2000*2**Math.max(0,attempts-1)):60000);
  });
 }
 // An online event or an explicit retry may bring the next attempt forward.
 // A healthy socket and an in-flight handshake are left alone.
 function retryNow(){
  if(!start||!options.current()||running||(options.connected()&&!retryFailed))return;
  cooldownUntil=0;
  attempts=Math.min(attempts,maxAttempts-1);
  wake(true);
 }
 return {retryNow,start(expiresAt:number,originalDeadlineMono=Infinity){stop();start=renewed=now();deadlineMono=originalDeadlineMono;expires=Number.isFinite(expiresAt)?expiresAt:start.wall;armExpiry();arm(60000)},stop,lost:()=>wake(true),wake:()=>wake(),get active(){return !!start}};
}
