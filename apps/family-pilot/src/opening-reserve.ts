/** Contiguous MSE buffer growth while waiting at a stationary playhead before the first picture. */
export function createOpeningReserve(fragmentSeconds:number) {
  const windowMs=8000, timingTolerance=0.05;
  type Reading={at:number; seconds:number};
  let changes:Reading[]=[];
  let lastAt=-Infinity, minimumPosition=Infinity, maximumPosition=-Infinity;

  function reset() {
    changes=[];
    lastAt=-Infinity;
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
    if (changes.at(-1)?.seconds!==seconds) changes.push({at,seconds});
    // Retain the reading in effect at the beginning of the two windows.
    while (changes.length>1 && changes[1].at<=at-2*windowMs) changes.shift();
    if (changes.length>128) changes.shift();
  }

  function eligible(at:number, seconds:number, normalReserve:number) {
    if (at<lastAt || at-lastAt>2100 || seconds<Math.max(20,normalReserve)+5) return false;
    let beginning:Reading|undefined, middle:Reading|undefined;
    for (const reading of changes) {
      if (reading.at<=at-2*windowMs) beginning=reading;
      if (reading.at<=at-windowMs) middle=reading;
    }
    const growth=fragmentSeconds-timingTolerance;
    return !!beginning && !!middle && middle.seconds-beginning.seconds>=growth && seconds-middle.seconds>=growth;
  }
  return {observe,eligible,reset};
}
