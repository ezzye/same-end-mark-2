import {isHotTake} from '../hot-take.mjs';
import {isDeskVersion} from './desk-version';
import type {CommentaryEntry} from './commentary-room';
import type {TimelineItem} from './room-timeline';

const supplement = (entry:CommentaryEntry) =>
  isHotTake(entry) || entry.kind==='explainer';

function isRelatedSupplement(item:TimelineItem, lead:TimelineItem):boolean {
  if(item.type!=='commentary'||lead.type!=='commentary')return false;
  const extra=item.value,report=lead.value;
  if(!isDeskVersion(extra.version)||!isDeskVersion(report.version)||extra.edited||extra.withdrawn||
     report.edited||report.withdrawn||!extra.roomId||extra.roomId!==report.roomId||extra.sourceKey!==report.sourceKey||
     !report.kind||!['key-moment','update','atmosphere','scene'].includes(report.kind)||supplement(report)||!supplement(extra))return false;
  return extra.evidence.some(({transcript:a})=>a.signature&&report.evidence.some(({transcript:b})=>
    a.id===b.id&&a.revision===b.revision&&a.signature===b.signature));
}

/** Present the newest discovered moments first without changing source order.
 * A clip and the picture/audio entries immediately following that clip stay in
 * their existing order, so the clip remains the head of its accessible moment.
 * A report stays ahead of adjacent opinion and background that cite its signed words.
 * Other entries, including already-grouped transcript passages, are single units.
 */
export function newestFirstMoments(items:readonly TimelineItem[]):TimelineItem[]{
  const moments:TimelineItem[][]=[];
  let current:TimelineItem[]|undefined,clipId:string|undefined;
  const dialogue=new Map<string,TimelineItem[]>();
  for(const item of items){
    if(item.type==='commentary'&&item.value.version==='semk2-commentary/4'&&item.value.dialogue){
      const group=item.value.dialogue,key=JSON.stringify([item.value.roomId,item.value.sourceKey,group.id,group.total]);
      let moment=dialogue.get(key);
      if(!moment){moment=[];dialogue.set(key,moment)}else{const previous=moments.indexOf(moment);if(previous>=0)moments.splice(previous,1)}
      moment.push(item);moment.sort((a,b)=>(a.type==='commentary'?a.value.dialogue!.index:0)-(b.type==='commentary'?b.value.dialogue!.index:0));
      moments.push(moment);current=undefined;clipId=undefined;
    }else if(item.type==='clip'){
      current=[item];clipId=item.value.clipId;moments.push(current);
    }else if(current&&(item.type==='image'||item.type==='audio')&&item.value.clipId===clipId){
      current.push(item);
    }else{
      const latest=moments.at(-1);
      if(latest&&isRelatedSupplement(item,latest[0]))latest.push(item);
      else moments.push([item]);
      current=undefined;clipId=undefined;
    }
  }
  return moments.reverse().flat();
}
