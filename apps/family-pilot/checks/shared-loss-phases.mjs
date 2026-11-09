// Narrow scenario: bounded real scarcity and three explicit, verified recoveries.
// These windows never assert that unconfirmed native bytes were delivered.
export function classifySharedLossEvents(events,marks,{complete=false,ledgerOverflow=0}={}) {
 if(!Array.isArray(events)||!Array.isArray(marks)||ledgerOverflow!==0)throw Error('loss events, marks or complete ledger unavailable');
 const required=['before-low-rate','low-rate-started','low-rate-end','restored-rate-start','restored-fresh-pcm-proved','recovery-fault-start','recovery-fault-end',...(complete?['paused-fault-start','paused-fault-end','live-resume-start','live-resume-end','manual-fault-start','manual-fault-end']:[])];
 if(marks.length!==required.length||marks.some((m,i)=>m?.name!==required[i]||!Number.isFinite(m.at)||m.at<0||(i>0&&m.at<=marks[i-1].at)))throw Error('missing, unordered or invalid phase marks');
 const t=Object.fromEntries(marks.map(m=>[m.name,m.at]));
 const span=(a,b,max)=>{if(t[b]<t[a]||t[b]-t[a]>max)throw Error('phase duration out of bounds')};
 span('before-low-rate','low-rate-started',3000);span('low-rate-end','restored-rate-start',3000);
 // Combined stage work is bounded by the existing 450s run deadline; cap the
 // scarcity plus restored PCM phase at 300s and each explicit fault at its
 // existing connection/append/tone or connection/paused verification budget.
 span('low-rate-started','restored-fresh-pcm-proved',300000);span('recovery-fault-start','recovery-fault-end',90000);
 if(complete){span('paused-fault-start','paused-fault-end',50000);span('live-resume-start','live-resume-end',35000);span('manual-fault-start','manual-fault-end',90000)}
 const windows=[['scarcity-and-restored-pcm',t['low-rate-started'],t['restored-fresh-pcm-proved']],['explicit-recovery',t['recovery-fault-start'],t['recovery-fault-end']],...(complete?[['explicit-paused',t['paused-fault-start'],t['paused-fault-end']],['explicit-live-resume',t['live-resume-start'],t['live-resume-end']],['explicit-manual',t['manual-fault-start'],t['manual-fault-end']]]:[])];
 const counts=Object.fromEntries(windows.map(([name])=>[name,{closes:0,drops:0,droppedBytes:0,nativeUnconfirmedBytes:0,historicPreWindowObservations:0,historicPreWindowObservedBytes:0}])),classified=[],registered=new Map(),closed=new Map();
 for(const e of events){
  if(!e||!['closed','drop'].includes(e.type)||e.lane!=='audio'||!/^audio-[1-9]\d*$/.test(e.channelAlias||'')||!Number.isFinite(e.at)||e.at<0||!Number.isFinite(e.registeredAtMs)||e.registeredAtMs<0||e.registeredAtMs>e.at)throw Error('invalid or non-audio loss event');
  const priorRegistration=registered.get(e.channelAlias);if(priorRegistration!==undefined&&priorRegistration!==e.registeredAtMs)throw Error('channel registration mismatch');registered.set(e.channelAlias,e.registeredAtMs);
  if(e.type==='closed'){if(closed.has(e.channelAlias))throw Error('duplicate channel closure');closed.set(e.channelAlias,e.at)}else if(closed.get(e.channelAlias)!==e.at)throw Error('drop lacks matching closure');
  const match=windows.filter(([,start,end])=>e.at>=start&&e.at<=end);if(match.length!==1)throw Error('loss event outside bounded phases');
  const [name,start]=match[0],n=counts[name];
  if(e.type==='closed'){
   if(!Number.isSafeInteger(e.nativeAtClose)||e.nativeAtClose<0||!Number.isSafeInteger(e.lastNativeObserved)||e.lastNativeObserved<0||!Number.isSafeInteger(e.nativeUnconfirmedBytes)||e.nativeUnconfirmedBytes!==Math.max(e.nativeAtClose,e.lastNativeObserved))throw Error('invalid native close evidence');
   if(e.lastNativeObservedAt!==null&&(!Number.isFinite(e.lastNativeObservedAt)||e.lastNativeObservedAt<e.registeredAtMs||e.lastNativeObservedAt>e.at))throw Error('invalid native observation time');
   if(e.lastNativeObserved>0&&!Number.isFinite(e.lastNativeObservedAt))throw Error('native observation timestamp missing');
   const historicPreWindow=e.lastNativeObserved>0&&e.lastNativeObservedAt<start;
   if(historicPreWindow){n.historicPreWindowObservations++;n.historicPreWindowObservedBytes+=e.lastNativeObserved}
   n.closes++;n.nativeUnconfirmedBytes+=e.nativeUnconfirmedBytes;classified.push({...e,observationRelation:historicPreWindow?'historic-pre-window':'within-window-or-zero',preWindowObservationAgeMs:historicPreWindow?start-e.lastNativeObservedAt:null});
  }else{if(!Number.isSafeInteger(e.bytes)||e.bytes<=0)throw Error('invalid dropped bytes');n.drops++;n.droppedBytes+=e.bytes;classified.push({...e})}
 }
 const values=Object.values(counts),totals={nativeUnconfirmedUpperBoundBytes:values.reduce((n,x)=>n+x.nativeUnconfirmedBytes,0),queuedDroppedBytes:values.reduce((n,x)=>n+x.droppedBytes,0),queuedDroppedFrames:values.reduce((n,x)=>n+x.drops,0),historicPreWindowObservations:values.reduce((n,x)=>n+x.historicPreWindowObservations,0),historicPreWindowObservedBytes:values.reduce((n,x)=>n+x.historicPreWindowObservedBytes,0)};return {lossEvidenceVersion:'same-end-shared-loss/2',scenario:'audio-recovery-with-bounded-stress',windows:windows.map(([name,start,end])=>({name,start,end})),counts,totals,events:classified};
}

// Observations describe what happened during the explicit action; they do not
// prove that the action caused every connection change or delivered any bytes.
export function requireSharedLiveResumeProof(p){
 const finite=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0,integer=n=>Number.isSafeInteger(n)&&n>=0;
 if(!p||p.trustedClicks!==1||p.gestures!==2||p.gestureDropped!==0||p.analyserRunning!==true||p.sameEpoch!==true||!finite(p.startedAt)||!finite(p.finishedAt)||p.finishedAt<=p.startedAt||p.finishedAt-p.startedAt>35000||!finite(p.nativeAdvance)||p.nativeAdvance<.5||!integer(p.toneSamples)||p.toneSamples<3||!finite(p.maxRms)||p.maxRms<=.001)throw Error('live resume action or fresh sound proof unavailable');
 if(!Array.isArray(p.gestureEvents)||p.gestureEvents.length!==2||p.gestureEvents[0]?.type!=='pointerdown'||p.gestureEvents[1]?.type!=='click'||p.gestureEvents.some((e,i)=>!finite(e.at)||e.at<p.startedAt||e.at>p.finishedAt||(i>0&&e.at<p.gestureEvents[i-1].at)))throw Error('live resume gesture sequence unavailable or changed');
 if(!integer(p.beforeCount)||!integer(p.afterCount)||!integer(p.beforeIndex)||!integer(p.afterIndex)||p.beforeIndex>=p.beforeCount||p.afterIndex>=p.afterCount||!integer(p.beforeVerified)||!integer(p.afterVerified)||p.afterVerified<=p.beforeVerified||!integer(p.beforeSequence)||!integer(p.afterSequence)||p.afterSequence<=p.beforeSequence)throw Error('live resume connection or fresh append proof unavailable');
 const mode=p.afterCount===p.beforeCount&&p.afterIndex===p.beforeIndex&&p.previousState==='connected'?'resumed-existing':p.afterCount>p.beforeCount&&p.afterIndex>=p.beforeCount&&p.previousState==='closed'?'rejoined':null;
 if(!mode)throw Error('live resume connection mode unproved');return mode;
}
