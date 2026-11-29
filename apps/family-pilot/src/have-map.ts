// Who holds which fragments of the stream (ADR-126). Each peer tells its neighbours what it has verified, so a
// viewer asks only people who can answer. Everything a peer says is bounded before it is believed.

export const HAVE_SPAN=512;
export type HaveMessage={op:'HAVE';track:string;from:number;to:number}|{op:'DROPPED';track:string;below:number};

const trackName=/^[a-z0-9-]{1,32}$/;
const sequence=(v:unknown):v is number=>Number.isSafeInteger(v)&&(v as number)>=0;

/** Returns the message if it is one this map understands, otherwise undefined. Never throws on peer input. */
export function readHaveMessage(value:unknown):HaveMessage|undefined{
  if(!value||typeof value!=='object'||Array.isArray(value))return undefined;
  const m=value as Record<string,unknown>;
  if(typeof m.track!=='string'||!trackName.test(m.track))return undefined;
  if(m.op==='HAVE'&&Object.keys(m).length===4&&sequence(m.from)&&sequence(m.to)&&m.to>=m.from&&m.to-m.from<HAVE_SPAN)
    return {op:'HAVE',track:m.track,from:m.from,to:m.to};
  if(m.op==='DROPPED'&&Object.keys(m).length===3&&sequence(m.below))return {op:'DROPPED',track:m.track,below:m.below};
  return undefined;
}

export type HaveMap={
  note(peer:string,from:number,to?:number):void;
  /** The peer no longer holds anything before this fragment. */
  dropped(peer:string,below:number):void;
  apply(peer:string,message:HaveMessage):void;
  forget(peer:string):void;
  remove(peer:string,seq:number):void;
  holders(seq:number,among?:Iterable<string>):string[];
  has(peer:string,seq:number):boolean;
};

/** One map per track. Holds at most HAVE_SPAN fragments per peer; older ones fall off as newer ones are noted. */
export function createHaveMap(o:{maxPeers?:number}={}):HaveMap{
  const maxPeers=o.maxPeers??256;
  const held=new Map<string,Set<number>>();
  const trim=(set:Set<number>)=>{
    if(set.size<=HAVE_SPAN)return;
    const floor=Math.max(...set)-HAVE_SPAN+1;
    for(const seq of set)if(seq<floor)set.delete(seq);
  };
  const map:HaveMap={
    note(peer,from,to=from){
      if(!sequence(from)||!sequence(to)||to<from||to-from>=HAVE_SPAN)return;
      let set=held.get(peer);
      if(!set){if(held.size>=maxPeers)return;set=new Set();held.set(peer,set);}
      for(let seq=from;seq<=to;seq++)set.add(seq);
      trim(set);
    },
    dropped(peer,below){
      const set=held.get(peer);
      if(set)for(const seq of set)if(seq<below)set.delete(seq);
    },
    apply(peer,message){
      if(message.op==='HAVE')map.note(peer,message.from,message.to);else map.dropped(peer,message.below);
    },
    forget(peer){held.delete(peer);},
    remove(peer,seq){held.get(peer)?.delete(seq);},
    holders(seq,among){
      const out:string[]=[];
      for(const peer of among??held.keys())if(held.get(peer)?.has(seq))out.push(peer);
      return out;
    },
    has:(peer,seq)=>held.get(peer)?.has(seq)===true,
  };
  return map;
}
