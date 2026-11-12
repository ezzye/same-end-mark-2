// Match the existing adaptive-delivery 180s observation lifetime. Freshness is
// not a bandwidth, delivery deadline, or sustained-capacity guarantee.
const SAMPLE_TTL_MS=180_000, EXPLORE_OPPORTUNITIES=2;
type Sample={bytes:number;elapsed:number;first:number;at:number;epoch:number};
type State={sample?:Sample;failed:boolean;opportunities:number};
type Candidate<T>={link:T;queued:number};
export function createSupplierSelection<T extends object>(clock:()=>number=()=>performance.now()){
 const stats=new WeakMap<T,State>();let epoch=0,last=-Infinity;
 const readClock=()=>{const t=clock();if(!Number.isFinite(t)){epoch++;last=-Infinity;return NaN}if(t<last)epoch++;last=t;return t};
 const state=(link:T)=>{let s=stats.get(link);if(!s){s={failed:false,opportunities:0};stats.set(link,s)}return s};
 const fresh=(s:State,now:number)=>!!s.sample&&Number.isFinite(now)&&s.sample.epoch===epoch&&now>=s.sample.at&&now-s.sample.at<SAMPLE_TTL_MS;
 return {
  reset(link:T){stats.delete(link)},
  begin(link:T){readClock();const capturedEpoch=epoch,token=state(link);return {
   attempt(){readClock();if(stats.get(link)===token&&capturedEpoch===epoch)token.opportunities=0},
   success(bytes:number,elapsed:number,first:number){const at=readClock();if(stats.get(link)!==token||capturedEpoch!==epoch)return;if(bytes>0&&Number.isFinite(elapsed)&&elapsed>0&&Number.isFinite(first)&&first>=0&&first<=elapsed&&Number.isFinite(at)){token.sample={bytes,elapsed,first,at,epoch};token.failed=false}},
   failure(){readClock();if(stats.get(link)===token&&capturedEpoch===epoch)token.failed=true}
  }},
  order(candidates:Candidate<T>[],objectBytes:number){
   const ordered=[...candidates];if(!ordered.length)return [];
   // Only equally least-busy ready links accumulate opportunities. Queued
   // jobs are known locally; no queue bytes or remote load are inferred.
   const minimum=Math.min(...ordered.map(x=>x.queued)),idle=ordered.filter(x=>x.queued===minimum),rest=ordered.filter(x=>x.queued!==minimum),now=readClock();
   const known:Candidate<T>[]=[],unknown:Candidate<T>[]=[],failed:Candidate<T>[]=[];
   for(const x of idle){const st=state(x.link);if(st.failed){failed.push(x);st.failed=false}else if(fresh(st,now))known.push(x);else{st.opportunities=Math.min(EXPLORE_OPPORTUNITIES,st.opportunities+1);unknown.push(x)}}
   known.sort((a,b)=>{const x=state(a.link).sample!,y=state(b.link).sample!;return (x.first+objectBytes*x.elapsed/x.bytes)-(y.first+objectBytes*y.elapsed/y.bytes)});
   unknown.sort((a,b)=>state(b.link).opportunities-state(a.link).opportunities);
   const due=unknown.filter(x=>state(x.link).opportunities>=EXPLORE_OPPORTUNITIES),waiting=unknown.filter(x=>state(x.link).opportunities<EXPLORE_OPPORTUNITIES);
   return [...(known.length?[...due,...known,...waiting]:unknown),...failed,...rest].map(x=>x.link);
  }
 };
}
