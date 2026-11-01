import { startPublisher } from '../../src/media-source';
import { ExperimentalAudioRemux } from '../../src/experimental-audio';
import { Input, BufferSource, ALL_FORMATS, EncodedPacketSink } from 'mediabunny';
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const concat = (parts: Uint8Array[]) => { const b = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let i = 0; for (const p of parts) {
    b.set(p, i);
    i += p.length;
} return b; };
(window as any).runExperiment = async (rate: number, channels: number) => {
    const context = new AudioContext({ sampleRate: rate });
    await context.resume();
    const d = context.createMediaStreamDestination(), osc = context.createOscillator();
    d.channelCount = channels;
    d.channelCountMode = 'explicit';
    osc.frequency.value = 440;
    osc.connect(d);
    osc.start();
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 90;
    const c = canvas.getContext('2d')!;
    let n = 0;
    const draw = () => { c.fillStyle = n++ % 2 ? 'white' : 'black'; c.fillRect(0, 0, 160, 90); };
    draw();
    const timer = setInterval(draw, 50);
    const stream = canvas.captureStream(20);
    stream.addTrack(d.stream.getAudioTracks()[0]);
    const controller = new AbortController();
    const primary: Uint8Array[] = [];
    const aux = new ExperimentalAudioRemux();
    let publisher;
    try {
        publisher = await startPublisher(stream, { signal: controller.signal, width: 160, height: 90, frameRate: 20, videoBitrate: 200000, audioBitrate: 64000, fragmentSeconds: 1, experimentalAudio: aux, onState() { }, onObject: async (o) => { primary.push(o.bytes); } });
        await wait(4000);
        await publisher.stop();
        publisher = undefined;
        await aux.finish();
        const objects = aux.getObjects();
        async function packets(parts: Uint8Array[]) {
            const input = new Input({ source: new BufferSource(concat(parts)), formats: ALL_FORMATS });
            const track = await input.getPrimaryAudioTrack();
            if (!track)
                throw Error('Missing audio track');
            const rate = await track.getSampleRate(), channels = await track.getNumberOfChannels();
            const result = [];
            for await (const p of new EncodedPacketSink(track).packets())
                result.push({ t: p.timestamp, d: p.duration, data: Array.from(p.data) });
            input.dispose();
            return { rate, channels, packets: result };
        }
        const p = await packets(primary), a = await packets(objects.map(o => o.bytes));
        return { status: aux.status(), primaryObjects: primary.length, auxiliaryObjects: objects.map(o => o.kind), primary: p, auxiliary: a };
    }
    finally {
        controller.abort();
        if (publisher)
            await publisher.stop().catch(() => { });
        clearInterval(timer);
        stream.getTracks().forEach(t => t.stop());
        osc.stop();
        await context.close();
    }
};
(window as any).runVideoOnlyExperiment = async (abortEarly: boolean) => {
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 90;
    const c = canvas.getContext('2d')!;
    let n = 0;
    const draw = () => { c.fillStyle = n++ % 2 ? 'white' : 'black'; c.fillRect(0, 0, 160, 90); };
    draw();
    const timer = setInterval(draw, 50);
    const stream = canvas.captureStream(20), controller = new AbortController(), aux = new ExperimentalAudioRemux();
    let publisher;
    try {
        publisher = await startPublisher(stream, { signal: controller.signal, width: 160, height: 90, frameRate: 20, videoBitrate: 200000, fragmentSeconds: 1, experimentalAudio: aux, onState() { }, onObject: async () => { } });
        if (abortEarly)
            controller.abort();
        await publisher.stop().catch(e => { if (!abortEarly)
            throw e; });
        publisher = undefined;
        return await aux.whenSettled();
    }
    finally {
        controller.abort();
        if (publisher)
            await publisher.stop().catch(() => { });
        clearInterval(timer);
        stream.getTracks().forEach(t => t.stop());
    }
};
(window as any).runPrestartFailure = async (mode: string) => {
    const controller = new AbortController(), aux = new ExperimentalAudioRemux();
    const stream = new MediaStream();
    let audioContext: AudioContext | undefined;
    if (mode === 'audio-only') {
        audioContext = new AudioContext();
        const destination = audioContext.createMediaStreamDestination();
        stream.addTrack(destination.stream.getAudioTracks()[0]);
    }
    if (mode === 'preaborted' || mode === 'invalid-settings') {
        const canvas = document.createElement('canvas');
        canvas.width = 64;
        canvas.height = 64;
        stream.addTrack(canvas.captureStream(10).getVideoTracks()[0]);
    }
    if (mode === 'preaborted')
        controller.abort();
    let error = '';
    try {
        await startPublisher(stream, { signal: controller.signal, width: mode === 'invalid-settings' ? 0 : 64, height: 64, experimentalAudio: aux, onState() { }, onObject: async () => { } });
        throw Error('Unexpected successful start');
    }
    catch (e) {
        error = (e as Error).message;
    }
    const status = await Promise.race([aux.whenSettled(), new Promise<never>((_, reject) => setTimeout(() => reject(Error('Handle did not settle')), 1000))]);
    stream.getTracks().forEach(t => t.stop());
    if (audioContext)
        await audioContext.close();
    return { mode, error, status };
};
