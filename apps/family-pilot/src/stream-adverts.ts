// What this person has told each neighbour it holds (ADR-126). A neighbour asks only for what it was told about,
// so every claim made here is taken back when it stops being true: the fragment has left the cache, the stream
// has moved to a new epoch, or this person has stopped passing the stream on.
import type {ObjectDescriptor, PeerEngine} from './contracts';

type Claim={epoch:string;d:ObjectDescriptor};

export function createStreamAdverts(o:{engine:PeerEngine;epoch:()=>string;
  /** A neighbour whose picture of what is held here can no longer be trusted, and must be sent the current window again. */
  backfill:(peer:string)=>void}){
  const {engine}=o,told=new Map<string,Map<string,Claim>>();
  return {
    /** Tells one neighbour about one fragment. False if the message could not be sent. */
    offer(peer:string,d:ObjectDescriptor){
      if(!engine.announceLiveHave?.(peer,d))return false;
      const claims=told.get(peer)??new Map<string,Claim>();
      claims.set(d.infoHash,{epoch:o.epoch(),d});told.set(peer,claims);
      return true;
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
    forget(peer:string){told.delete(peer);},
  };
}
