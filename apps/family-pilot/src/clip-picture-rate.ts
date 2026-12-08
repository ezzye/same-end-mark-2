import type {Publisher} from './contracts';

/** Tracks the live target separately from the rate accepted by each capture. */
export function createClipPictureRate(nominalBitsPerSecond:number) {
  let target=nominalBitsPerSecond;
  const accepted=new Map<Publisher,number>();

  function sync(publisher:Publisher) {
    const current=accepted.get(publisher);
    if(current===undefined)return false;
    if(current===target)return true;
    if(!publisher.setVideoBitrate?.(target))return false;
    accepted.set(publisher,target);
    return true;
  }
  function set(bitsPerSecond:number) {
    target=bitsPerSecond;
    let allApplied=accepted.size>0;
    for(const publisher of accepted.keys())if(!sync(publisher))allApplied=false;
    return allApplied;
  }
  return {
    set,sync,
    add(publisher:Publisher){accepted.set(publisher,nominalBitsPerSecond);sync(publisher);},
    remove(publisher:Publisher){accepted.delete(publisher);},
    reset(){set(nominalBitsPerSecond);},
  };
}
