// What this person has told each neighbour it holds (ADR-126). A neighbour asks only for what it was told about,
// so every claim made here is taken back when it stops being true: the fragment has left the cache, the stream
// has moved to a new epoch, or this person has stopped passing the stream on.
import type {ObjectDescriptor, PeerEngine} from './contracts';

type Claim={epoch:string;d:ObjectDescriptor};

export function createStreamAdverts(o:{engine:PeerEngine;epoch:()=>string;
  mayRetry:(peer:string,d:ObjectDescriptor)=>boolean;
  retention:number;
  /** A neighbour whose picture of what is held here can no longer be trusted, and must be sent the current window again. */
  backfill:(peer:string)=>void}){
  const {engine}=o,told=new Map<string,Map<string,Claim>>();
  const pending=new Map<string,Map<string,Claim>>();
  function offer(peer:string,d:ObjectDescriptor){
    if(!engine.announceLiveHave?.(peer,d))return false;
    const claims=told.get(peer)??new Map<string,Claim>();
    claims.set(d.infoHash,{epoch:o.epoch(),d});told.set(peer,claims);
    pending.get(peer)?.delete(d.infoHash);
    return true;
  }
  return {
    /** Tells one neighbour about one fragment. False if the message could not be sent. */
    offer,
    /** A delayed HAVE needs only its own retry, never another copy of the signed window. */
    announce(peer:string,d:ObjectDescriptor){
      if(offer(peer,d))return;
      const claims=pending.get(peer)??new Map<string,Claim>();
      claims.set(d.infoHash,{epoch:o.epoch(),d});
      if(claims.size>o.retention+1)claims.delete(claims.keys().next().value!);
      pending.set(peer,claims);
    },
    retry(){
      for(const [peer,claims] of pending){
        for(const [hash,claim] of claims)if(claim.epoch!==o.epoch()||!o.mayRetry(peer,claim.d))claims.delete(hash);
        const earliest=[...claims.values()].sort((a,b)=>a.d.sequence-b.d.sequence).slice(0,2);
        for(const claim of earliest)if(!offer(peer,claim.d))break;
        if(!claims.size)pending.delete(peer);
      }
    },
    has:(peer:string,hash:string)=>told.get(peer)?.has(hash)===true,
    /** Takes back every claim that is no longer true. Looks at the cache without renewing anything in it. */
    reconcile(now:{forwarding:boolean;ended:boolean;known:(hash:string)=>boolean}){
      for(const [peer,claims] of told){
        for(const [hash,claim] of claims){
          const present=engine.inspectCache?.(hash)??engine.peek?.(hash)??engine.has(hash);
          if(now.forwarding&&claim.epoch===o.epoch()&&now.known(hash)&&present)continue;
          if(!now.forwarding&&!now.ended)engine.revokeServe?.(peer,hash);
          if(engine.sendLiveWithdraw?.(peer,claim.epoch,claim.d)){claims.delete(hash);continue;}
          // An older neighbour understands only "nothing before this fragment". That takes back more than
          // intended, so it is sent the window again.
          if(engine.sendLiveDropped?.(peer,claim.d.sequence+1)){
            for(const [key,value] of claims)if(value.d.sequence<=claim.d.sequence)claims.delete(key);
            o.backfill(peer);
          }
        }
        if(!claims.size)told.delete(peer);
      }
    },
    forget(peer:string){told.delete(peer);pending.delete(peer);},
  };
}
