import type {TimelineItem} from './room-timeline';

/** Present the newest discovered moments first without changing source order.
 * A clip and the picture/audio entries immediately following that clip stay in
 * their existing order, so the clip remains the head of its accessible moment.
 * Other entries, including already-grouped transcript passages, are single units.
 */
export function newestFirstMoments(items:readonly TimelineItem[]):TimelineItem[]{
  const moments:TimelineItem[][]=[];
  let current:TimelineItem[]|undefined,clipId:string|undefined;
  for(const item of items){
    if(item.type==='clip'){
      current=[item];clipId=item.value.clipId;moments.push(current);
    }else if(current&&(item.type==='image'||item.type==='audio')&&item.value.clipId===clipId){
      current.push(item);
    }else{
      moments.push([item]);current=undefined;clipId=undefined;
    }
  }
  return moments.reverse().flat();
}

/** Group consecutive visible text as newest blocks with oldest-first reading.
 * `items` is already newest-first; hidden media must not split a visible run.
 * The rows remain individually signed/labelled and bounded by their source stores.
 */
export function visibleTextBlocks(items:readonly TimelineItem[],visible:(item:TimelineItem)=>boolean):TimelineItem[][] {
  const text=(item:TimelineItem)=>item.type==='transcript'||item.type==='commentary'||item.type==='text';
  const blocks:TimelineItem[][]=[];let run:TimelineItem[]=[];
  const flush=()=>{if(run.length){blocks.push(run.reverse());run=[]}};
  for(const item of items){if(!visible(item))continue;if(text(item))run.push(item);else{flush();blocks.push([item])}}
  flush();return blocks;
}
