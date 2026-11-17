import type {ObjectFetchProgress, ObjectResumeLease} from './contracts';
import {PeerFetchUnavailable,PartialSupplierUnresponsive} from './peer-fetch-errors';
import {isCleanPeerFetchAbort,markPartialSupplierDeadline} from './peer-fetch-abort';
import {
  isAudioSafetyHold, isClipReconnect, isAutomaticClipTimeout, isManualClipStall,
  markAudioSafetyHold, markClipReconnect, markAutomaticClipTimeout, markManualClipStall,
} from './audio-safety-cancellation';

/** An attempt is abandoned for weak progress only when another source remains. */
export type FragmentFetchPolicy = {
  noProgressMs:number;
  windowMs:number;
  minimumWindowBytes:number;
  maxSources:number;
  isCleanAbort:(error:unknown)=>boolean;
  onSupplierUnavailable?:(source:string, reason:'stalled'|'unavailable')=>void;
};
const DEFAULT_POLICY:FragmentFetchPolicy = {
  noProgressMs:12000,
  windowMs:30000,
  minimumWindowBytes:65536,
  maxSources:8,
  isCleanAbort:isCleanPeerFetchAbort,
};
type FetchObject<D> = (descriptor:D, suppliers:string[], signal?:AbortSignal,
  onProgress?:(progress:ObjectFetchProgress)=>void, lease?:ObjectResumeLease)=>Promise<Uint8Array>;

/**
 * Each supplier owns an isolated attempt. The engine verifies pieces before the
 * shared lease accepts them and rechecks them against the next supplier's info.
 * Only unavailability or a clean local timeout can advance to another source.
 */
export async function fetchFromFragmentSuppliers<D extends {lengthBytes:number}>(
  descriptor:D, partialCandidates:readonly string[], completeCandidates:readonly string[], signal:AbortSignal,
  onProgress:((progress:ObjectFetchProgress)=>void)|undefined, lease:ObjectResumeLease, fetch:FetchObject<D>,
  policyOverrides:Partial<FragmentFetchPolicy> = {},
):Promise<Uint8Array> {
  const policy={...DEFAULT_POLICY,...policyOverrides};
  if (!Number.isFinite(policy.noProgressMs) || policy.noProgressMs<=0 ||
      !Number.isFinite(policy.windowMs) || policy.windowMs<=0 ||
      !Number.isFinite(policy.minimumWindowBytes) || policy.minimumWindowBytes<=0 ||
      !Number.isInteger(policy.maxSources) || policy.maxSources<1) {
    throw Error('Invalid fragment fetch policy');
  }
  const complete=[...new Set(completeCandidates.filter(Boolean))];
  const partial=[...new Set(partialCandidates.filter(id=>!!id&&!complete.includes(id)))];
  // Ensure a complete holder is tried even when there are many partial claims.
  const partialLimit=complete.length?Math.max(0,policy.maxSources-1):policy.maxSources;
  const sources=[...partial.slice(0,partialLimit),...complete].slice(0,policy.maxSources);
  if (signal.aborted) throw new DOMException('Aborted','AbortError');

  let last:unknown=new PeerFetchUnavailable('No fragment supplier available');
  let reported=0, remoteReported=0;
  for (let index=0; index<sources.length; index++) {
    const source=sources[index];
    const hasAlternative=index<sources.length-1;
    if (signal.aborted) throw new DOMException('Aborted','AbortError');
    if (!lease.alive()) throw Error('Fragment transfer expired');

    const child=new AbortController();
    let timedOut=false, attemptRemote=0;
    let windowStart=Date.now(), lastProgress=windowStart, windowBytes=0;
    let timer:ReturnType<typeof setTimeout>|undefined;
    const cancelParent=()=>{
      if (isAudioSafetyHold(signal)) markAudioSafetyHold(child.signal);
      if (isClipReconnect(signal)) markClipReconnect(child.signal);
      if (isAutomaticClipTimeout(signal)) markAutomaticClipTimeout(child.signal);
      if (isManualClipStall(signal)) markManualClipStall(child.signal);
      child.abort();
    };
    signal.addEventListener('abort',cancelParent,{once:true});
    if (signal.aborted) cancelParent();

    const deadline=()=>{
      if (!child.signal.aborted) {
        timedOut=true;
        if (partial.includes(source)) markPartialSupplierDeadline(child.signal);
        child.abort();
      }
    };
    const schedule=()=>{
      if (timer) clearTimeout(timer);
      const now=Date.now();
      const noProgressRemaining=policy.noProgressMs-(now-lastProgress);
      const windowRemaining=hasAlternative?policy.windowMs-(now-windowStart):Infinity;
      timer=setTimeout(tick,Math.max(0,Math.min(noProgressRemaining,windowRemaining)));
    };
    const tick=()=>{
      const now=Date.now();
      if (now-lastProgress>=policy.noProgressMs) {
        deadline();
        return;
      }
      if (hasAlternative && now-windowStart>=policy.windowMs) {
        if (windowBytes<Math.min(policy.minimumWindowBytes,descriptor.lengthBytes)) {
          deadline();
          return;
        }
        windowStart=now;
        windowBytes=0;
      }
      schedule();
    };
    schedule();
    try {
      const bytes=await fetch(descriptor,[source],child.signal,p=>{
        if (child.signal.aborted || signal.aborted || !lease.alive()) return;
        if (!Number.isFinite(p.verifiedBytes) || p.verifiedBytes<0 || p.verifiedBytes>descriptor.lengthBytes) return;
        const delta=Math.max(0,p.verifiedBytes-reported);
        windowBytes+=delta;
        const remote=Math.max(0,Math.min(descriptor.lengthBytes,
          Number.isFinite(p.remoteVerifiedBytes)?p.remoteVerifiedBytes!:0));
        remoteReported=Math.min(descriptor.lengthBytes,remoteReported+Math.max(0,remote-attemptRemote));
        attemptRemote=Math.max(attemptRemote,remote);
        const changed=p.verifiedBytes>reported;
        reported=Math.max(reported,p.verifiedBytes);
        if (changed) {
          try {
            onProgress?.({verifiedBytes:reported,totalBytes:descriptor.lengthBytes,
              remoteVerifiedBytes:Math.min(reported,remoteReported)});
          } catch { /* Observers cannot affect transfer integrity. */ }
        }
        if (delta>0) {
          lastProgress=Date.now();
          schedule();
        }
      },lease);
      if (signal.aborted) throw new DOMException('Aborted','AbortError');
      if (!lease.alive()) throw Error('Fragment transfer expired');
      return bytes;
    } catch (error) {
      if (signal.aborted || !lease.alive()) throw error;
      let reason:'stalled'|'unavailable';
      if (timedOut) {
        if (!(error instanceof PartialSupplierUnresponsive) && !policy.isCleanAbort(error)) throw error;
        last=new PeerFetchUnavailable('Fragment supplier stalled');
        reason='stalled';
      } else if (error instanceof PeerFetchUnavailable) {
        last=error;
        reason='unavailable';
      } else {
        throw error;
      }
      try { policy.onSupplierUnavailable?.(source,reason); } catch { /* Advisory only. */ }
    } finally {
      if (timer) clearTimeout(timer);
      signal.removeEventListener('abort',cancelParent);
    }
  }
  throw last;
}
