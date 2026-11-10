import type {PeerDeliveryObservation} from './contracts';

// Observation overload never blocks a download; untracked fetches emit no events.
const NOOP_FETCH = {remote(){},piece(_index:number,_bytes:number){},complete(){},fail(){},cancel(){}};
const NOOP_OBSERVER = {resetPath(){},start(_expectedBytes:number){return NOOP_FETCH;}};
const MAX_OBSERVED_FETCHES = 128;

/** Local observations only. A path reset invalidates any rate spanning epochs. */
export function createDeliveryObserver(observer?: (event:PeerDeliveryObservation)=>void) {
 if(!observer)return NOOP_OBSERVER;
 let nextId=0, pathEpoch=0, lastAt=0;
 const active=new Set<{reset:()=>void}>();
 const now=()=>{const value=performance.now();lastAt=Math.max(lastAt,Number.isFinite(value)?value:lastAt);return lastAt;};
 const emit=(event:PeerDeliveryObservation)=>{try{observer?.(event);}catch{/* Observers cannot change transport behavior. */}};
 return {
  resetPath(){pathEpoch++;for(const item of active)item.reset();},
  start(expectedBytes:number){
   if(active.size>=MAX_OBSERVED_FETCHES)return NOOP_FETCH;
   const id=++nextId, startedAtMs=now(), pieces=new Set<number>();let remoteVerifiedBytes=0, done=false, remoteRequested=false;
   const send=(kind:PeerDeliveryObservation['kind'])=>emit({kind,id,atMs:now(),startedAtMs,expectedBytes,remoteVerifiedBytes,pathEpoch});
   const item={reset:()=>{if(!done)send('path-reset');}};active.add(item);send('start');
   return {
    // A request left on a peer link; this is neither delivery nor capacity.
    remote(){if(done||remoteRequested)return;remoteRequested=true;send('remote-start');},
    piece(index:number,bytes:number){if(done||pieces.has(index))return;pieces.add(index);remoteVerifiedBytes+=bytes;send('progress');},
    complete(){if(done)return;done=true;active.delete(item);send('complete');},
    fail(){if(done)return;done=true;active.delete(item);send('failed');},
    cancel(){if(done)return;done=true;active.delete(item);send('cancelled');}
   };
  }
 };
}
