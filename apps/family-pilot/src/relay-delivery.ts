// A receiver can measure how long its verified download took. The supplier independently sees
// the full object leave its live serving slot. Only matching observations inform the next first copy.
const MAX_PEERS=256, MAX_PAIRS=512, MAX_ELAPSED_MS=60_000;
type Observation={supplier:string;receiver:string;at:number;upload?:number;download?:number;retired?:boolean};
type Rate={value:number;at:number};

export function createRelayDelivery(now:()=>number,fragmentMs:number){
  const observations=new Map<string,Observation>(),rates=new Map<string,Rate>();
  const lifetime=6*fragmentMs;
  function estimate(peer:string){
    const rate=rates.get(peer);
    return rate&&now()-rate.at<lifetime?rate.value:undefined;
  }
  return {
    estimate,
    observe(side:'upload'|'download',hash:string,supplier:string,receiver:string,elapsed:unknown,durationMs:number,others:number){
      if(supplier===receiver||typeof elapsed!=='number'||!Number.isSafeInteger(elapsed)||elapsed<1||elapsed>MAX_ELAPSED_MS)return;
      const key=JSON.stringify([hash,supplier,receiver]),t=now();
      let pair=observations.get(key);
      if(!pair){
        // An old fragment's two reports cannot be combined after the freshness window.
        // Keep matched pairs for the lifetime of their signed head so replays cannot renew a rate.
        while(observations.size&&t-observations.values().next().value!.at>60_000)observations.delete(observations.keys().next().value!);
        if(observations.size>=MAX_PAIRS)return;
        pair={supplier,receiver,at:t};observations.set(key,pair);
      }
      if(pair.retired||pair[side]!==undefined||t-pair.at>=lifetime)return;
      pair[side]=elapsed;
      if(pair.upload===undefined||pair.download===undefined)return;
      const sample=Math.min(2*Math.max(1,others),durationMs/Math.max(pair.upload,pair.download)),previous=estimate(supplier);
      rates.delete(supplier);
      rates.set(supplier,{value:previous===undefined?sample:0.7*previous+0.3*sample,at:t});
      if(rates.size>MAX_PEERS)rates.delete(rates.keys().next().value!);
    },
    snapshot(){
      const active:Record<string,number>=Object.create(null);
      for(const peer of rates.keys()){const value=estimate(peer);if(value!==undefined)active[peer]=Math.round(value*100)/100;}
      return active;
    },
    forget(peer:string){
      rates.delete(peer);
      // Keep the deduplication key while the signed fragment can still be replayed.
      for(const pair of observations.values())if(pair.supplier===peer||pair.receiver===peer)pair.retired=true;
    },
    reset(){observations.clear();rates.clear();},
  };
}
