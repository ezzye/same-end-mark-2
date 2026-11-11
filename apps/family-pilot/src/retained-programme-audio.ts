import {verifyArchiveRecord, archiveRecordDescriptors, type ArchiveRecord, type ArchiveObject} from './audio-archive-contract';
import {verifyObjectBytes} from './object-integrity';
import type {SharedRetainedBudget} from './shared-retained-budget';
import {historyDescriptors,verifyHistoryGrant,type HistoryRequest} from './live-audio-history-contract';
import {verifyAudioHead} from './live-audio-contract';
import {verifyAudioRenditionHead} from './live-audio-rendition-contract';
import {verifiedLegacyAudioView, verifiedRenditionAudioView} from './live-audio-view';
import type {VerifiedAudioView} from './live-audio-view';
import type {ObjectDescriptorV2} from './contracts-v2';

/** A caller-verified protocol ceiling, not an observed-average measurement. */
export type RetainedAudioSourceEnvelope = {
    maxBytesPerSecond: number;
    burstBytes: number;
    minFragmentSeconds: number;
    /** One shorter final flush is allowed; its sequence seals this source. */
    allowTerminalShortFragment?: boolean;
    /** Maximum whole object that can overlap a finite ownership window. */
    maxFragmentBytes?: number;
};
type Options = {
    sharedBudget?: SharedRetainedBudget;
    roomId: string;
    sourceKey: string;
    maxBytes: number;
    maxEntries: number;
    maxDurationSeconds: number;
    sourceEnvelope?: RetainedAudioSourceEnvelope | null;
    expectedProfile?: VerifiedAudioView['profile'];
    now?: () => number;
};
type Entry = {
    descriptor: ObjectDescriptorV2;
    /** Original signed head, retained with the object as local evidence. */
    proof: string;
    freshUntil: number;
    bytes?: Uint8Array;
};
type Reservation = {id: number; remainingBytes: number; remainingEntries: number};
type Admission =
    | {ok: true; lease: number; reservedBytes: number}
    | {ok: false; reason: 'unavailable' | 'unknown-budget' | 'insufficient-space' | 'already-reserved'};
export type ArchiveWindowInput = {records: readonly ArchiveRecord[]; objects: readonly ArchiveObject[]; cursor?: number; localOwnerCurrent: () => boolean};
export type ArchiveWindowResult = {recordingId:string; epochId:string; profile:VerifiedAudioView['profile']; cursor:number|null; receivedEdge:number; ended:boolean; completed:boolean; terminalError:boolean};
type Identity = Pick<VerifiedAudioView, 'recordingId' | 'epochId' | 'profile' | 'map' | 'init'>;

const MAX_HEAD_BYTES = 4096;
// Covers one bounded signed head, expanded descriptor and index bookkeeping.
const MAX_ENTRY_METADATA_BYTES = 8192;
const MAX_WINDOW_METADATA_BYTES = 16384;
const encoder = new TextEncoder();
// Read the internal typed-array length, never a caller's shadowing property.
const typedArrayByteLength = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(Uint8Array.prototype), 'byteLength',
)!.get!;
const size = (value: unknown) => encoder.encode(JSON.stringify(value)).byteLength;
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const hex = (bytes: Uint8Array) => Array.from(bytes, x => x.toString(16).padStart(2, '0')).join('');

/** Copy bounded own data before either validator sees untrusted input. */
function snapshot(input: unknown): any {
    let nodes = 0;
    let textBytes = 0;
    const seen = new Set<object>();
    const account = (value: string, limit: number) => {
        if (value.length > limit) throw Error('Audio head string too large');
        textBytes += encoder.encode(value).byteLength;
        if (textBytes > MAX_HEAD_BYTES) throw Error('Audio head too large');
    };
    function copy(value: unknown, depth: number): any {
        if (++nodes > 512 || depth > 8) throw Error('Audio head too complex');
        if (typeof value === 'string') {
            account(value, MAX_HEAD_BYTES);
            return value;
        }
        if (value === null || typeof value === 'boolean' || typeof value === 'number') return value;
        if (typeof value !== 'object' || !value || seen.has(value)) throw Error('Invalid audio head data');
        const array = Array.isArray(value);
        const proto = Object.getPrototypeOf(value);
        if (array ? proto !== Array.prototype : proto !== Object.prototype && proto !== null)
            throw Error('Invalid audio head object');
        const length = array ? Object.getOwnPropertyDescriptor(value, 'length')?.value : undefined;
        if (array && (!Number.isSafeInteger(length) || length < 0 || length > 16))
            throw Error('Audio head array too large');
        const keys = Reflect.ownKeys(value);
        if (keys.length > 64 || keys.some(key => typeof key !== 'string'))
            throw Error('Invalid audio head properties');
        if (array && keys.length !== length + 1) throw Error('Sparse audio head');
        const out: any = array ? [] : {};
        seen.add(value);
        try {
            for (const key of keys) {
                if (key === 'length' && array) continue;
                if (typeof key !== 'string') throw Error('Invalid audio head key');
                account(key, 128);
                if (array && !/^(0|[1-9][0-9]*)$/.test(key)) throw Error('Invalid audio array key');
                const descriptor = Object.getOwnPropertyDescriptor(value, key);
                if (!descriptor || !('value' in descriptor) || !descriptor.enumerable)
                    throw Error('Audio accessors unsupported');
                Object.defineProperty(out, key, {
                    value: copy(descriptor.value, depth + 1), enumerable: true, writable: true, configurable: true,
                });
            }
            if (array && out.length !== length) throw Error('Sparse audio head');
            return out;
        } finally {
            seen.delete(value);
        }
    }
    const value = copy(input, 0);
    if (size(value) > MAX_HEAD_BYTES) throw Error('Audio head too large');
    return value;
}

/** A clip hold exhausted its budget; release it and retry without losing source state. */
export class RetainedAudioReservationExhausted extends Error {
    constructor() { super('Retained audio reservation exhausted'); this.name = 'RetainedAudioReservationExhausted'; }
}

/** Playback can make room without evicting unheard source. */
export class RetainedAudioCapacityWait extends Error {
    constructor() { super('Retained audio duration capacity waiting for playback'); this.name = 'RetainedAudioCapacityWait'; }
}

/** Finite memory-only verified replay ledger. It grants no remote fetch rights. */
export function createRetainedProgrammeAudio(options: Options) {
    if (!options || typeof options.roomId !== 'string' || typeof options.sourceKey !== 'string' ||
        !Number.isSafeInteger(options.maxBytes) || options.maxBytes < 65536 || options.maxBytes > 64 * 1024 * 1024 ||
        !Number.isSafeInteger(options.maxEntries) || options.maxEntries < 1 || options.maxEntries > 4096 ||
        !Number.isFinite(options.maxDurationSeconds) || options.maxDurationSeconds <= 0 || options.maxDurationSeconds > 3600)
        throw Error('Invalid retained audio limits');
    const expectedProfile = options.expectedProfile;
    if (expectedProfile !== undefined && !['legacy', 'aac96', 'aac48mono'].includes(expectedProfile))
        throw Error('Invalid retained audio profile');

    const {roomId, sourceKey, maxBytes, maxEntries, maxDurationSeconds} = options;
    const now = options.now ?? Date.now;
    const envelope = options.sourceEnvelope && {...options.sourceEnvelope};
    const validEnvelope = !!envelope && Number.isSafeInteger(envelope.maxBytesPerSecond) && envelope.maxBytesPerSecond > 0 &&
        Number.isSafeInteger(envelope.burstBytes) && envelope.burstBytes >= 0 &&
        Number.isFinite(envelope.minFragmentSeconds) && envelope.minFragmentSeconds > 0 &&
        (envelope.allowTerminalShortFragment === undefined || typeof envelope.allowTerminalShortFragment === 'boolean') &&
        (envelope.maxFragmentBytes === undefined || Number.isSafeInteger(envelope.maxFragmentBytes) &&
            envelope.maxFragmentBytes > 0 && envelope.maxFragmentBytes <= 512 * 1024) &&
        (envelope.allowTerminalShortFragment !== true || envelope.maxFragmentBytes !== undefined);
    const entries = new Map<number, Entry>();
    let identity: Identity | undefined;
    let lastHead = 0;
    let lastIssuedAt = -1;
    let currentExpiry = 0;
    let currentState: VerifiedAudioView['state'] | undefined;
    let terminal = false;
    let tail: ObjectDescriptorV2 | undefined;
    let headTail: ObjectDescriptorV2 | undefined;
    let observedTerminal:{identity:Identity;last:ObjectDescriptorV2;media:ObjectDescriptorV2[];headSequence:number;issuedAtMs:number;completed:boolean}|undefined;
    let shortTailSequence: number | undefined;
    let lastWindow: ObjectDescriptorV2[] = [];
    let windowCost = 0;
    let next: number | undefined;
    let cursor: number | undefined;
    let edge: number | undefined;
    let first: number | undefined;
    let bytesUsed = 0;
    let metadataUsed = 0;
    let closed = false;
    let appendPending = false;
    let archivePending = false;
    let archivePolicy: ArchiveRecord['policy'] | undefined;
    let archiveFinal: {descriptor: ObjectDescriptorV2 | null; proof: string; state: 'ended' | 'error'} | undefined;
    let leaseId = 0;
    let reservation: Reservation | undefined;
    const sharedAccount=options.sharedBudget?.account();
    type Flight={account:object; sequence:number; length:number; remaining:number; committing:boolean; kind:'incoming'|'read'; readUsed:boolean};
    const flights=new Map<object,Flight>();
    function claimIncoming(sequence:number){
        open();if(!sharedAccount)throw Error('Shared retained budget unavailable');if([...flights.values()].some(f=>f.kind==='incoming'))throw Error('Shared retained operation already in flight');
        const entry=entries.get(sequence);if(!entry||entry.bytes)throw Error('Object not authorized for retention');
        const descriptor=entry.descriptor,freshUntil=entry.freshUntil,at=clock();
        // The clock is caller-supplied and can close or reenter this ledger.
        open();if(entries.get(sequence)!==entry||entry.bytes||entry.descriptor!==descriptor||entry.freshUntil!==freshUntil||at>=freshUntil)throw Error('Object not authorized for retention');
        if([...flights.values()].some(f=>f.kind==='incoming'))throw Error('Shared retained operation already in flight');
        const length=entry.descriptor.lengthBytes;if(!Number.isSafeInteger(length)||length<=0||length>512*1024)throw Error('Invalid retained object length');
        const metadata=size(entry.descriptor)+encoder.encode(entry.proof).byteLength+64,account=options.sharedBudget!.account(),token=Object.freeze({});
        try{options.sharedBudget!.replace([{account,bytes:2*length+metadata,entries:0}])}catch(error){options.sharedBudget!.close(account);throw error}
        flights.set(token,{account,sequence,length,remaining:2*length+metadata,committing:false,kind:'incoming',readUsed:false});return token;
    }
    function claimRead(sequence:number){
        open();if(!sharedAccount)throw Error('Shared retained budget unavailable');if([...flights.values()].some(f=>f.kind==='read'&&(f.sequence===0)===(sequence===0)))throw Error('Shared retained read already in flight');
        const entry=entries.get(sequence);if(!entry?.bytes)throw Error('Retained object unavailable');
        // The native adapter makes its own encoded-byte copy during append.
        // This bounds owned JS copies and estimated metadata, not native MSE
        // storage or total V8/process memory.
        const length=entry.bytes.length,readCost=2*length+size(entry.descriptor)+encoder.encode(entry.proof).byteLength+64,account=options.sharedBudget!.account(),token=Object.freeze({});
        try{options.sharedBudget!.replace([{account,bytes:readCost,entries:0}])}catch(error){options.sharedBudget!.close(account);throw error}
        flights.set(token,{account,sequence,length,remaining:readCost,committing:false,kind:'read',readUsed:false});return token;
    }
    function finishIncoming(token:object){
        const f=flights.get(token);if(!f||f.committing)return false;
        flights.delete(token);options.sharedBudget!.close(f.account);return true;
    }

    function open() {
        if (closed) throw Error('Retained audio closed');
    }
    function clock() {
        const value = now();
        if (!Number.isSafeInteger(value) || value < 0) throw Error('Invalid audio clock');
        return value;
    }
    function sourceTime(ticks: number) {
        const map = identity!.map;
        return map.firstCommonTicks / map.commonTimescale + (ticks - map.firstPtsTicks) / map.timescale;
    }
    function used() {
        return bytesUsed + metadataUsed;
    }
    function envelopeAllows(descriptor: ObjectDescriptorV2, view: VerifiedAudioView) {
        if (!validEnvelope || !envelope || descriptor.kind !== 'media') return true;
        const duration = descriptor.durationTicks / view.map.timescale;
        const scale = BigInt(view.map.timescale);
        return Number.isFinite(duration) && duration > 0 &&
            (duration >= envelope.minFragmentSeconds || envelope.allowTerminalShortFragment === true) &&
            (envelope.maxFragmentBytes === undefined || descriptor.lengthBytes <= envelope.maxFragmentBytes) &&
            BigInt(descriptor.lengthBytes) * scale <= BigInt(envelope.maxBytesPerSecond) * BigInt(descriptor.durationTicks) +
                BigInt(envelope.burstBytes) * scale;
    }
    /** Check a prospective update before changing storage or reservation. */
    function capacityAfter(delta: number, newEntries = 0, flight?:Flight) {
        const remainingBytes = reservation ? Math.max(0, reservation.remainingBytes - Math.max(0, delta)) : 0;
        const remainingEntries = reservation ? reservation.remainingEntries - newEntries : 0;
        if (!Number.isSafeInteger(delta) || !Number.isSafeInteger(newEntries) || newEntries < 0 ||
            used() + delta > maxBytes || entries.size + newEntries > maxEntries)
            throw Error('Retained audio capacity exceeded');
        if (reservation && (remainingEntries < 0 || delta > reservation.remainingBytes ||
            used() + delta + remainingBytes > maxBytes || entries.size + newEntries + remainingEntries > maxEntries))
            throw new RetainedAudioReservationExhausted();
        if(sharedAccount){const claims=[{account:sharedAccount,bytes:used()+delta+remainingBytes,entries:entries.size+newEntries+remainingEntries}];if(flight)claims.push({account:flight.account,bytes:flight.remaining-delta,entries:0});options.sharedBudget!.replace(claims);if(flight)flight.remaining-=delta;}
        return {remainingBytes, remainingEntries};
    }
    function applyReservation(nextReservation: {remainingBytes: number; remainingEntries: number}) {
        if (reservation) {
            reservation.remainingBytes = nextReservation.remainingBytes;
            reservation.remainingEntries = nextReservation.remainingEntries;
        }
    }

    function acceptHead(raw: unknown) {
        open();
        const input = snapshot(raw);
        const time = clock();
        const signed = input?.type === 'live-audio-head'
            ? verifyAudioHead(input, roomId, sourceKey, time)
            : verifyAudioRenditionHead(input, roomId, sourceKey, time);
        const view = input.type === 'live-audio-head'
            ? verifiedLegacyAudioView(signed as ReturnType<typeof verifyAudioHead>)
            : verifiedRenditionAudioView(signed as ReturnType<typeof verifyAudioRenditionHead>);
        if (view.state === 'error') throw Error('Audio head unavailable');
        if (expectedProfile !== undefined && view.profile !== expectedProfile)
            throw Error('Audio profile differs from selected source');
        const fixed: Identity = {recordingId: view.recordingId, epochId: view.epochId, profile: view.profile, map: view.map, init: view.init};
        if (identity && !equal(identity, fixed)) throw Error('Audio identity changed');
        if(observedTerminal&&(!equal(observedTerminal.identity,fixed)||view.state!=='ended'||!equal(observedTerminal.last,view.media.at(-1))||signed.sequence!==observedTerminal.headSequence))throw Error('Audio terminal state changed');
        if (signed.sequence <= lastHead) throw Error('Audio head replay');
        if (signed.issuedAtMs < lastIssuedAt) throw Error('Audio issued time regressed');
        // A final head fixes the last sequence. Even another signed "ended"
        // head must not extend it; already authorised final bytes can arrive.
        if (terminal) throw Error('Audio terminal state changed');
        if (archiveFinal && (!archiveFinal.descriptor || view.media.some(d => d.sequence > archiveFinal!.descriptor!.sequence || d.sequence === archiveFinal!.descriptor!.sequence && !equal(d,archiveFinal!.descriptor)))) throw Error('Audio terminal state changed');
        if (view.media.some(descriptor => !envelopeAllows(descriptor, view)))
            throw Error('Audio source envelope rate or duration exceeded');
        // A shorter encoder flush may only be the final object. Remember its
        // sequence even after consumed entries leave the local replay ledger.
        const incomingTail = view.media.at(-1)!;
        let nextShortTail = shortTailSequence;
        if (validEnvelope && envelope?.allowTerminalShortFragment) {
            const short = view.media.filter(descriptor => descriptor.durationTicks / view.map.timescale < envelope.minFragmentSeconds);
            if (short.length > 1 || short.length === 1 && short[0].sequence !== incomingTail.sequence ||
                shortTailSequence !== undefined && incomingTail.sequence > shortTailSequence)
                throw Error('Audio terminal short fragment cannot be extended');
            if (short.length) nextShortTail = short[0].sequence;
        }

        const incoming = [view.init, ...view.media];
        const additions: Entry[] = [];
        for (const descriptor of incoming) {
            const existing = entries.get(descriptor.sequence);
            const prior = lastWindow.find(item => item.sequence === descriptor.sequence);
            if (existing && !equal(existing.descriptor, descriptor) || prior && !equal(prior, descriptor))
                throw Error('Conflicting audio object');
            if (!existing && (descriptor.sequence === 0 || next === undefined || descriptor.sequence >= next))
                additions.push({descriptor: {...descriptor}, proof: '', freshUntil: view.expiresAtMs});
        }
        if (tail) {
            const novel = view.media.filter(descriptor => descriptor.sequence > tail!.sequence);
            if (novel.length && (novel[0].sequence !== tail.sequence + 1 ||
                novel[0].startTicks !== tail.startTicks + tail.durationTicks)) throw Error('Audio head gap');
            if (headTail && view.media.at(-1)!.sequence < headTail.sequence) throw Error('Audio head regressed');
        }
        const proof = JSON.stringify(signed);
        const proofCost = encoder.encode(proof).byteLength;
        const nextWindowCost = size({identity: fixed, tail: view.media.at(-1), media: view.media}) + 128;
        if (nextWindowCost > MAX_WINDOW_METADATA_BYTES) throw Error('Audio window metadata limit exceeded');
        const addedCost = additions.reduce((sum, entry) => sum + size(entry.descriptor) + proofCost + 64, 0);
        const delta = addedCost + nextWindowCost - windowCost;
        const budget = capacityAfter(delta, additions.length);
        // Commit only after all verification, bounds and capacity checks pass.
        identity ??= fixed;
        metadataUsed += delta;
        windowCost = nextWindowCost;
        lastWindow = view.media.map(descriptor => ({...descriptor}));
        for (const entry of additions) {
            entry.proof = proof;
            entries.set(entry.descriptor.sequence, entry);
        }
        for (const descriptor of incoming) {
            const entry = entries.get(descriptor.sequence);
            if (entry) entry.freshUntil = Math.max(entry.freshUntil, view.expiresAtMs);
        }
        applyReservation(budget);
        if (!tail || incomingTail.sequence > tail.sequence) tail = {...incomingTail};
        headTail = {...incomingTail};
        shortTailSequence = nextShortTail;
        lastHead = signed.sequence;
        lastIssuedAt = signed.issuedAtMs;
        currentExpiry = view.expiresAtMs;
        currentState = view.state;
        terminal = view.state === 'ended';
        next ??= view.media[0].sequence;
        return {recordingId: view.recordingId, epochId: view.epochId, profile: view.profile,
            firstSequence: view.media[0].sequence, lastSequence: tail.sequence};
    }

    /** Remember a final boundary only while the source-signed head is fresh.
     * This observation never authorizes a remote object fetch. */
    function observeTerminal(raw:unknown){
        open();const input=snapshot(raw),at=clock();
        const signed=input?.type==='live-audio-head'?verifyAudioHead(input,roomId,sourceKey,at):verifyAudioRenditionHead(input,roomId,sourceKey,at);
        const view=input.type==='live-audio-head'?verifiedLegacyAudioView(signed as ReturnType<typeof verifyAudioHead>):verifiedRenditionAudioView(signed as ReturnType<typeof verifyAudioRenditionHead>);
        if(view.state!=='ended')throw Error('Audio terminal observation required');
        if(expectedProfile!==undefined&&view.profile!==expectedProfile)throw Error('Audio profile differs from selected source');
        const fixed:Identity={recordingId:view.recordingId,epochId:view.epochId,profile:view.profile,map:view.map,init:view.init},last=view.media.at(-1)!;
        if(identity&&!equal(identity,fixed))throw Error('Audio identity changed');
        if(observedTerminal){if(!equal(observedTerminal.identity,fixed)||!equal(observedTerminal.last,last)||observedTerminal.headSequence!==signed.sequence)throw Error('Audio terminal state changed');return;}
        if(signed.sequence<=lastHead||signed.issuedAtMs<lastIssuedAt||tail&&tail.sequence>last.sequence)throw Error('Audio terminal state changed');
        if(view.media.some(d=>!envelopeAllows(d,view)))throw Error('Audio source envelope rate or duration exceeded');
        const observedShort=validEnvelope&&envelope?.allowTerminalShortFragment?view.media.filter(d=>d.durationTicks/view.map.timescale<envelope.minFragmentSeconds):[];if(observedShort.length>1||observedShort.length===1&&observedShort[0].sequence!==last.sequence||shortTailSequence!==undefined&&last.sequence>shortTailSequence)throw Error('Audio terminal short fragment cannot be extended');
        for(const d of view.media){const known=entries.get(d.sequence)?.descriptor??lastWindow.find(x=>x.sequence===d.sequence);if(known&&!equal(known,d))throw Error('Conflicting audio object');}
        const observedCost=size({identity:fixed,last,media:view.media,headSequence:signed.sequence,issuedAtMs:signed.issuedAtMs})+128;
        const budget=capacityAfter(observedCost);
        if(observedShort.length)shortTailSequence=observedShort[0].sequence;
        metadataUsed+=observedCost;applyReservation(budget);
        observedTerminal={identity:fixed,last:{...last},media:view.media.map(d=>({...d})),headSequence:signed.sequence,issuedAtMs:signed.issuedAtMs,completed:false};
    }
    function completeObservedTerminal(){
        open();const final=observedTerminal;
        // An accepted final head and a separately observed pending final head
        // both remain chronological facts after their fetch permission expires.
        const last=final?.last??(terminal?headTail:undefined);
        if(!last||!identity||final&&!equal(identity,final.identity)||next!==last.sequence+1||edge===undefined)return false;
        const retained=entries.get(last.sequence);if(!retained?.bytes||!equal(retained.descriptor,last)||edge!==sourceTime(last.startTicks+last.durationTicks))return false;
        if(final)final.completed=true;terminal=true;currentState='ended';return true;
    }

    /** Add freshly signed repair descriptors without changing latest-head sequence or playback cursor. */
    function acceptRepair(raw:unknown,request:HistoryRequest){
        open();const grant=verifyHistoryGrant(snapshot(raw),roomId,sourceKey,clock(),request),objects=historyDescriptors(grant);
        const view:VerifiedAudioView={recordingId:grant.query.recordingId,epochId:grant.query.epochId,profile:grant.query.profile,map:grant.map,init:objects.init,media:objects.media,state:'running',expiresAtMs:grant.expiresAtMs};
        if(expectedProfile!==undefined&&view.profile!==expectedProfile)throw Error('Audio profile differs from selected source');
        const fixed:Identity={recordingId:view.recordingId,epochId:view.epochId,profile:view.profile,map:view.map,init:view.init};
        if(identity&&!equal(identity,fixed))throw Error('Audio identity changed');
        if(view.media.some(d=>!envelopeAllows(d,view)))throw Error('Audio source envelope rate or duration exceeded');
        const last=view.media.at(-1)!;if(archiveFinal&&(!archiveFinal.descriptor||view.media.some(d=>d.sequence>archiveFinal!.descriptor!.sequence||d.sequence===archiveFinal!.descriptor!.sequence&&!equal(d,archiveFinal!.descriptor))))throw Error('Audio terminal state changed');if(observedTerminal&&(!equal(observedTerminal.identity,fixed)||last.sequence>observedTerminal.last.sequence))throw Error('Audio terminal state changed');if(terminal&&headTail&&last.sequence>headTail.sequence)throw Error('Audio terminal state changed');const short=view.media.filter(d=>validEnvelope&&envelope?.allowTerminalShortFragment&&d.durationTicks/view.map.timescale<envelope.minFragmentSeconds);
        if(short.length>1||short.length===1&&short[0].sequence!==last.sequence||shortTailSequence!==undefined&&last.sequence>shortTailSequence)throw Error('Audio terminal short fragment cannot be extended');
        const additions:Entry[]=[];for(const descriptor of [view.init,...view.media]){
            const existing=entries.get(descriptor.sequence),prior=lastWindow.find(d=>d.sequence===descriptor.sequence),final=observedTerminal?.media.find(d=>d.sequence===descriptor.sequence);
            if(existing&&!equal(existing.descriptor,descriptor)||prior&&!equal(prior,descriptor)||final&&!equal(final,descriptor))throw Error('Conflicting audio object');
            if(!existing&&(descriptor.sequence===0||next===undefined||descriptor.sequence>=next))additions.push({descriptor:{...descriptor},proof:'',freshUntil:grant.expiresAtMs});
        }
        if(tail){const novel=view.media.filter(d=>d.sequence>tail!.sequence);if(novel.length&&(novel[0].sequence!==tail.sequence+1||novel[0].startTicks!==tail.startTicks+tail.durationTicks))throw Error('Audio history gap');}
        const proof=JSON.stringify(grant),cost=encoder.encode(proof).byteLength,delta=additions.reduce((sum,e)=>sum+size(e.descriptor)+cost+64,0);
        const budget=capacityAfter(delta,additions.length);identity??=fixed;metadataUsed+=delta;
        for(const e of additions){e.proof=proof;entries.set(e.descriptor.sequence,e)}
        for(const d of [view.init,...view.media]){const e=entries.get(d.sequence);if(e)e.freshUntil=Math.max(e.freshUntil,grant.expiresAtMs)}
        if(!tail||last.sequence>tail.sequence)tail={...last};if(short.length)shortTailSequence=short[0].sequence;
        next??=view.media[0].sequence;applyReservation(budget);
        return {recordingId:view.recordingId,epochId:view.epochId,profile:view.profile,firstSequence:view.media[0].sequence,lastSequence:last.sequence};
    }

    /** Import source-authenticated local bytes without granting any network permission. */
    async function importArchiveWindow(input: ArchiveWindowInput): Promise<ArchiveWindowResult> {
        open();
        if (archivePending || appendPending || reservation || flights.size) throw Error('Archive import busy');
        if (!input || typeof input !== 'object') throw Error('Invalid archive window');
        const inputCursor = input.cursor;
        const ownerCurrent = input.localOwnerCurrent;
        if (inputCursor !== undefined && (typeof inputCursor !== 'number' || !Number.isFinite(inputCursor))) throw Error('Saved cursor unavailable');
        if (!Array.isArray(input.records) || input.records.length < 1 || input.records.length > 9 ||
            !Array.isArray(input.objects) || input.objects.length > 9 ||
            typeof ownerCurrent !== 'function') throw Error('Invalid archive window');
        // Reserve worst-case copies and metadata before inspecting or copying caller data.
        const temp = sharedAccount ? options.sharedBudget!.account() : undefined;
        const temporaryBytes = 2 * 1024 * 1024 + 9 * MAX_ENTRY_METADATA_BYTES;
        try {
            if (temp) options.sharedBudget!.replace([{account:temp, bytes:temporaryBytes, entries:0}]);
        } catch (error) { if (temp) options.sharedBudget!.close(temp); throw error; }
        archivePending = true;
        const before = () => JSON.stringify({identity, lastHead, lastIssuedAt, currentExpiry, currentState, terminal,
            tail, headTail, observedTerminal, shortTailSequence, lastWindow, windowCost, next, cursor, edge, first,
            bytesUsed, metadataUsed, reservation, archiveFinal, archivePolicy,
            entries:[...entries].map(([n,e])=>[n,e.descriptor,e.proof,e.freshUntil,!!e.bytes])});
        const fence = before();
        const still = () => { open(); if (!archivePending || !ownerCurrent() || before() !== fence) throw Error('Archive owner or ledger changed'); open(); if (before() !== fence) throw Error('Archive owner or ledger changed'); };
        try {
            still();
            const records = input.records.map(raw => verifyArchiveRecord(raw, {roomId, sourceKey}));
            if (archivePolicy && !equal(archivePolicy,records[0].policy)) throw Error('Archive policy changed');
            const base = records[0], expanded = archiveRecordDescriptors(base);
            const fixed: Identity = {recordingId:base.group.recordingId, epochId:base.group.epochId,
                profile:base.group.profile, map:base.map, init:expanded.init};
            if (expectedProfile && fixed.profile !== expectedProfile || identity && !equal(identity, fixed)) throw Error('Archive identity changed');
            const known = new Map<number, {descriptor:ObjectDescriptorV2; proof:string}>();
            let final: typeof archiveFinal;
            for (const record of records) {
                const d = archiveRecordDescriptors(record);
                const sameIdentity: Identity = {recordingId:record.group.recordingId, epochId:record.group.epochId,
                    profile:record.group.profile, map:record.map, init:d.init};
                if (!equal(fixed,sameIdentity) || !equal(record.policy,base.policy)) throw Error('Archive group mismatch');
                const proof = JSON.stringify(record);
                if (record.type === 'same-end-audio-archive-terminal') {
                    const candidate = {descriptor:d.media, proof, state:record.state};
                    if (final && (!equal(final.descriptor,candidate.descriptor) || final.state !== candidate.state)) throw Error('Archive terminal conflict');
                    final = candidate;
                } else {
                    if (!d.media) throw Error('Archive media missing');
                    const previous = known.get(d.media.sequence);
                    if (previous && !equal(previous.descriptor,d.media)) throw Error('Archive object conflict');
                    known.set(d.media.sequence,{descriptor:d.media,proof});
                }
            }
            if (archiveFinal && final && (!equal(archiveFinal.descriptor,final.descriptor) || archiveFinal.state !== final.state)) throw Error('Archive terminal conflict');
            final ??= archiveFinal;
            const historicFinal = observedTerminal?.last ?? (terminal ? headTail : undefined);
            if (final && historicFinal && (!equal(final.descriptor,historicFinal) || final.state !== 'ended')) throw Error('Archive terminal conflicts with prior terminal');
            if (final?.descriptor && shortTailSequence !== undefined && final.descriptor.sequence > shortTailSequence) throw Error('Archive extends prior short fragment');
            const descriptors = [...known.values()].sort((a,b)=>a.descriptor.sequence-b.descriptor.sequence);
            if (!descriptors.length) throw Error('Archive media missing');
            const view: VerifiedAudioView = {...fixed, media:descriptors.map(x=>x.descriptor), state:'running', expiresAtMs:0};
            for (let i=0;i<descriptors.length;i++) {
                const d=descriptors[i].descriptor, previous=descriptors[i-1]?.descriptor;
                if (!envelopeAllows(d,view)) throw Error('Archive source envelope exceeded');
                if (previous && (d.sequence!==previous.sequence+1 || d.startTicks!==previous.startTicks+previous.durationTicks)) throw Error('Archive audio gap');
                if (final && (!final.descriptor || d.sequence>final.descriptor.sequence || d.sequence===final.descriptor.sequence && !equal(d,final.descriptor))) throw Error('Archive terminal conflict');
                if (d.durationTicks * 2 < fixed.map.timescale &&
                    (!final?.descriptor || !equal(d,final.descriptor))) throw Error('Archive short fragment lacks terminal');
                const historicFinal = observedTerminal?.last ?? (terminal ? headTail : undefined);
                if (historicFinal && (d.sequence > historicFinal.sequence || d.sequence === historicFinal.sequence && !equal(d,historicFinal))) throw Error('Archive conflicts with prior terminal');
                if (shortTailSequence !== undefined && d.sequence > shortTailSequence) throw Error('Archive extends prior short fragment');
                const observed = observedTerminal?.media.find(item => item.sequence === d.sequence);
                if (observed && !equal(observed,d)) throw Error('Archive conflicts with prior terminal');
                const existing=entries.get(d.sequence);
                const headDescriptor = lastWindow.find(item => item.sequence === d.sequence);
                if (existing && !equal(existing.descriptor,d) || headDescriptor && !equal(headDescriptor,d)) throw Error('Archive object conflict');
            }
            if (entries.get(0) && !equal(entries.get(0)!.descriptor,fixed.init)) throw Error('Archive init conflict');
            const initial = !identity;
            if (initial && inputCursor === undefined) throw Error('Saved cursor unavailable');
            if (!initial && inputCursor !== undefined) throw Error('Archive cursor cannot advance');
            const firstDescriptor=descriptors[0].descriptor;
            const novel=descriptors.filter(x=>!entries.has(x.descriptor.sequence));
            const sealing = !initial && !novel.length && !archiveFinal && !!final?.descriptor && !!tail && equal(final.descriptor,tail);
            if (!initial && (!tail || !sealing && (!novel.length || novel[0].descriptor.sequence!==tail.sequence+1 || novel[0].descriptor.startTicks!==tail.startTicks+tail.durationTicks) || descriptors.some(x=>x.descriptor.sequence<=tail!.sequence && !entries.has(x.descriptor.sequence)))) throw Error('Archive audio gap');
            const expected = new Map<number,{descriptor:ObjectDescriptorV2;proof:string}>();
            if (initial) expected.set(0,{descriptor:fixed.init,proof:JSON.stringify(base)});
            for (const d of descriptors) if (!entries.has(d.descriptor.sequence)) expected.set(d.descriptor.sequence,d);
            if (input.objects.length!==expected.size) throw Error('Archive window objects incomplete');
            let total=0;
            const copies = new Map<number,Uint8Array>();
            for (const object of input.objects) {
                if (!object || !(object.bytes instanceof Uint8Array)) throw Error('Invalid archive object');
                const d = snapshot(object.descriptor), selected=d && expected.get(d.sequence);
                if (!selected || !equal(d,selected.descriptor) || copies.has(d.sequence)) throw Error('Archive descriptor mismatch');
                const length=typedArrayByteLength.call(object.bytes);
                if (length!==d.lengthBytes || length>512*1024 || (total+=length)>1024*1024) throw Error('Archive object length exceeded');
                const bytes = new Uint8Array(length);
                Uint8Array.prototype.set.call(bytes, object.bytes);
                copies.set(d.sequence,bytes);
            }
            for (const [sequence, bytes] of copies) {
                if (!await verifyObjectBytes(bytes,expected.get(sequence)!.descriptor as unknown as Parameters<typeof verifyObjectBytes>[1])) throw Error('Archive object hash mismatch');
                still();
            }
            const at = (ticks:number) => fixed.map.firstCommonTicks/fixed.map.commonTimescale+(ticks-fixed.map.firstPtsTicks)/fixed.map.timescale;
            const end = at(descriptors.at(-1)!.descriptor.startTicks+descriptors.at(-1)!.descriptor.durationTicks);
            const start = at(firstDescriptor.startTicks);
            const selectedCursor = initial ? inputCursor! : cursor;
            const completed = !!final?.descriptor && equal(final.descriptor,descriptors.at(-1)!.descriptor);
            if (initial) {
                const containing=descriptors.find(x=>at(x.descriptor.startTicks)<=selectedCursor! && selectedCursor!<at(x.descriptor.startTicks+x.descriptor.durationTicks));
                if (!containing && !(completed && selectedCursor===end)) throw Error('Saved cursor unavailable');
                if (containing && containing.descriptor.sequence>1 && !copies.has(containing.descriptor.sequence-1)) throw Error('Saved cursor pre-roll unavailable');
                if (!containing && completed && final!.descriptor!.sequence>1 && !copies.has(final!.descriptor!.sequence-1)) throw Error('Saved cursor pre-roll unavailable');
            }
            if (end - (selectedCursor ?? start) > maxDurationSeconds || end-start > maxDurationSeconds) throw new RetainedAudioCapacityWait();
            const additions=[...expected.values()].filter(x=>!entries.has(x.descriptor.sequence));
            const extraFinal = final && !archiveFinal ? size(final)+64 : 0;
            const metadata = additions.reduce((sum,x)=>sum+size(x.descriptor)+encoder.encode(x.proof).byteLength+64,0)+extraFinal;
            const delta=metadata+total;
            if (used()+delta>maxBytes || entries.size+additions.length>maxEntries) throw Error('Retained audio capacity exceeded');
            still();
            if (temp && sharedAccount) options.sharedBudget!.replace([{account:sharedAccount,bytes:used()+delta,entries:entries.size+additions.length},{account:temp,bytes:0,entries:0}]);
            // No external callbacks or awaits between the final fence and commit.
            open();
            identity ??= fixed;
            for (const x of additions) entries.set(x.descriptor.sequence,{descriptor:{...x.descriptor},proof:x.proof,freshUntil:0,bytes:copies.get(x.descriptor.sequence)});
            metadataUsed+=metadata;bytesUsed+=total;
            first ??= start;edge=end;next=descriptors.at(-1)!.descriptor.sequence+1;tail={...descriptors.at(-1)!.descriptor};
            if (initial) {cursor=selectedCursor;currentExpiry=0;currentState='running';lastWindow=[];}
            archivePolicy ??= base.policy;
            if (final && !archiveFinal) archiveFinal=final;
            if (completed) {terminal=true;currentState=final!.state;headTail={...final!.descriptor!};}
            return {recordingId:fixed.recordingId,epochId:fixed.epochId,profile:fixed.profile,cursor:cursor??null,receivedEdge:end,ended:completed && final!.state==='ended' && cursor===end,completed:completed && final!.state==='ended',terminalError:completed && final!.state==='error'};
        } finally { archivePending=false; if (temp) options.sharedBudget!.close(temp); }
    }

    async function append(sequence: number, input: Uint8Array, stillAuthorized?: () => boolean, incoming?: object) {
        open();
        if (appendPending) throw Error('Retained audio append pending');
        if (!Number.isSafeInteger(sequence) || sequence < 0 || !ArrayBuffer.isView(input) || !(input instanceof Uint8Array))
            throw Error('Invalid retained object');
        const entry = entries.get(sequence);
        if (!entry || entry.bytes || sequence !== 0 && sequence !== next || clock() >= entry.freshUntil)
            throw Error('Object is not currently authorized for retention');
        open();
        if (entries.get(sequence) !== entry) throw Error('Retained object superseded');
        const inputBytes = typedArrayByteLength.call(input);
        if (inputBytes !== entry.descriptor.lengthBytes || inputBytes > 512 * 1024)
            throw Error('Invalid retained object length');
        const flight=incoming&&flights.get(incoming);
        if(sharedAccount&&(!flight||flight.kind!=='incoming'||flight.sequence!==sequence||flight.length!==inputBytes||flight.committing))throw Error('Shared incoming claim required');
        const descriptor = entry.descriptor;
        if (sequence !== 0 && !entries.get(0)?.bytes) throw Error('Audio init not retained');
        const start = sequence ? sourceTime(descriptor.startTicks) : 0;
        const end = sequence ? sourceTime(descriptor.startTicks + descriptor.durationTicks) : 0;
        if (sequence && (!Number.isFinite(start) || !Number.isFinite(end) || end <= start ||
            edge !== undefined && start !== edge))
            throw Error('Audio retention range exceeded');
        if (sequence && end - start > maxDurationSeconds)
            throw Error('Audio fragment exceeds supported retained duration');
        if (sequence && end - (cursor ?? first ?? start) > maxDurationSeconds)
            throw new RetainedAudioCapacityWait();
        // Bound raw memory and hashing to one operation. Typed-array construction
        // copies internal bytes without invoking caller-overridable slice().
        appendPending = true;if(flight)flight.committing=true;
        const selectedIdentity = identity;
        const selectedEdge = edge;
        try {
            const copy = new Uint8Array(input);
            const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', copy));
            open();
            if (entries.get(sequence) !== entry || clock() >= entry.freshUntil)
                throw Error('Retained object superseded');
            if (hex(digest) !== descriptor.sha256) throw Error('Retained object hash mismatch');
            if (stillAuthorized && !stillAuthorized()) throw Error('Retained object superseded');
            // The authorization callback can synchronously reenter. Do not call
            // another external clock after it: that could change the current
            // signed head between the final authorization and this commit.
            open();
            if (identity !== selectedIdentity || entries.get(sequence) !== entry || entry.bytes ||
                sequence !== 0 && (next !== sequence || edge !== selectedEdge || !entries.get(0)?.bytes))
                throw Error('Retained object superseded');
            if (sequence && end - (cursor ?? first ?? start) > maxDurationSeconds)
                throw new RetainedAudioCapacityWait();
            const budget = capacityAfter(copy.byteLength,0,flight);
            entry.bytes = copy;
            bytesUsed += copy.byteLength;
            applyReservation(budget);
            if (sequence) {
                first ??= start;
                edge = end;
                next = sequence + 1;
            }
            return true;
        } finally {
            appendPending = false;if(flight)flight.committing=false;
        }
    }

    function begin(sourceSeconds: number) {
        open();
        if (cursor !== undefined || !Number.isFinite(sourceSeconds) || first === undefined || edge === undefined ||
            sourceSeconds < first || sourceSeconds >= edge || !entries.get(0)?.bytes) throw Error('Saved cursor unavailable');
        const containing = [...entries.values()].find(entry => entry.descriptor.sequence > 0 && !!entry.bytes &&
            sourceTime(entry.descriptor.startTicks) <= sourceSeconds &&
            sourceSeconds < sourceTime(entry.descriptor.startTicks + entry.descriptor.durationTicks));
        if (!containing || containing.descriptor.sequence > 1 && !entries.get(containing.descriptor.sequence - 1)?.bytes)
            throw Error('Saved cursor pre-roll unavailable');
        cursor = sourceSeconds;
    }
    function advanceCursor(sourceSeconds: number, keepPreroll: boolean) {
        open();
        if (reservation) throw Error('Saved cursor is reserved');
        if (cursor === undefined || edge === undefined || !Number.isFinite(sourceSeconds) ||
            sourceSeconds < cursor || sourceSeconds > edge) throw Error('Invalid consumed cursor');
        cursor = sourceSeconds;
        let previous = 0;
        if (keepPreroll) {
            for (const [sequence, entry] of entries)
                if (sequence && entry.bytes && sourceTime(entry.descriptor.startTicks + entry.descriptor.durationTicks) <= sourceSeconds)
                    previous = Math.max(previous, sequence);
        }
        for (const [sequence, entry] of entries) {
            if (sequence && sequence !== previous && entry.bytes && sourceTime(entry.descriptor.startTicks + entry.descriptor.durationTicks) <= sourceSeconds) {
                bytesUsed -= entry.bytes.length;
                metadataUsed -= size(entry.descriptor) + encoder.encode(entry.proof).byteLength + 64;
                entries.delete(sequence);
            }
        }
        if(sharedAccount)options.sharedBudget!.replace([{account:sharedAccount,bytes:used(),entries:entries.size}]);
    }
    // Keep one consumed fragment for decoder pre-roll; older consumed media is pruned.
    function advance(sourceSeconds: number) { advanceCursor(sourceSeconds, true); }
    /** First locally verified position with a retained predecessor when needed. */
    function availableJoinPoint() {
        open();
        if (!identity || !entries.get(0)?.bytes) return undefined;
        for (const entry of entries.values()) {
            const sequence=entry.descriptor.sequence;if(!sequence||!entry.bytes)continue;
            const start=entry.descriptor.startTicks,end=start+entry.descriptor.durationTicks,edit=identity.map.editMediaTimeTicks;
            if(end<=edit)continue;
            const predecessor=sequence===1||!!entries.get(sequence-1)?.bytes;
            // Do not skip an audible suffix of the edit-containing fragment
            // merely because its decoder predecessor has not arrived yet.
            if(start<=edit&&!predecessor)return undefined;
            if(!predecessor)continue;
            // This initial join discards no audible range: only the prefix
            // explicitly excluded by the signed edit may precede presentation 0.
            return sourceTime(start<edit?edit:start);
        }
        return undefined;
    }
    /** Local verified replay geometry only; this never authorizes a peer fetch. */
    function replayPlan() {
        open();
        if (!identity || cursor === undefined || edge === undefined || !entries.get(0)?.bytes) return undefined;
        const containing = [...entries.values()].find(entry => entry.descriptor.sequence > 0 && !!entry.bytes &&
            sourceTime(entry.descriptor.startTicks) <= cursor! &&
            cursor! < sourceTime(entry.descriptor.startTicks + entry.descriptor.durationTicks));
        if (!containing) return undefined;
        const sequence = containing.descriptor.sequence;
        const previous = entries.get(sequence - 1);
        if (sequence > 1 && !previous?.bytes) return undefined;
        return {recordingId: identity.recordingId, epochId: identity.epochId, profile: identity.profile,
            map: {...identity.map}, cursor, receivedEdge: edge, firstSequence: sequence > 1 ? sequence - 1 : sequence};
    }
    function previewReservation(value: {clipSeconds: number; maxBytesPerSecond: number; recoverySeconds: number; maxFragments: number}): {ok: true; reservedBytes: number} | Exclude<Admission, {ok: true}> {
        open();
        if (reservation) return {ok: false, reason: 'already-reserved'};
        if (cursor === undefined || edge === undefined) return {ok: false, reason: 'unavailable'};
        if (!validEnvelope || !envelope || !value || !Number.isFinite(value.clipSeconds) || value.clipSeconds <= 0 ||
            !Number.isFinite(value.recoverySeconds) || value.recoverySeconds < 0 ||
            !Number.isSafeInteger(value.maxBytesPerSecond) || value.maxBytesPerSecond < envelope.maxBytesPerSecond ||
            !Number.isSafeInteger(value.maxFragments) || value.maxFragments <= 0)
            return {ok: false, reason: 'unknown-budget'};
        const duration = value.clipSeconds + value.recoverySeconds;
        const minimumFragments = Math.ceil(duration / envelope.minFragmentSeconds) +
            (envelope.allowTerminalShortFragment === true ? 1 : 0);
        if (value.maxFragments < minimumFragments)
            return {ok: false, reason: 'unknown-budget'};
        const pendingBytes = [...entries.values()].reduce((sum, entry) => sum + (entry.bytes ? 0 : entry.descriptor.lengthBytes), 0);
        // Receive whole objects. One object can straddle the hold's final
        // boundary; its maximum payload is reserved in addition to timed bytes.
        const needed = Math.ceil(duration * value.maxBytesPerSecond) + value.maxFragments * envelope.burstBytes + pendingBytes +
            value.maxFragments * MAX_ENTRY_METADATA_BYTES + MAX_WINDOW_METADATA_BYTES + (envelope.maxFragmentBytes ?? 0);
        if (!Number.isSafeInteger(needed) || duration > maxDurationSeconds || edge - cursor + duration > maxDurationSeconds ||
            entries.size + value.maxFragments > maxEntries || used() + needed > maxBytes)
            return {ok: false, reason: 'insufficient-space'};
        return {ok: true, reservedBytes: needed};
    }
    function reserve(value: {clipSeconds: number; maxBytesPerSecond: number; recoverySeconds: number; maxFragments: number}): Admission {
        const admission = previewReservation(value);
        if (!admission.ok) return admission;
        try { if(sharedAccount)options.sharedBudget!.replace([{account:sharedAccount,bytes:used()+admission.reservedBytes,entries:entries.size+value.maxFragments}]); }
        catch { return {ok:false,reason:'insufficient-space'}; }
        reservation = {id: ++leaseId, remainingBytes: admission.reservedBytes, remainingEntries: value.maxFragments};
        return {ok: true, lease: leaseId, reservedBytes: admission.reservedBytes};
    }
    function release(id: number) {
        open();
        if (!reservation || reservation.id !== id) return false;
        reservation = undefined;
        if(sharedAccount)options.sharedBudget!.replace([{account:sharedAccount,bytes:used(),entries:entries.size}]);
        return true;
    }
    /** Authenticated contiguous media tail, available only after its bytes verify. */
    function verifiedTail() {
        open();
        if (!identity || next === undefined || edge === undefined) return undefined;
        const entry = entries.get(next - 1);
        if (!entry?.bytes || entry.descriptor.kind !== 'media') return undefined;
        const endTicks = entry.descriptor.startTicks + entry.descriptor.durationTicks;
        if (!Number.isSafeInteger(endTicks)) return undefined;
        const map = identity.map;
        // Keep the signed coordinate exact even when JS seconds cannot express it.
        const numerator = BigInt(map.firstCommonTicks) * BigInt(map.timescale) +
            (BigInt(endTicks) - BigInt(map.firstPtsTicks)) * BigInt(map.commonTimescale);
        const denominator = BigInt(map.commonTimescale) * BigInt(map.timescale);
        return Object.freeze({recordingId: identity.recordingId, epochId: identity.epochId,
            profile: identity.profile, map: Object.freeze({...map}), sequence: entry.descriptor.sequence,
            endTicks, sourceNumerator: numerator.toString(), sourceDenominator: denominator.toString()});
    }
    function hasRetained(sequence:number){open();return !!entries.get(sequence)?.bytes}
    function read(sequence: number, readClaim?: object) {
        open();
        const entry = entries.get(sequence);
        if(entry?.bytes&&sharedAccount){const claim=readClaim&&flights.get(readClaim);if(!claim||claim.kind!=='read'||claim.sequence!==sequence||claim.readUsed)throw Error('Shared read claim required');claim.readUsed=true;}
        return entry?.bytes ? {descriptor: {...entry.descriptor}, bytes: new Uint8Array(entry.bytes), signedProof: JSON.parse(entry.proof)} : undefined;
    }
    return {
        acceptHead, append, importArchiveWindow, claimIncoming, claimRead, finishIncoming, hasRetained, begin, advance, availableJoinPoint, replayPlan, previewReservation, reserve, release, read, verifiedTail,
        /** Latest authenticated discovery only; callers must still enforce room fetch authorization. */
        acceptRepair, observeTerminal, completeObservedTerminal,
        currentHead: () => identity ? {recordingId: identity.recordingId, epochId: identity.epochId,
            profile: identity.profile, map: {...identity.map}, init: {...identity.init},
            media: lastWindow.map(descriptor => ({...descriptor})), expiresAtMs: currentExpiry,
            state: currentState!, nextSequence: next ?? null} : undefined,
        status: () => ({closed, recordingId: identity?.recordingId ?? null, epochId: identity?.epochId ?? null, profile: identity?.profile ?? null,
            cursor: cursor ?? null, receivedEdge: edge ?? null, observedTerminalSequence: observedTerminal?.last.sequence ?? null, observedTerminalComplete: observedTerminal?.completed ?? false, nextSequence: next ?? null, tailSequence: tail?.sequence ?? null, bytesUsed, metadataUsed, entries: entries.size,
            reservedBytes: reservation?.remainingBytes ?? 0, hasReservation: !!reservation, initRetained: !!entries.get(0)?.bytes}),
        close() {
            if (closed) return;
            closed = true;
            entries.clear();
            lastWindow = [];
            windowCost = 0;
            bytesUsed = metadataUsed = 0;
            reservation = undefined;
            if(sharedAccount)options.sharedBudget!.close(sharedAccount);
        },
    };
}
