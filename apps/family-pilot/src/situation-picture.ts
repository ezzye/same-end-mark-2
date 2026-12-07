/** Sender-only control from distinct, completed original fragments. All times use the same monotonic clock. */
export function createSituationPicture(top:number,now:()=>number){
 const levels=[top,300_000,220_000,150_000].filter((v,i,a)=>v>0&&v<=top&&a.indexOf(v)===i).sort((a,b)=>b-a);
 type Sample={at:number;age:number;duration:number;elapsed:number;sequence:number};
 const pending=new Map<number,{at:number;duration:number}>();let samples:Sample[]=[],level=0,lastSequence=-1,reason='nominal';
 const clearEvidence=()=>{pending.clear();samples=[];lastSequence=-1};
 return {
  produced(sequence:number,durationMs:number){if(!Number.isSafeInteger(sequence)||sequence<1||!(durationMs>0))return;pending.set(sequence,{at:now(),duration:durationMs});while(pending.size>128)pending.delete(pending.keys().next().value!);},
  completed(sequence:number,elapsedMs:number){
   const at=now(),item=pending.get(sequence);
   // Ignore duplicates, old uploads, untracked material and invalid timings. A sequence gap starts a new measurement;
   // a future fragment is not credit for missing fragments, even though it can become the new live edge.
   if(!item||sequence<=lastSequence||!Number.isFinite(elapsedMs)||elapsedMs<=0||elapsedMs>120000)return;
   if(lastSequence>=0&&sequence!==lastSequence+1)samples=[];
   if(samples.length&&at-samples.at(-1)!.at>8000)samples=[];
   for(const key of pending.keys())if(key<=sequence)pending.delete(key);
   lastSequence=sequence;samples.push({at,age:Math.max(0,at-item.at),duration:item.duration,elapsed:elapsedMs,sequence});
   samples=samples.filter(s=>at-s.at<=40000).slice(-24);
  },
  update(){
   const at=now(),last=samples.at(-1);if(!last||at-last.at>8000)return levels[level];
   const recent=samples.filter(s=>at-s.at<=40000),first=recent[0];if(!first||recent.length<4)return levels[level];
   const span=last.at-first.at;if(span<8000)return levels[level];
   const programme=recent.slice(1).reduce((n,s)=>n+s.duration,0),pace=programme/span;
   // Slow completed first copies must both fall behind real time and show growing measured age.
   if(level<levels.length-1&&last.age>=6000&&last.age-first.age>=3000&&pace<0.90){
    const step=pace<0.65?2:1;level=Math.min(levels.length-1,level+step);reason='completed copies fell behind';samples=[];return levels[level];
   }
   // Fast completed uploads over a full 30-second period give conservative evidence for one step up.
   if(level>0&&span>=30000&&recent.length>=8&&last.age<=3000&&pace>=0.95&&
      recent.every(s=>s.elapsed<=s.duration*0.6)){
    level--;reason='sustained completed-upload headroom';samples=[];
   }
   return levels[level];
  },
  audienceChanged(){clearEvidence()},
  reset(){clearEvidence();level=0;reason='nominal'},
  snapshot(){const last=samples.at(-1);return {videoBitsPerSecond:levels[level],level,reason,lastCompletedAgeMs:last?.age??null,lastCompletionMs:last?.at??null,samples:samples.length}},
 };
}
