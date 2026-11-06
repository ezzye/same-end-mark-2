import canonicalize from 'canonicalize';
import { b64, verifySourceSignature } from './authority';
import type { AudioTimebase } from './audio-mp4-timing';
import type { ObjectDescriptorV2 } from './contracts-v2';
export const LIVE_AUDIO_MIME = 'audio/mp4; codecs="mp4a.40.2"';
export const LIVE_AUDIO_CONFIG = 'same-end-live-aac/1';
export const LIVE_AUDIO_WINDOW = 6;
export type LiveAudioHead = {
    type: 'live-audio-head';
    version: 1;
    roomId: string;
    sourceKey: string;
    epochId: string;
    sequence: number;
    issuedAtMs: number;
    expiresAtMs: number;
    state: 'running' | 'ended' | 'error';
    map: AudioTimebase;
    init: ObjectDescriptorV2;
    media: ObjectDescriptorV2[];
    signature: string;
};
export type UnsignedAudioHead = Omit<LiveAudioHead, 'signature'>;
const bytes = (v: unknown) => new TextEncoder().encode(canonicalize(v) || '');
const payload = (v: UnsignedAudioHead) => bytes({ domain: 'same-end.live-audio-head.v1', head: v });
const exact = (v: any, keys: string[]) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
const integer = (n: unknown, min: number, max = Number.MAX_SAFE_INTEGER) => typeof n === 'number' && Number.isSafeInteger(n) && n >= min && n <= max;
const descriptorKeys = ['kind', 'track', 'sequence', 'mediaStartMs', 'durationMs', 'startTicks', 'durationTicks', 'mime', 'codecConfigId', 'lengthBytes', 'infoHash', 'sha256'];
function checkDescriptor(d: any, kind: 'init' | 'media', map: AudioTimebase) {
    if (!exact(d, descriptorKeys) || d.kind !== kind || d.track !== 'audio' || !integer(d.sequence, kind === 'init' ? 0 : 1) || kind === 'init' && d.sequence !== 0 ||
        !integer(d.startTicks, Number.MIN_SAFE_INTEGER) || !integer(d.durationTicks, kind === 'init' ? 0 : 1) || kind === 'init' && (d.startTicks !== 0 || d.durationTicks !== 0) ||
        d.mime !== LIVE_AUDIO_MIME || d.codecConfigId !== LIVE_AUDIO_CONFIG || !integer(d.lengthBytes, 1, kind === 'init' ? 256 * 1024 : 512 * 1024) ||
        typeof d.infoHash !== 'string' || !/^[a-f0-9]{40}$/.test(d.infoHash) || typeof d.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(d.sha256) ||
        !Number.isSafeInteger(d.startTicks + d.durationTicks) || !Number.isFinite(d.mediaStartMs) || !Number.isFinite(d.durationMs) || d.mediaStartMs !== d.startTicks * 1000 / map.timescale || d.durationMs !== d.durationTicks * 1000 / map.timescale)
        throw Error('Invalid audio descriptor');
}
export function validateAudioHead(input: unknown, roomId: string, sourceKey: string, now = Date.now()): LiveAudioHead {
    if (new TextEncoder().encode(JSON.stringify(input)).length > 4096)
        throw Error('Audio head too large');
    const h = input as LiveAudioHead;
    if (!exact(h, ['type', 'version', 'roomId', 'sourceKey', 'epochId', 'sequence', 'issuedAtMs', 'expiresAtMs', 'state', 'map', 'init', 'media', 'signature']) || h.type !== 'live-audio-head' || h.version !== 1 || h.roomId !== roomId || h.sourceKey !== sourceKey || typeof h.epochId !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(h.epochId) || !integer(h.sequence, 1) || !integer(h.issuedAtMs, 0) || !integer(h.expiresAtMs, 1) || h.issuedAtMs > now + 60000 || h.expiresAtMs <= now || h.expiresAtMs - h.issuedAtMs > 30000 || !['running', 'ended', 'error'].includes(h.state) || typeof h.signature !== 'string' || !/^[A-Za-z0-9_-]{86}$/.test(h.signature))
        throw Error('Invalid audio head');
    const m = h.map;
    if (!exact(m, ['timescale', 'movieTimescale', 'editMediaTimeTicks', 'firstPtsTicks', 'firstCommonTicks', 'commonTimescale']) || !integer(m.timescale, 1, 1000000) || !integer(m.movieTimescale, 1, 1000000) || !integer(m.commonTimescale, 1, 1000000) || !integer(m.editMediaTimeTicks, 0) || !integer(m.firstPtsTicks, Number.MIN_SAFE_INTEGER) || !integer(m.firstCommonTicks, Number.MIN_SAFE_INTEGER))
        throw Error('Invalid audio mapping');
    checkDescriptor(h.init, 'init', m);
    if (!Array.isArray(h.media) || !h.media.length || h.media.length > LIVE_AUDIO_WINDOW)
        throw Error('Invalid audio window');
    for (let i = 0; i < h.media.length; i++) {
        const d = h.media[i];
        checkDescriptor(d, 'media', m);
        if (i && (d.sequence !== h.media[i - 1].sequence + 1 || d.startTicks !== h.media[i - 1].startTicks + h.media[i - 1].durationTicks))
            throw Error('Discontinuous audio window');
    }
    return h;
}
export async function signAudioHead(unsigned: UnsignedAudioHead, key: CryptoKey): Promise<LiveAudioHead> {
    const h = JSON.parse(JSON.stringify({ ...unsigned, signature: 'A'.repeat(86) }));
    validateAudioHead(h, h.roomId, h.sourceKey, h.issuedAtMs);
    const { signature: _, ...body } = h;
    h.signature = b64(new Uint8Array(await crypto.subtle.sign('Ed25519', key, payload(body))));
    validateAudioHead(h, h.roomId, h.sourceKey, h.issuedAtMs);
    return h;
}
export function verifyAudioHead(input: unknown, roomId: string, sourceKey: string, now = Date.now()): LiveAudioHead {
    const h = JSON.parse(JSON.stringify(validateAudioHead(input, roomId, sourceKey, now))) as LiveAudioHead;
    const { signature, ...body } = h;
    if (!verifySourceSignature(signature, payload(body), sourceKey))
        throw Error('Audio signature rejected');
    return h;
}
