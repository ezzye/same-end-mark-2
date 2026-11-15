import {boundedNativeError} from './owned-browser-safety.mjs';
// Private, bounded evidence and pure guard evaluation for sequential schema-2 sets.
export const MAX_DIAGNOSTIC_ROWS=64;
export const MAX_DIAGNOSTIC_BYTES=32768;
const number=n=>Number.isSafeInteger(n)&&n>=0?n:null;
const time=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0?n:null;
const bool=b=>typeof b==='boolean'?b:null;
const message=s=>typeof s==='string'?s.replace(/[\r\n\t]/g,' ').slice(0,240):null;
const systemEvidence=x=>x?{available:bool(x.available),pressureLevel:number(x.pressureLevel),normalLevel:number(x.normalLevel),warningLevel:number(x.warningLevel),criticalLevel:number(x.criticalLevel),swapUsedBytes:number(x.swapUsedBytes),reason:message(x.reason)}:null;
const fields=['pid','uid','startSec','startUsec','ledgerChargeBytes','rssBytes','lifetimePeakLedgerBytes','userCpuMachTicks','systemCpuMachTicks'];
function rowEvidence(row,uid){
 const result={};for(const key of fields)result[key]=number(row?.[key]);
 result.identityMatchesCurrentUid=result.uid===null||number(uid)===null?null:result.uid===uid;
 const peak=result.lifetimePeakLedgerBytes,current=result.ledgerChargeBytes;
 result.peakClassification=peak===null?'unknown':peak===0?'peak_zero':current===null?'unknown':peak<current?'peak_below_current':'other';
 return result;
}
export function systemMemoryFailure(system,{baseline=null,swapGrowthMaxBytes}={}){
 const safe=n=>number(n)!==null;
 if(!system?.available||![system.pressureLevel,system.normalLevel,system.warningLevel,system.criticalLevel,system.swapUsedBytes].every(safe))return 'system pressure or swap telemetry unavailable';
 if(system.pressureLevel!==system.normalLevel)return 'system pressure is not normal';
 if(baseline&&(!safe(baseline.swapUsedBytes)||system.swapUsedBytes-baseline.swapUsedBytes>swapGrowthMaxBytes))return 'system swap growth exceeded 256 MiB';
 return null;
}
export function pairedMemoryFailure(value,{ledgerMaxBytes,swapGrowthMaxBytes,preflight}={}){
 const safe=n=>number(n)!==null;
 if(value?.schema!==2||!value.available||!value.identityComplete||!value.ledgerMetricComplete||!value.laterLedgerMetricComplete||![value.ledgerChargeSumBytes,value.laterLedgerChargeSumBytes,value.rssSumBytes,value.laterRssSumBytes].every(safe))return 'paired owned process identity or memory telemetry unavailable';
 if(value.ledgerChargeSumBytes>ledgerMaxBytes||value.laterLedgerChargeSumBytes>ledgerMaxBytes)return 'owned process ledger charge exceeded 3 GiB';
 if(!value.pairedPeakComplete)return 'paired lifetime peak telemetry unavailable or inconsistent';
 for(const system of [value.systemMemory,value.laterSystemMemory]){const reason=systemMemoryFailure(system,{baseline:preflight,swapGrowthMaxBytes});if(reason)return reason;}
 return null;
}
export function memoryAnomalyEvidence(value,{stage=null,reason=null,uid=null}={}){
 const rows=Array.isArray(value?.rows)?value.rows:null,later=Array.isArray(value?.laterRows)?value.laterRows:null;
 const norm=rows?.map(row=>rowEvidence(row,uid))??null;
 const priority=i=>{const a=norm[i],b=later?.[i],peak=number(b?.lifetimePeakLedgerBytes);return Number(a.lifetimePeakLedgerBytes===0||a.peakClassification==='peak_below_current')+2*Number(!!later&&(peak===0||peak===null||a.ledgerChargeBytes===null||peak<a.ledgerChargeBytes))};
 const indexes=norm?[...norm.keys()].sort((i,j)=>priority(j)-priority(i)):null;
 const chosen=indexes?.slice(0,MAX_DIAGNOSTIC_ROWS)??null;
 const w=value?.nativeWindows;
 const result={version:2,stage:message(stage),guardReason:message(reason),nativeReason:message(value?.reason),systemReason:message(value?.systemMemory?.reason),laterSystemReason:message(value?.laterSystemMemory?.reason),systemMemory:systemEvidence(value?.systemMemory),laterSystemMemory:systemEvidence(value?.laterSystemMemory),schema:number(value?.schema),available:bool(value?.available),identityComplete:bool(value?.identityComplete),ledgerMetricComplete:bool(value?.ledgerMetricComplete),laterLedgerMetricComplete:bool(value?.laterLedgerMetricComplete),lifetimePeaksComplete:bool(value?.lifetimePeaksComplete),pairedPeakComplete:bool(value?.pairedPeakComplete),ledgerChargeSumBytes:number(value?.ledgerChargeSumBytes),laterLedgerChargeSumBytes:number(value?.laterLedgerChargeSumBytes),sampleStartMonotonicMs:time(value?.sampleStartMonotonicMs),sampleEndMonotonicMs:time(value?.sampleEndMonotonicMs),nativeWindows:{a:{start:time(w?.a?.start),end:time(w?.a?.end)},b:{start:time(w?.b?.start),end:time(w?.b?.end)},clock:message(w?.clock)},units:{memory:'bytes',cpu:'mach_absolute_time_ticks',time:'monotonic milliseconds'},rowCount:rows?.length??null,laterRowCount:later?.length??null,rowLimit:MAX_DIAGNOSTIC_ROWS,maxSnapshotBytes:MAX_DIAGNOSTIC_BYTES,rowsTruncated:rows===null?null:rows.length>MAX_DIAGNOSTIC_ROWS,laterRowsTruncated:later===null?null:later.length>MAX_DIAGNOSTIC_ROWS,rowSelection:'A or paired peak anomalies first; B rows at matching A indexes',rows:chosen?.map(i=>norm[i])??null,laterRows:chosen&&later?chosen.map(i=>rowEvidence(later[i],uid)):null};
 const identity=x=>({pid:number(x?.pid),uid:number(x?.uid),startSec:number(x?.startSec),startUsec:number(x?.startUsec)});
 const detail=value?.identityDetail;const allowedReasons=['missing observed identity','uid mismatch','invalid start identity','invalid status','zombie status'];
 result.identityLookup=detail?{phase:message(value?.diagnosticPhase),reason:allowedReasons.includes(detail.reason)?detail.reason:null,pid:number(detail.pid)}:null;
 const d=value?.censusDifference;result.censusDifference=d?{addedCount:number(d.addedCount),removedCount:number(d.removedCount),added:Array.isArray(d.added)?d.added.slice(0,32).map(identity):null,removed:Array.isArray(d.removed)?d.removed.slice(0,32).map(identity):null,truncated:bool(d.truncated)}:null;
 result.diagnosticPhase=message(value?.diagnosticPhase);
 const nf=value?.nativeFailure;const nativePhases=['identity-before','usage','identity-after','identity-changed','set-identity-changed','counter-range'];
 const pid=number(nf?.pid);const validPid=pid!==null&&pid>0&&pid<=2147483647;
 const identityPhase=nf?.phase==='identity-before'||nf?.phase==='identity-after';
 const fault=nf?.identity?.fault,returned=nf?.identity?.returned,err=nf?.identity?.errno;
 const validIdentity=identityPhase&&Number.isSafeInteger(returned)&&Math.abs(returned)<=2147483647&&Number.isSafeInteger(err)&&err>=0&&err<=65535&&['none','proc-pidinfo','pid','uid','status','zombie','start'].includes(fault);
 result.nativeFailure=nf&&['A','B'].includes(nf.set)&&nativePhases.includes(nf.phase)&&validPid?{set:nf.set,pid,phase:nf.phase,identity:validIdentity?{returned,errno:err,fault}:null}:null;
 const child=value?.childExit;result.childExit=child?{code:Number.isSafeInteger(child.code)&&child.code>=0&&child.code<=255?child.code:null,signal:['SIGTERM','SIGKILL','SIGABRT','SIGSEGV'].includes(child.signal)?child.signal:null,killed:bool(child.killed)}:null;
 const ci=value?.censusIdentity;const census=ci?{...identity(ci),ppid:number(ci.ppid)}:null;
 result.censusIdentity=census&&result.nativeFailure&&census.pid===pid&&census.pid>0&&census.uid!==null&&census.startSec>0&&census.startUsec!==null&&census.startUsec<1000000&&census.ppid!==null?census:null;
 const combined=value?.combinedFailure,phases=['census-size','allocation','census','census-incomplete','census-count','census-identity','census-duplicate','arguments','root-missing','measure-a','measure-b','census-row-a','census-row-b','system-memory','census-changed','clock'];
 const allowedDetails=['census','identity-before','usage','identity-after','identity-changed','counter-range'],allowedFaults=['none','proc-pidinfo','pid','uid','status','zombie','start'];
 const retry=value?.reacquisition,ri=retry?.identity,rf=retry?.nativeFailure,re=retry?.childExit;
 result.reacquisition=retry?.kind==='known-owned-exit'&&ri&&Number.isSafeInteger(ri.pid)&&ri.pid>0&&ri.pid<=2147483647&&
  Number.isSafeInteger(ri.uid)&&ri.uid>=0&&ri.uid<=4294967295&&Number.isSafeInteger(ri.startSec)&&ri.startSec>0&&
  Number.isSafeInteger(ri.startUsec)&&ri.startUsec>=0&&ri.startUsec<1000000&&Number.isSafeInteger(ri.ppid)&&ri.ppid>=0&&ri.ppid<=2147483647&&Number.isSafeInteger(retry.helperPid)&&retry.helperPid>0&&retry.helperPid<=2147483647&&
  rf?.phase==='measure-a'&&rf.pid===ri.pid&&rf.errno===3&&rf.detail==='identity-before'&&rf.returned===0&&rf.fault==='proc-pidinfo'&&
  re?.code===3&&re.signal===null&&re.killed===false&&Number.isSafeInteger(retry.observedAtMs)&&retry.observedAtMs>=0&&time(retry.attemptStartMonotonicMs)!==null
  ? {kind:'known-owned-exit',identity:{pid:ri.pid,uid:ri.uid,startSec:ri.startSec,startUsec:ri.startUsec,ppid:ri.ppid},
     nativeFailure:{phase:rf.phase,pid:rf.pid,errno:rf.errno,detail:rf.detail,returned:rf.returned,fault:rf.fault},
     childExit:{code:3,signal:null,killed:false},helperPid:retry.helperPid,observedAtMs:retry.observedAtMs,attemptStartMonotonicMs:retry.attemptStartMonotonicMs}:null;
 const membership=value?.reacquisition?.kind==='owned-membership-change'?value.reacquisition:null;
 result.membershipReacquisition=membership?{kind:membership.kind,unknownInterval:true,attemptStartMonotonicMs:time(membership.attemptStartMonotonicMs),censusNativeWindow:membership.censusNativeWindow,difference:{addedCount:membership.difference.added.length,removedCount:membership.difference.removed.length,added:membership.difference.added.slice(0,32).map(identity),removed:membership.difference.removed.slice(0,32).map(identity),truncated:membership.difference.added.length>32||membership.difference.removed.length>32},observation:memoryAnomalyEvidence(membership.observation,{stage,reason:'unaccepted changed census observation',uid})}:null;
 if(membership?.followingObservation){const second=membership.followingObservation,d=second.difference;result.membershipReacquisition.followingObservation={kind:second.kind,unknownInterval:true,attemptStartMonotonicMs:time(second.attemptStartMonotonicMs),censusNativeWindow:second.censusNativeWindow,difference:{addedCount:d.added.length,removedCount:d.removed.length,added:d.added.slice(0,32).map(identity),removed:d.removed.slice(0,32).map(identity),truncated:d.added.length>32||d.removed.length>32},observation:memoryAnomalyEvidence(second.observation,{stage,reason:'unaccepted repeated changed census observation',uid})};}
 result.measurementProcedure=['combined-native/1','combined-native/2'].includes(value?.measurementProcedure)?value.measurementProcedure:null;
 result.combinedFailure=combined&&phases.includes(combined.phase)&&Number.isSafeInteger(combined.pid)&&combined.pid>=0&&combined.pid<=2147483647&&Number.isSafeInteger(combined.errno)&&combined.errno>=0&&combined.errno<=65535&&(combined.detail==null||allowedDetails.includes(combined.detail))&&(combined.fault==null||allowedFaults.includes(combined.fault))&&(combined.returned==null||Number.isSafeInteger(combined.returned)&&Math.abs(combined.returned)<=2147483647)?{phase:combined.phase,pid:combined.pid,errno:combined.errno,detail:allowedDetails.includes(combined.detail)?combined.detail:null,returned:Number.isSafeInteger(combined.returned)&&Math.abs(combined.returned)<=2147483647?combined.returned:null,fault:allowedFaults.includes(combined.fault)?combined.fault:null}:null;
 // A combined helper failure can carry its own validated before-census
 // identity even when it is not eligible for reacquisition.
 result.combinedCensusIdentity=census&&result.combinedFailure&&census.pid===result.combinedFailure.pid&&
  census.pid>0&&census.pid<=2147483647&&census.uid!==null&&census.uid<=4294967295&&
  census.startSec>0&&census.startUsec!==null&&census.startUsec<1000000&&census.ppid!==null&&census.ppid<=2147483647?census:null;
 const cw=value?.censusNativeWindow;result.censusNativeWindow=cw?.clock==='CLOCK_MONOTONIC milliseconds'&&['beforeStart','beforeEnd','afterStart','afterEnd'].every(k=>time(cw[k])!==null)?{beforeStart:cw.beforeStart,beforeEnd:cw.beforeEnd,afterStart:cw.afterStart,afterEnd:cw.afterEnd,clock:cw.clock}:null;
 result.failureDetail=value?.failureDetail?boundedNativeError({cause:value.failureDetail}):null;
 const encodedBytes=()=>Buffer.byteLength(JSON.stringify({resources:{samples:[{rawPair:result}]}},null,2),'utf8');
 while(encodedBytes()>MAX_DIAGNOSTIC_BYTES&&result.rows?.length){result.rows.pop();if(result.laterRows?.length)result.laterRows.pop();result.rowsTruncated=true;if(result.laterRows!==null)result.laterRowsTruncated=true}
 for(const nested of [result.membershipReacquisition?.observation,result.membershipReacquisition?.followingObservation?.observation]){
  while(encodedBytes()>MAX_DIAGNOSTIC_BYTES&&nested?.rows?.length){nested.rows.pop();if(nested.laterRows?.length)nested.laterRows.pop();nested.rowsTruncated=true;if(nested.laterRows!==null)nested.laterRowsTruncated=true}
 }
 if(encodedBytes()>MAX_DIAGNOSTIC_BYTES)throw Error('memory diagnostic metadata exceeds bound');
 return result;
}

export function pairedEvidenceComplete(snapshot){return !!snapshot&&snapshot.rowsTruncated===false&&snapshot.laterRowsTruncated===false&&Array.isArray(snapshot.rows)&&Array.isArray(snapshot.laterRows)&&snapshot.rowCount===snapshot.rows.length&&snapshot.laterRowCount===snapshot.laterRows.length&&snapshot.rowCount===snapshot.laterRowCount}

export function changedCensusFailure(value,snapshot,options){if(value?.available!==false||value?.identityComplete!==false||value?.censusChanged!==true||value?.reason!=='census changed during sample')return 'changed census telemetry unavailable';if(!pairedEvidenceComplete(snapshot))return 'changed census evidence incomplete or exceeds bound';return pairedMemoryFailure({...value,available:true,identityComplete:true},options)}
