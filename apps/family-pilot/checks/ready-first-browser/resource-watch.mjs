import {performance} from 'node:perf_hooks';import {verifyResourceCoverage} from './resource-coverage.mjs';
// Same process and monotonic clock as owned-process-memory.mjs. On a late or
// malformed sample, request owned shutdown immediately and reject all work.
export function watchResources(owned,{now=()=>performance.now(),setTicker=setInterval,clearTicker=clearInterval,earlyStopMs=4500}={}){
 if(!owned?.resources||!Array.isArray(owned.resources.samples)||typeof owned.close!=='function'||earlyStopMs>4500||earlyStopMs<100)throw Error('invalid resource watch');
 const begin=now();let end=null,reason=null,lastStart=begin,closed=false;let rejectStop;const stopped=new Promise((_,reject)=>{rejectStop=reject});stopped.catch(()=>{});
 const fail=why=>{if(reason)return;reason=why;rejectStop(Error(why));void owned.close().catch(()=>{})};
 const tick=()=>{if(closed)return;const samples=owned.resources.samples;let previous=-1;for(const s of samples){const a=s?.sampleStartMonotonicMs,b=s?.sampleEndMonotonicMs;if(!Number.isFinite(a)||!Number.isFinite(b)||a<previous||b<a||b-a>5000){fail('invalid resource sample timing');return}previous=a;if(a>lastStart)lastStart=a}if(owned.resources.stop){fail('resource guard stopped');return}if(now()-lastStart>earlyStopMs)fail('resource observation overdue')};
 const timer=setTicker(tick,100);tick();
 return {race:async p=>Promise.race([p,stopped]),finish(){if(closed)throw Error('watch already closed');end=now();tick();closed=true;clearTicker(timer);if(reason)throw Error(reason);return verifyResourceCoverage({samples:owned.resources.samples,begin,end,maxGapMs:5000})},abort(){if(!closed){closed=true;clearTicker(timer)}},status:()=>({begin,end,reason})};
}
