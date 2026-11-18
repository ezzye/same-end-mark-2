/** Remove ASR annotations, including windows containing only crowd noise or music. */
export function programmeSpeech(text:string):string {
 const words=text.replace(/\[[^\]]*\]|\([^)]*\)|[♪♫♬]+/gu,' ').replace(/[^\p{L}\p{N}\s']/gu,' ').trim();
 if(!/[\p{L}\p{N}]/u.test(words) || /^(?:(?:music|playing|applause|cheering|crowd|audience|laughing|laughter|silence|inaudible|noise|clapping)\s*)+$/i.test(words))return '';
 return words;
}

/** Local policy only: the shared server-side AI budget is enforced separately. */
export function createVisualReadingPolicy(now:()=>number = () => performance.now()) {
 let lastSpeech = -Infinity, corroborateUntil = -Infinity, lastWake = -Infinity;
 const covered = (football:boolean, speechActive:boolean) => football && speechActive && now() >= lastSpeech && now() - lastSpeech < 30_000;
 const warranted = (scorePending:boolean) => scorePending || now()<corroborateUntil;
 return {
  reset(){lastSpeech = corroborateUntil = lastWake = -Infinity},
  speech(text:string){
   const at=now();
   const words=programmeSpeech(text);
   if(!words)return false;
   lastSpeech=at;
   // A goal mention alone is often a replay or already resolved. Locally check
   // specific decisions and explicitly uncertain goals, with a repetition guard.
   const decision=/\b(?:penalty|var|offside|red card)\b/i.test(words);
   const uncertainGoal=/\b(?:is it|was it|could be|might be|maybe|possible|checking|check|whether)\b.{0,50}\bgoal\b|\bgoal\b.{0,50}\b(?:checking|check|under review)\b/i.test(words);
   if((decision||uncertainGoal) && at-lastWake>=45_000){lastWake=at;corroborateUntil=at+25_000;return true}
   return false;
  },
  subtitle(football:boolean,speechActive:boolean,scorePending:boolean){return !covered(football,speechActive)||warranted(scorePending)},
  // In football, even a local decision cue is not sufficient to spend. With
  // speech absent or stale, the caller additionally requires an unknown stable
  // graphic, spacing and deduplication before any automatic provider request.
  graphic(football:boolean,speechActive:boolean,_scorePending:boolean){return !covered(football,speechActive)},
  relaxed(football:boolean,speechActive:boolean,scorePending:boolean){return covered(football,speechActive)&&!warranted(scorePending)},
 };
}
