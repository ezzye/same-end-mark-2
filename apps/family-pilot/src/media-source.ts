import {trace} from './pipeline-trace';
import {fragmentMinimumSeconds} from './fragment-timing';
import {prepareVideoEncoder} from './encoder-preparation';
import {abortReason, CaptureEndedError, createCaptureLifetime, selectCaptureTracks} from './capture-lifetime';
import type {CaptureLifetime} from './capture-lifetime';
import { AppendOnlyStreamTarget, MediaStreamAudioTrackSource, MediaStreamVideoTrackSource, Mp4OutputFormat, Output, canEncodeVideo } from 'mediabunny';
import type {VideoEncodingConfig} from 'mediabunny';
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
function deadline<T>(p: Promise<T>, ms: number, label: string, signal?: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => finish(signal ? abortReason(signal) : new DOMException('Aborted', 'AbortError'));
    const timer = setTimeout(() => finish(new Error(`${label} timed out`)), ms);
    function finish(error?: unknown, value?: T) {
      clearTimeout(timer); signal?.removeEventListener('abort', abort);
      if (error !== undefined) reject(error); else resolve(value as T);
    }
    signal?.addEventListener('abort', abort, {once: true});
    if (signal?.aborted) abort();
    p.then(value => finish(undefined, value), error => finish(error));
  });
}

/** Captures the caller-owned stream once, producing one muxed H.264 fMP4 timeline, with AAC when selected. */
export async function startPublisher(stream: MediaStream, options: PublisherOptions): Promise<Publisher> {
  let lifetime: CaptureLifetime | undefined;
  try {
    stream = selectCaptureTracks(stream);
    lifetime = createCaptureLifetime(stream, options.signal);
    lifetime.assertLive();
    const publisher = await startCapturePublisher(stream, {...options, signal: lifetime.signal});
    lifetime.assertLive();
    const activeLifetime = lifetime;
    return {stop: async () => { try { await publisher.stop(); } finally { activeLifetime.dispose(); } }};
  } catch (error) {
    options.experimentalAudio?.cancel();
    lifetime?.dispose();
    if (error instanceof CaptureEndedError) options.onState('capture-ended', error.message);
    throw error;
  }
}

async function startCapturePublisher(stream: MediaStream, options: PublisherOptions): Promise<Publisher> {
  const video = stream.getVideoTracks()[0], audio = stream.getAudioTracks()[0];
  if (!video || video.readyState !== 'live' || (audio && audio.readyState !== 'live')) throw new Error('The selected capture tracks must be live.');
  if (options.signal.aborted) throw abortReason(options.signal);
  const settings = video.getSettings();
  const width = options.width ?? settings.width ?? 1280, height = options.height ?? settings.height ?? 720;
  const frameRate = options.frameRate ?? 20, videoBitrate = options.videoBitrate ?? 1800000, audioBitrate = options.audioBitrate ?? 128000;
  const fragmentSeconds = options.fragmentSeconds ?? 2;
  if (![width, height, frameRate, videoBitrate, audioBitrate, fragmentSeconds].every(n => Number.isFinite(n) && n > 0) || fragmentSeconds > 10) throw new Error('Invalid encoding settings.');
  if (!Number.isInteger(width) || !Number.isInteger(height) || width > 3840 || height > 2160 || frameRate > 60) throw new Error('Video dimensions or frame rate exceed the supported capture limits.');
  if (!await deadline(canEncodeVideo('avc', {width, height, frameRate, bitrate: videoBitrate}), 15000, 'Video encoder check', options.signal)) throw new Error('The requested H.264 encoding settings are not supported in this browser.');
  const videoConfig: VideoEncodingConfig = {codec: 'avc', bitrate: videoBitrate, keyFrameInterval: fragmentSeconds, transform: {width, height, fit: 'contain'}};
  options.onState('starting', 'Preparing the live video encoder');
  await prepareVideoEncoder(options.signal);
  // The audio encoder checks the first actual AudioData format. Track settings
  // can be missing or differ from the browser's audio capture path.
  if (options.signal.aborted) throw abortReason(options.signal);
  if (!audio) options.experimentalAudio?.skipNoAudio();
  const experimentalAudio = audio ? options.experimentalAudio : undefined;
  if (experimentalAudio) void experimentalAudio.start().catch(() => {});
  if (options.signal.aborted) { experimentalAudio?.cancel(); throw abortReason(options.signal); }
  let ftyp: Uint8Array | undefined, moof: {bytes: Uint8Array; timestamp: number} | undefined;
  let previous: {bytes: Uint8Array; timestamp: number} | undefined;
  let lastEnd = 0, sequence = 0, queuedBytes = 0, error: unknown, stopping: Promise<void> | undefined;
  let output: Output;
  let delivery = Promise.resolve();
  let resolveStartup!: () => void, rejectStartup!: (error: unknown) => void;
  const startup = new Promise<void>((resolve, reject) => { resolveStartup = resolve; rejectStartup = reject; });
  void startup.catch(() => {});
  const configId = crypto.randomUUID();
  const fail = (e: unknown) => { if (error) return; error = e; rejectStartup(e); options.onState('error', e instanceof Error ? e.message : String(e)); void stop().catch(() => {}); };
  const enqueue = (kind: 'init' | 'media', bytes: Uint8Array, start: number, duration: number) => {
    queuedBytes += bytes.length;
    if (queuedBytes > MAX_PENDING_BYTES) throw new Error('Media delivery queue exceeded its limit.');
    const currentSequence = kind === 'init' ? 0 : ++sequence;
    trace('enqueue', {seq: currentSequence, bytes: bytes.length, mediaMs: Math.round(start * 1000)});
    delivery = delivery.then(async () => {
      if (error) throw error;
      const mime = await deadline(output.getMimeType(), DELIVERY_TIMEOUT_MS, 'Codec configuration');
      if (!MediaSource.isTypeSupported(mime)) throw new Error(`The muxed output MIME type is not supported: ${mime}`);
      const object: MediaInput = {kind, track: 'muxed', sequence: currentSequence, mediaStartMs: Math.max(0, Math.round(start * 1000)), durationMs: Math.max(0, Math.round(duration * 1000)), mime, codecConfigId: configId, bytes};
      await deadline(Promise.resolve(options.onObject(object)), DELIVERY_TIMEOUT_MS, 'Media delivery');
      queuedBytes -= bytes.length;
      if (kind === 'init') resolveStartup();
    });
    void delivery.catch(fail);
  };
  const format = new Mp4OutputFormat({fastStart: 'fragmented', minimumFragmentDuration: fragmentMinimumSeconds(fragmentSeconds, frameRate),
    onFtyp(data) { ftyp = box(data, 'ftyp'); },
    onMoov(data) { if (!ftyp) throw new Error('Missing ftyp before moov'); enqueue('init', concat(ftyp, box(data, 'moov')), 0, 0); ftyp = undefined; },
    onMoof(data, _position, timestamp) { trace('moof', {mediaMs: Math.round(timestamp * 1000), bytes: data.length}); if (moof || !Number.isFinite(timestamp)) throw new Error('Invalid fragment order'); moof = {bytes: box(data, 'moof'), timestamp}; },
    onMdat(data) {
      if (!moof) throw new Error('Missing moof before mdat');
      trace('mdat', {mediaMs: Math.round(moof.timestamp * 1000), bytes: data.length});
      const next = {bytes: concat(moof.bytes, box(data, 'mdat')), timestamp: moof.timestamp}; moof = undefined;
      if (previous) { const duration = next.timestamp - previous.timestamp; if (!(duration > 0)) throw new Error('Non-monotonic fragment timestamps'); enqueue('media', previous.bytes, previous.timestamp, duration); }
      previous = next;
    }
  });
  const target = new AppendOnlyStreamTarget(new WritableStream<Uint8Array>({write() { /* boxes are copied by finalized callbacks */ }}));
  output = new Output({format, target});
  // The muxer shifts each fragmented track by its first timestamp when it is negative
  // (notably AAC encoder priming). Match that shift when measuring the final end.
  const packetObserver = (kind: 'video-packet'|'audio-packet') => { let offset: number | undefined, lastSecond = -1; return (packet: {timestamp: number; duration: number; type?: 'key'|'delta'}) => {
    if (kind === 'video-packet' && packet.type === 'key') trace('video-key', {mediaMs: packet.timestamp * 1000, durationMs: packet.duration * 1000});
    const second = Math.floor(packet.timestamp); if (second > lastSecond) { lastSecond = second; trace(kind, {mediaMs: packet.timestamp * 1000}); }
    offset ??= Math.min(packet.timestamp, 0);
    if (Number.isFinite(packet.timestamp) && Number.isFinite(packet.duration)) lastEnd = Math.max(lastEnd, packet.timestamp + packet.duration - offset);
  }; };
  const v = new MediaStreamVideoTrackSource(video, {...videoConfig, onEncodedPacket: packetObserver('video-packet')}, {frameRate, timestampBase: 'synced-zero'});
  // Preserve the live input format. Forcing a format transform here activates
  // Mediabunny's five-second batch resampler, starving this live muxed stream.
  const observeAudio = packetObserver('audio-packet');
  const a = audio ? new MediaStreamAudioTrackSource(audio, {codec: 'aac', bitrate: audioBitrate, onEncoderConfig: config => trace('audio-config', {sampleRate: config.sampleRate, channels: config.numberOfChannels}), onEncodedPacket: (packet, meta) => { observeAudio(packet); experimentalAudio?.tap(packet, meta); }}, {timestampBase: 'synced-zero'}) : undefined;
  output.addVideoTrack(v, {frameRate}); if (a) output.addAudioTrack(a);
  const abort = () => {
    experimentalAudio?.cancel();
    const reason = abortReason(options.signal);
    error ||= reason; // Cancellation must not queue graceful finalization behind a stalled start.
    if (reason instanceof CaptureEndedError) options.onState('capture-ended', reason.message);
    rejectStartup(reason); void stop().catch(() => {});
  };
  const cleanup = () => { options.signal.removeEventListener('abort', abort); };
  const stop = (): Promise<void> => {
    if (stopping) return stopping;
    stopping = (async () => { cleanup();
      try {
        if (error) { await deadline(output.cancel(), 10000, 'Encoder cancellation'); throw error; }
        await deadline(output.finalize(), 15000, 'Encoder finalization');
        void experimentalAudio?.finish();
        if (moof) throw new Error('Incomplete final fragment');
        if (previous) { const duration = lastEnd - previous.timestamp; if (!(duration > 0)) throw new Error(`Final fragment has no duration (end=${lastEnd}, start=${previous.timestamp})`); enqueue('media', previous.bytes, previous.timestamp, duration); previous = undefined; }
        await deadline(delivery, DELIVERY_TIMEOUT_MS, 'Final media delivery');
        options.onState('stopped');
      } catch (e) { experimentalAudio?.cancel(); if (!error) { error = e; options.onState('error', e instanceof Error ? e.message : String(e)); } try { await deadline(output.cancel(), 10000, 'Encoder cancellation'); } catch {} throw e; }
    })(); return stopping;
  };
  options.signal.addEventListener('abort', abort, {once: true});
  void v.errorPromise.catch(fail); if (a) void a.errorPromise.catch(fail);
  try {
    options.onState('starting', audio ? 'Checking captured audio and video' : 'Checking captured video');
    await deadline(output.start(), 15000, 'Encoder start', options.signal);
    if (options.signal.aborted) throw abortReason(options.signal);
    await deadline(startup, 15000, 'Live encoder startup', options.signal);
    if (options.signal.aborted) throw abortReason(options.signal);
    options.onState('encoding'); return {stop};
  } catch (e) {
    cleanup(); experimentalAudio?.cancel(); rejectStartup(e);
    if (!error) { error = e; if (!(e instanceof CaptureEndedError) && !(e instanceof DOMException && e.name === 'AbortError')) options.onState('error', e instanceof Error ? e.message : String(e)); }
    // A browser operation may remain pending after cancellation. Release the
    // caller now; cancellation closes the encoder and any eventual work is
    // prevented from delivering more objects by the error guard above.
    void deadline(output.cancel(), 10000, 'Encoder cancellation').catch(() => {});
    throw e;
  }
}
