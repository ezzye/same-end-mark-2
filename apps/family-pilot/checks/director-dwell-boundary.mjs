// Test observer only: a verified next-source play ends reading, not a later playing event.
export function deriveDirectorDwell({naturalEnd,laterSource,mediaEvents,events,playingObservations}) {
 const boundary=mediaEvents.find(e=>e.type==='play'&&e.trusted&&e.source===laterSource&&e.at>=naturalEnd);
 const playing=boundary&&mediaEvents.find(e=>e.type==='playing'&&e.trusted&&e.source===laterSource&&e.at>=boundary.at);
 const unexpected=mediaEvents.some(e=>e.at>=naturalEnd&&(
  e.type==='playing'&&(!boundary||e.at<boundary.at)||
  (e.type==='play'||e.type==='playing')&&(!e.trusted||e.source!==laterSource)&&(!boundary||e.at<=boundary.at)
 ));
 if(!boundary||!playing||unexpected)return {policy:'trusted-bound-play-v1',boundaryValid:false,intervals:[]};
 const intervals=events.filter(e=>e.at>=naturalEnd&&e.at<=boundary.at&&e.end!==null).map(e=>{
  const end=Math.min(e.end,boundary.at),visible=e.visible.filter(s=>s.at>=e.at&&s.at<end),samples=playingObservations.filter(s=>s.at>=e.at&&s.at<end);
  return {kind:e.kind,startMs:e.at-naturalEnd,dwellMs:end-e.at,words:e.words,decoded:e.decoded,visibleSamples:visible.filter(s=>s.visible).length,totalSamples:visible.length,allVisibleAfterFirst:visible.every(s=>s.visible),visibleSpanMs:visible.length>1?visible.at(-1).at-visible[0].at:0,playingSamples:samples.length};
 });
 return {policy:'trusted-bound-play-v1',boundaryValid:true,boundaryMs:boundary.at-naturalEnd,intervals};
}
export function directorDwellPasses(result){
 const a=result.intervals;
 return result.boundaryValid&&a.length===2&&a[0].kind!==a[1].kind&&a[1].startMs+a[1].dwellMs-a[0].startMs<=32000&&a.some(e=>e.kind==='image'&&e.decoded&&e.dwellMs>=8000&&e.visibleSpanMs>=7500&&e.allVisibleAfterFirst&&e.playingSamples===0)&&a.some(e=>e.kind!=='image'&&e.words>0&&e.dwellMs>=Math.max(12000,Math.ceil(e.words*60000/180))&&e.visibleSpanMs>=11500&&e.allVisibleAfterFirst&&e.playingSamples===0);
}
