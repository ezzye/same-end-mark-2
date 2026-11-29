// Who a viewer connects to in a streaming room (ADR-126). Nobody connects to everyone: each person keeps a few
// neighbours and the stream passes hand to hand. Two things can go wrong. A closed circle: the first few people
// fill each other's places and later arrivals can only reach each other. And a dead end: the sharer's places fill
// with people who only receive, so nobody is left to pass the stream on. So everyone keeps places free for
// newcomers, a person with no way in is always let in, and someone who passes the stream on can take the place
// of someone who does not.
import type {SwarmSettings} from './streaming-config';

/** One person as others see them: how many neighbours they have, whether they pass the stream on, and how many of their neighbours do not. */
export type Candidate={id:string;neighbours:number;serves:boolean;leaves?:number;sharer?:boolean};
type Settings=Pick<SwarmSettings,'maxNeighbours'|'sharerMaxNeighbours'|'leafNeighbours'|'keepFreeForNewcomers'>;
/** The sharer may hold more links than a viewer: every stream starts there. */
export const neighbourLimit=(settings:Settings,sharer:boolean)=>sharer?settings.sharerMaxNeighbours:settings.maxNeighbours;

/** Who to ask, in order. A stranded person may ask anyone, including people who are full. */
export function chooseNeighbours(o:{mine:readonly Candidate[];serves:boolean;sharer?:boolean;present:readonly Candidate[];settings:Settings;stranded:boolean;random:()=>number}):string[]{
  const linked=new Set(o.mine.map(c=>c.id));
  // Someone who only receives needs few links; more would take places that people who share could use.
  const usual=o.serves?neighbourLimit(o.settings,o.sharer===true)-o.settings.keepFreeForNewcomers:o.settings.leafNeighbours;
  // For someone who shares, only neighbours who also share count towards having enough: however many people
  // are receiving from them, they still need each other. See roomFor for how a full person fits one more in.
  const counted=o.serves?o.mine.filter(c=>c.serves).length:o.mine.length;
  const target=o.stranded?Math.max(1,counted+1):usual;
  const wanted=target-counted;
  if(wanted<=0)return [];
  const open=(c:Candidate)=>c.neighbours<neighbourLimit(o.settings,c.sharer===true)||o.stranded||(o.serves&&(c.leaves??0)>0);
  const full=o.mine.length>=neighbourLimit(o.settings,o.sharer===true);
  // Two people who only receive have nothing to give each other, and a full person takes on only people who share.
  return o.present.filter(c=>!linked.has(c.id)&&(o.serves||c.serves)&&(!full||c.serves)&&open(c))
    // People who pass the stream on come first, in a random order among themselves: they need each other most.
    .map(c=>({c,order:o.random()})).sort((a,b)=>Number(b.c.serves)-Number(a.c.serves)||a.order-b.order).slice(0,wanted).map(x=>x.c.id);
}

/**
 * For someone who is full and wants one more neighbour who shares: the neighbour to let go of first. It is one who
 * only receives and has another link, or undefined if there is nobody who can be let go.
 */
export function roomFor(mine:readonly Candidate[]):string|undefined{
  return mine.filter(c=>!c.serves&&c.neighbours>1).sort((a,b)=>b.neighbours-a.neighbours||a.id.localeCompare(b.id))[0]?.id;
}

/** Whether to take a new neighbour, and who to let go of to make room. */
export function answerNeighbour(o:{mine:readonly Candidate[];sharer?:boolean;settings:Settings;asker:{serves:boolean;stranded:boolean}}):{accept:boolean;release?:string}{
  if(o.mine.length<neighbourLimit(o.settings,o.sharer===true))return {accept:true};
  // Only someone with another neighbour can be let go, and whoever has the most loses least.
  const spare=(from:readonly Candidate[])=>from.filter(c=>c.neighbours>1).sort((a,b)=>b.neighbours-a.neighbours||a.id.localeCompare(b.id))[0];
  const leaf=spare(o.mine.filter(c=>!c.serves));
  if(o.asker.serves&&leaf)return {accept:true,release:leaf.id};
  if(!o.asker.stranded)return {accept:false};
  const anyone=leaf??spare(o.mine);
  return anyone?{accept:true,release:anyone.id}:{accept:false};
}
