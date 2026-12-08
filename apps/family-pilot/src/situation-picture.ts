import {createUploadPressure} from './upload-pressure';

// Three fragments' time with nothing leaving. Steady rooms on a slow link complete a copy every two or three seconds.
const STOPPED_MS = 6000;
// The share of the last half minute spent sending, silence included, above which a sender counts as short.
const BUSY_BEFORE_STOP = 0.5;
type Original = {madeAt:number; durationMs:number; sent:boolean};
type Receipt = {at:number; ageMs:number; durationMs:number; elapsedMs:number};

/** Control the live picture from local sending pressure. Playback reserve and clip recording are independent. */
export function createSituationPicture(top:number, now:()=>number, soundBitsPerSecond:number) {
  const levels = [top,300_000,220_000,150_000].filter((rate,i,all)=>rate<=top && all.indexOf(rate)===i);
  const originals = new Map<number,Original>();
  const pressure = createUploadPressure();
  let recent:Receipt[] = [];
  let level = 0, reason = 'nominal', lastTransfer = -Infinity, lastChange = -Infinity;
  let retryRaiseMs = 30_000, lastRaise = -Infinity;
  let openingSince:number|undefined;
  const rateCost = (i:number)=>(levels[i]+soundBitsPerSecond)*1.15;

  // Opening only, on a just-completed upload: require multiple distinct originals over five seconds,
  // rising measured age, and four completed transfers showing sustained constrained capacity.
  // A duplicate can demonstrate real uplink occupancy, but never counts as another original.
  function openingPressure(at:number):boolean {
    if (openingSince===undefined || at-openingSince>24_000 || level!==0 || Number.isFinite(lastChange) || recent.length<2) return false;
    const last=recent.at(-1)!;
    if (at-last.at>2*last.durationMs || last.ageMs<2*last.durationMs) return false;
    const growing=recent.slice(0,-1).some(previous=>
      last.at-previous.at>=5000 && last.at-previous.at<=8000 &&
      last.ageMs-previous.ageMs>=0.75*last.durationMs);
    if(!growing)return false;
    const seen=pressure.snapshot(at);
    if(seen.uploads<4 || seen.busyShare<0.70 || seen.bitsPerSecond===null || rateCost(level)<=0.90*seen.bitsPerSecond)return false;
    const budget=0.90*seen.bitsPerSecond;
    // Borderline pressure gets one cautious step; only severe measured shortfall goes straight to the floor.
    const next=budget<rateCost(level)*0.50?levels.length-1:Math.min(level+1,levels.length-1);
    if(next<=level)return false;
    level=next;lastChange=at;recent=[];reason='opening first-copy age rising on a busy sender';return true;
  }

  // An upload that has stopped completes nothing, so completions cannot report it. This is the one decision made
  // on the clock: fragments made for people who are there have been waiting, and nothing at all has left for
  // STOPPED_MS. Whatever the cause, everything made from now until it returns has to be sent afterwards on top of
  // the live picture, so it is made as cheap as it can be. Fragments already made keep their size.
  //
  // It needs a delivery before the silence (so a room nobody has fetched from yet is left alone), and two waiting
  // fragments (so one slow transfer, or a pause between fragments, is not an outage).
  function stoppedSending(at:number):boolean {
    if (level===levels.length-1 || !Number.isFinite(lastTransfer) || at-lastTransfer<STOPPED_MS) return false;
    let waiting=0, oldest=Infinity;
    for (const item of originals.values()) if (!item.sent && item.madeAt>lastTransfer-item.durationMs) {waiting++; oldest=Math.min(oldest,item.madeAt);}
    if (waiting<2 || at-oldest<STOPPED_MS) return false;
    // A sender with upload to spare clears what it missed in a few seconds once it is back, at full quality.
    // Only one that was already short, or already busy most of the time, is helped by cheaper fragments.
    const seen=pressure.snapshot(at);
    if (level===0 && !(seen.uploads>=4 && seen.busyShare>=BUSY_BEFORE_STOP)) return false;
    if (at-lastRaise<60_000) retryRaiseMs=Math.min(10*60_000,retryRaiseMs*2);
    level=levels.length-1; lastChange=at; recent=[]; reason='fragments waiting and nothing sent';
    return true;
  }
  function clearEvidence() {
    pressure.reset();
    recent = [];
    lastTransfer = -Infinity;
  }
  function produced(sequence:number, durationMs:number) {
    if (!Number.isSafeInteger(sequence) || sequence<1 || !Number.isFinite(durationMs) || durationMs<=0 || originals.has(sequence)) return;
    const madeAt=now();
    openingSince??=madeAt;
    originals.set(sequence,{madeAt,durationMs,sent:false});
    if (originals.size>128) originals.delete(originals.keys().next().value!);
  }
  function completed(sequence:number, elapsedMs:number, bytes:number) {
    const item = originals.get(sequence);
    if (!item || !Number.isFinite(elapsedMs) || elapsedMs<=0 || elapsedMs>120_000 || !Number.isFinite(bytes) || bytes<=0) return;
    const at = now();
    const gap = at-lastTransfer;
    if (Number.isFinite(lastTransfer) && gap>8000) {
      // The returning transfer may have waited through the outage. Its duration cannot price the restored path.
      clearEvidence();
      lastTransfer=at;
      item.sent=true;
      return;
    }
    lastTransfer=at;
    pressure.add(at,elapsedMs,bytes);
    // Duplicate copies consumed real uplink, but cannot stand in for further programme delivery.
    if (item.sent) {openingPressure(at);return;}
    item.sent=true;
    const receipt={at,ageMs:Math.max(0,at-item.madeAt),durationMs:item.durationMs,elapsedMs};
    recent=recent.filter(x=>at-x.at<=60_000);
    recent.push(receipt);
    if(openingPressure(at))return;
    const seen=pressure.snapshot(at);
    const previous=recent.slice(0,-1).reverse().find(x=>at-x.at>=item.durationMs && at-x.at<=8000);
    const late=(r:Receipt)=>r.ageMs>=3*r.durationMs;
    if (previous && late(previous) && late(receipt) && seen.pressed && seen.bitsPerSecond!==null &&
        rateCost(level)>0.90*seen.bitsPerSecond && at-lastChange>=6000) {
      const budget=0.90*seen.bitsPerSecond;
      const fits=levels.findIndex((_,i)=>i>level && rateCost(i)<=budget);
      const next=fits>=0?fits:levels.length-1;
      if (next>level) {
        if (at-lastRaise<60_000) retryRaiseMs=Math.min(10*60_000,retryRaiseMs*2);
        level=next; lastChange=at; recent=[]; reason='late first copies on a busy sender';
      }
      return;
    }
    if (!level) return;
    const timely=(r:Receipt)=>r.ageMs<=1.5*r.durationMs && r.elapsedMs<=0.6*r.durationMs;
    if (!timely(receipt)) {recent=[receipt]; return;}
    const timelyWindow=recent.filter(x=>timely(x));
    // Begin the continuous window after the last late receipt, even if old backlog is draining quickly.
    const lastLate=recent.filter(x=>!timely(x)).at(-1)?.at ?? -Infinity;
    const calm=timelyWindow.filter(x=>x.at>lastLate);
    if (calm.length>=8 && at-calm[0].at>=30_000 && at-lastChange>=retryRaiseMs &&
        seen.uploads>=4 && seen.busyShare*rateCost(level-1)/rateCost(level)<0.75) {
      level--; lastChange=at; lastRaise=at; recent=[]; reason='sustained timely copies with sending headroom';
    }
  }
  function audienceChanged(){openingSince=undefined;originals.clear();clearEvidence();}
  return {
    produced,completed,audienceChanged,update:()=>{stoppedSending(now());return levels[level];},
    reset(){audienceChanged();level=0;lastChange=-Infinity;lastRaise=-Infinity;retryRaiseMs=30_000;reason='nominal';},
    snapshot(){
      const last=recent.at(-1);
      return {videoBitsPerSecond:levels[level],level,reason,samples:recent.length,lastCompletedAgeMs:last?.ageMs??null,
        lastCompletionMs:last?.at??null,upload:pressure.snapshot(now())};
    },
  };
}
