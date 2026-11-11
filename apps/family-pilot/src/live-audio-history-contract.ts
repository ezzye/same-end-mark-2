import canonicalize from 'canonicalize';
import { b64, verifySourceSignature } from './authority';
import { expandAudioRenditionDescriptor, packAudioRenditionDescriptor } from './live-audio-rendition-contract';
import type { AudioInitTuple, AudioMediaTuple } from './live-audio-rendition-contract';
import type { AudioTimebase } from './audio-mp4-timing';
import type { ObjectDescriptorV2 } from './contracts-v2';
export type HistoryProfile = 'legacy' | 'aac96' | 'aac48mono';
export type HistoryQuery = {
    profile: HistoryProfile;
    recordingId: string;
    epochId: string;
    fromSequence?: number;
    sourceTimeSeconds?: number;
};
export type HistoryRequest = {
    type: 'live-audio-history-request';
    version: 1;
    requester: string;
    nonce: string;
    query: HistoryQuery;
};
export type HistoryGrant = {
    type: 'live-audio-history-grant';
    version: 1;
    roomId: string;
    sourceKey: string;
    requester: string;
    nonce: string;
    query: HistoryQuery;
    issuedAtMs: number;
    expiresAtMs: number;
    map: AudioTimebase;
    init: AudioInitTuple;
    media: AudioMediaTuple[];
    signature: string;
};
const exact = (v: any, keys: string[]) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
const id = (v: unknown) => typeof v === 'string' && /^[A-Za-z0-9_-]{43}$/.test(v);
const peer = (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= 256;
const integer = (v: unknown, min: number) => Number.isSafeInteger(v) && (v as number) >= min;
const bytes = (v: unknown) => new TextEncoder().encode(canonicalize(v) || '');
const payload = (g: Omit<HistoryGrant, 'signature'>) => bytes({ domain: 'same-end.live-audio-history-grant.v1', grant: g });
const equal = (a: unknown, b: unknown) => canonicalize(a) === canonicalize(b);
const limit = (value: unknown): any => {
    let nodes = 0, characters = 0;
    const seen = new Set<object>();
    const visit = (v: unknown, depth: number): any => {
        if (++nodes > 256 || depth > 8)
            throw Error('History control too complex');
        if (v === null || typeof v === 'boolean')
            return v;
        if (typeof v === 'number') {
            if (!Number.isFinite(v))
                throw Error('Invalid history number');
            return v;
        }
        if (typeof v === 'string') {
            characters += v.length;
            if (v.length > 4096 || characters > 4096)
                throw Error('History control too large');
            return v;
        }
        if (!v || typeof v !== 'object' || seen.has(v))
            throw Error('Invalid history data');
        const array = Array.isArray(v), proto = Object.getPrototypeOf(v);
        if (array ? proto !== Array.prototype : proto !== Object.prototype && proto !== null)
            throw Error('Invalid history object');
        const length = array ? Object.getOwnPropertyDescriptor(v, 'length')?.value : undefined;
        if (array && (!Number.isSafeInteger(length) || length < 0 || length > 8))
            throw Error('Invalid history array');
        const keys = Reflect.ownKeys(v);
        if (keys.some(k => typeof k !== 'string') || keys.length > (array ? length + 1 : 32) || array && keys.length !== length + 1)
            throw Error('Invalid history fields');
        const out: any = array ? [] : {};
        seen.add(v);
        try {
            for (const key of keys) {
                if (key === 'length' && array)
                    continue;
                if (typeof key !== 'string' || key.length > 128 || array && !/^(0|[1-9][0-9]*)$/.test(key))
                    throw Error('Invalid history key');
                characters += key.length;
                if (characters > 4096)
                    throw Error('History control too large');
                const d = Object.getOwnPropertyDescriptor(v, key);
                if (!d || !('value' in d) || !d.enumerable)
                    throw Error('History accessors unsupported');
                Object.defineProperty(out, key, { value: visit(d.value, depth + 1), enumerable: true, writable: true, configurable: true });
            }
            if (array && out.length !== length)
                throw Error('Sparse history array');
            return out;
        }
        finally {
            seen.delete(v);
        }
    };
    const result = visit(value, 0), serialized = JSON.stringify(result);
    if (!serialized || new TextEncoder().encode(serialized).length > 4096)
        throw Error('History control too large');
    return result;
};
// Source coordinates can have a long-running origin; this bounds selector precision, not retained duration.
export function validHistorySourceTime(value: unknown): value is number { return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) * 1000000 <= Number.MAX_SAFE_INTEGER; }
export function validateHistoryQuery(raw: unknown): HistoryQuery {
    const q = limit(raw);
    const seq = Object.hasOwn(q, 'fromSequence'), time = Object.hasOwn(q, 'sourceTimeSeconds');
    if (!exact(q, ['profile', 'recordingId', 'epochId', seq ? 'fromSequence' : 'sourceTimeSeconds']) || seq === time || !['legacy', 'aac96', 'aac48mono'].includes(q.profile) || !id(q.recordingId) || !id(q.epochId) || seq && !integer(q.fromSequence, 1) || time && !validHistorySourceTime(q.sourceTimeSeconds))
        throw Error('Invalid history query');
    return q;
}
export function validateHistoryRequest(raw: unknown): HistoryRequest {
    const r = limit(raw);
    if (!exact(r, ['type', 'version', 'requester', 'nonce', 'query']) || r.type !== 'live-audio-history-request' || r.version !== 1 || !peer(r.requester) || !id(r.nonce))
        throw Error('Invalid history request');
    r.query = validateHistoryQuery(r.query);
    return r;
}
function validateGrant(raw: unknown, roomId: string, sourceKey: string, at: number): HistoryGrant {
    const g = limit(raw);
    if (!exact(g, ['type', 'version', 'roomId', 'sourceKey', 'requester', 'nonce', 'query', 'issuedAtMs', 'expiresAtMs', 'map', 'init', 'media', 'signature']) || g.type !== 'live-audio-history-grant' || g.version !== 1 || g.roomId !== roomId || g.sourceKey !== sourceKey || !id(sourceKey) || !peer(g.requester) || !id(g.nonce) || !integer(at, 0) || !integer(g.issuedAtMs, 0) || !integer(g.expiresAtMs, 1) || g.issuedAtMs > at + 60000 || g.expiresAtMs <= at || g.expiresAtMs <= g.issuedAtMs || g.expiresAtMs - g.issuedAtMs > 15000 || !Array.isArray(g.media) || g.media.length < 1 || g.media.length > 8 || typeof g.signature !== 'string' || !/^[A-Za-z0-9_-]{86}$/.test(g.signature))
        throw Error('Invalid history grant');
    g.query = validateHistoryQuery(g.query);
    const profile = g.query.profile === 'legacy' ? 'aac96' : g.query.profile;
    expandAudioRenditionDescriptor(g.init, 'init', profile, g.map);
    let last: ObjectDescriptorV2 | undefined;
    const hashes = new Set<string>([g.init[1]]);
    for (const item of g.media) {
        const d = expandAudioRenditionDescriptor(item, 'media', profile, g.map);
        if (hashes.has(d.infoHash) || last && (d.sequence !== last.sequence + 1 || d.startTicks !== last.startTicks + last.durationTicks))
            throw Error('Invalid history continuity');
        hashes.add(d.infoHash);
        last = d;
    }
    if (g.query.fromSequence !== undefined && g.media[0][0] !== g.query.fromSequence)
        throw Error('History sequence does not match request');
    if (g.query.sourceTimeSeconds !== undefined) {
        const q = g.query.sourceTimeSeconds, m = g.map;
        const atTime = (ticks: number) => m.firstCommonTicks / m.commonTimescale + (ticks - m.firstPtsTicks) / m.timescale;
        const index = g.media.findIndex((d: AudioMediaTuple) => atTime(d[1]) <= q && q < atTime(d[1] + d[2]));
        if (index < 0 || index === 0 && g.media[0][0] !== 1)
            throw Error('History cursor pre-roll unavailable');
    }
    return g;
}
export async function signHistoryGrant(body: Omit<HistoryGrant, 'signature'>, key: CryptoKey): Promise<HistoryGrant> {
    const candidate = validateGrant({ ...body, signature: 'A'.repeat(86) }, body.roomId, body.sourceKey, body.issuedAtMs);
    const { signature: _, ...unsigned } = candidate;
    const signature = b64(new Uint8Array(await crypto.subtle.sign('Ed25519', key, payload(unsigned))));
    return validateGrant({ ...unsigned, signature }, body.roomId, body.sourceKey, body.issuedAtMs);
}
export function verifyHistoryGrant(raw: unknown, roomId: string, sourceKey: string, at: number, request?: HistoryRequest): HistoryGrant {
    const grant = validateGrant(raw, roomId, sourceKey, at), { signature, ...unsigned } = grant;
    if (!verifySourceSignature(signature, payload(unsigned), sourceKey))
        throw Error('History signature rejected');
    if (request && (!equal(grant.query, request.query) || grant.nonce !== request.nonce || grant.requester !== request.requester))
        throw Error('History request mismatch');
    return grant;
}
export function historyDescriptors(grant: HistoryGrant) { const profile = grant.query.profile === 'legacy' ? 'aac96' : grant.query.profile; return { init: expandAudioRenditionDescriptor(grant.init, 'init', profile, grant.map), media: grant.media.map(d => expandAudioRenditionDescriptor(d, 'media', profile, grant.map)) }; }
export function historyTuples(init: ObjectDescriptorV2, media: ObjectDescriptorV2[], profile: HistoryProfile, map: AudioTimebase) { const p = profile === 'legacy' ? 'aac96' : profile; return { init: packAudioRenditionDescriptor(init, p, map) as AudioInitTuple, media: media.map(d => packAudioRenditionDescriptor(d, p, map) as AudioMediaTuple) }; }
/** A source-authenticated statement that an already-produced range is no longer retained. */
export type HistoryUnavailable = {
    type: 'live-audio-history-unavailable';
    version: 1;
    roomId: string;
    sourceKey: string;
    requester: string;
    nonce: string;
    query: HistoryQuery;
    issuedAtMs: number;
    expiresAtMs: number;
    signature: string;
};
export class AudioHistoryGone extends Error {
    constructor() { super('Previously shared sound is no longer retained by the source'); this.name = 'AudioHistoryGone'; }
}
const unavailablePayload = (value: Omit<HistoryUnavailable, 'signature'>) => bytes({ domain: 'same-end.live-audio-history-unavailable.v1', unavailable: value });
function validateUnavailable(raw: unknown, roomId: string, sourceKey: string, at: number): HistoryUnavailable {
    const x = limit(raw);
    if (!exact(x, ['type', 'version', 'roomId', 'sourceKey', 'requester', 'nonce', 'query', 'issuedAtMs', 'expiresAtMs', 'signature']) || x.type !== 'live-audio-history-unavailable' || x.version !== 1 || x.roomId !== roomId || x.sourceKey !== sourceKey || !id(sourceKey) || !peer(x.requester) || !id(x.nonce) || !integer(at, 0) || !integer(x.issuedAtMs, 0) || !integer(x.expiresAtMs, 1) || x.issuedAtMs > at + 60000 || x.expiresAtMs <= at || x.expiresAtMs <= x.issuedAtMs || x.expiresAtMs - x.issuedAtMs > 15000 || typeof x.signature !== 'string' || !/^[A-Za-z0-9_-]{86}$/.test(x.signature))
        throw Error('Invalid history unavailable statement');
    x.query = validateHistoryQuery(x.query);
    return x;
}
export async function signHistoryUnavailable(body: Omit<HistoryUnavailable, 'signature'>, key: CryptoKey) { const candidate = validateUnavailable({ ...body, signature: 'A'.repeat(86) }, body.roomId, body.sourceKey, body.issuedAtMs); const { signature: _, ...unsigned } = candidate; return { ...unsigned, signature: b64(new Uint8Array(await crypto.subtle.sign('Ed25519', key, unavailablePayload(unsigned)))) }; }
export function verifyHistoryUnavailable(raw: unknown, roomId: string, sourceKey: string, at: number, request: HistoryRequest) { const x = validateUnavailable(raw, roomId, sourceKey, at), { signature, ...body } = x; if (!verifySourceSignature(signature, unavailablePayload(body), sourceKey) || x.requester !== request.requester || x.nonce !== request.nonce || !equal(x.query, request.query))
    throw Error('History unavailable signature rejected'); return x; }
