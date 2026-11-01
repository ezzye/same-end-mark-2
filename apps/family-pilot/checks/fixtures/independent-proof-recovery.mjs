// Browser-clock proxy: retain every callback through the fixed 3s window.
export function evaluateRecovery({frames,overflow,releaseAt,releaseCallStart,fixedFrame,baselineVideoTime,baselineAudioTime,ackAt,windowComplete}) {
 if(overflow)return {status:'fail',reason:'recovery ledger overflow'};
 if(!Array.isArray(frames)||![releaseAt,releaseCallStart,fixedFrame,baselineVideoTime,baselineAudioTime].every(Number.isFinite)||releaseCallStart>releaseAt)return {status:'fail',reason:'invalid recovery inputs'};
 const deadline=releaseAt+3000,tailStart=deadline-500;let previousFrame=fixedFrame,previousVideo=baselineVideoTime,previousAudio=baselineAudioTime,previousAt=releaseCallStart,streak=[],firstAlignedRun,firstAcknowledgedRun,lastBeforeTail;const tail=[];
 for(const item of frames){
  if(!item||![item.at,item.frame,item.videoMediaTime,item.audioTime,item.mappedSkew].every(Number.isFinite))return {status:'fail',reason:'nonfinite recovery callback'};
  if(item.at<releaseCallStart)return {status:'fail',reason:'new frame before release call'};
  if(item.at<previousAt||item.frame!==previousFrame+1)return {status:'fail',reason:'reordered or missing callback'};
  if(item.at>deadline)break;
  const advances=item.videoMediaTime>previousVideo&&item.audioTime>previousAudio;
  if(item.at>releaseAt){
   if(advances&&Math.abs(item.mappedSkew)<=.1)streak.push(item);else streak=[];
   if(streak.length>=3){
    const current=streak.slice(-3);
    if(!firstAlignedRun)firstAlignedRun={first:current[0],last:current[2]};
    if(!firstAcknowledgedRun&&Number.isFinite(ackAt)&&ackAt>=releaseAt&&ackAt<=current[0].at)firstAcknowledgedRun={first:current[0],last:current[2]};
   }
   if(item.at>=tailStart)tail.push({...item,advances});else lastBeforeTail=item;
  }
  previousAt=item.at;previousFrame=item.frame;previousVideo=item.videoMediaTime;previousAudio=item.audioTime;
 }
 if(!windowComplete)return {status:'pending',reason:'fixed recovery window still open',firstAlignedRun};
 if(!firstAcknowledgedRun)return {status:'fail',reason:'no acknowledged aligned three-frame run within recovery window',firstAlignedRun};
 if(tail.length&&(!lastBeforeTail||tail[0].at-lastBeforeTail.at>150))return {status:'fail',reason:'recovery tail lacks close predecessor',firstAlignedRun,lastBeforeTail,tail};
 if(tail.length<5)return {status:'fail',reason:'insufficient recovery tail callbacks',firstAlignedRun,tail};
 if(tail[0].at>tailStart+100||tail.at(-1).at<deadline-100)return {status:'fail',reason:'recovery tail does not cover fixed window',firstAlignedRun,tail};
 if(tail.some(x=>!x.advances||Math.abs(x.mappedSkew)>.1))return {status:'fail',reason:'recovery tail contains non-advancing or out-of-sync frame',firstAlignedRun,tail};
 if(tail.some((x,i)=>i>0&&x.at-tail[i-1].at>150))return {status:'fail',reason:'recovery tail callback gap exceeded',firstAlignedRun,tail};
 if(tail.at(-1).videoMediaTime-tail[0].videoMediaTime<.35)return {status:'fail',reason:'recovery tail video advance insufficient',firstAlignedRun,tail};
 return {status:'pass',firstAlignedRun,firstAcknowledgedRun,tailStart:tail[0].at,tailEnd:tail.at(-1).at,tailCount:tail.length,tailVideoAdvance:tail.at(-1).videoMediaTime-tail[0].videoMediaTime};
}
