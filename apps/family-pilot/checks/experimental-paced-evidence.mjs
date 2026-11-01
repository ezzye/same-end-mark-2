// Conservative analysis of diagnostic data. This does not turn diagnostics into acceptance.
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
export function markerEvidence(report) {
  const windowMs=report?.calibration?.fftWindowMs;
  if(!Number.isFinite(windowMs)||!Array.isArray(report.toneTransitions)||!Array.isArray(report.final?.flashes))return {status:'inconclusive',reason:'Missing FFT calibration, onset brackets or presented markers'};
  const markers=[];
  for(const sourceTime of [2,18]){
    const flash=report.final.flashes.find(x=>Math.abs(x.mediaTime-sourceTime)<.025);
    const tone=report.toneTransitions.find(x=>Math.abs(x.firstPositive?.audioTime-sourceTime)<.25);
    if(!flash||!tone?.lastNegative||flash.associationError!==0||flash.confident!==true)return {status:'inconclusive',reason:`Missing associated flash or bracket at ${sourceTime}s`,markers};
    // Even assuming the reported video timestamp is exact, an analyser window may
    // contain older samples. Full-window allowance is deliberately conservative.
    const lower=tone.lastNegative.readStart-windowMs-flash.expected, upper=tone.firstPositive.at-flash.expected;
    if(!Number.isFinite(lower)||!Number.isFinite(upper)||lower>upper)return {status:'inconclusive',reason:'Invalid timestamp bracket',markers};
    markers.push({sourceTime,offsetIntervalMs:[lower,upper],flash,tone});
  }
  const first=markers[0].offsetIntervalMs,second=markers[1].offsetIntervalMs;
  const driftIntervalMs=[second[0]-first[1],second[1]-first[0]];
  const definitelyOutside=markers.some(({offsetIntervalMs:[lo,hi]})=>lo>100||hi< -100)||driftIntervalMs[0]>50||driftIntervalMs[1]< -50;
  return {status:definitelyOutside?'fail':'inconclusive',markers,driftIntervalMs,reason:definitelyOutside?'Even the optimistic clock assumptions violate a frozen marker gate':'Graph-tap to presentation clock uncertainty and callback association are not bounded; interval containment has not been established'};
}
if(process.argv[1]?.endsWith('experimental-paced-evidence.mjs')){
  assert(process.argv[2],'provide a diagnostic JSON file');const report=JSON.parse(await readFile(process.argv[2],'utf8'));
  console.log(JSON.stringify(markerEvidence(report),null,2));process.exitCode=1;
}
