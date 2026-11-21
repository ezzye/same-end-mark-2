import type {TimelineItem} from './room-timeline';
import type {RoomTextEntry} from './room-text-storage';

export const MAX_SAVED_FEED_KEYS=1536;

function identity(row:TimelineItem):string {
  switch(row.type){
    case 'text': return 'text:'+ (row.value.author??'') + ':' + row.value.id;
    case 'transcript': return 'transcript:' + row.value.members[0].id;
    default: return row.key;
  }
}

// Preserve missing rows' places when a second tab sees only part of the room.
export function mergeFeedOrder(existing:readonly string[],visible:readonly string[]):string[] {
  const known=new Set(existing),before=new Map<string,string[]>();
  let pending:string[]=[];
  for(const key of new Set(visible)){
    if(known.has(key)){
      if(pending.length){before.set(key,pending);pending=[];}
    }else pending.push(key);
  }
  const visibleKnown=[...new Set(visible)].filter(key=>known.has(key)),visibleSet=new Set(visibleKnown);
  const result:string[]=[];
  let slot=0;
  for(const original of existing){
    const key=visibleSet.has(original)?visibleKnown[slot++]:original;
    result.push(...(before.get(key)??[]),key);
  }
  return [...result,...pending].slice(-MAX_SAVED_FEED_KEYS);
}

export function readFeedOrder(value:unknown):string[]{
  if(!Array.isArray(value))return [];
  return [...new Set(value.slice(-MAX_SAVED_FEED_KEYS).filter((key):key is string=>
    typeof key==='string' && key.length<=210 && /^(text|transcript|commentary|clip|image|audio|replay|match|screen-score|programme-still):[\w:-]+$/.test(key)))];
}

type OrderDisk={
  feedOrder(until:number):Promise<string[]>;
  saveFeedOrder(keys:string[],until:number):Promise<void>;
};
const equalKeys=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every((x,i)=>x===b[i]);

/** The ordinary live feed keeps its presentation rules. Restore the previous
 * device's order before handing rows to the existing newest-first renderer. */
export function createSavedFeedOrder(changed:()=>void,failed:()=>void){
  let active:OrderDisk|undefined,expiry=0,ready=false,epoch=0;
  let known=new Map<string,number>(),last:string[]=[],desired:string[]|undefined;
  let previousInput:string[]=[],permutation:number[]=[];
  const openedAt=Date.now();
  function reset(){
    active=undefined;expiry=0;epoch++;ready=false;known=new Map();last=[];
    previousInput=[];permutation=[];desired=undefined;
  }
  function attach(disk:OrderDisk|undefined,until:number){
    if(disk===active&&until===expiry)return;
    reset();if(!disk||until<=Date.now())return;
    active=disk;expiry=until;
    const generation=epoch;
    void disk.feedOrder(until).then(keys=>{
      if(epoch!==generation)return;
      last=readFeedOrder(keys);known=new Map(last.map((id,i)=>[id,i]));
      ready=true;changed();
    }).catch(()=>{if(epoch===generation)failed()});
  }
  const writing=new Set<OrderDisk>();
  function save(){
    const disk=active;
    if(!disk||!desired||writing.has(disk))return;
    const order=desired,generation=epoch,until=expiry;desired=undefined;writing.add(disk);
    void disk.saveFeedOrder(order,until).catch(()=>{
      if(generation===epoch){last=[];failed()}
    }).finally(()=>{
      writing.delete(disk);
      if(desired)save();
    });
  }
  function apply(items:TimelineItem[],clipReceipt:(clipId:string)=>number|undefined,
      textReceipt:(entry:RoomTextEntry)=>number|undefined=()=>undefined):TimelineItem[]{
    if(!ready||!active)return items;
    const keys=items.map(identity);
    if(equalKeys(keys,previousInput))return permutation.map(i=>items[i]);
    const candidates=items.map((row,i)=>{
      // Use original receipt observations for rows absent from the saved
      // ordering. Transcript offsets are programme-relative, never dates.
      let at:number|undefined;
      if(row.type==='text')at=row.value.arrivedAtMs;
      else if(row.type==='clip')at=clipReceipt(row.value.clipId)??row.value.issuedAtMs;
      else if(row.type==='transcript')at=textReceipt(row.value.members[0]);
      else if(row.type==='commentary')at=textReceipt(row.value);
      else if(row.type==='match')at=textReceipt(row.value)??row.value.issuedAtMs;
      else if(row.type==='programme-still')at=row.value.capturedAtMs;
      else if('issuedAtMs' in row.value && typeof row.value.issuedAtMs==='number')at=row.value.issuedAtMs;
      return {i,rank:known.get(keys[i]),at:at!==undefined&&at>0&&at<openedAt?at:undefined};
    });
    const anchors=candidates.flatMap(({rank,at})=>rank!==undefined&&at!==undefined?[{rank,at}]:[])
      .sort((a,b)=>a.rank-b.rank);
    const positions=candidates.map(({i,rank,at})=>{
      if(rank!==undefined)return {i,group:1,rank,at:at??0};
      if(at===undefined)return {i,group:2,rank:i,at:0};
      if(!anchors.length)return {i,group:0,rank:at,at};
      // Put otherwise unranked history between dated rows without disturbing
      // the relative order the reader previously saw.
      const next=anchors.find(anchor=>anchor.at>at);
      return {i,group:1,rank:next?next.rank-.5:known.size-.5,at};
    });
    positions.sort((a,b)=>a.group-b.group||a.rank-b.rank||a.at-b.at||a.i-b.i);
    previousInput=keys;permutation=positions.map(p=>p.i);
    const orderedKeys=permutation.map(i=>keys[i]);
    const next=mergeFeedOrder(last,orderedKeys);
    if(!equalKeys(last,next)){last=next;desired=next;save();}
    return permutation.map(i=>items[i]);
  }
  function retry(){
    const disk=active,until=expiry;
    reset();attach(disk,until);
  }
  return {attach,apply,reset,retry,hasSavedOrder:()=>known.size>0,startsSavedPassage:(id:string)=>known.has('transcript:'+id)};
}
