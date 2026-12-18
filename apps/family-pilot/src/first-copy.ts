// The sharer sends each new fragment once (ADR-126, "The sharer sends each fragment once").
//
// Everything in a room starts on one laptop. If every viewer asks that laptop for every fragment, its upload is
// spent sending the same bytes several times, and when it runs out the whole room stops. So the sharer tells one
// neighbour about a new fragment first: the one who has shown they can pass it on fastest. The others hear about
// it when that neighbour holds it, and by then they can take it from each other.
//
// A pair of viewers can confirm a completed transfer and how long it took. The sharer uses this evidence
// immediately. Where no current pair has measured the link, possession announcements and previous grants
// guide the choice. A first copy that never arrives is offered to someone else, and then to everyone.
import {chooseGrant} from './grant-order';
import {createRelayDelivery} from './relay-delivery';
import type {FirstCopySettings} from './streaming-config';

export type FirstCopyNeighbour={id:string;/** They pass the stream on. */spreads:boolean;
  /** Verified the initialization and has yet to report receiving media in this epoch. */
  awaitingMedia?:boolean;
  /** Shared through a scheduling pass so two simultaneous retries cannot spend the same provisional offer. */
  initCredit?:{used:boolean}};
/** What to do about a first copy that has waited too long: tell `to` next, or with no `to`, tell everyone. */
export type FirstCopyStep={hash:string;to?:string};

type Copy={sequence:number;to:string;tried:Set<string>;offeredAt:number;releasedAt?:number;
  /** When each neighbour said they held it. */
  held:Map<string,number>;
  /** Other neighbours who pass the stream on, and so will say when they hold it. */
  watchers:number;failed:boolean;urgentOffer?:string};

const LEAST=0.05,WEIGHT=0.3,MAX_WAITING=64;

export function createFirstCopies(o:{settings:FirstCopySettings;fragmentMs:number;now?:()=>number;random?:()=>number}){
  const {settings}=o,now=o.now??(()=>performance.now()),random=o.random??Math.random;
  const copies=new Map<string,Copy>(),capacity=new Map<string,number>(),recent:string[]=[];
  const delivery=createRelayDelivery(now,o.fragmentMs);
  let started=0,offeredAgain=0,gaveUp=0;
  let firstGrant=true,startup:{peer:string;hash:string;until:number}|undefined;
  const given=(id:string)=>recent.filter(x=>x===id).length;
  function score(id:string,sample:number){
    const known=capacity.get(id);
    capacity.delete(id);
    capacity.set(id,Math.max(LEAST,known===undefined?sample:known*(1-WEIGHT)+sample*WEIGHT));
    while(capacity.size>256)capacity.delete(capacity.keys().next().value!);
  }
  function choose(sequence:number,neighbours:readonly FirstCopyNeighbour[],others:number,tried:ReadonlySet<string>){
    const able=neighbours.filter(n=>n.spreads&&!n.initCredit?.used&&!tried.has(n.id));
    if(!able.length)return undefined;
    // Now and then the copy goes to whoever has had fewest, so that someone who was slow once, or has only
    // just arrived, gets the chance to show what they can carry.
    if(settings.tryOthersEvery>0&&started%settings.tryOthersEvery===settings.tryOthersEvery-1){
      const fewest=Math.min(...able.map(n=>given(n.id))),rested=able.filter(n=>given(n.id)===fewest);
      return rested[Math.floor(random()*rested.length)].id;
    }
    // Passing a fragment to everyone else costs (others) times the stream, so nobody can be seen to carry more
    // than that, and anyone who carries that much is as good as anyone else.
    const enough=Math.max(1,others);
    // A demonstrated upload can carry the rest of this room. Keep equally capable relays
    // in rotation; an optimistic estimate alone does not compete with that evidence.
    const proven=able.filter(n=>(delivery.estimate(n.id)??0)>=enough);
    const pool=proven.length?proven:able;
    const carries=(id:string)=>Math.min(enough,delivery.estimate(id)??capacity.get(id)??enough);
    return chooseGrant({sharer:true,others,fresh:()=>true,random,
      neighbours:pool.map(n=>({id:n.id,spreads:true,capacity:carries(n.id),lacks:[sequence],given:given(n.id)}))})?.id;
  }
  function give(id:string,neighbours:readonly FirstCopyNeighbour[]){
    const credit=neighbours.find(n=>n.id===id)?.initCredit;
    if(credit)credit.used=true;
    recent.push(id);
    while(recent.length>settings.remember)recent.shift();
  }
  /** Scores the chosen neighbour by how many others held the fragment after them, and how soon. */
  function judge(copy:Copy){
    const arrived=copy.held.get(copy.to);
    if(arrived===undefined){if(!copy.failed)score(copy.to,0);return;}
    if(!copy.watchers)return;
    const after=[...copy.held].filter(([id,at])=>id!==copy.to&&at>=arrived).map(([,at])=>at);
    // Each copy passed on in the time one fragment plays is once the stream's cost.
    score(copy.to,after.length?after.length*o.fragmentMs/Math.max(o.fragmentMs/4,Math.max(...after)-arrived):0);
  }
  return {
    observeRelay:delivery.observe,
    /** A new fragment. Returns the neighbour to tell first, or nothing: then tell everyone, as before. */
    begin(hash:string,sequence:number,neighbours:readonly FirstCopyNeighbour[],others:number):string|undefined{
      if(!settings.enabled||copies.has(hash)||copies.size>=MAX_WAITING)return undefined;
      if(startup){
        const peer=startup.peer,able=neighbours.filter(n=>n.spreads&&!n.initCredit?.used);
        const waiting=neighbours.some(n=>n.id!==peer&&n.awaitingMedia);
        if(now()>=startup.until||!waiting||able.some(n=>n.id!==peer)||
           (delivery.estimate(startup.peer)??0)>=Math.max(1,others))startup=undefined;
        else if(able.length===1)return undefined;
      }
      const to=choose(sequence,neighbours,others,new Set());
      if(!to)return undefined;
      if(firstGrant){
        firstGrant=false;
        // The init credit permits one trial. While other initialized viewers still lack media,
        // give them ordinary source offers if that trial remains the only unproven route.
        if(others>0&&neighbours.find(n=>n.id===to)?.initCredit)
          startup={peer:to,hash,until:now()+Math.min(3*o.fragmentMs,settings.waitMs*settings.tries)};
      }
      started++;give(to,neighbours);
      copies.set(hash,{sequence,to,tried:new Set([to]),offeredAt:now(),held:new Map(),failed:false,
        watchers:neighbours.filter(n=>n.spreads&&n.id!==to).length});
      return to;
    },
    /** A neighbour says they hold the fragment. True the first time anyone does: now tell everyone else. */
    held(hash:string,peer:string):boolean{
      const copy=copies.get(hash);
      if(!copy)return false;
      if(!copy.held.has(peer))copy.held.set(peer,now());
      if(copy.releasedAt!==undefined)return false;
      copy.releasedAt=now();
      return true;
    },
    /** Who a fragment is being kept for, while nobody else has been told about it. */
    waitingFor(hash:string):string|undefined{
      const copy=copies.get(hash);
      return copy&&copy.releasedAt===undefined?copy.to:undefined;
    },
    /** Let one stalled neighbour discover the source while the first transfer still has a chance to finish. */
    offerUrgent(hash:string,peer:string):boolean{
      const copy=copies.get(hash);
      if(!copy||copy.releasedAt!==undefined||copy.to===peer||copy.urgentOffer)return false;
      copy.urgentOffer=peer;
      return true;
    },
    /** Call about once a second. Returns the first copies that have waited too long and what to do about each. */
    due(neighbours:readonly FirstCopyNeighbour[],others:number,leading?:(hash:string)=>string|undefined):FirstCopyStep[]{
      const steps:FirstCopyStep[]=[],t=now();
      for(const [hash,copy] of copies){
        const available=neighbours.some(n=>n.id===copy.to&&n.spreads);
        if(copy.releasedAt===undefined&&(!available||t-copy.offeredAt>=settings.waitMs)){
          // The offer clock starts before the relay gets a serving slot. Give
          // an active first transfer at most one more fragment before reassigning.
          // A withdrawal, a quiet wire and an urgent discovery still pass through.
          if(available&&copy.tried.size===1&&settings.tries>1&&
             t-copy.offeredAt<settings.waitMs+Math.min(o.fragmentMs,2000)&&leading?.(hash)===copy.to)continue;
          if(available)score(copy.to,0);
          copy.failed=true;
          const next=copy.tried.size<settings.tries?choose(copy.sequence,neighbours,others,copy.tried):undefined;
          if(next){
            offeredAgain++;give(next,neighbours);
            copy.to=next;copy.tried.add(next);copy.offeredAt=t;copy.failed=false;
            copy.watchers=neighbours.filter(n=>n.spreads&&n.id!==next).length;
            steps.push({hash,to:next});
          }else{gaveUp++;copy.releasedAt=t;steps.push({hash});}
        }
        if(copy.releasedAt!==undefined&&t-copy.releasedAt>=settings.judgeMs){if(available)judge(copy);copies.delete(hash);}
      }
      return steps;
    },
    /** A neighbour has gone. Anything kept for them is due at once. */
    forget(peer:string){
      capacity.delete(peer);delivery.forget(peer);
      if(startup?.peer===peer)startup=undefined;
      for(const copy of copies.values())if(copy.to===peer&&copy.releasedAt===undefined)copy.offeredAt=-Infinity;
    },
    drop(hash:string){copies.delete(hash);if(startup?.hash===hash)startup=undefined;},
    /** A new stream. What was learnt about each neighbour is kept. */
    reset(){copies.clear();delivery.reset();firstGrant=true;startup=undefined;},
    snapshot(){return {started,offeredAgain,gaveUp,relayCapacity:delivery.snapshot(),waiting:[...copies.values()].filter(c=>c.releasedAt===undefined).length,capacity:Object.fromEntries([...capacity].map(([id,c])=>[id,Math.round(c*100)/100]))};},
  };
}
