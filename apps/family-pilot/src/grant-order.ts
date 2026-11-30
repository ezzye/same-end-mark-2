// Who sends what to whom when the room is short of upload (ADR-126).
//
// The limit for any room is known: a picture costing r can be carried only if r is no more than the sharer's
// upload, and no more than (the sharer's upload + every viewer's upload) / the number of viewers. Reaching that
// limit needs two things. No upload may sit idle while a neighbour lacks something its owner holds. And each
// fragment should leave the sharer once, to whoever can spread it furthest.
//
// So the person with upload to spare decides WHO gets it, and the person receiving decides WHAT they take. This is
// BitTorrent's unchoke and request with the choosing rules a live stream needs. The sender knows who is most in
// need; only the receiver knows what is already on its way from someone else.

export type GrantNeighbour={
  id:string;
  /** They pass the stream on. */
  spreads:boolean;
  /** How much they can pass on, as a multiple of the stream's cost. 0 for someone who only receives. */
  capacity:number;
  /** Fragments this sender holds that they still want and do not have, oldest first. */
  lacks:readonly number[];
  /** The fragment they have said playback is waiting for, if this sender holds it. */
  urgent?:number;
  /** First copies this sender has already given them. Only the sharer counts these. */
  given:number;
};
export type Grant={id:string;/** If set, the receiver may take only one of these. */sequences?:number[]};

/**
 * Called when a sender has a free place to send from. Returns who should have it, or nothing if no neighbour
 * lacks anything this sender holds.
 *
 * 1. For the sharer: a fragment that has not yet gone to anyone who spreads goes to the spreader with the most
 *    upload to spare for it. Nothing else leaves the sharer while such a fragment is waiting.
 * 2. Anyone whose playback is waiting for a fragment held here.
 * 3. Otherwise, whoever lacks the most.
 */
export function chooseGrant(o:{sharer:boolean;/** How many people each fragment must still reach beyond the one given it. */others:number;neighbours:readonly GrantNeighbour[];fresh:(sequence:number)=>boolean;
  /** How many of this sender's neighbours hold a fragment, and how few counts as rare. Leave out to skip the rule. */
  holders?:(sequence:number)=>number;rare?:number;random:()=>number}):Grant|undefined{
  const open=o.neighbours.filter(n=>n.lacks.length>0);
  if(!open.length)return undefined;
  const urgent=()=>{
    const waiting=open.filter(n=>n.urgent!==undefined&&n.lacks.includes(n.urgent));
    if(!waiting.length)return undefined;
    const n=waiting[Math.floor(o.random()*waiting.length)];
    return {id:n.id,sequences:[n.urgent!]};
  };
  if(o.sharer){
    // The sharer's first duty is the copy nobody else can make. If it answered every stalled viewer first, new
    // fragments would stop leaving it and the whole room would stall behind them.
    const spreaders=open.filter(n=>n.spreads&&n.capacity>0).map(n=>({n,fresh:n.lacks.filter(o.fresh)})).filter(x=>x.fresh.length>0);
    if(spreaders.length){
      // Passing one fragment to everyone else costs a spreader (others) times the stream. Whoever has the most
      // upload left after the first copies they already carry gets the next one: a strong spreader takes all it
      // can handle before a weak one is given any, and equals take turns.
      const total=o.neighbours.reduce((sum,n)=>sum+n.given,0)+1;
      const left=(n:GrantNeighbour)=>n.capacity-o.others*n.given/total;
      spreaders.sort((a,b)=>left(b.n)-left(a.n)||a.n.given-b.n.given||a.n.id.localeCompare(b.n.id));
      return {id:spreaders[0].n.id,sequences:spreaders[0].fresh};
    }
  }
  const stuck=urgent();
  if(stuck)return stuck;
  // A fragment few neighbours hold is worth most with whoever can pass it on fastest. The sharer's rule, for everyone.
  if(o.holders&&o.rare!==undefined){
    const able=open.filter(n=>n.spreads&&n.capacity>0).map(n=>({n,rare:n.lacks.filter(s=>o.holders!(s)<=o.rare!)})).filter(x=>x.rare.length>0);
    if(able.length){
      able.sort((a,b)=>b.n.capacity-a.n.capacity||b.rare.length-a.rare.length||b.n.lacks.length-a.n.lacks.length||a.n.id.localeCompare(b.n.id));
      const top=able.filter(x=>x.n.capacity===able[0].n.capacity&&x.rare.length===able[0].rare.length);
      const pick=top[Math.floor(o.random()*top.length)];
      return {id:pick.n.id,sequences:pick.rare};
    }
  }
  let best:GrantNeighbour[]=[];
  for(const n of open){
    if(!best.length||n.lacks.length>best[0].lacks.length)best=[n];
    else if(n.lacks.length===best[0].lacks.length)best.push(n);
  }
  // Among equals, someone who spreads: what they receive can be passed on.
  const spreading=best.filter(n=>n.spreads);
  const from=spreading.length?spreading:best;
  return {id:from[Math.floor(o.random()*from.length)].id};
}

/**
 * Called by the person who has been offered a place. Returns the fragment to take, or nothing to decline.
 * What is about to play goes in order. Beyond that, the fragment fewest neighbours hold, and among those the
 * newest: it is the one others will come asking this viewer for.
 */
export function chooseRequest(o:{available:readonly number[];position:number;soon:number;holders:(sequence:number)=>number}):number|undefined{
  if(!o.available.length)return undefined;
  const near=o.available.filter(s=>s<o.position+o.soon);
  if(near.length)return Math.min(...near);
  let best=o.available[0],count=o.holders(best);
  for(const s of o.available){
    const c=o.holders(s);
    if(c<count||c===count&&s>best){best=s;count=c;}
  }
  return best;
}
