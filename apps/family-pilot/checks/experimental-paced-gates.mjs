// Evaluate only this local fixture's predeclared gates, never production or peer qualification.
export function evaluatePaced(report) {
  const checks=[];const add=(name,ok,detail)=>checks.push({name,status:ok?'pass':'fail',detail});
  const event=name=>report.events?.find(e=>e.type===name), hold=event('hold'), exhausted=event('exhausted-challenge'), tone=event('fresh-tone'), release=event('release'), pause=event('pause'), pauseEnd=event('pause-end');
  if(!report || report.error || !report.events)return {status:'fail',reason:'Diagnostic did not complete',checks};
  const marker=report.markerGate || {status:'inconclusive'};checks.push({name:'reported marker intervals',status:marker.status,detail:marker.reason});
  const f=report.freshness, ch=report.challenge, a=report.audit;
  add('video hold and stalled frames',!!(hold&&exhausted&&tone&&release&&report.releasedAt-report.holdAt>=4000&&exhausted.s.video.frames===tone.s.video.frames&&tone.s.video.frames===release.s.video.frames&&exhausted.s.video.buffered.some(([s,e])=>exhausted.s.video.time>=s&&exhausted.s.video.time>=e-.12)),{holdAt:report.holdAt,releasedAt:report.releasedAt,frames:[exhausted?.s.video.frames,tone?.s.video.frames,release?.s.video.frames]});
  add('fresh challenge and audio progress',!!(ch&&f?.fragment&&f.arrival&&f.selectedAt>=report.exhaustedAt&&f.firstSampleAt>f.selectedAt&&f.arrival.at>f.firstSampleAt&&f.observedAt>f.arrival.at&&f.observedAt<report.releasedAt&&report.challengeDb> -60&&tone?.spectrum?.marginDb>=15&&tone?.s.audio.currentTime-exhausted?.s.audio.currentTime>=2),{challenge:ch,freshness:f,db:report.challengeDb});
  const delta=(report.mapping?.sourceOffsets?.audio?.sourceMinusMovie??NaN)-(report.mapping?.sourceOffsets?.video?.sourceMinusMovie??NaN), rec=report.recovery;
  const skew=rec?rec.s.audio.currentTime+delta-rec.s.video.lastMediaTime:NaN;
  add('bounded video recovery',!!(rec&&report.seekedAt>=report.releasedAt&&rec.at-report.releasedAt<=3000&&Number.isFinite(skew)&&Math.abs(skew)<=.1&&rec.s.video.frames>event('seek')?.s.video.frames&&rec.s.video.muted),{recoveryMs:rec?.at-report.releasedAt,presentedFrameSkewSeconds:skew});
  add('pause while audio arrives',!!(pause&&pauseEnd&&pauseEnd.arrivals>0&&Math.abs(pause.s.audio.currentTime-pauseEnd.s.audio.currentTime)<=.03&&Math.abs(pause.s.video.time-pauseEnd.s.video.time)<=.03),{arrivals:pauseEnd?.arrivals,audio:[pause?.s.audio.currentTime,pauseEnd?.s.audio.currentTime],video:[pause?.s.video.time,pauseEnd?.s.video.time]});
  const alignments=report.events.filter(x=>x.type==='startup-align'||x.type==='resume-align');
  add('bounded startup and resume alignment',alignments.every(x=>x.aligned===true),{maxJumpSeconds:.2,alignments});
  add('native receiver and lifecycle audit',!!(report.decoderAbsent&&report.auxStatus?.state==='finished'&&report.drain?.audio.state==='ended'&&report.drain?.video.ended===true&&report.errors?.length===0&&a?.errors?.length===0&&a?.remaining?.length===0&&a?.exit?.code===0&&a?.exit?.signal===null),{decoderAbsent:report.decoderAbsent,auxState:report.auxStatus?.state,auditErrors:a?.errors});
  return {status:checks.some(c=>c.status==='fail')?'fail':checks.some(c=>c.status==='inconclusive')?'inconclusive':'pass',scope:'local generated browser fixture only',checks};
}

/** Negative controls must prove they exercised the intended withheld/wrong signal. */
export function evaluateFreshnessNegative(report) {
  const checks=[],add=(name,ok)=>checks.push({name,status:ok?'pass':'fail'}), event=name=>report.events?.find(e=>e.type===name);
  if(!report || report.error || !['no-new-audio','wrong-frequency'].includes(report.mode) || !report.events)return {status:'fail',reason:'Negative control did not complete',checks};
  const ex=event('exhausted-challenge'),release=event('release'),wrong=event('wrong-tone'),f=report.freshness,a=report.audit;
  add('held and exhausted before selection',!!(ex&&release&&report.releasedAt-report.holdAt>=4000&&report.challenge?.selectedAt>=report.exhaustedAt&&ex.s.video.frames===release.s.video.frames));
  add('challenge not detected',!event('fresh-tone')&&!report.challengeToneAt);
  if(report.mode==='no-new-audio')add('challenge fragment withheld during hold',!!(f?.fragment&&f.arrival&&f.arrival.at>report.releasedAt));
  else add('different frequency actually measured during hold',!!(wrong&&wrong.db> -60&&wrong.spectrum?.marginDb>=15&&f?.fragment&&f.arrival&&f.firstSampleAt>f.selectedAt&&f.arrival.at>f.firstSampleAt&&f.arrival.at<report.wrongToneAt&&report.wrongToneAt<report.releasedAt&&wrong.s.video.frames===ex?.s.video.frames));
  add('native end and observed cleanup',!!(report.drain?.audio.state==='ended'&&report.drain?.video.ended===true&&a?.errors?.length===0&&a?.remaining?.length===0&&a?.exit?.code===0&&a?.exit?.signal===null));
  return {status:checks.every(x=>x.status==='pass')?'pass':'fail',scope:'local negative control only',checks};
}
