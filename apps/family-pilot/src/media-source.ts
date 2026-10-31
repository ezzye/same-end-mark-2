import { AppendOnlyStreamTarget, MediaStreamAudioTrackSource, MediaStreamVideoTrackSource, Mp4OutputFormat, Output, canEncodeAudio, canEncodeVideo } from 'mediabunny';
import type { MediaInput, Publisher, PublisherOptions } from './contracts';

const MAX_PENDING_BYTES = 24 * 1024 * 1024;
const DELIVERY_TIMEOUT_MS = 15000;
const concat = (...parts: Uint8Array[]) => { const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const part of parts) { bytes.set(part, at); at += part.length; } return bytes; };
function box(data: Uint8Array, expected: string): Uint8Array {
  if (data.length < 8 || String.fromCharCode(...data.subarray(4, 8)) !== expected) throw new Error(`Invalid ${expected} box`);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength); const size = view.getUint32(0);
  if (size === 1 ? data.length < 16 || view.getBigUint64(8) !== BigInt(data.length) : size !== data.length) throw new Error(`Incomplete ${expected} box`);
  return data.slice();
}
function deadline<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => { const t = setTimeout(() => reject(new Error(`${label} timed out`)), ms); p.then(v => { clearTimeout(t); resolve(v); }, e => { clearTimeout(t); reject(e); }); });
}

/** Captures the caller-owned stream once, producing one muxed H.264/AAC fMP4 timeline. */
export async function startPublisher(stream: MediaStream, options: PublisherOptions): Promise<Publisher> {
  const video = stream.getVideoTracks()[0], audio = stream.getAudioTracks()[0];
  if (!video || video.readyState !== 'live' || !audio || audio.readyState !== 'live') throw new Error('A live video track and a live audio track are required for this A/V profile.');
  if (options.signal.aborted) throw new DOMException('Aborted', 'AbortError');
  const settings = video.getSettings();
  const width = options.width ?? settings.width ?? 1280, height = options.height ?? settings.height ?? 720;
  const frameRate = options.frameRate ?? 20, videoBitrate = options.videoBitrate ?? 1800000, audioBitrate = options.audioBitrate ?? 128000;
  const fragmentSeconds = options.fragmentSeconds ?? 2;
  if (![width, height, frameRate, videoBitrate, audioBitrate, fragmentSeconds].every(n => Number.isFinite(n) && n > 0) || fragmentSeconds > 10) throw new Error('Invalid encoding settings.');
  const supported = await Promise.all([canEncodeVideo('avc', {width, height, frameRate, bitrate: videoBitrate}), canEncodeAudio('aac', {numberOfChannels: 2, sampleRate: 48000, bitrate: audioBitrate})]);
  if (!supported.every(Boolean)) throw new Error('The requested H.264/AAC encoding settings are not supported in this browser.');
  if (options.signal.aborted) throw new DOMException('Aborted', 'AbortError');
  let ftyp: Uint8Array | undefined, moof: {bytes: Uint8Array; timestamp: number} | undefined;
  let previous: {bytes: Uint8Array; timestamp: number} | undefined;
  let lastEnd = 0, sequence = 0, queuedBytes = 0, error: unknown, stopping: Promise<void> | undefined;
  let output: Output;
  let delivery = Promise.resolve();
  const configId = crypto.randomUUID();
  const fail = (e: unknown) => { if (error) return; error = e; options.onState('error', e instanceof Error ? e.message : String(e)); void stop().catch(() => {}); };
  const enqueue = (kind: 'init' | 'media', bytes: Uint8Array, start: number, duration: number) => {
    queuedBytes += bytes.length;
    if (queuedBytes > MAX_PENDING_BYTES) throw new Error('Media delivery queue exceeded its limit.');
    const currentSequence = kind === 'init' ? 0 : ++sequence;
    delivery = delivery.then(async () => {
      if (error) throw error;
      const mime = await deadline(output.getMimeType(), DELIVERY_TIMEOUT_MS, 'Codec configuration');
      if (!MediaSource.isTypeSupported(mime)) throw new Error(`The muxed output MIME type is not supported: ${mime}`);
      const object: MediaInput = {kind, track: 'muxed', sequence: currentSequence, mediaStartMs: Math.max(0, Math.round(start * 1000)), durationMs: Math.max(0, Math.round(duration * 1000)), mime, codecConfigId: configId, bytes};
      await deadline(Promise.resolve(options.onObject(object)), DELIVERY_TIMEOUT_MS, 'Media delivery');
      queuedBytes -= bytes.length;
    });
    void delivery.catch(fail);
  };
  const format = new Mp4OutputFormat({fastStart: 'fragmented', minimumFragmentDuration: fragmentSeconds,
    onFtyp(data) { ftyp = box(data, 'ftyp'); },
    onMoov(data) { if (!ftyp) throw new Error('Missing ftyp before moov'); enqueue('init', concat(ftyp, box(data, 'moov')), 0, 0); ftyp = undefined; },
    onMoof(data, _position, timestamp) { if (moof || !Number.isFinite(timestamp)) throw new Error('Invalid fragment order'); moof = {bytes: box(data, 'moof'), timestamp}; },
    onMdat(data) {
      if (!moof) throw new Error('Missing moof before mdat');
      const next = {bytes: concat(moof.bytes, box(data, 'mdat')), timestamp: moof.timestamp}; moof = undefined;
      if (previous) { const duration = next.timestamp - previous.timestamp; if (!(duration > 0)) throw new Error('Non-monotonic fragment timestamps'); enqueue('media', previous.bytes, previous.timestamp, duration); }
      previous = next;
    }
  });
  const target = new AppendOnlyStreamTarget(new WritableStream<Uint8Array>({write() { /* boxes are copied by finalized callbacks */ }}));
  output = new Output({format, target});
  // The muxer shifts each fragmented track by its first timestamp when it is negative
  // (notably AAC encoder priming). Match that shift when measuring the final end.
  const packetObserver = () => { let offset: number | undefined; return (packet: {timestamp: number; duration: number}) => {
    offset ??= Math.min(packet.timestamp, 0);
    if (Number.isFinite(packet.timestamp) && Number.isFinite(packet.duration)) lastEnd = Math.max(lastEnd, packet.timestamp + packet.duration - offset);
  }; };
  const v = new MediaStreamVideoTrackSource(video, {codec: 'avc', bitrate: videoBitrate, keyFrameInterval: fragmentSeconds, transform: {width, height, fit: 'contain'}, onEncodedPacket: packetObserver()}, {frameRate, timestampBase: 'synced-zero'});
  const a = new MediaStreamAudioTrackSource(audio, {codec: 'aac', bitrate: audioBitrate, transform: {numberOfChannels: 2, sampleRate: 48000}, onEncodedPacket: packetObserver()}, {timestampBase: 'synced-zero'});
  output.addVideoTrack(v, {frameRate}); output.addAudioTrack(a);
  const ended = () => fail(new Error('A required capture track ended.'));
  const abort = () => { void stop().catch(() => {}); };
  const cleanup = () => { video.removeEventListener('ended', ended); audio.removeEventListener('ended', ended); options.signal.removeEventListener('abort', abort); };
  const stop = (): Promise<void> => {
    if (stopping) return stopping;
    stopping = (async () => { cleanup();
      try {
        if (error) { await deadline(output.cancel(), 10000, 'Encoder cancellation'); throw error; }
        await deadline(output.finalize(), 15000, 'Encoder finalization');
        if (moof) throw new Error('Incomplete final fragment');
        if (previous) { const duration = lastEnd - previous.timestamp; if (!(duration > 0)) throw new Error(`Final fragment has no duration (end=${lastEnd}, start=${previous.timestamp})`); enqueue('media', previous.bytes, previous.timestamp, duration); previous = undefined; }
        await deadline(delivery, DELIVERY_TIMEOUT_MS, 'Final media delivery');
        options.onState('stopped');
      } catch (e) { if (!error) { error = e; options.onState('error', e instanceof Error ? e.message : String(e)); } try { await deadline(output.cancel(), 10000, 'Encoder cancellation'); } catch {} throw e; }
    })(); return stopping;
  };
  video.addEventListener('ended', ended); audio.addEventListener('ended', ended); options.signal.addEventListener('abort', abort, {once: true});
  void v.errorPromise.catch(fail); void a.errorPromise.catch(fail);
  try { await output.start(); if (options.signal.aborted) { await stop(); throw new DOMException('Aborted', 'AbortError'); } options.onState('encoding'); return {stop}; }
  catch (e) { cleanup(); try { await output.cancel(); } catch {} throw e; }
}
