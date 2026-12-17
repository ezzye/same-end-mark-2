import { AppendOnlyStreamTarget, BlobSource, EncodedAudioPacketSource, EncodedPacketSink, EncodedVideoPacketSource, Input, MP4, Mp4OutputFormat, Output } from 'mediabunny';
import type { EncodedPacket, InputTrack } from 'mediabunny';
import type { MediaInput } from './contracts';
import {readBoundedMp4} from './audio-mp4-timing';
const LIMIT = 3 * 1024 * 1024, OUTPUT_LIMIT = LIMIT - 65536, MAX_PACKETS = 20000, MAX_MS = 40300, TIMEOUT = 15000;
const cancelled = () => new DOMException('Clip window cancelled.', 'AbortError');
function concat(...parts: Uint8Array[]): Uint8Array {
    const bytes = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
    let position = 0;
    for (const part of parts) {
        bytes.set(part, position);
        position += part.length;
    }
    return bytes;
}

function exactBox(bytes: Uint8Array, type: string): Uint8Array {
    if (bytes.length < 8 || String.fromCharCode(...bytes.subarray(4, 8)) !== type ||
        new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0) !== bytes.length) {
        throw Error('Invalid MP4 box');
    }
    return bytes.slice();
}

// Mediabunny ignores unsupported edits. Reject them before demuxing.
function edits(bytes: Uint8Array) { const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); let count = 0; function walk(start: number, end: number, depth: number) { if (depth > 4)
    throw Error('Invalid MP4 structure'); for (let p = start; p < end;) {
    if (++count > 20000 || end - p < 8)
        throw Error('Invalid MP4 structure');
    let n = v.getUint32(p), h = 8;
    const t = String.fromCharCode(...bytes.subarray(p + 4, p + 8));
    if (n === 1) {
        if (end - p < 16)
            throw Error('Invalid MP4 box');
        const x = v.getBigUint64(p + 8);
        if (x > BigInt(Number.MAX_SAFE_INTEGER))
            throw Error('Invalid MP4 box');
        n = Number(x);
        h = 16;
    }
    else if (!n)
        n = end - p;
    if (n < h || p + n > end)
        throw Error('Invalid MP4 box');
    if (['moov', 'trak', 'edts'].includes(t))
        walk(p + h, p + n, depth + 1);
    if (t === 'elst') {
        const q = p + h;
        if (p + n - q < 8)
            throw Error('Invalid edit list');
        const ver = v.getUint8(q), c = v.getUint32(q + 4), w = ver === 0 ? 12 : ver === 1 ? 20 : 0;
        // The demuxer applies the media-time offset, but ignores finite edit
        // duration. Only the single unbounded media edit is safe here.
        if (!w || c !== 1 || q + 8 + w !== p + n)
            throw Error('Unsupported edit list');
        const a = q + 8;
        const duration = ver === 0 ? BigInt(v.getUint32(a)) : v.getBigUint64(a);
        const time = ver === 0 ? BigInt(v.getInt32(a + 4)) : v.getBigInt64(a + 8);
        const rate = a + (ver === 0 ? 8 : 16);
        if (duration !== 0n || time < 0n || v.getInt16(rate) !== 1 || v.getInt16(rate + 2) !== 0)
            throw Error('Unsupported edit list');
    }
    p += n;
} } walk(0, bytes.length, 0); }
/** The muxer's fragment callback uses media time, before edit offsets.
 * Mediabunny's packet sink returns presentation time after applying them. */
function rawTimeOffsets(init: Uint8Array): Map<number, number> {
    const r = readBoundedMp4(init, LIMIT);
    const top = r.boxes(0, init.length);
    const root = r.children(r.one(top, 'moov'));
    const result = new Map<number, number>();
    for (const trak of root.filter(box => box.type === 'trak')) {
        const children = r.children(trak);
        const tkhd = r.one(children, 'tkhd'), tk = r.full(tkhd);
        if (tk.version !== 0 && tk.version !== 1) throw Error('Unsupported track header');
        const id = r.u32(tkhd, tk.p + (tk.version === 1 ? 16 : 8));
        const media = r.children(r.one(children, 'mdia'));
        const mdhd = r.one(media, 'mdhd'), md = r.full(mdhd);
        if (md.version !== 0 && md.version !== 1) throw Error('Unsupported media header');
        const timescale = r.u32(mdhd, md.p + (md.version === 1 ? 16 : 8));
        if (!id || !timescale || result.has(id)) throw Error('Invalid track timebase');
        const containers = children.filter(box => box.type === 'edts');
        if (containers.length > 1) throw Error('Multiple edit lists');
        let mediaTime = 0;
        if (containers.length) {
            const list = r.one(r.children(containers[0]), 'elst'), edit = r.full(list);
            if ((edit.version !== 0 && edit.version !== 1) || r.u32(list, edit.p) !== 1)
                throw Error('Unsupported edit list');
            const p = edit.p + 4;
            const duration = edit.version === 1 ? r.u64(list, p) : r.u32(list, p);
            mediaTime = edit.version === 1 ? r.i64(list, p + 8) : r.i32(list, p + 4);
            const rate = p + (edit.version === 1 ? 16 : 8);
            r.field(list, rate, 4);
            if (duration !== 0 || mediaTime < 0 || r.view.getInt16(rate) !== 1 || r.view.getInt16(rate + 2) !== 0)
                throw Error('Unsupported edit list');
        }
        result.set(id, mediaTime / timescale);
    }
    return result;
}

// Only a timing failure on this input can permit a picture-only goal.
// Keep the proof local. A decoder, MIME, byte, edit or format rejection
// never grants the option and the new video is checked from scratch.
class TrackTimeError extends Error {
    constructor(readonly track:'audio'|'video', readonly timeMs:number, message:string){super(message)}
}
const sourceFault = new WeakMap<TrackTimeError,readonly MediaInput[]>();
export function refusedPacketTime(error:unknown,objects:readonly MediaInput[]):number|undefined {
    if (error instanceof TrackTimeError && sourceFault.get(error)===objects) return error.timeMs;
}
export function soundTimingRefused(error:unknown,objects:readonly MediaInput[]): error is TrackTimeError {
    return error instanceof TrackTimeError && error.track==='audio' && sourceFault.get(error)===objects;
}

/** Fixed, host-only explanations. Never render the encoder's exception,
 * packet positions, capture names or any source text. This grants no retry. */
export function goalCheckProblem(error:unknown){
    if(error instanceof TrackTimeError){
        if(error.track==='audio')return 'The sound timing was uneven.';
        if(error.message==='Gap or overlap in clip track')return 'There was a gap or overlap in the picture timing.';
        if(error.message==='Unsupported video packet duration')return 'One frame lasted longer than a quarter of a second.';
        return 'The picture timestamps went backwards.';
    }
    const reason=error instanceof Error?error.message:'';
    if(/^Fragment start does not match metadata|^Final fragment end does not match metadata$/.test(reason))
        return 'The recording did not match its time markers.';
    if(reason==='Clip does not start at a verified video keyframe')return 'The clip had no usable opening frame.';
    if(reason==='Clip window timed out')return 'The video check ran out of time.';
    if(reason==='Clip window exceeds output limit'||reason==='The exported context exceeds its duration or size limit.')
        return 'The clip exceeded its size or time limit.';
    if(reason==='Remux changed packet data or timing'||reason==='Remux packet mismatch')
        return 'The saved copy differed from the recording.';
    return 'The recorded video could not be checked.';
}

type TrackData = {
    track: InputTrack;
    config: VideoDecoderConfig | AudioDecoderConfig;
    packets: EncodedPacket[];
};
async function read(input: Input, check: () => void, allowEmptyVideo = false, pictureOnly = false) { const vs = await input.getVideoTracks(), as = await input.getAudioTracks(), all = await input.getTracks(); check(); if (vs.length !== 1 || as.length > 1 || all.length !== 1 + as.length)
    throw Error('Unsupported clip track set'); const tracks: TrackData[] = []; for (const [track, kind] of [[vs[0], 'video'], ...(as.length ? [[as[0], 'audio'] as const] : [])] as const) {
    const codec = await track.getCodec(), config = await track.getDecoderConfig(), first = await track.getFirstTimestamp();
    check();
    if (!config || !Number.isFinite(first) || (kind === 'video' ? codec !== 'avc' || !config.codec.startsWith('avc1.') : codec !== 'aac' || config.codec !== 'mp4a.40.2'))
        throw Error('Unsupported clip codec');
    const packets: EncodedPacket[] = [];
    // The original track and codec declarations must still agree in every
    // fragment, even though none of the rejected sound will be copied.
    if (pictureOnly && kind === 'audio') {
        tracks.push({track,config,packets});
        continue;
    }
    let previous = -Infinity, bytes = 0;
    for await (const packet of new EncodedPacketSink(track).packets(undefined, undefined, { verifyKeyPackets: kind === 'video' })) {
        check();
        if (packets.length >= MAX_PACKETS || !Number.isFinite(packet.timestamp) || !Number.isFinite(packet.duration) || packet.duration <= 0 || (bytes += packet.data.byteLength) > LIMIT || !packet.data.byteLength)
            throw Error('Unsupported packet timing or size');
        if (packet.timestamp < previous - 0.001)
            throw new TrackTimeError(kind,packet.timestamp*1000,'Unsupported packet timing or size');
        if (kind === 'video' && packet.duration > 0.25)
            throw new TrackTimeError(kind,packet.timestamp*1000,'Unsupported video packet duration');
        if (kind === 'audio' && 'sampleRate' in config &&
            Math.abs(packet.duration - 1024 / config.sampleRate) > 0.003)
            throw new TrackTimeError(kind,packet.timestamp*1000,'Unsupported AAC packet duration');
        // Timescale conversion may round each boundary by one tick. A 3 ms
        // allowance covers supported AVC/AAC timebases, not a missing sample.
        if (packets.length && Math.abs(packet.timestamp - previous - packets[packets.length - 1].duration) > 0.003)
            throw new TrackTimeError(kind,packet.timestamp*1000,'Gap or overlap in clip track');
        previous = packet.timestamp;
        packets.push(packet);
    }
    if (!packets.length && allowEmptyVideo && kind === 'video') {
        tracks.push({ track, config, packets });
        continue;
    }
    if (!packets.length || Math.abs(packets[0].timestamp - first) > 0.1 || kind === 'video' && packets[0].type !== 'key')
        throw Error('Clip does not start at a verified video keyframe');
    tracks.push({ track, config, packets });
} return tracks; }
function descriptionBytes(value: AllowSharedBufferSource | undefined): Uint8Array {
    if (value === undefined) return new Uint8Array();
    return ArrayBuffer.isView(value)
        ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
        : new Uint8Array(value);
}

function sameConfig(a: VideoDecoderConfig | AudioDecoderConfig, b: VideoDecoderConfig | AudioDecoderConfig): boolean {
    const left = descriptionBytes(a.description), right = descriptionBytes(b.description);
    if (a.codec !== b.codec || left.length !== right.length || !left.every((n, i) => n === right[i])) return false;
    if ('codedWidth' in a) {
        return 'codedWidth' in b && a.codedWidth === b.codedWidth && a.codedHeight === b.codedHeight;
    }
    return 'sampleRate' in a && 'sampleRate' in b && a.sampleRate === b.sampleRate &&
        a.numberOfChannels === b.numberOfChannels;
}

function inputFor(parts: Uint8Array[]): Input {
    return new Input({ source: new BlobSource(new Blob(parts.map(p => p.slice().buffer))), formats: [MP4] });
}

/** Copy a continuous, verified publisher window into a fresh fragmented timeline. */
export async function remuxClipWindow(objects: readonly MediaInput[], signal: AbortSignal, soundFailure?:unknown): Promise<{
    pictureOnly?: true;
    objects: MediaInput[];
    durationMs: number;
    sourceStartMs: number;
    sourceEndMs: number;
}> {
    if (signal.aborted)
        throw cancelled();
    if (!Array.isArray(objects) || objects.length < 2 || objects.length > 24)
        throw Error('Invalid clip window');
    const pictureOnly = soundFailure!==undefined;
    if (pictureOnly && !soundTimingRefused(soundFailure,objects))
        throw Error('Picture recovery needs a sound timing failure on the same window');
    const init = objects[0];
    let size = 0;
    for (let i = 0; i < objects.length; i++) {
        const o = objects[i];
        if (!o || !(o.bytes instanceof Uint8Array) || !o.bytes.length || (size += o.bytes.length) > LIMIT || o.track !== 'muxed' || o.kind !== (i ? 'media' : 'init') || o.mime !== init.mime || o.codecConfigId !== init.codecConfigId || !o.mime || !o.codecConfigId || !Number.isSafeInteger(o.sequence) || !Number.isSafeInteger(o.mediaStartMs) || !Number.isSafeInteger(o.durationMs) || o.mediaStartMs < 0 || o.durationMs < 0)
            throw Error('Invalid clip window object');
        if (i > 1 && (o.sequence !== objects[i - 1].sequence + 1 || Math.abs(o.mediaStartMs - objects[i - 1].mediaStartMs - objects[i - 1].durationMs) > 5))
            throw Error('Non-consecutive clip objects');
    }
    if (init.sequence !== 0 || init.durationMs !== 0 || objects[1].sequence < 1 || objects.some((o, i) => i > 0 && o.durationMs <= 0))
        throw Error('Invalid clip metadata');
    edits(init.bytes);
    const offsets = rawTimeOffsets(init.bytes);
    let stopped: Error | undefined, output: Output | undefined, rejectStop!: (error: Error) => void;
    const interrupted = new Promise<never>((_, reject) => { rejectStop = reject; });
    void interrupted.catch(() => { });
    const inputs = new Set<Input>();
    const check = () => { if (stopped)
        throw stopped; };
    const abort = () => { if (stopped)
        return; stopped = cancelled(); rejectStop(stopped); for (const input of inputs)
        input.dispose(); if (output)
        void output.cancel().catch(() => { }); };
    signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => { if (stopped)
        return; stopped = Error('Clip window timed out'); rejectStop(stopped); for (const input of inputs)
        input.dispose(); if (output)
        void output.cancel().catch(() => { }); }, TIMEOUT);
    const make = (parts: Uint8Array[]) => { const input = inputFor(parts); inputs.add(input); return input; };
    try {
        const readSource = async (input:Input,allowEmptyVideo=false) => {
            try {return await read(input,check,allowEmptyVideo,pictureOnly)}
            catch(error) {
                if (!pictureOnly && error instanceof TrackTimeError)
                    sourceFault.set(error,objects);
                throw error;
            }
        };
        const run = async () => {
            const source = make(objects.map(x => x.bytes)), original = await readSource(source);
            check();
            const expectedMime = `video/mp4; codecs="${original.map(t => t.config.codec).join(', ')}"`;
            if (init.mime.toLowerCase().replace(/\s+/g, '') !== expectedMime.toLowerCase().replace(/\s+/g, ''))
                throw Error('Clip MIME does not match codec configuration');
            if (original.some(track => !offsets.has(track.track.id)) || offsets.size !== original.length || (pictureOnly && original.length!==2))
                throw Error('Track timebase mismatch');
            const tracks = pictureOnly ? original.slice(0,1) : original;
            const outputMime = pictureOnly ? `video/mp4; codecs="${tracks[0].config.codec}"` : init.mime;
            // Cue and caption clocks use the publisher video timeline. A video
            // edit would move that timeline relative to the returned PTS.
            if (offsets.get(tracks[0].track.id) !== 0)
                throw Error('Unsupported video edit offset');
            const origin = Math.min(...tracks.map(t => t.packets[0].timestamp));
            const end = Math.max(...tracks.flatMap(t => t.packets.map(p => p.timestamp + p.duration)));
            if (!Number.isFinite(origin) || origin < -0.3 || end <= origin || (end - origin) * 1000 > MAX_MS)
                throw Error('Unsupported clip duration');
            // Individually parse every fragment: missing or duplicated packet tables cannot hide in the combined file.
            const totals = tracks.map(() => 0);
            let lastPacketEnd = 0;
            let finalPacketTolerance = 0;
            for (let i = 1; i < objects.length; i++) {
                const part = make([init.bytes, objects[i].bytes]);
                try {
                    const fragment = await readSource(part,!pictureOnly && i > 1 && i === objects.length - 1);
                    if (fragment.length !== original.length || fragment.some((t, j) => t.track.id!==original[j].track.id || !sameConfig(t.config, original[j].config)))
                        throw Error('Incompatible fragment configuration');
                    const ts = pictureOnly ? fragment.slice(0,1) : fragment;
                    if (ts.some(t => !offsets.has(t.track.id))) throw Error('Track timebase mismatch');
                    // A fragmented MP4 can finish with a few AAC packets after its final frame.
                    // The combined track and all earlier video packets are still mandatory.
                    const present = ts.filter(t => t.packets.length);
                    if (!ts[0].packets.length) {
                        const lastVideo = tracks[0].packets.at(-1)!;
                        const firstAudio = ts[1]?.packets[0], lastAudio = ts[1]?.packets.at(-1);
                        const videoEnd = lastVideo.timestamp + lastVideo.duration;
                        if (!firstAudio || !lastAudio || totals[0] !== tracks[0].packets.length ||
                            lastAudio.timestamp + lastAudio.duration - firstAudio.timestamp > 0.25 ||
                            Math.abs(lastAudio.timestamp + lastAudio.duration - videoEnd) > 0.25)
                            throw Error('Unsupported trailing audio fragment');
                    }
                    const rawTime = (t: TrackData, p: EncodedPacket) => p.timestamp + offsets.get(t.track.id)!;
                    const fragmentStart = Math.min(...present.map(t => rawTime(t, t.packets[0])));
                    const startTolerance = Math.max(...present.map(t => t.packets[0].duration)) * 1000 + 5;
                    if (Math.abs(fragmentStart * 1000 - objects[i].mediaStartMs) > startTolerance)
                        throw Error(`Fragment start does not match metadata (sequence ${objects[i].sequence}, declared ${objects[i].mediaStartMs} ms, packet ${Math.round(fragmentStart * 1000)} ms, allowance ${Math.round(startTolerance)} ms)`);
                    lastPacketEnd = Math.max(...ts.flatMap(t => t.packets.map(p => rawTime(t, p) + p.duration)));
                    finalPacketTolerance = Math.max(...present.map(t => t.packets[t.packets.length - 1].duration));
                    for (let j = 0; j < ts.length; j++) {
                        for (const p of ts[j].packets) {
                            const q = tracks[j].packets[totals[j]++];
                            if (!q || Math.abs(p.timestamp - q.timestamp) > 0.001 || p.data.length !== q.data.length || !p.data.every((n, k) => n === q.data[k]))
                                throw Error('Fragment packet mismatch');
                        }
                    }
                }
                finally {
                    part.dispose();
                    inputs.delete(part);
                }
            }
            // The publisher records the encoder's final packet end; MP4 sample
            // tables infer the last duration, so permit at most one final packet.
            const declaredEnd = objects[objects.length - 1].mediaStartMs + objects[objects.length - 1].durationMs;
            if (Math.abs(lastPacketEnd * 1000 - declaredEnd) > finalPacketTolerance * 1000 + 5)
                throw Error('Final fragment end does not match metadata');
            if (totals.some((n, i) => n !== tracks[i].packets.length))
                throw Error('Incomplete fragment packet counts');
            const v = new EncodedVideoPacketSource('avc'), a = tracks.length === 2 ? new EncodedAudioPacketSource('aac') : undefined;
            let ftyp: Uint8Array | undefined, moof: {
                bytes: Uint8Array;
                time: number;
            } | undefined, pending: {
                bytes: Uint8Array;
                time: number;
            } | undefined, total = 0;
            const result: MediaInput[] = [];
            const push = (kind: 'init' | 'media', bytes: Uint8Array, start: number, duration: number) => { check(); if ((total += bytes.length) > OUTPUT_LIMIT)
                throw Error('Clip window exceeds output limit'); result.push({ kind, track: 'muxed', sequence: kind === 'init' ? 0 : result.length, mediaStartMs: Math.max(0, Math.round(start * 1000)), durationMs: Math.round(duration * 1000), mime: outputMime, codecConfigId: init.codecConfigId, bytes }); };
            output = new Output({ format: new Mp4OutputFormat({ fastStart: 'fragmented', minimumFragmentDuration: 1.8, onFtyp(data) { ftyp = exactBox(data, 'ftyp'); }, onMoov(data) { if (!ftyp)
                        throw Error('Missing ftyp'); push('init', concat(ftyp, exactBox(data, 'moov')), 0, 0); ftyp = undefined; }, onMoof(data, _position, time) { if (moof || !Number.isFinite(time))
                        throw Error('Invalid fragment'); moof = { bytes: exactBox(data, 'moof'), time }; }, onMdat(data) { if (!moof)
                        throw Error('Missing moof'); const next = { bytes: concat(moof.bytes, exactBox(data, 'mdat')), time: moof.time }; moof = undefined; if (pending) {
                        if (next.time <= pending.time)
                            throw Error('Invalid fragment timing');
                        push('media', pending.bytes, pending.time, next.time - pending.time);
                    } pending = next; } }), target: new AppendOnlyStreamTarget(new WritableStream<Uint8Array>({ write() { check(); } })) });
            output.addVideoTrack(v);
            if (a)
                output.addAudioTrack(a);
            await output.start();
            check();
            const feed = async (t: TrackData, s: EncodedVideoPacketSource | EncodedAudioPacketSource) => { try {
                for (let i = 0; i < t.packets.length; i++) {
                    check();
                    const p = t.packets[i].clone({ timestamp: t.packets[i].timestamp - origin });
                    await (s as EncodedVideoPacketSource).add(p, i === 0 ? { decoderConfig: t.config as VideoDecoderConfig } : undefined);
                }
            }
            finally {
                s.close();
            } };
            await Promise.all([feed(tracks[0], v), ...(a ? [feed(tracks[1], a)] : [])]);
            check();
            await output.finalize();
            check();
            if (moof || !pending || !result.length)
                throw Error('Incomplete remux');
            const final = pending as {
                bytes: Uint8Array;
                time: number;
            };
            push('media', final.bytes, final.time, end - origin - final.time);
            if (result.some((o, i) => i > 0 && o.durationMs <= 0))
                throw Error('Invalid remux duration');
            const verified = make(result.map(o => o.bytes)), outTracks = await read(verified, check);
            if (outTracks.length !== tracks.length)
                throw Error('Remux track mismatch');
            for (let i = 0; i < tracks.length; i++) {
                const src = tracks[i], dst = outTracks[i];
                if (!sameConfig(src.config, dst.config) || src.packets.length !== dst.packets.length)
                    throw Error('Remux packet mismatch');
                for (let j = 0; j < src.packets.length; j++) {
                    const p = src.packets[j], q = dst.packets[j];
                    if (p.type !== q.type || Math.abs(p.timestamp - origin - q.timestamp) > 0.003 || Math.abs(p.duration - q.duration) > 0.003 || p.data.length !== q.data.length || !p.data.every((n, k) => n === q.data[k]))
                        throw Error('Remux changed packet data or timing');
                }
            }
            check();
            return { ...(pictureOnly ? { pictureOnly:true as const } : {}), objects: result, durationMs: Math.ceil((end - origin) * 1000), sourceStartMs: Math.round(origin * 1000), sourceEndMs: Math.round(end * 1000) };
        };
        return await Promise.race([run(), interrupted]);
    }
    finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        for (const input of inputs)
            input.dispose();
        if (output && output.state !== 'finalized')
            await output.cancel().catch(() => { });
    }
}
