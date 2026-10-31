import {trace} from './pipeline-trace';
import type { ObjectDescriptor, Playout, PlayoutOptions } from './contracts';

const MAX_OBJECT_BYTES = 16 * 1024 * 1024;
const MAX_QUEUED_BYTES = 32 * 1024 * 1024;
const OP_TIMEOUT_MS = 12000;
const RETAIN_SECONDS = 30;
const MAX_FORWARD_SECONDS = 60;

/** One MSE source buffer per session; the caller verifies signed descriptors and digests. */
export function createPlayout(options: PlayoutOptions): Playout {
  const element = options.element;
  // iPhone Safari exposes ManagedMediaSource; its fMP4 SourceBuffer API is the
  // same path used for MediaSource. Pick a constructor only after the MIME is known.
  type MediaSourceConstructor = {new(): MediaSource; isTypeSupported(mime: string): boolean};
  const managed = (window as unknown as {ManagedMediaSource?: MediaSourceConstructor}).ManagedMediaSource;
  const regular = (window as unknown as {MediaSource?: MediaSourceConstructor}).MediaSource;
  if (!managed && !regular) throw new Error('Media Source Extensions are unavailable.');
  element.disableRemotePlayback = true;
  element.playsInline = true;
  let mediaSource: MediaSource | undefined, url: string | undefined;
  let sourceType = '';
  let source: SourceBuffer | undefined, closed = false, ended = false, fatal: unknown;
  let mime = '', config = '', lastSequence: number | undefined, lastStart = -1;
  let queuedBytes = 0, firstMedia = true, presentedFrames = 0, lastFrameTime = 0, playRequested = false;
  let playAttempt = 0;
  let frameCallback: number | undefined;
  let chain = Promise.resolve();
  const mediaEvent = (event: 'waiting'|'playing') => () => {
    trace(event, {time: element.currentTime, buffer: Number(stats().bufferedSeconds)});
    if (!closed && !fatal && playRequested && !element.paused && !element.ended) {
      options.onState(event === 'waiting' ? 'buffering' : 'playing', event === 'waiting' ? 'Buffering. Waiting for the next verified video.' : undefined);
      emit();
    }
  };
  const waiting = mediaEvent('waiting'), playing = mediaEvent('playing');
  const nativePlay = () => { if (!closed && !element.paused) playRequested = true; };
  const nativePause = () => {
    playRequested = false; playAttempt++;
    if (!closed && !fatal && !element.ended) { options.onState('paused'); emit(); }
  };
  const finished = () => { if (!closed && !fatal) { playRequested = false; options.onState('ended'); emit(); } };
  element.addEventListener('waiting', waiting); element.addEventListener('playing', playing);
  element.addEventListener('ended', finished);
  element.addEventListener('play', nativePlay); element.addEventListener('pause', nativePause);
  const emit = () => options.onStats?.(stats());
  const frame = (_now: number, metadata: VideoFrameCallbackMetadata) => {
    if (closed) return; presentedFrames++; lastFrameTime = metadata.mediaTime; emit();
    frameCallback = element.requestVideoFrameCallback(frame);
  };
  if ('requestVideoFrameCallback' in element) frameCallback = element.requestVideoFrameCallback(frame);
  const stats = (): Record<string, number | string | boolean> => {
    let buffered = 0, liveEdge = 0;
    for (let i = 0; i < element.buffered.length; i++) {
      const start = element.buffered.start(i), end = element.buffered.end(i);
      liveEdge = Math.max(liveEdge, end);
      if (element.currentTime >= start && element.currentTime <= end) buffered = Math.max(0, end - element.currentTime);
    }
    return {sourceType, bufferedSeconds: buffered, liveEdgeSeconds: liveEdge, currentTime: element.currentTime, presentedFrames, lastFrameTime, paused: element.paused, queuedBytes, ended};
  };
  const waitEvent = (target: EventTarget, success: string, failures: string[], label: string): Promise<void> => new Promise((resolve, reject) => {
    const timer = setTimeout(() => done(new Error(`${label} timed out`)), OP_TIMEOUT_MS);
    const ok = () => done(); const bad = () => done(new Error(`${label} failed`));
    function done(e?: Error) { clearTimeout(timer); target.removeEventListener(success, ok); for (const event of failures) target.removeEventListener(event, bad); e ? reject(e) : resolve(); }
    target.addEventListener(success, ok, {once: true}); for (const event of failures) target.addEventListener(event, bad, {once: true});
  });

  const update = async (action: () => void) => {
    if (!source || source.updating) throw new Error('Source buffer is unavailable or busy');
    const completed = waitEvent(source, 'updateend', ['error', 'abort'], 'Media buffer operation');
    try { action(); } catch (e) { void completed.catch(() => {}); throw e; }
    await completed;
  };
  const fail = (e: unknown) => { if (!fatal) { fatal = e; options.onState('error', e instanceof Error ? e.message : String(e)); } };
  const append = (descriptor: ObjectDescriptor, bytes: Uint8Array): Promise<void> => {
    trace('append-start',{seq:descriptor.sequence,bytes:bytes.length});
    if (closed || ended) return Promise.reject(new Error('Playout is closed or ended'));
    if (!(bytes instanceof Uint8Array) || bytes.length !== descriptor.lengthBytes || bytes.length === 0 || bytes.length > MAX_OBJECT_BYTES) return Promise.reject(new Error('Invalid media object length'));
    if (descriptor.track !== 'muxed' || !descriptor.codecConfigId || !descriptor.mime || !Number.isSafeInteger(descriptor.sequence) || descriptor.sequence < 0 || !Number.isFinite(descriptor.mediaStartMs) || descriptor.mediaStartMs < 0 || !Number.isFinite(descriptor.durationMs) || descriptor.durationMs < 0) return Promise.reject(new Error('Invalid media descriptor'));
    if (queuedBytes + bytes.length > MAX_QUEUED_BYTES) return Promise.reject(new Error('Media append queue exceeded its limit'));
    const copy = bytes.slice(); queuedBytes += copy.length;
    const job = chain.then(async () => {
      if (fatal) throw fatal; if (closed) throw new Error('Playout is closed');
      if (descriptor.kind === 'init') {
        if (source || descriptor.sequence !== 0 || descriptor.durationMs !== 0) throw new Error('Unexpected initialization object');
        const Constructor = [managed, regular].find(candidate => candidate?.isTypeSupported(descriptor.mime));
        if (!Constructor) throw new Error('Muxed media type is unsupported');
        sourceType = Constructor === managed ? 'managed' : 'standard';
        mediaSource = new Constructor();
        const ready = waitEvent(mediaSource, 'sourceopen', ['sourceclose'], 'Media source opening');
        url = URL.createObjectURL(mediaSource); element.src = url;
        if (mediaSource.readyState !== 'open') await ready;
        if (closed) throw new Error('Playout is closed');
        mime = descriptor.mime; config = descriptor.codecConfigId;
        source = mediaSource.addSourceBuffer(mime); source.mode = 'segments';
      } else if (descriptor.kind === 'media') {
        if (!source || descriptor.mime !== mime || descriptor.codecConfigId !== config || descriptor.durationMs <= 0) throw new Error('Media object does not match the initialized session');
        if (lastSequence !== undefined && descriptor.sequence !== lastSequence + 1) throw new Error('Media object sequence gap or duplicate');
        if (lastSequence === undefined && descriptor.sequence < 1) throw new Error('Invalid first media sequence');
        if (descriptor.mediaStartMs <= lastStart) throw new Error('Media timestamps are not increasing');
      } else throw new Error('Unknown media object kind');
      if (source && descriptor.kind === 'media' && source.buffered.length && source.buffered.end(source.buffered.length - 1) - element.currentTime > MAX_FORWARD_SECONDS) throw new Error('Playback buffer is full; resume playback or rejoin the live stream.');
      if (source && descriptor.kind === 'media' && source.buffered.length && element.currentTime > RETAIN_SECONDS) {
        const until = element.currentTime - RETAIN_SECONDS;
        if (source.buffered.start(0) < until) await update(() => source!.remove(0, until));
      }
      await update(() => source!.appendBuffer(copy));
      trace('update-end',{seq:descriptor.sequence,buffer:Number(stats().bufferedSeconds),time:element.currentTime});
      if (descriptor.kind === 'media') {
        lastSequence = descriptor.sequence; lastStart = descriptor.mediaStartMs;
        if (firstMedia && element.buffered.length) { firstMedia = false; const start = element.buffered.start(0); if (element.currentTime < start) element.currentTime = start; }
      }
      emit();
    });
    chain = job.catch(e => { fail(e); });
    return job.then(() => {trace('append-end',{seq:descriptor.sequence,buffer:Number(stats().bufferedSeconds),time:element.currentTime});}).finally(() => { queuedBytes -= copy.length; });
  };
  const end = () => { if (closed || ended) return; ended = true; void chain.then(async () => { if (closed || fatal) return; if (mediaSource?.readyState === 'open' && !source?.updating) mediaSource.endOfStream(); options.onState(element.ended ? 'ended' : 'ending', 'The source stopped; finishing the remaining buffer.'); emit(); }).catch(fail); };
  return {
    append,
    play: async () => {
      if (closed) throw new Error('Playout is closed');
      const attempt = ++playAttempt; playRequested = true;
      try { await element.play(); if (!closed && attempt === playAttempt) emit(); }
      catch (e) {
        // A deliberate pause/close invalidates an outstanding play request.
        if (closed || attempt !== playAttempt) return;
        playRequested = false; options.onState('play-blocked', e instanceof Error ? e.message : String(e)); throw e;
      }
    },
    pause: () => { playRequested = false; playAttempt++; element.pause(); options.onState('paused'); emit(); },
    end,
    close: async () => { if (closed) return; closed = true; playRequested = false; playAttempt++; element.removeEventListener('waiting', waiting); element.removeEventListener('playing', playing); element.removeEventListener('ended', finished); element.removeEventListener('play', nativePlay); element.removeEventListener('pause', nativePause); element.pause(); if (frameCallback !== undefined && 'cancelVideoFrameCallback' in element) element.cancelVideoFrameCallback(frameCallback); try { if (source?.updating) source.abort(); } catch {} element.removeAttribute('src'); element.load(); if (url) URL.revokeObjectURL(url); await Promise.race([chain, new Promise<void>(resolve => setTimeout(resolve, OP_TIMEOUT_MS))]); },
    stats
  };
}
