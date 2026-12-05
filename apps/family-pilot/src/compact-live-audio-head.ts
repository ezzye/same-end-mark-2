import canonicalize from 'canonicalize';
import { b64, unb64 } from './authority';
import { LIVE_AUDIO_CONFIG, LIVE_AUDIO_MIME, LIVE_AUDIO_WINDOW, verifyAudioHead, type LiveAudioHead } from './live-audio-contract';
import type { ObjectDescriptorV2 } from './contracts-v2';

const digestBytes = 52;
const safe = (n: unknown): n is number => Number.isSafeInteger(n);
const keys = ['type','version','epoch','sequence','issued','expires','map','init','first','media','proof'];
type Piece = [number, number, string];

function packDigest(d: ObjectDescriptorV2): string {
    const hex = d.infoHash + d.sha256;
    const bytes = new Uint8Array(digestBytes);
    for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    return b64(bytes);
}

function unpackDigest(value: string) {
    if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{70}$/u.test(value)) throw Error('Invalid compact audio digest');
    const bytes = unb64(value);
    if (bytes.length !== digestBytes || b64(bytes) !== value) throw Error('Invalid compact audio digest');
    const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    return {infoHash:hex.slice(0,40), sha256:hex.slice(40)};
}

/** Independent transport projection of the already signed v1 head. */
function projectAudioHead(head: LiveAudioHead) {
    const {map,init,media}=head;
    return {
        type:'live-audio-head', version:2, epoch:head.epochId, sequence:head.sequence,
        issued:head.issuedAtMs, expires:head.expiresAtMs,
        map:[map.timescale,map.movieTimescale,map.editMediaTimeTicks,map.firstPtsTicks,map.firstCommonTicks,map.commonTimescale],
        init:[init.lengthBytes,packDigest(init)],
        first:[media[0].sequence,media[0].startTicks],
        media:media.map(d=>[d.durationTicks,d.lengthBytes,packDigest(d)] satisfies Piece),
        proof:head.signature,
    };
}

function expandAudioHead(input: unknown, roomId: string, sourceKey: string): LiveAudioHead {
    const h=input as ReturnType<typeof projectAudioHead>;
    if (!h || typeof h!=='object' || Array.isArray(h) || Object.keys(h).length!==keys.length || !keys.every(key=>Object.hasOwn(h,key)) ||
        h.type!=='live-audio-head' || h.version!==2 || typeof h.epoch!=='string' || h.epoch.length!==43 ||
        typeof h.proof!=='string' || h.proof.length!==86 || !safe(h.sequence) || !safe(h.issued) || !safe(h.expires) || !Array.isArray(h.map) || h.map.length!==6 || !h.map.every(safe) ||
        !Array.isArray(h.init) || h.init.length!==2 || !safe(h.init[0]) ||
        !Array.isArray(h.first) || h.first.length!==2 || !h.first.every(safe) ||
        !Array.isArray(h.media) || !h.media.length || h.media.length>LIVE_AUDIO_WINDOW) throw Error('Invalid compact audio head');
    const [timescale,movieTimescale,editMediaTimeTicks,firstPtsTicks,firstCommonTicks,commonTimescale]=h.map;
    const map={timescale,movieTimescale,editMediaTimeTicks,firstPtsTicks,firstCommonTicks,commonTimescale};
    const describe=(kind:'init'|'media',sequence:number,startTicks:number,durationTicks:number,lengthBytes:number,digest:string):ObjectDescriptorV2=>({
        kind,track:'audio',sequence,mediaStartMs:startTicks*1000/timescale,durationMs:durationTicks*1000/timescale,
        startTicks,durationTicks,mime:LIVE_AUDIO_MIME,codecConfigId:LIVE_AUDIO_CONFIG,lengthBytes,...unpackDigest(digest),
    });
    let [sequence,start]=h.first;
    const media=h.media.map(piece=>{
        if(!Array.isArray(piece)||piece.length!==3||!safe(piece[0])||!safe(piece[1]))throw Error('Invalid compact audio piece');
        const [duration,length,digest]=piece;
        const described=describe('media',sequence,start,duration,length,digest);
        sequence++;start+=duration;
        return described;
    });
    return {
        type:'live-audio-head',version:1,roomId,sourceKey,epochId:h.epoch,sequence:h.sequence,issuedAtMs:h.issued,
        expiresAtMs:h.expires,state:'running',map,
        init:describe('init',0,0,0,h.init[0] as number,h.init[1] as string),media,signature:h.proof,
    };
}


/** Fall back to the original if a future valid head does not round-trip. */
export function packAudioHead(head: LiveAudioHead) {
    if (head.state !== 'running') return undefined;
    try {
        const packed = projectAudioHead(head);
        if (canonicalize(expandAudioHead(packed,head.roomId,head.sourceKey)) === canonicalize(head)) return packed;
    } catch { /* Unrepresentable fields leave the original signed head intact. */ }
}

/** Expand bounded tuples, then enforce the unchanged v1 validator and Ed25519 signature. */
export function verifyCompactAudioHead(input: unknown, roomId: string, sourceKey: string, now: number): LiveAudioHead {
    return verifyAudioHead(expandAudioHead(input,roomId,sourceKey),roomId,sourceKey,now);
}
