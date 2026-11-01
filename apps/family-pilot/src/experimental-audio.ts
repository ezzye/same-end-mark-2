import { AppendOnlyStreamTarget, EncodedAudioPacketSource, Mp4OutputFormat, Output } from 'mediabunny';
import type { EncodedPacket } from 'mediabunny';
/** Local experiment only: these objects are not v1 media objects and must not be sent to peers. */
export type ExperimentalAudioObject = {
    kind: 'init' | 'media';
    bytes: Uint8Array;
};
export type ExperimentalAudioStatus = {
    state: 'idle' | 'running' | 'finished' | 'failed' | 'cancelled' | 'skipped';
    detail?: string;
    packets: number;
    queuedPackets: number;
    queuedBytes: number;
};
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
    private output?: Output;
    private source?: EncodedAudioPacketSource;
    private queue: Item[] = [];
    private inFlight?: Item;
    private worker?: Promise<void>;
    private ready?: Promise<void>;
    private ageTimer?: ReturnType<typeof setTimeout>;
    private config?: Config;
    private objects: ExperimentalAudioObject[] = [];
    private objectBytes = 0;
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
    getObjects(): ExperimentalAudioObject[] { return this.objects.map(o => ({ kind: o.kind, bytes: o.bytes.slice() })); }
    private store(kind: 'init' | 'media', bytes: Uint8Array) {
        if (this.info.state !== 'running')
            return;
        if (this.objectBytes + bytes.length > MAX_OUTPUT_BYTES)
            throw new Error('Experimental audio output limit exceeded');
        this.objectBytes += bytes.length;
        this.objects.push({ kind, bytes });
    }
    async start(): Promise<void> {
        if (this.info.state !== 'idle')
            throw new Error('Experimental audio handle already used');
        this.info.state = 'running';
        try {
            const format = new Mp4OutputFormat({ fastStart: 'fragmented', minimumFragmentDuration: 0.5,
                onFtyp: data => { if (this.info.state !== 'running')
                    return; if (this.objectBytes + data.byteLength > MAX_OUTPUT_BYTES)
                    throw new Error('Experimental audio output limit exceeded'); this.ftyp = data.slice(); },
                onMoov: data => { if (this.info.state !== 'running')
                    return; if (!this.ftyp)
                    throw new Error('Missing audio ftyp'); this.store('init', join(this.ftyp, data)); this.ftyp = undefined; },
                onMoof: data => { if (this.info.state !== 'running')
                    return; if (this.moof)
                    throw new Error('Overlapping audio fragments'); if (this.objectBytes + data.byteLength > MAX_OUTPUT_BYTES)
                    throw new Error('Experimental audio output limit exceeded'); this.moof = data.slice(); },
                onMdat: data => { if (this.info.state !== 'running')
                    return; if (!this.moof)
                    throw new Error('Missing audio moof'); this.store('media', join(this.moof, data)); this.moof = undefined; }
            });
            this.source = new EncodedAudioPacketSource('aac');
            this.output = new Output({ format, target: new AppendOnlyStreamTarget(new WritableStream<Uint8Array>({ write() { } })) });
            this.output.addAudioTrack(this.source);
            this.ready = bounded(this.output.start(), CLOSE_MS);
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
                const pending = this.source!.add(item.packet, item.meta);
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
            await bounded(this.output.cancel(), CLOSE_MS);
    }
    catch { } }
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
                await bounded(this.output!.finalize(), CLOSE_MS);
                if (this.info.state !== 'running')
                    return;
                if (this.moof)
                    throw new Error('Incomplete audio fragment');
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
