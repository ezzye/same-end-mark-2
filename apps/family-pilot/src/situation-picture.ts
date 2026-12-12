import {createUploadPressure} from './upload-pressure';

const STOPPED_MS = 6000;
const INTERRUPTED_DEMAND_MS = 2 * STOPPED_MS;
const BUSY_BEFORE_STOP = 0.65;
const RECOVERY_WINDOW_MS = 30_000;
const RECOVERY_HISTORY_MS = 36_000;
type Original = {madeAt:number; durationMs:number; sent:boolean};
type Receipt = {sequence:number; at:number; ageMs:number; durationMs:number; elapsedMs:number};
type Demand = {current:()=>boolean; until:number};
const timely = (r:Receipt)=>r.ageMs<=1.5*r.durationMs && r.elapsedMs<=0.6*r.durationMs;

/** Control the live picture from local sending pressure. Playback reserve and clip recording are independent. */
export function createSituationPicture(top:number, now:()=>number, soundBitsPerSecond:number) {
  const levels = [top,300_000,220_000,150_000].filter((rate,i,all)=>rate<=top && all.indexOf(rate)===i);
  const originals = new Map<number,Original>();
  const pressure = createUploadPressure();
  const demands = new Map<string,Demand>();
  let recent:Receipt[] = [];
  let level = 0, reason = 'nominal', lastTransfer = -Infinity, lastChange = -Infinity;
  let lastProgress = -Infinity, wasPressed = false;
  let retryRaiseMs = 30_000, lastRaise = -Infinity;
  let openingSince:number|undefined;
  let floorRecovery:Receipt[]|undefined;
  const rateCost = (i:number)=>(levels[i]+soundBitsPerSecond)*1.15;

  function recoveredThroughReordering(receipt:Receipt, seen:ReturnType<typeof pressure.snapshot>):boolean {
    if (!floorRecovery) return false;
    const at=receipt.at;
    const window=floorRecovery.filter(copy=>at-copy.at<=RECOVERY_HISTORY_MS);
    // Keep a timely start after old receipts age out of this bounded window.
    if (window.length && !timely(window[0])) window.shift();
    const tail=window.at(-1);
    const last=tail && !timely(tail)?window.at(-2):tail;
    const headroom=seen.bitsPerSecond!==null && !seen.pressed &&
      rateCost(level-1)<=0.90*seen.bitsPerSecond && seen.busyShare*rateCost(level-1)/rateCost(level)<0.65;
    if (!timely(receipt)) {
      // A slightly late copy that followed its already delivered successor is weak
      // evidence of congestion. Give it no credit and retain only one such miss.
      const overtaken=last?.sequence===receipt.sequence+1 && receipt.ageMs<=1.625*receipt.durationMs &&
        receipt.elapsedMs<=0.6*receipt.durationMs;
      floorRecovery=headroom && overtaken && window.every(timely)?[...window,receipt]:[];
      return false;
    }
    floorRecovery=window;
    if (last && receipt.sequence<=last.sequence) return false;
    window.push(receipt);
    return headroom && window.some(copy=>!timely(copy)) && window.filter(timely).length>=8 &&
      at-window[0].at>=RECOVERY_WINDOW_MS;
  }

  // Opening only, on a just-completed upload: require delayed first copies and four completed
  // transfers showing constrained capacity. A duplicate demonstrates uplink occupancy only.
  function openingPressure(at:number):boolean {
    if (openingSince===undefined || at-openingSince>24_000 || level!==0 || Number.isFinite(lastChange) || recent.length<2) return false;
    const last=recent.at(-1)!;
    if (at-last.at>2*last.durationMs) return false;
    const previousReceipts=recent.slice(0,-1);
    const growing=last.ageMs>=2*last.durationMs && previousReceipts.some(previous=>
      last.at-previous.at>=5000 && last.at-previous.at<=8000 &&
      last.ageMs-previous.ageMs>=0.75*last.durationMs);
    // First copies can keep missing a production interval by a material amount without
    // getting progressively later. That delay still erodes the viewers' playable lead.
    const lateForOpening=(receipt:Receipt)=>receipt.ageMs>=1.15*receipt.durationMs;
    const lingering=recent.length>=3 && lateForOpening(last) && previousReceipts.some(previous=>{
      const elapsed=last.at-previous.at;
      return elapsed>=0.75*last.durationMs && elapsed<=3*last.durationMs && lateForOpening(previous);
    });
    if(!growing&&!lingering)return false;
    const seen=pressure.snapshot(at);
    if(seen.uploads<4 || seen.busyShare<0.70 || seen.bitsPerSecond===null)return false;
    const budget=0.90*seen.bitsPerSecond;
    if(rateCost(level)<=budget)return false;
    // The new target needs room to deliver the originals still outstanding as
    // well as the next fragment. Step as far as the measured opening budget needs.
    const fits=levels.findIndex((_,i)=>i>level&&rateCost(i)<=budget);
    const next=fits>=0?fits:levels.length-1;
    if(next<=level)return false;
    level=next;lastChange=at;recent=[];
    reason=growing?'opening first-copy age rising on a busy sender':'opening first copies stay late on a busy sender';
    return true;
  }

  function pruneDemand(at:number){
    for(const [peer,demand] of demands)if(demand.until<=at||!demand.current())demands.delete(peer);
  }
  function requested(peer:string,sequence:number,current:()=>boolean){
    if(!originals.has(sequence)||!current())return;
    pruneDemand(now());
    if(demands.size>=128&&!demands.has(peer))return;
    const demand:Demand={current,until:Infinity};
    demands.set(peer,demand);
    return {
      piece(){if(demands.get(peer)===demand&&demand.until===Infinity&&current())lastProgress=now();},
      end(interrupted:boolean){
        if(demands.get(peer)!==demand||demand.until!==Infinity)return;
        if(interrupted&&current())demand.until=now()+INTERRUPTED_DEMAND_MS;
        else demands.delete(peer);
      },
    };
  }

  // A picture with outstanding requests and a recent delivery can still be making new fragments while the
  // uplink has stopped. Verified piece progress prevents a slow, moving transfer from counting as silence.
  function stoppedSending(at:number):boolean {
    pruneDemand(at);
    if (level===levels.length-1 || !demands.size || !Number.isFinite(lastTransfer) || at-lastProgress<STOPPED_MS) return false;
    let waiting=0, oldest=Infinity;
    for (const item of originals.values()) if (!item.sent && item.madeAt>lastTransfer-item.durationMs) {waiting++; oldest=Math.min(oldest,item.madeAt);}
    if (waiting<2 || at-oldest<STOPPED_MS) return false;
    if (level===0 && !wasPressed) return false;
    if (at-lastRaise<60_000) retryRaiseMs=Math.min(10*60_000,retryRaiseMs*2);
    level=levels.length-1; lastChange=at; recent=[]; reason='fragments waiting and nothing sent';
    return true;
  }
  function clearEvidence() {
    pressure.reset();
    recent = [];
    floorRecovery=undefined;
    lastTransfer = -Infinity;
    lastProgress = -Infinity;
    wasPressed = false;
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
      if (level>0 && level===levels.length-1) floorRecovery=[];
      lastTransfer=lastProgress=at;
      item.sent=true;
      return;
    }
    lastTransfer=lastProgress=at;
    pressure.add(at,elapsedMs,bytes);
    const seen=pressure.snapshot(at);
    wasPressed=seen.uploads>=4&&seen.busyShare>=BUSY_BEFORE_STOP&&seen.bitsPerSecond!==null&&rateCost(level)>0.90*seen.bitsPerSecond;
    // Duplicate copies consumed real uplink, but cannot stand in for further programme delivery.
    if (item.sent) {openingPressure(at);return;}
    item.sent=true;
    const receipt={sequence,at,ageMs:Math.max(0,at-item.madeAt),durationMs:item.durationMs,elapsedMs};
    recent=recent.filter(x=>at-x.at<=60_000);
    recent.push(receipt);
    if(openingPressure(at))return;
    const previous=recent.slice(0,-1).reverse().find(x=>at-x.at>=item.durationMs && at-x.at<=8000);
    const late=(r:Receipt)=>r.ageMs>=3*r.durationMs;
    if (previous && late(previous) && late(receipt) && seen.pressed && seen.bitsPerSecond!==null &&
        rateCost(level)>0.90*seen.bitsPerSecond && at-lastChange>=6000) {
      if (floorRecovery) floorRecovery=[];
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
    const reorderedRecovery=recoveredThroughReordering(receipt,seen);
    if (!timely(receipt)) {recent=[receipt]; return;}
    const timelyWindow=recent.filter(x=>timely(x));
    // Begin the continuous window after the last late receipt, even if old backlog is draining quickly.
    const lastLate=recent.filter(x=>!timely(x)).at(-1)?.at ?? -Infinity;
    const calm=timelyWindow.filter(x=>x.at>lastLate);
    if ((reorderedRecovery || (calm.length>=8 && at-calm[0].at>=RECOVERY_WINDOW_MS)) && at-lastChange>=retryRaiseMs &&
        seen.uploads>=4 && seen.busyShare*rateCost(level-1)/rateCost(level)<0.75) {
      level--; lastChange=at; lastRaise=at; recent=[]; floorRecovery=undefined;
      reason='sustained timely copies with sending headroom';
    }
  }
  function audienceChanged(){openingSince=undefined;originals.clear();demands.clear();clearEvidence();}
  return {
    produced,requested,completed,audienceChanged,update:()=>{stoppedSending(now());return levels[level];},
    reset(){audienceChanged();level=0;lastChange=-Infinity;lastRaise=-Infinity;retryRaiseMs=30_000;reason='nominal';},
    snapshot(){
      const last=recent.at(-1);
      return {videoBitsPerSecond:levels[level],level,reason,samples:recent.length,lastCompletedAgeMs:last?.ageMs??null,
        lastCompletionMs:last?.at??null,upload:pressure.snapshot(now())};
    },
  };
}
