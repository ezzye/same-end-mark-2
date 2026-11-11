import { AppendOnlyStreamTarget, EncodedAudioPacketSource, Mp4OutputFormat, Output } from 'mediabunny';
import type { EncodedPacket } from 'mediabunny';
import { AudioMp4Timing } from './audio-mp4-timing';
import type { AudioTimebase, AudioFragmentTime } from './audio-mp4-timing';
/** Local experiment only: these objects are not v1 media objects and must not be sent to peers. */
export type ExperimentalAudioObject = {
    kind: 'init' | 'media';
    bytes: Uint8Array;
};
/** C3 opt-in: bytes are owned by the consumer and use exact parsed media ticks. */
export type StreamingAudioObject = {kind:'init'|'media';sequence:number;bytes:Uint8Array;mapping:AudioTimebase;fragment?:AudioFragmentTime};
export type StreamingAudioOptions = {onObject:(object:StreamingAudioObject)=>Promise<void>};
export type ExperimentalAudioStatus = {
    state: 'idle' | 'running' | 'finished' | 'failed' | 'cancelled' | 'skipped';
    detail?: string;
    packets: number;
    queuedPackets: number;
    queuedBytes: number;
};
export type AudioCleanupStatus = {verified:boolean; pendingOperations:number; outputState:string; detail?:string};
type Config = AudioDecoderConfig;
type Item = {
    packet: EncodedPacket;
    meta?: EncodedAudioChunkMetadata;
    bytes: number;
    at: number;
};
const MAX_PACKETS = 256, MAX_BYTES = 2 * 1024 * 1024, MAX_AGE_MS = 5000, MAX_OUTPUT_BYTES = 16 * 1024 * 1024, CLOSE_MS = 5000;
function copyConfig(config: Config): Config {
    if (!config.codec || !Number.isFinite(config.sampleRate) || config.sampleRate <= 0 || !Number.isInteger(config.numberOfChannels) || config.numberOfChannels <= 0)
        throw new Error('Invalid AAC decoder configuration');
    const description = config.description;
    let copy: ArrayBuffer | undefined;
    if (description) {
        const bytes = ArrayBuffer.isView(description) ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength) : new Uint8Array(description);
        if (bytes.byteLength > 4096)
            throw new Error('AAC decoder configuration too large');
        copy = bytes.slice().buffer;
    }
    if (config.codec !== 'mp4a.40.2' || !copy || copy.byteLength < 2)
        throw new Error('Invalid AAC decoder configuration');
    const asc = new Uint8Array(copy);
    const objectType = asc[0] >> 3, frequencyIndex = ((asc[0] & 7) << 1) | (asc[1] >> 7), channels = (asc[1] >> 3) & 15;
    const rates = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
    if (objectType !== 2 || rates[frequencyIndex] !== config.sampleRate || (channels === 7 ? 8 : channels) !== config.numberOfChannels || channels === 0 || channels > 7)
        throw new Error('Unsupported AAC decoder configuration');
    return { ...config, description: copy };
}
function sameConfig(a: Config, b: Config): boolean {
    const bytes = (d: AllowSharedBufferSource | undefined) => d ? Array.from(ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d)) : [];
    return a.codec === b.codec && a.sampleRate === b.sampleRate && a.numberOfChannels === b.numberOfChannels && JSON.stringify(bytes(a.description)) === JSON.stringify(bytes(b.description));
}
function bounded<T>(p: Promise<T>, ms: number): Promise<T> {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Experimental audio operation timed out')), ms);
        p.then(value => { clearTimeout(timer); resolve(value); }, error => { clearTimeout(timer); reject(error); });
    });
}
function join(a: Uint8Array, b: Uint8Array) { const out = new Uint8Array(a.length + b.length); out.set(a); out.set(b, a.length); return out; }
/** A single-use handle. The publisher owns its lifecycle; callers may inspect snapshots and objects. */
export class ExperimentalAudioRemux {
    constructor(private readonly streaming?: StreamingAudioOptions) {}
    private output?: Output;
    private cleanupOperations = new Set<Promise<unknown>>();
    private cleanupError?: string;
    private trackCleanup<T>(promise: Promise<T>, cancellation = false): Promise<T> {
        const tracked = Promise.resolve(promise);
        this.cleanupOperations.add(tracked);
        void tracked.then(() => this.cleanupOperations.delete(tracked), error => {
            this.cleanupOperations.delete(tracked);
            if (cancellation) this.cleanupError = error instanceof Error ? error.message : String(error);
        });
        return tracked;
    }
    /** Joins actual operations, not the deadline wrappers used by the media lifecycle. */
    async whenCleanup(waitMs = CLOSE_MS): Promise<AudioCleanupStatus> {
        const end = performance.now() + Math.max(1, Math.min(CLOSE_MS, waitMs));
        while (this.cleanupOperations.size) {
            const left = end - performance.now();
            if (left <= 0) break;
            try { await bounded(Promise.allSettled([...this.cleanupOperations]).then(() => undefined), left); }
            catch { break; }
        }
        const outputState = this.output?.state ?? 'none';
        const verified = this.cleanupOperations.size === 0 && !this.cleanupError &&
            (outputState === 'none' || outputState === 'canceled' || outputState === 'finalized');
        return {verified,pendingOperations:this.cleanupOperations.size,outputState,
            ...(!verified ? {detail:this.cleanupError ?? 'Output cleanup not verified'} : {})};
    }
    private source?: EncodedAudioPacketSource;
    private queue: Item[] = [];
    private inFlight?: Item;
    private worker?: Promise<void>;
    private ready?: Promise<void>;
    private ageTimer?: ReturnType<typeof setTimeout>;
    private config?: Config;
    private objects: ExperimentalAudioObject[] = [];
    private objectBytes = 0;
    private streamInit?: Uint8Array;
    private streamInspector?: AudioMp4Timing;
    private firstPacketTimestamp?: number;
    private streamQueue: StreamingAudioObject[] = [];
    private streamWorker?: Promise<void>;
    private streamBytes = 0;
    private streamCount = 0;
    private streamSequence = 0;
    private streamPacketTimes: {start:number; duration:number}[] = [];
    private streamAgeTimer?: ReturnType<typeof setTimeout>;
    private ftyp?: Uint8Array;
    private moof?: Uint8Array;
    private stopping?: Promise<void>;
    private inputClosed = false;
    private resolveSettled!: (status: ExperimentalAudioStatus) => void;
    private settled = new Promise<ExperimentalAudioStatus>(resolve => { this.resolveSettled = resolve; });
    /** Settles independently from primary publisher stop. */
    whenSettled(): Promise<ExperimentalAudioStatus> { return this.settled; }
    private info: ExperimentalAudioStatus = { state: 'idle', packets: 0, queuedPackets: 0, queuedBytes: 0 };
    status(): ExperimentalAudioStatus { return { ...this.info }; }
    /** Settle a supplied handle when the selected capture has no audio track. */
    skipNoAudio(): void { if (this.info.state !== 'idle')
        return; this.info.state = 'skipped'; this.info.detail = 'Capture has no audio track'; this.resolveSettled(this.status()); }
    /** Copies prevent a consumer mutating the retained evidence. */
    getObjects(): ExperimentalAudioObject[] { if (this.streaming) throw Error('Streaming audio has no retained snapshot'); return this.objects.map(o => ({ kind: o.kind, bytes: o.bytes.slice() })); }
    private store(kind: 'init' | 'media', bytes: Uint8Array) {
        if (this.info.state !== 'running')
            return;
        if (this.streaming) {
            if (kind === 'init') {
                if (this.streamInit || this.streamInspector || bytes.length > 256 * 1024 || this.firstPacketTimestamp === undefined || !this.config) throw Error('Invalid streaming audio init');
                this.streamInit = bytes;
                this.streamInspector = new AudioMp4Timing(bytes, this.firstPacketTimestamp, this.config.sampleRate);
                this.streamBytes += bytes.length; // pinned init counts against the queue limit
                return;
            }
            if (!this.streamInit || !this.streamInspector) throw Error('Streaming media before init');
            const timing = this.streamInspector.inspect(bytes);
            if (timing.samples.length > this.streamPacketTimes.length) throw Error('Fragment has unmatched AAC samples');
            for (let i=0;i<timing.samples.length;i++) {
                const sample=timing.samples[i], packet=this.streamPacketTimes[i], m=timing.mapping;
                const position=(BigInt(sample.ptsTicks)-BigInt(m.firstPtsTicks))*BigInt(m.commonTimescale)-(BigInt(packet.start)-BigInt(m.firstCommonTicks))*BigInt(m.timescale);
                const duration=BigInt(sample.durationTicks)*BigInt(m.commonTimescale)-BigInt(packet.duration)*BigInt(m.timescale);
                const tolerance=2n*BigInt(m.timescale);
                if ((position<0n?-position:position)>tolerance || (duration<0n?-duration:duration)>tolerance) throw Error('AAC sample and source packet timing disagree');
            }
            this.streamPacketTimes.splice(0,timing.samples.length);
            if (!this.streamSequence) this.enqueueStream({kind:'init',sequence:0,bytes:this.streamInit,mapping:timing.mapping}, true);
            this.enqueueStream({kind:'media',sequence:++this.streamSequence,bytes,mapping:timing.mapping,fragment:timing.fragment});
            return;
        }
        if (this.objectBytes + bytes.length > MAX_OUTPUT_BYTES)
            throw new Error('Experimental audio output limit exceeded');
        this.objectBytes += bytes.length;
        this.objects.push({ kind, bytes });
    }
    private enqueueStream(object:StreamingAudioObject, pinned = false) {
        const extra = pinned ? 0 : object.bytes.length;
        if (this.streamCount + 1 > 32 || this.streamBytes + extra > 2 * 1024 * 1024) throw Error('Streaming audio output queue exceeded');
        this.streamBytes += extra; this.streamCount++;
        this.streamQueue.push(object); this.pumpStream();
    }
    private pumpStream() {
        if (this.streamWorker || this.info.state !== 'running' || !this.streaming) return;
        this.streamWorker = (async () => {
            while (this.info.state === 'running' && this.streamQueue.length) {
                const item = this.streamQueue.shift()!;
                clearTimeout(this.streamAgeTimer);
                this.streamAgeTimer = setTimeout(() => this.fail(Error('Streaming audio consumer timed out')), MAX_AGE_MS);
                // Consumer may mutate its copy; the init retained by this handle stays intact.
                await this.trackCleanup(Promise.resolve().then(() => this.streaming!.onObject({...item,bytes:item.bytes.slice(),mapping:{...item.mapping},fragment:item.fragment?{...item.fragment}:undefined})));
                if (this.info.state !== 'running') return;
                clearTimeout(this.streamAgeTimer);this.streamCount--;
                if (item.kind === 'media') this.streamBytes -= item.bytes.length;
            }
        })().catch(e => this.fail(e)).finally(() => {this.streamWorker=undefined;if(this.streamQueue.length && this.info.state==='running')this.pumpStream();});
    }
    async start(): Promise<void> {
        if (this.info.state !== 'idle')
            throw new Error('Experimental audio handle already used');
        this.info.state = 'running';
        try {
            const format = new Mp4OutputFormat({ fastStart: 'fragmented', minimumFragmentDuration: 0.5,
                onFtyp: data => { if (this.info.state !== 'running')
                    return; if (this.objectBytes + data.byteLength > MAX_OUTPUT_BYTES || this.streaming && data.byteLength > 256 * 1024)
                    throw new Error('Experimental audio output limit exceeded'); this.ftyp = data.slice(); },
                onMoov: data => { if (this.info.state !== 'running')
                    return; if (!this.ftyp)
                    throw new Error('Missing audio ftyp'); if (this.streaming && this.ftyp.byteLength + data.byteLength > 256 * 1024) throw Error('Streaming audio init too large'); this.store('init', join(this.ftyp, data)); this.ftyp = undefined; },
                onMoof: data => { if (this.info.state !== 'running')
                    return; if (this.moof)
                    throw new Error('Overlapping audio fragments'); if (this.objectBytes + data.byteLength > MAX_OUTPUT_BYTES || this.streaming && this.streamBytes + data.byteLength > 2 * 1024 * 1024)
                    throw new Error('Experimental audio output limit exceeded'); this.moof = data.slice(); },
                onMdat: data => { if (this.info.state !== 'running')
                    return; if (!this.moof)
                    throw new Error('Missing audio moof'); if (this.streaming && this.streamBytes + this.moof.byteLength + data.byteLength > 2 * 1024 * 1024) throw Error('Streaming audio output queue exceeded'); this.store('media', join(this.moof, data)); this.moof = undefined; }
            });
            this.source = new EncodedAudioPacketSource('aac');
            this.output = new Output({ format, target: new AppendOnlyStreamTarget(new WritableStream<Uint8Array>({ write() { } })) });
            this.output.addAudioTrack(this.source);
            const rawStart = this.trackCleanup(this.output.start());
            void rawStart.then(() => { if (this.info.state === 'cancelled' || this.info.state === 'failed') void this.cancelOutput(); }, () => {});
            this.ready = bounded(rawStart, CLOSE_MS);
            await this.ready;
        }
        catch (e) {
            this.fail(e);
        }
    }
    /** Synchronous encoder callback: never throws and does not provide encoder backpressure. */
    tap(packet: EncodedPacket, metadata?: EncodedAudioChunkMetadata): boolean {
        if (this.info.state !== 'running')
            return false;
        if (this.inputClosed) {
            this.fail(new Error('AAC packet after experimental input closed'));
            return false;
        }
        try {
            // Reject oversized source buffers before allocating any packet/side-data copies.
            const side = packet.sideData;
            const descSize = metadata?.decoderConfig?.description?.byteLength ?? 0;
            const bytes = packet.data.byteLength + (side.alpha?.byteLength ?? 0) + descSize;
            if (bytes > 256 * 1024)
                throw new Error('Experimental audio packet limit exceeded');
            if (this.info.queuedPackets + 1 > MAX_PACKETS || this.info.queuedBytes + bytes > MAX_BYTES)
                throw new Error('Experimental audio queue limit exceeded');
            let meta: EncodedAudioChunkMetadata | undefined;
            if (metadata?.decoderConfig) {
                const config = copyConfig(metadata.decoderConfig);
                if (this.config && !sameConfig(this.config, config))
                    throw new Error('AAC decoder configuration changed');
                this.config = copyConfig(config);
                meta = { ...metadata, decoderConfig: config };
            }
            if (!this.config)
                throw new Error('First AAC packet lacks decoder configuration');
            this.firstPacketTimestamp ??= packet.timestamp;
            if (this.streaming) {
                const rate=this.config.sampleRate,start=packet.timestamp*rate,duration=packet.duration*rate, startTicks=Math.round(start),durationTicks=Math.round(duration);
                if (!Number.isSafeInteger(startTicks)||!Number.isSafeInteger(durationTicks)||durationTicks<=0||Math.abs(start-startTicks)>1e-4||Math.abs(duration-durationTicks)>1e-4) throw Error('AAC packet timing is not on the sample grid');
                if (this.streamPacketTimes.length>=256) throw Error('Streaming audio timing queue exceeded');
                this.streamPacketTimes.push({start:startTicks,duration:durationTicks});
            }
            const copy = packet.clone({ data: packet.data.slice(), sideData: { ...side, alpha: side.alpha?.slice() } });
            this.queue.push({ packet: copy, meta, bytes, at: performance.now() });
            this.info.queuedPackets++;
            this.info.queuedBytes += bytes;
            this.armAge();
            this.pump();
            return true;
        }
        catch (e) {
            this.fail(e);
            return false;
        }
    }
    private armAge() {
        clearTimeout(this.ageTimer);
        const first = this.inFlight ?? this.queue[0];
        if (first)
            this.ageTimer = setTimeout(() => this.fail(new Error('Experimental audio queue age exceeded')), Math.max(0, MAX_AGE_MS - (performance.now() - first.at)));
    }
    private pump() {
        if (this.worker || this.info.state !== 'running')
            return;
        this.worker = (async () => {
            await this.ready;
            while (this.info.state === 'running' && this.queue.length) {
                let item: Item | undefined = this.queue.shift()!;
                this.inFlight = item;
                this.armAge();
                const bytes = item.bytes;
                const pending = this.trackCleanup(this.source!.add(item.packet, item.meta));
                item = undefined;
                await pending;
                if (this.info.state !== 'running')
                    return;
                this.inFlight = undefined;
                this.info.queuedPackets--;
                this.info.queuedBytes -= bytes;
                this.info.packets++;
                this.armAge();
            }
        })().catch(e => this.fail(e)).finally(() => { this.worker = undefined; if (this.queue.length && this.info.state === 'running')
            this.pump(); });
    }
    private fail(error: unknown) {
        if (this.info.state !== 'running')
            return;
        this.info.state = 'failed';
        this.info.detail = error instanceof Error ? error.message : String(error);
        this.objects = [];
        this.objectBytes = 0;
        this.release();
        this.resolveSettled(this.status());
        void this.cancelOutput();
    }
    private release() {
        clearTimeout(this.ageTimer);
        clearTimeout(this.streamAgeTimer);this.streamQueue=[];this.streamInit=undefined;this.streamInspector=undefined;this.streamBytes=0;this.streamCount=0;this.firstPacketTimestamp=undefined;this.streamPacketTimes=[];
        this.config = undefined;
        this.queue = [];
        this.inFlight = undefined;
        this.info.queuedBytes = 0;
        this.info.queuedPackets = 0;
        this.ftyp = undefined;
        this.moof = undefined;
    }
    private async cancelOutput() { try {
        if (this.output)
            await bounded(this.trackCleanup(this.output.cancel(), true), CLOSE_MS);
    }
    catch (error) { this.cleanupError ??= error instanceof Error ? error.message : String(error); } }
    cancel(): void { if (this.info.state !== 'running' && this.info.state !== 'idle')
        return; this.info.state = 'cancelled'; this.objects = []; this.objectBytes = 0; this.release(); this.resolveSettled(this.status()); void this.cancelOutput(); }
    finish(): Promise<void> {
        if (this.stopping)
            return this.stopping;
        this.inputClosed = true;
        this.stopping = (async () => {
            if (this.info.state !== 'running')
                return;
            try {
                while (this.worker && this.info.state === 'running')
                    await bounded(this.worker, CLOSE_MS);
                if (this.info.state !== 'running')
                    return;
                if (!this.info.packets)
                    throw new Error('No AAC packets received');
                await bounded(this.trackCleanup(this.output!.finalize()), CLOSE_MS);
                if (this.info.state !== 'running')
                    return;
                if (this.moof)
                    throw new Error('Incomplete audio fragment');
                if (this.streaming) {
                    if (!this.streamSequence) throw Error('No streaming audio fragments');
                    if (this.streamPacketTimes.length) throw Error('Unmatched AAC packets at end');
                    while (this.streamWorker && this.info.state === 'running') await bounded(this.streamWorker, CLOSE_MS);
                    if (this.info.state !== 'running') return;
                }
                this.info.state = 'finished';
                this.release();
                this.resolveSettled(this.status());
            }
            catch (e) {
                this.fail(e);
            }
        })();
        return this.stopping;
    }
}

/** Explicit C3 handle; legacy ExperimentalAudioRemux remains snapshot-based by default. */
export class StreamingAudioRemux extends ExperimentalAudioRemux {
    constructor(options:StreamingAudioOptions) { super(options); }
}
