import type {TimelineItem} from './room-timeline';

/** Present the newest discovered moments first without changing source order.
 * A clip and the picture/audio entries immediately following that clip stay in
 * their existing order, so the clip remains the head of its accessible moment.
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
      moments.push([item]);current=undefined;clipId=undefined;
    }
  }
  return moments.reverse().flat();
}
