import { ExperimentalAudioRemux } from '../../src/experimental-audio';
import { Output, Mp4OutputFormat, BufferTarget, CanvasSource, AudioSampleSource, AudioSample, Input, BufferSource, ALL_FORMATS, EncodedPacketSink, CanvasSink, AudioBufferSink } from 'mediabunny';
const inspect = (bytes: Uint8Array) => { const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); const out: {
    path: string;
    hex: string;
}[] = []; const containers = new Set(['moov', 'trak', 'mdia', 'edts', 'moof', 'traf']); function walk(begin: number, end: number, path: string) { for (let i = begin; i + 8 <= end;) {
    const size = v.getUint32(i), type = String.fromCharCode(...bytes.subarray(i + 4, i + 8));
    if (size < 8 || i + size > end)
        throw Error('invalid MP4 box ' + type);
    const name = path + '/' + type;
    if (type === 'elst' || type === 'mdhd' || type === 'tfdt')
        out.push({ path: name, hex: Array.from(bytes.subarray(i + 8, Math.min(i + size, i + 56))).map(x => x.toString(16).padStart(2, '0')).join('') });
    if (containers.has(type))
        walk(i + 8, i + size, name);
    i += size;
} } walk(0, bytes.length, ''); return out; };
const merge = (parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let i = 0; for (const p of parts) {
    out.set(p, i);
    i += p.length;
} return out; };
(window as any).timelineCase = async (start: number, late: boolean) => {
    const rate = 48000, aux = new ExperimentalAudioRemux();
    await aux.start();
    let firstMeta: EncodedAudioChunkMetadata | undefined;
    let count = 0;
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const c = canvas.getContext('2d')!;
    const video = new CanvasSource(canvas, { codec: 'avc', bitrate: 200000, keyFrameInterval: 1 });
    const audio = new AudioSampleSource({ codec: 'aac', bitrate: 64000, onEncodedPacket: (p, m) => { firstMeta ??= m; if (!late || count >= 10)
            aux.tap(p, late && count === 10 ? firstMeta : m); count++; } });
    const target = new BufferTarget();
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'fragmented', minimumFragmentDuration: .5 }), target });
    output.addVideoTrack(video, { frameRate: 20 });
    output.addAudioTrack(audio);
    await output.start();
    // Explicit common sample timestamps; 20 fps flashes and 48 kHz tones start at 1 and 3 seconds.
    for (let frame = 0; frame < 100; frame++) {
        const t = frame / 20;
        c.fillStyle = (t === 1 || t === 3) ? 'white' : 'black';
        c.fillRect(0, 0, 64, 64);
        await video.add(t, .05, { keyFrame: frame % 20 === 0 });
        const data = new Float32Array(2400);
        for (let j = 0; j < data.length; j++) {
            const time = t + j / rate;
            if ((time >= 1 && time < 1.1) || (time >= 3 && time < 3.1))
                data[j] = .4 * Math.sin(2 * Math.PI * 1000 * time);
        }
        const sample = new AudioSample({ data, format: 'f32', numberOfChannels: 1, sampleRate: rate, timestamp: start + t });
        await audio.add(sample);
        sample.close();
    }
    await output.finalize();
    await aux.finish();
    const auxiliaryBytes = merge(aux.getObjects().map(o => o.bytes)), primaryBytes = new Uint8Array(target.buffer!);
    const boxes = { primary: inspect(primaryBytes), auxiliary: inspect(auxiliaryBytes) };
    const ai = new Input({ source: new BufferSource(auxiliaryBytes), formats: ALL_FORMATS });
    const pi = new Input({ source: new BufferSource(primaryBytes), formats: ALL_FORMATS });
    const pa = (await pi.getPrimaryAudioTrack())!, aa = (await ai.getPrimaryAudioTrack())!, pv = (await pi.getPrimaryVideoTrack())!;
    async function packets(track: typeof pa) { const result = []; for await (const p of new EncodedPacketSink(track).packets())
        result.push({ t: p.timestamp, d: p.duration, data: Array.from(p.data) }); return result; }
    const [p, a] = await Promise.all([packets(pa), packets(aa)]);
    const flashes: number[] = [];
    for await (const item of new CanvasSink(pv).canvases()) {
        const ctx = (item.canvas as HTMLCanvasElement).getContext('2d')!;
        if (ctx.getImageData(32, 32, 1, 1).data[0] > 200)
            flashes.push(item.timestamp);
    }
    const tones: number[] = [];
    let active = false;
    for await (const item of new AudioBufferSink(aa).buffers()) {
        const data = item.buffer.getChannelData(0);
        for (let i = 0; i < data.length; i += 48) {
            let max = 0;
            for (let j = i; j < Math.min(i + 48, data.length); j++)
                max = Math.max(max, Math.abs(data[j]));
            const now = max > .1;
            if (now && !active)
                tones.push(item.timestamp + i / rate);
            active = now;
        }
    }
    pi.dispose();
    ai.dispose();
    return { start, late, count, status: aux.status(), fragments: aux.getObjects().filter(o => o.kind === 'media').length, primary: p, auxiliary: a, flashes, tones, boxes };
};
