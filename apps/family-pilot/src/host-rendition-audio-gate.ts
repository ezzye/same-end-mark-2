type AudioProgress={required:boolean;failed:boolean;expectedEpoch?:string;epoch?:string;state?:string;edgeMs?:number|null;headAgeMs?:number};
/** Conservative optional-work admission from local source progress, not proof
 * that a remote participant can hear sound or has spare network capacity.
 */
export function createHostRenditionAudioGate(now:()=>number=()=>performance.now()){
 let epoch:string|undefined,edge=-Infinity,advanced=-Infinity,edgeAt=-Infinity,lastTime=-Infinity;
 const resetProgress=()=>{edge=advanced=edgeAt=-Infinity};
 const fail=()=>{resetProgress();return true};
 const reset=()=>{epoch=undefined;lastTime=-Infinity;resetProgress()};
 return {
  reset,
  held(input:AudioProgress){
   if(!input.required){reset();return false}
   const at=now();
   if(!Number.isFinite(at)||at<lastTime)return fail();
   lastTime=at;
   if(epoch!==input.expectedEpoch){epoch=input.expectedEpoch;resetProgress()}
   if(input.failed||!epoch||input.epoch!==epoch||input.state!=='running'||
      typeof input.edgeMs!=='number'||!Number.isFinite(input.edgeMs)||input.edgeMs<0||
      typeof input.headAgeMs!=='number'||!Number.isFinite(input.headAgeMs)||input.headAgeMs<0||input.headAgeMs>1500||input.edgeMs<edge)return fail();
   // A fresh-looking stationary head is only a baseline. Admission needs a
   // later observation whose actual media edge advances within this window.
   if(edge===-Infinity||at-edgeAt>1500){edge=input.edgeMs;edgeAt=at;advanced=-Infinity;return true}
   if(input.edgeMs>edge){if(at>edgeAt)advanced=at;edge=input.edgeMs;edgeAt=at}
   return at-advanced>1500;
  },
 };
}
