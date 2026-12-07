/** Contiguous MSE buffer growth while waiting at a stationary playhead before the first picture. */
export function createOpeningReserve(fragmentSeconds:number) {
  const windowMs=8000, timingTolerance=0.05;
  type Reading={at:number; seconds:number};
  let changes:Reading[]=[];
  let lastAt=-Infinity, lastGrowth=-Infinity, minimumPosition=Infinity, maximumPosition=-Infinity;

  function reset() {
    changes=[];
    lastAt=-Infinity;
    lastGrowth=-Infinity;
    minimumPosition=Infinity;
    maximumPosition=-Infinity;
  }

  function observe(at:number, position:number, seconds:number) {
    if (![at,position,seconds].every(Number.isFinite) || seconds<0) {reset();return;}
    // The normal viewer timer runs once a second. A suspension, seek or eviction invalidates this history.
    if (at<lastAt || at-lastAt>2100 || Math.max(maximumPosition,position)-Math.min(minimumPosition,position)>timingTolerance ||
        seconds+timingTolerance<(changes.at(-1)?.seconds??0)) reset();
    minimumPosition=Math.min(minimumPosition,position);
    maximumPosition=Math.max(maximumPosition,position);
    lastAt=at;
    const previous=changes.at(-1);
    if (previous && seconds>previous.seconds+timingTolerance) lastGrowth=at;
    if (previous?.seconds!==seconds) changes.push({at,seconds});
    // Retain the reading in effect at the beginning of the two windows.
    while (changes.length>1 && changes[1].at<=at-2*windowMs) changes.shift();
    if (changes.length>128) changes.shift();
  }

  function eligible(at:number, seconds:number, normalReserve:number) {
    // Recent verified picture still has to be arriving. A full but aging reserve cannot
    // open this path when no new playable programme has reached the stationary playhead.
    if (at<lastAt || at-lastAt>2100 || at-lastGrowth>2*fragmentSeconds*1000) return false;
    let beginning:Reading|undefined, middle:Reading|undefined;
    for (const reading of changes) {
      if (reading.at<=at-2*windowMs) beginning=reading;
      if (reading.at<=at-windowMs) middle=reading;
    }
    if (!beginning || !middle) return false;
    const growth=Math.min(middle.seconds-beginning.seconds,seconds-middle.seconds);
    // Use the worse eight-second interval. Keep the normal reserve plus another
    // interval's observed shortfall. One fragment, duplicates and bursts cannot qualify.
    if (growth+timingTolerance<2*fragmentSeconds) return false;
    const reserve=normalReserve+Math.max(0,windowMs/1000-growth);
    return seconds+timingTolerance>=reserve;
  }
  return {observe,eligible,reset};
}
