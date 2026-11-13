import {SharedRetainedCapacityWait} from './shared-retained-budget';
import {verifyAudioHead} from './live-audio-contract';
import {verifyAudioRenditionHead} from './live-audio-rendition-contract';
import {verifiedLegacyAudioView,verifiedRenditionAudioView} from './live-audio-view';
import {AudioHistoryGone,historyDescriptors,validHistorySourceTime,verifyHistoryGrant,type HistoryGrant,type HistoryQuery,type HistoryRequest} from './live-audio-history-contract';
import {createRetainedProgrammeAudio, RetainedAudioReservationExhausted, RetainedAudioCapacityWait} from './retained-programme-audio';
import {PeerFetchUnavailable} from './peer-fetch-errors';
import type {ObjectDescriptorV2} from './contracts-v2';
import type {AudioTimebase} from './audio-mp4-timing';
import type {ArchiveGroup} from './audio-archive-contract';

export type VerifiedRetainedAudioObject = Readonly<{
    group: ArchiveGroup;
    map: AudioTimebase;
    descriptor: ObjectDescriptorV2;
    /** One synchronous owned copy of committed bytes; reserve before calling. */
    copyBytes: () => Uint8Array;
}>;

export type LocalArchiveRead = (group:VerifiedRetainedAudioObject['group'],map:VerifiedRetainedAudioObject['map'],descriptor:ObjectDescriptorV2,signal:AbortSignal)=>Promise<{bytes:Uint8Array;current:()=>boolean;confirm:()=>Promise<boolean>}|undefined>;

type LedgerOptions = Parameters<typeof createRetainedProgrammeAudio>[0];
type ReceivePhase = 'awaiting-head' | 'awaiting-media' | 'fetching' | 'owner-wait' | 'capacity-wait' | 'retry-wait' | 'ended' | 'error' | 'closed';
type Options = {
    ledger: LedgerOptions;
    /** Must independently enforce the room's current exact-descriptor permission. */
    fetch: (descriptor: ObjectDescriptorV2, signal: AbortSignal, onVerifiedRemote?: (current:()=>boolean)=>void) => Promise<Uint8Array>;
    /** Return false to defer new fetches and uncommitted bytes without losing the ledger. */
    beforeReceive?: () => boolean;
    history?: {requester:string;request:(query:HistoryQuery,signal:AbortSignal)=>Promise<HistoryGrant>;fetch:(grant:HistoryGrant,descriptor:ObjectDescriptorV2,signal:AbortSignal)=>Promise<Uint8Array>};
    startAtSourceSeconds?: number;
    changed?: () => void;
    /** Freshness for local verified-cost evidence; never a playback clock. */
    monotonicNow?: () => number;
    diagnostics?: boolean;
    onVerifiedObject?: (object: VerifiedRetainedAudioObject, signal: AbortSignal, remainingMediaMs: number | undefined) => void | Promise<void>;
    loadVerifiedArchive?: LocalArchiveRead;
};
const sameDescriptor = (a: ObjectDescriptorV2, b: ObjectDescriptorV2) =>
    a.kind === b.kind && a.track === b.track && a.sequence === b.sequence &&
    a.startTicks === b.startTicks && a.durationTicks === b.durationTicks &&
    a.mediaStartMs === b.mediaStartMs && a.durationMs === b.durationMs &&
    a.mime === b.mime && a.codecConfigId === b.codecConfigId &&
    a.lengthBytes === b.lengthBytes && a.infoHash === b.infoHash && a.sha256 === b.sha256;

/**
 * Receives one authenticated object at a time, independently of playback.
 * Verified replay remains local to the finite ledger; this grants no remote
 * permission for historical descriptors and does not attest source capacity.
 */
export function createRetainedAudioReceiver(options: Options) {
    const now = options.ledger.now ?? Date.now;
    // Test-only receiver-lifetime aggregates include retired operations; no identities,
    // payloads or unbounded history. An empty local read may also hide store errors.
    type DiagnosticKind = 'historyRequest' | 'remoteFetch' | 'historyFetch' | 'localRead' | 'localConfirm';
    const diagnostics = options.diagnostics ? Object.fromEntries(
        (['historyRequest', 'remoteFetch', 'historyFetch', 'localRead', 'localConfirm'] as const)
            .map(key => [key, {started: 0, succeeded: 0, empty: 0, failed: 0, lastDurationMs: null as number | null}])
    ) as Record<DiagnosticKind, {started:number; succeeded:number; empty:number; failed:number; lastDurationMs:number|null}> : undefined;
    const diagnosticTime = () => { try { const n = performance.now(); return Number.isFinite(n) && n >= 0 ? n : null; } catch { return null; } };
    function measured<T>(kind: DiagnosticKind, work: () => Promise<T>, success: (value:T)=>boolean = () => true): Promise<T> {
        if (!diagnostics) return work();
        return (async () => {
        const counter = diagnostics[kind], start = diagnosticTime();
        counter.started = Math.min(1000000, counter.started + 1);
        try {
            const value = await work();
            const key = success(value) ? 'succeeded' : 'empty';
            counter[key] = Math.min(1000000, counter[key] + 1);
            return value;
        } catch (error) {
            counter.failed = Math.min(1000000, counter.failed + 1);
            throw error;
        } finally {
            const end = diagnosticTime();
            counter.lastDurationMs = start !== null && end !== null && end >= start ? Math.min(180000, end - start) : null;
        }
        })();
    }
    let clockHighWater = -1;
    let phase: ReceivePhase = 'awaiting-head';
    let detail = '';
    let retryAt = 0;
    let failures = 0;
    let closed = false;
    let flight: Promise<void> | undefined;
    let abort: AbortController | undefined;
    let generation = 0, suspended = false;
    let transport={fetch:options.fetch,history:options.history};
    let pendingHead:unknown, pendingView:ReturnType<typeof verifiedLegacyAudioView>|undefined, pendingSequence=0;
    let grant:HistoryGrant|undefined, grantRequest:HistoryRequest|undefined;
    let requestedInitial=false;
    // A request's exact remote path, source and object must survive until the
    // corresponding owned native append. Timings never prove decoder readiness.
    type FetchTiming = {
        hash: string; start: number; verifiedAt: number; generation: number;
        pathCurrent: () => boolean; recordingId: string; epochId: string; profile: string;
    };
    type PairedTiming = Omit<FetchTiming, 'hash' | 'start' | 'verifiedAt'> & {
        durationMs: number; fetchMs: number; appendMs: number; atMs: number;
    };
    const fetchTimings = new Map<number, FetchTiming>();
    let pairedTiming: PairedTiming | undefined;
    let timingHigh = -1, timingEpoch = 0, timingEnabled = false;
    function setServiceTimingEnabled(enabled: boolean) {
        if (timingEnabled === enabled) return;
        timingEnabled = enabled; timingEpoch++; fetchTimings.clear(); pairedTiming = undefined;
    }
    function timingNow() {
        try {
            const value = (options.monotonicNow ?? (() => performance.now()))();
            if (Number.isFinite(value) && value >= 0 && value >= timingHigh) {
                timingHigh = value;
                return value;
            }
        } catch { /* Timing cannot break verified reception. */ }
        fetchTimings.clear(); pairedTiming = undefined; timingEpoch++;
        return NaN;
    }
    function pathValid(current: () => boolean) {
        try { return current() === true; } catch { return false; }
    }
    function timingCurrent(sample: PairedTiming) {
        const timingFence = timingEpoch;
        const stillCurrent = () => {
            const identity = ledger.status();
            return timingEnabled && pairedTiming === sample && !closed && !failed() &&
                generation === sample.generation && timingEpoch === timingFence &&
                identity.recordingId === sample.recordingId && identity.epochId === sample.epochId &&
                identity.profile === sample.profile;
        };
        return stillCurrent() && pathValid(sample.pathCurrent) && stillCurrent();
    }
    function completePreparation(sequence: number, hash: string, appendMs: number) {
        const sample = fetchTimings.get(sequence);
        fetchTimings.delete(sequence);
        const at = timingNow(), timingFence = timingEpoch;
        if (!sample || !Number.isFinite(at) || !Number.isFinite(appendMs) || appendMs < 0 ||
            at < sample.verifiedAt || at - sample.start >= 180000) return;
        const stillCurrent = () => {
            const identity = ledger.status();
            return timingEnabled && !closed && !failed() && timingEpoch === timingFence &&
                generation === sample.generation && sample.hash === hash &&
                identity.recordingId === sample.recordingId && identity.epochId === sample.epochId &&
                identity.profile === sample.profile;
        };
        if (!stillCurrent() || !pathValid(sample.pathCurrent) || !stillCurrent()) return;
        // Request queue time is included; deliberate read-ahead waiting between
        // verified receipt and actual preparation is not service time.
        pairedTiming = {durationMs: sample.verifiedAt - sample.start + appendMs,
            fetchMs: sample.verifiedAt - sample.start, appendMs, atMs: sample.start, generation,
            pathCurrent: sample.pathCurrent, recordingId: sample.recordingId,
            epochId: sample.epochId, profile: sample.profile};
    }
    function serviceTiming() {
        const at = timingNow(), sample = pairedTiming;
        if (!sample || !Number.isFinite(at) || at < sample.atMs ||
            at - sample.atMs >= 180000 || !timingCurrent(sample)) return null;
        return {durationMs: sample.durationMs, fetchMs: sample.fetchMs, appendMs: sample.appendMs, atMs: sample.atMs,
            current: () => timingCurrent(sample)};
    }
    let verifiedMediaObjects = 0;
    let lastVerifiedMonoMs: number | null = null;
    let verifiedClockHighWater = -1;
    const verifiedRateWindow: {bytes: number; duration: number}[] = [];

    function recordVerifiedMedia(descriptor: ObjectDescriptorV2, fence: number) {
        if (descriptor.kind !== 'media') return;
        const map = ledger.currentHead()?.map;
        if (!map) return;
        // Missing or regressed observation time invalidates cost freshness,
        // while verified reception and playback retain their own lifetimes.
        let at = NaN;
        try { at = (options.monotonicNow ?? (() => performance.now()))(); } catch { }
        if (closed || generation !== fence || failed()) return;
        verifiedMediaObjects++;
        verifiedRateWindow.push({bytes: descriptor.lengthBytes, duration: descriptor.durationTicks / map.timescale});
        if (verifiedRateWindow.length > 8) verifiedRateWindow.shift();
        if (!Number.isFinite(at) || at < 0 || at < verifiedClockHighWater) lastVerifiedMonoMs = null;
        else { verifiedClockHighWater = at; lastVerifiedMonoMs = at; }
    }
    if(options.startAtSourceSeconds!==undefined&&!validHistorySourceTime(options.startAtSourceSeconds))throw Error('Invalid saved source position');

    function notify() {
        try { options.changed?.(); } catch { /* Observers do not own reception. */ }
    }
    function fail(message: string) {
        phase = 'error';
        detail = message;
        notify();
    }
    // Callbacks and awaits can change phase outside TypeScript's local narrowing.
    function failed() {
        return phase === 'error';
    }
    function clock() {
        const value = now();
        if (!Number.isSafeInteger(value) || value < 0) throw Error('Invalid receiver clock');
        if (value < clockHighWater) throw Error('Receiver clock regressed');
        clockHighWater = value;
        return value;
    }
    // Ledger and receiver share the same time fence, including checks made
    // while hashing; a head observed expired cannot later become fresh.
    const ledger = createRetainedProgrammeAudio({...options.ledger, now: clock});
    function authorized(descriptor: ObjectDescriptorV2) {
        const time = clock();
        const head = ledger.currentHead();
        if (!head || head.expiresAtMs <= time || head.state === 'error') return false;
        const current = descriptor.kind === 'init' ? head.init : head.media.find(item => item.sequence === descriptor.sequence);
        return !!current && sameDescriptor(current, descriptor);
    }
    function inspectHead(raw:unknown){
        const signed=(raw as any)?.type==='live-audio-head'?verifyAudioHead(raw,options.ledger.roomId,options.ledger.sourceKey,clock()):verifyAudioRenditionHead(raw,options.ledger.roomId,options.ledger.sourceKey,clock());
        const view=signed.type==='live-audio-head'?verifiedLegacyAudioView(signed):verifiedRenditionAudioView(signed);
        if(options.ledger.expectedProfile&&view.profile!==options.ledger.expectedProfile)throw Error('Audio profile differs from selected source');
        return {signed,view};
    }
    function updateHead(raw: unknown) {
        if (closed || suspended) throw Error('Receiver unavailable');
        try {
            const inspected=inspectHead(raw),previous=ledger.currentHead();
            if(pendingView?.state==='ended')throw Error('Audio terminal state changed');
            if(pendingView&&(inspected.view.recordingId!==pendingView.recordingId||inspected.view.epochId!==pendingView.epochId||inspected.view.profile!==pendingView.profile))throw Error('Audio identity changed');
            if(previous&&(inspected.view.recordingId!==previous.recordingId||inspected.view.epochId!==previous.epochId||inspected.view.profile!==previous.profile))throw Error('Audio identity changed');
            if(pendingView&&inspected.signed.sequence<=pendingSequence)throw Error('Audio head replay');
            if(transport.history&&options.startAtSourceSeconds!==undefined&&!requestedInitial&&!ledger.status().initRetained){if(inspected.view.state==='ended')ledger.observeTerminal(raw);pendingHead=JSON.parse(JSON.stringify(raw));pendingView=inspected.view;pendingSequence=inspected.signed.sequence;phase='awaiting-media';notify();return {recordingId:inspected.view.recordingId,epochId:inspected.view.epochId,profile:inspected.view.profile,firstSequence:inspected.view.media[0].sequence,lastSequence:inspected.view.media.at(-1)!.sequence};}
            try {const accepted=ledger.acceptHead(raw);pendingHead=undefined;pendingView=undefined;pendingSequence=0;if(phase!=='error'&&!flight)phase='awaiting-media';notify();return accepted;}
            catch(error){if(!transport.history||!(error instanceof Error)||error.message!=='Audio head gap')throw error;
                if(inspected.view.state==='ended')ledger.observeTerminal(raw);pendingHead=JSON.parse(JSON.stringify(raw));pendingView=inspected.view;pendingSequence=inspected.signed.sequence;if(phase!=='error'&&!flight)phase='awaiting-media';notify();return {recordingId:inspected.view.recordingId,epochId:inspected.view.epochId,profile:inspected.view.profile,firstSequence:inspected.view.media[0].sequence,lastSequence:inspected.view.media.at(-1)!.sequence};}
        } catch (error) {
            if (error instanceof SharedRetainedCapacityWait){phase='capacity-wait';detail=error.message;notify();throw error}
            if (error instanceof RetainedAudioReservationExhausted) throw error;
            const message = error instanceof Error ? error.message : String(error);
            if (/Audio (identity changed|head regressed|terminal state changed|terminal short fragment|issued time regressed|source envelope|index capacity)|Retained audio capacity/.test(message)||!transport.history&&/Audio head gap/.test(message)) fail(message);
            throw error;
        }
    }
    function applyPendingHead(){if(!pendingHead||options.startAtSourceSeconds!==undefined&&!requestedInitial)return;try{ledger.acceptHead(pendingHead);pendingHead=undefined;pendingView=undefined;pendingSequence=0}catch(error){if(error instanceof RetainedAudioReservationExhausted)throw error;if(error instanceof Error&&(error.message==='Audio head gap'||/Invalid audio (head|rendition head)/.test(error.message)))return;throw error}}
    function completeTerminal(){if(!ledger.completeObservedTerminal())return false;pendingHead=undefined;pendingView=undefined;pendingSequence=0;grant=undefined;grantRequest=undefined;phase='ended';detail='';notify();return true;}
    function chooseNext(): ObjectDescriptorV2 | undefined {
        const time = clock();
        const head = ledger.currentHead();
        if (!head || head.expiresAtMs <= time) {
            phase = 'awaiting-head';
            return undefined;
        }
        if (!ledger.status().initRetained) return head.init;
        const sequence = head.nextSequence;
        const descriptor = sequence === null ? undefined : head.media.find(item => item.sequence === sequence);
        if (!descriptor) {
            if (sequence !== null && head.media.length && sequence < head.media[0].sequence)
                {if(transport.history){phase='awaiting-media';detail='Recovering retained sound'}else fail('Authenticated audio gap');}
            else phase = head.state === 'ended' ? 'ended' : 'awaiting-media';
        }
        if (descriptor) {
            if (descriptor.durationTicks / head.map.timescale > options.ledger.maxDurationSeconds) {
                fail('Audio fragment exceeds supported retained duration');
                return undefined;
            }
            const cursor = ledger.status().cursor;
            const map = head.map;
            const end = map.firstCommonTicks / map.commonTimescale +
                (descriptor.startTicks + descriptor.durationTicks - map.firstPtsTicks) / map.timescale;
            if (cursor !== null && end - cursor > options.ledger.maxDurationSeconds) {
                phase = 'capacity-wait';
                detail = 'Retained audio duration capacity waiting for playback';
                return undefined;
            }
        }
        return descriptor;
    }
    async function repair(controller:AbortController,fence:number){
        const history=transport.history,head=ledger.currentHead(),view=pendingView??head;if(!history||!view)return false;
        let query:HistoryQuery;
        if(options.startAtSourceSeconds!==undefined&&!requestedInitial&&!ledger.status().initRetained)query={profile:view.profile,recordingId:view.recordingId,epochId:view.epochId,sourceTimeSeconds:options.startAtSourceSeconds};
        else {const next=ledger.status().nextSequence;if(next===null)return false;query={profile:view.profile,recordingId:view.recordingId,epochId:view.epochId,fromSequence:next};}
        let result:HistoryGrant;try{result=await measured('historyRequest',()=>history.request(query,controller.signal))}catch(error){if(controller.signal.aborted||error instanceof AudioHistoryGone)throw error;throw new PeerFetchUnavailable('Retained audio history temporarily unavailable')}
        if(closed||generation!==fence||controller.signal.aborted)return false;
        const candidate=verifyHistoryGrant(result,options.ledger.roomId,options.ledger.sourceKey,clock());
        const request:HistoryRequest={type:'live-audio-history-request',version:1,requester:history.requester,nonce:candidate.nonce,query};
        verifyHistoryGrant(candidate,options.ledger.roomId,options.ledger.sourceKey,clock(),request);
        if(options.beforeReceive?.()===false){phase='owner-wait';return false}
        ledger.acceptRepair(candidate,request);grant=candidate;grantRequest=request;requestedInitial=true;applyPendingHead();return true;
    }
    function authorizedRepair(descriptor:ObjectDescriptorV2){
        if(!grant||!grantRequest)return false;try{const g=verifyHistoryGrant(grant,options.ledger.roomId,options.ledger.sourceKey,clock(),grantRequest);const d=historyDescriptors(g);return [d.init,...d.media].some(x=>sameDescriptor(x,descriptor))}catch{return false}
    }
    // chooseNext may update phase; keep the branch visible across TypeScript's control-flow narrowing.
    function capacityWaiting(){return phase==='capacity-wait';}
    function tick() {
        if (closed || suspended || flight || failed() || phase === 'ended') return;
        try {
            if (clock() < retryAt) { phase = 'retry-wait'; return; }
        } catch (error) { fail(String(error)); return; }
        const fence = generation;
        const controller = new AbortController();
        abort = controller;
        phase = 'fetching';
        // Claim the only flight before notifying, including synchronous reentry.
        let finish!: () => void;
        const claimed = new Promise<void>(resolve => { finish = resolve; });
        flight = claimed;
        notify();
        void (async () => {
            try {
                // A bounded serial batch drains an immediately available head;
                // each network/digest await yields without creating a work queue.
                for (let count = 0; count < 16; count++) {
                    if (closed || generation !== fence || failed()) return;
                    if(options.beforeReceive?.()===false){phase='owner-wait';detail='Retained audio waiting for owner';return;}
                    if(completeTerminal())return;
                    applyPendingHead();
                    if(completeTerminal())return;
                    let descriptor=chooseNext(),useHistory=false;
                    if(capacityWaiting())return;
                    if(!descriptor&&!pendingHead&&ledger.currentHead()?.state==='ended'&&(!grant||!historyDescriptors(grant).media.some(d=>d.sequence===ledger.status().nextSequence)))return;
                    if(transport.history&&(!descriptor||!authorized(descriptor))){
                        const g=grant&&grantRequest&&authorizedRepair(historyDescriptors(grant).init)?historyDescriptors(grant):undefined;
                        const next=ledger.status().nextSequence;
                        descriptor=!ledger.status().initRetained?g?.init:g?.media.find(d=>d.sequence===next);
                        if(!descriptor){
                            const known=ledger.currentHead(),state=ledger.status(),nextSequence=state.nextSequence;
                            const initialHistory=options.startAtSourceSeconds!==undefined&&!requestedInitial&&!state.initRetained;
                            // The ledger tail can extend beyond the latest head when a
                            // fresh signed grant supplied additional contiguous history.
                            // nextSequence advances only after each object is verified;
                            // tail is historical evidence, never fetch authorization.
                            // With a fresh running head, no pending gap or explicit start,
                            // and every accepted object consumed, wait for discovery.
                            const caughtUp = !initialHistory && !pendingHead &&
                                known?.state === 'running' && known.expiresAtMs > clock() &&
                                state.initRetained && nextSequence !== null && state.tailSequence !== null &&
                                known.media.length > 0 && nextSequence === state.tailSequence + 1 &&
                                nextSequence > known.media[known.media.length - 1].sequence;
                            if (caughtUp) return;
                            if(!await repair(controller,fence))return;
                            const nextGrant=grant&&historyDescriptors(grant);descriptor=!ledger.status().initRetained?nextGrant?.init:nextGrant?.media.find(d=>d.sequence===ledger.status().nextSequence);
                        }
                        useHistory=!!descriptor&&authorizedRepair(descriptor);
                    }
                    if (!descriptor) return;
                    const selected = {...descriptor};
                    if (!(useHistory?authorizedRepair(selected):authorized(selected))) { phase = 'awaiting-head'; return; }
                    if (options.beforeReceive?.() === false) { phase = 'owner-wait'; detail = 'Retained audio waiting for owner'; return; }
                    if (closed || generation !== fence || controller.signal.aborted || failed()) return;
                    if (!(useHistory?authorizedRepair(selected):authorized(selected))) { phase = 'awaiting-head'; return; }
                    let incoming=options.ledger.sharedBudget?ledger.claimIncoming(selected.sequence):undefined;
                    const releaseIncoming = () => { const claim=incoming; incoming=undefined; if(claim)ledger.finishIncoming(claim); };
                    try {
                    // Claiming invokes a caller-supplied clock; it can retire
                    // this generation or revoke its owner/authorization.
                    if (closed || generation !== fence || controller.signal.aborted || failed()) return;
                    if (!(useHistory?authorizedRepair(selected):authorized(selected))) { phase = 'awaiting-head'; return; }
                    if (options.beforeReceive?.() === false) { phase = 'owner-wait'; detail = 'Retained audio waiting for owner'; return; }
                    if (closed || generation !== fence || controller.signal.aborted || failed()) return;
                    const fetchStarted = timingNow(), timingFence = timingEpoch, pacingStarted = performance.now();
                    let path: (() => boolean) | undefined;
                    const sourceHead=ledger.currentHead();
                    let local:Awaited<ReturnType<LocalArchiveRead>>;
                    try { local=sourceHead&&options.loadVerifiedArchive ? await measured('localRead',()=>options.loadVerifiedArchive!(
                        {recordingId:sourceHead.recordingId,epochId:sourceHead.epochId,profile:sourceHead.profile},
                        sourceHead.map,selected,controller.signal),value=>!!value) : undefined; } catch { local=undefined; }
                    if (closed || generation !== fence || controller.signal.aborted || failed()) return;
                    const localCurrent=()=>{try{return !!local&&local.current()}catch{return false}};
                    let usedLocal=false;
                    if(localCurrent())try { usedLocal=await measured('localConfirm',()=>local!.confirm(),value=>value === true) && localCurrent(); } catch { usedLocal=false; }
                    if (closed || generation !== fence || controller.signal.aborted || failed()) return;
                    const bytes = usedLocal ? local!.bytes : useHistory ? await measured('historyFetch',()=>transport.history!.fetch(grant!,{...selected},controller.signal)) : await measured('remoteFetch',()=>transport.fetch({...selected}, controller.signal, proof=>{path=proof}));
                    if (closed || generation !== fence || controller.signal.aborted || failed()) return;
                    if (options.beforeReceive?.() === false) { phase = 'owner-wait'; detail = 'Retained audio waiting for owner'; return; }
                    if (closed || generation !== fence || controller.signal.aborted || failed()) return;
                    if (!(useHistory?authorizedRepair(selected):authorized(selected))) {
                        phase = 'awaiting-head';
                        detail = 'Fetched object no longer in the current signed head';
                        return;
                    }
                    let ownerBlocked = false;
                    try {
                        await ledger.append(selected.sequence, bytes, () => {
                            if (closed || generation !== fence || controller.signal.aborted || failed()) return false;
                            if (!(useHistory?authorizedRepair(selected):authorized(selected))) return false;
                            if (options.beforeReceive?.() === false) { ownerBlocked = true; return false; }
                            return !closed && generation === fence && !controller.signal.aborted && !failed();
                        },incoming);
                    } catch (error) {
                        if (ownerBlocked && !closed && generation === fence) { phase = 'owner-wait'; detail = 'Retained audio waiting for owner'; return; }
                        if (!closed && generation === fence && !(useHistory?authorizedRepair(selected):authorized(selected))) {
                            phase = 'awaiting-head';
                            detail = 'Fetched object no longer in the current signed head';
                            return;
                        }
                        throw error;
                    }
                    if (closed || generation !== fence || failed()) return;
                    const verifiedAt = timingNow();
                    if (timingEnabled && selected.kind === 'media' && path && pathValid(path) && Number.isFinite(fetchStarted) &&
                        Number.isFinite(verifiedAt) && verifiedAt >= fetchStarted && generation === fence && timingEpoch === timingFence) {
                        const identity = ledger.status();
                        if (identity.recordingId && identity.epochId && identity.profile) {
                            fetchTimings.set(selected.sequence, {hash: selected.infoHash, start: fetchStarted, verifiedAt,
                                generation: fence, pathCurrent: path, recordingId: identity.recordingId,
                                epochId: identity.epochId, profile: identity.profile});
                        }
                        while (fetchTimings.size > 8) fetchTimings.delete(fetchTimings.keys().next().value!);
                    }
                    recordVerifiedMedia(selected, fence);
                    if (closed || generation !== fence || failed()) return;
                    let locallyConfirmed=false;
                    if(usedLocal && localCurrent())try { locallyConfirmed=await measured('localConfirm',()=>local!.confirm(),value=>value === true) && localCurrent(); } catch { locallyConfirmed=false; }
                    if (closed || generation !== fence || controller.signal.aborted || failed()) return;
                    const verifiedHead = ledger.currentHead();
                    if (verifiedHead && options.onVerifiedObject && !locallyConfirmed) {
                        let available = true;
                        const copyBytes = () => {
                            if (!available || closed || generation !== fence || failed()) throw Error('Verified archive snapshot unavailable');
                            available = false;
                            const claim = options.ledger.sharedBudget ? ledger.claimRead(selected.sequence) : undefined;
                            try {
                                const committed = ledger.read(selected.sequence, claim);
                                if (!committed || !sameDescriptor(committed.descriptor, selected)) throw Error('Verified archive snapshot changed');
                                return committed.bytes;
                            } finally { if (claim) ledger.finishIncoming(claim); }
                        };
                        let settlement: void | Promise<void> = undefined;
                        try { settlement = options.onVerifiedObject({
                            group: Object.freeze({recordingId: verifiedHead.recordingId, epochId: verifiedHead.epochId, profile: verifiedHead.profile}),
                            map: Object.freeze({...verifiedHead.map}), descriptor: Object.freeze({...selected}), copyBytes,
                        }, controller.signal, selected.kind === 'media' ? Math.max(0, selected.durationMs - Math.max(0, performance.now()-pacingStarted)) : undefined); } catch { /* Archive denial must not stop live reception. */ }
                        finally { available = false; }
                        // Do not retain the fetch/append scratch reservation while
                        // playback needs its own read claim during proof settlement.
                        releaseIncoming();
                        // The current fragment is already available in the ledger. Wake
                        // playback before pacing the next remote fetch on archive space.
                        notify();
                        if (settlement) {
                            let stop!: () => void;
                            const stopped = new Promise<void>(resolve => { stop = resolve; if (controller.signal.aborted) resolve(); else controller.signal.addEventListener('abort', stop, {once:true}); });
                            try { await Promise.race([Promise.resolve(settlement).catch(() => {}), stopped]); }
                            finally { controller.signal.removeEventListener('abort', stop); }
                        }
                    }
                    if (closed || generation !== fence || failed()) return;
                    if(completeTerminal())return;
                    failures = 0;
                    retryAt = 0;
                    detail = '';
                    phase = 'awaiting-media';
                    } finally {releaseIncoming()}
                }
            } catch (error) {
                if (closed || generation !== fence) return;
                fetchTimings.clear(); pairedTiming = undefined; timingEpoch++;
                if (error instanceof RetainedAudioCapacityWait || error instanceof SharedRetainedCapacityWait) {
                    phase = 'capacity-wait';
                    detail = error.message;
                } else if (error instanceof RetainedAudioReservationExhausted) {
                    phase = 'awaiting-media';
                    detail = error.message;
                } else if (error instanceof PeerFetchUnavailable) {
                    failures++;
                    detail = 'Peer audio temporarily unavailable';
                    if(!transport.history&&failures>=3)phase='error';else try { retryAt = clock() + Math.min(10000,1000 * 2 ** Math.min(failures,4)); phase = 'retry-wait'; }
                    catch (clockError) { phase = 'error'; detail = String(clockError); }
                } else {
                    phase = 'error';
                    detail = error instanceof Error ? error.message : String(error);
                }
            } finally {
                if (flight === claimed) flight = undefined;
                if (abort === controller) abort = undefined;
                finish();
                if (!closed && generation === fence) notify();
            }
        })();
    }
    /** Fence and settle old transport work without closing the retained ledger. */
    async function suspend(){
        if(closed)throw Error('Receiver closed');if(!suspended){suspended=true;generation++;abort?.abort();}
        while(flight)await flight;
    }
    function rebind(next:{fetch:Options['fetch'];history?:Options['history']}){
        if(closed||!suspended||flight||typeof next.fetch!=='function')throw Error('Receiver is not settled for rebind');
        transport={fetch:next.fetch,history:next.history};grant=undefined;grantRequest=undefined;suspended=false;
        if(!failed()&&phase!=='ended')phase='awaiting-media';notify();
    }
    async function importArchiveWindow(input: Parameters<typeof ledger.importArchiveWindow>[0]) {
        if (closed || flight || failed()) throw Error('Receiver unavailable for archive import');
        const fence = generation;
        const ownerCurrent = input.localOwnerCurrent;
        const savedCursor = input.cursor;
        if (typeof ownerCurrent !== 'function' || savedCursor !== undefined && (typeof savedCursor !== 'number' || !Number.isFinite(savedCursor))) throw Error('Invalid archive window');
        let resolve!: () => void;
        const claimed = new Promise<void>(done => { resolve = done; });
        flight = claimed;
        try {
            const result = await ledger.importArchiveWindow({...input, cursor: savedCursor, localOwnerCurrent: () =>
                !closed && generation === fence && ownerCurrent()});
            if (closed || generation !== fence) throw Error('Archive receiver superseded');
            requestedInitial = true;
            phase = result.terminalError ? 'error' : result.completed ? 'ended' : 'awaiting-head';
            detail = result.terminalError ? 'Saved source audio ended with an error' : '';
            return result;
        } finally {
            if (flight === claimed) flight = undefined;
            resolve();
            if (!closed && generation === fence) notify();
        }
    }
    function close() {
        if (closed) return;
        closed = true;
        generation++;
        phase = 'closed';
        abort?.abort();pendingHead=undefined;pendingView=undefined;grant=undefined;grantRequest=undefined;
        ledger.close();
        notify();
    }
    return {
        updateHead, tick, suspend, rebind, importArchiveWindow,
        begin: ledger.begin, advance: ledger.advance, previewReservation: ledger.previewReservation, reserve: ledger.reserve,
        release: ledger.release, read: ledger.read, claimRead: ledger.claimRead, finishRead: ledger.finishIncoming, hasRetained: ledger.hasRetained, sharedBudget: !!options.ledger.sharedBudget, replayPlan: ledger.replayPlan, availableJoinPoint: ledger.availableJoinPoint,
        verifiedTail: () => {
            if (closed || !suspended || flight) throw Error('Receiver is not fenced');
            return ledger.verifiedTail();
        },
        completePreparation, serviceTiming, setServiceTimingEnabled,
        status: () => ({phase, detail, failures, retryAt, inFlight: !!flight, ledger: ledger.status(), serviceTiming:serviceTiming(),
            diagnostics: diagnostics ? Object.fromEntries(Object.entries(diagnostics).map(([key,value])=>[key,{...value}])) : null,
            verifiedMediaObjects, lastVerifiedMonoMs,
            verifiedPayloadBytesPerSecond: verifiedRateWindow.length
                ? verifiedRateWindow.reduce((sum, item) => sum + item.bytes, 0) /
                    verifiedRateWindow.reduce((sum, item) => sum + item.duration, 0) : null}),
        close,
        async whenSettled() { while (flight) await flight; return {verified: !flight, pendingOperations: flight ? 1 : 0}; },
    };
}
