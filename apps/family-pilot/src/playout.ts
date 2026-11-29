import {selectMediaSource} from './viewing-capability';
import {trace} from './pipeline-trace';
import type { ObjectDescriptor, Playout, PlayoutOptions } from './contracts';

const MAX_OBJECT_BYTES = 16 * 1024 * 1024;
const MAX_QUEUED_BYTES = 32 * 1024 * 1024;
const OP_TIMEOUT_MS = 12000;
const RETAIN_SECONDS = 30;
const MAX_FORWARD_SECONDS = 60;
const owners = new WeakMap<HTMLVideoElement, {supersede: () => void}>();

/** One MSE source buffer per session; the caller verifies signed descriptors and digests. */
export function createPlayout(options: PlayoutOptions): Playout {
  const element = options.element;
  const token = {supersede: () => { void close().catch(() => {}); }};
  const previous = owners.get(element);
  previous?.supersede();
  if (owners.get(element)) throw Error('A newer video owner was installed during replacement');
  const initialSrc = element.src;
  owners.set(element, token);
  const ownsSession = () => owners.get(element) === token;
  const ownsElement = () => ownsSession() && element.src === (url ?? initialSrc);
  element.disableRemotePlayback = true;
  element.playsInline = true;
  let mediaSource: MediaSource | undefined, url: string | undefined;
  let sourceType = '';
  let source: SourceBuffer | undefined, closed = false, ended = false, fatal: unknown;
  let mime = '', config = '', lastSequence: number | undefined, lastStart = -1;
  let queuedBytes = 0, firstMedia = true, presentedFrames = 0, lastFrameTime = 0, playRequested = false;
  let playAttempt = 0, cancelPlay: (() => void) | undefined;
  let closing: Promise<void> | undefined, observerError: unknown;
  const abort = new AbortController();
  const invalidatePlay = () => { playAttempt++; cancelPlay?.(); cancelPlay = undefined; };
  const notify = (state: string, detail?: string) => { if (ownsElement()) try { options.onState(state, detail); } catch (error) { observerError ??= error; } };
  let frameCallback: number | undefined;
  let chain = Promise.resolve();
  const mediaEvent = (event: 'waiting'|'playing') => () => {
    trace(event, {time: element.currentTime, buffer: Number(stats().bufferedSeconds)});
    if (!closed && ownsElement() && !fatal && playRequested && !element.paused && !element.ended) {
      notify(event === 'waiting' ? 'buffering' : 'playing', event === 'waiting' ? 'Buffering. Waiting for the next verified video.' : undefined);
      emit();
    }
  };
  const waiting = mediaEvent('waiting'), playing = mediaEvent('playing');
  const nativePlay = () => { if (!closed && ownsElement() && !element.paused) playRequested = true; };
  const nativePause = () => {
    if (!ownsElement()) return;
    playRequested = false; invalidatePlay();
    if (!closed && !fatal && !element.ended) { notify('paused'); emit(); }
  };
  const finished = () => { if (!closed && ownsElement() && !fatal) { playRequested = false; invalidatePlay(); notify('ended'); emit(); } };
  element.addEventListener('waiting', waiting); element.addEventListener('playing', playing);
  element.addEventListener('ended', finished);
  element.addEventListener('play', nativePlay); element.addEventListener('pause', nativePause);
  const emit = () => { if (ownsElement()) try { options.onStats?.(stats()); } catch (error) { observerError ??= error; } };
  const frame = (_now: number, metadata: VideoFrameCallbackMetadata) => {
    if (closed || !ownsElement()) return; presentedFrames++; lastFrameTime = metadata.mediaTime; emit();
    if (!closed && ownsElement()) frameCallback = element.requestVideoFrameCallback(frame);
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
  const waitEvent = (target: EventTarget, success: string, failures: string[], label: string, signal: AbortSignal): Promise<void> => new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ok = () => done(); const bad = () => done(new Error(`${label} failed`)); const cancel = () => done(new Error('Playout closed'));
    function done(e?: Error) { if (timer) clearTimeout(timer); target.removeEventListener(success, ok); for (const event of failures) target.removeEventListener(event, bad); signal.removeEventListener('abort', cancel); e ? reject(e) : resolve(); }
    if (signal.aborted) return cancel();
    target.addEventListener(success, ok, {once: true}); for (const event of failures) target.addEventListener(event, bad, {once: true});
    signal.addEventListener('abort', cancel, {once: true}); timer = setTimeout(() => done(new Error(`${label} timed out`)), OP_TIMEOUT_MS);
  });
  const update = async (action: () => void) => {
    if (!source || source.updating) throw new Error('Source buffer is unavailable or busy');
    const operation = new AbortController(); const cancel = () => operation.abort();
    if (abort.signal.aborted) operation.abort(); else abort.signal.addEventListener('abort', cancel, {once:true});
    const completed = waitEvent(source, 'updateend', ['error', 'abort'], 'Media buffer operation', operation.signal);
    try { action(); await completed; } catch (error) { operation.abort(); void completed.catch(() => {}); throw error; }
    finally { abort.signal.removeEventListener('abort', cancel); }
  };
  const fail = (e: unknown) => { if (!closed && ownsElement() && !fatal) { fatal = e; notify('error', e instanceof Error ? e.message : String(e)); } };
  const append = (descriptor: ObjectDescriptor, bytes: Uint8Array): Promise<void> => {
    trace('append-start',{seq:descriptor.sequence,bytes:bytes.length});
    if (closed || !ownsElement() || ended) return Promise.reject(new Error('Playout is closed or ended'));
    if (!(bytes instanceof Uint8Array) || bytes.length !== descriptor.lengthBytes || bytes.length === 0 || bytes.length > MAX_OBJECT_BYTES) return Promise.reject(new Error('Invalid media object length'));
    if (descriptor.track !== 'muxed' || !descriptor.codecConfigId || !descriptor.mime || !Number.isSafeInteger(descriptor.sequence) || descriptor.sequence < 0 || !Number.isFinite(descriptor.mediaStartMs) || descriptor.mediaStartMs < 0 || !Number.isFinite(descriptor.durationMs) || descriptor.durationMs < 0) return Promise.reject(new Error('Invalid media descriptor'));
    if (queuedBytes + bytes.length > MAX_QUEUED_BYTES) return Promise.reject(new Error('Media append queue exceeded its limit'));
    const copy = bytes.slice(); queuedBytes += copy.length;
    const job = chain.then(async () => {
      if (fatal) throw fatal; if (closed || !ownsElement()) throw new Error('Playout is closed or replaced');
      if (descriptor.kind === 'init') {
        if (source || descriptor.sequence !== 0 || descriptor.durationMs !== 0) throw new Error('Unexpected initialization object');
        const Constructor = selectMediaSource(descriptor.mime);
        sourceType = Constructor === (window as unknown as {ManagedMediaSource?: typeof Constructor}).ManagedMediaSource ? 'managed' : 'standard';
        mediaSource = new Constructor();
        const openAbort = new AbortController(); const cancelOpen = () => openAbort.abort();
        if (abort.signal.aborted) openAbort.abort(); else abort.signal.addEventListener('abort', cancelOpen, {once:true});
        const ready = waitEvent(mediaSource, 'sourceopen', ['sourceclose'], 'Media source opening', openAbort.signal);
        void ready.catch(() => {});
        try {
          if (closed || !ownsElement()) throw new Error('Playout is closed or replaced');
          url = URL.createObjectURL(mediaSource); element.src = url;
          if (mediaSource.readyState !== 'open') await ready; else { openAbort.abort(); await ready.catch(() => {}); }
        } finally { openAbort.abort(); abort.signal.removeEventListener('abort', cancelOpen); }
        if (closed || !ownsElement()) throw new Error('Playout is closed or replaced');
        mime = descriptor.mime; config = descriptor.codecConfigId;
        source = mediaSource.addSourceBuffer(mime); source.mode = 'segments';
      } else if (descriptor.kind === 'media') {
        if (!source || descriptor.mime !== mime || descriptor.codecConfigId !== config || descriptor.durationMs <= 0) throw new Error('Media object does not match the initialized session');
        if (lastSequence !== undefined && descriptor.sequence !== lastSequence + 1) throw new Error('Media object sequence gap or duplicate');
        if (lastSequence === undefined && descriptor.sequence < 1) throw new Error('Invalid first media sequence');
        if (descriptor.mediaStartMs <= lastStart) throw new Error('Media timestamps are not increasing');
      } else throw new Error('Unknown media object kind');
      if (source && descriptor.kind === 'media' && source.buffered.length && source.buffered.end(source.buffered.length - 1) - element.currentTime > (options.maxForwardSeconds ?? MAX_FORWARD_SECONDS)) throw new Error('Playback buffer is full; resume playback or rejoin the live stream.');
      if (source && descriptor.kind === 'media' && source.buffered.length && element.currentTime > RETAIN_SECONDS) {
        const until = element.currentTime - RETAIN_SECONDS;
        if (source.buffered.start(0) < until) await update(() => source!.remove(0, until));
      }
      await update(() => source!.appendBuffer(copy));
      if (closed || !ownsElement()) throw new Error('Playout is closed or replaced');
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
  const end = () => { if (closed || !ownsElement() || ended) return; ended = true; void chain.then(async () => { if (closed || !ownsElement() || fatal) return; if (mediaSource?.readyState === 'open' && !source?.updating) mediaSource.endOfStream(); notify(element.ended ? 'ended' : 'ending', 'The source stopped; finishing the remaining buffer.'); emit(); }).catch(fail); };
  function close(): Promise<void> {
    if (closing) return closing;
    if (closed) { if (ownsSession()) owners.delete(element); return Promise.resolve(); }
    closed = true; playRequested = false; invalidatePlay(); abort.abort();
    const errors: unknown[] = [], ownedUrl = url;
    const attempt = (action: () => void) => { try { action(); } catch (error) { errors.push(error); } };
    attempt(() => element.removeEventListener('waiting', waiting)); attempt(() => element.removeEventListener('playing', playing));
    attempt(() => element.removeEventListener('ended', finished)); attempt(() => element.removeEventListener('play', nativePlay)); attempt(() => element.removeEventListener('pause', nativePause));
    if (ownsElement()) attempt(() => element.pause());
    if (frameCallback !== undefined && 'cancelVideoFrameCallback' in element) attempt(() => element.cancelVideoFrameCallback(frameCallback!));
    attempt(() => { if (source?.updating) source.abort(); });
    if (ownedUrl && ownsElement()) attempt(() => element.removeAttribute('src'));
    if (ownedUrl && ownsSession() && (!element.src || element.src === ownedUrl)) attempt(() => element.load());
    if (ownedUrl) attempt(() => URL.revokeObjectURL(ownedUrl));
    url = undefined;
    if (ownsSession()) owners.delete(element);
    closing = (async () => {
      try { await chain; } catch (error) { errors.push(error); }
      if (observerError) errors.push(observerError);
      if (errors.length) throw new AggregateError(errors, 'Video cleanup failed');
    })();
    return closing;
  }
  return {
    append,
    play: async () => {
      if (closed || !ownsElement()) throw new Error('Playout is closed or replaced');
      invalidatePlay(); const attempt = playAttempt; playRequested = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const cancelled = new Promise<'cancelled'>(resolve => { cancelPlay = () => resolve('cancelled'); });
      try {
        const native = Promise.resolve(element.play());
        void native.then(() => { if (attempt !== playAttempt && !playRequested && ownsElement()) try { element.pause(); } catch (error) { observerError ??= error; } }, () => {});
        const result = await Promise.race([native.then(() => 'played' as const), cancelled, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(Error('Video play timed out')), 10000); })]);
        if (result === 'played' && !closed && ownsElement() && attempt === playAttempt) emit();
      } catch (e) {
        if (closed || !ownsElement() || attempt !== playAttempt) return;
        playRequested = false; invalidatePlay(); if (ownsElement()) try { element.pause(); } catch (error) { observerError ??= error; }
        notify('play-blocked', e instanceof Error ? e.message : String(e)); throw e;
      } finally { clearTimeout(timer); if (attempt === playAttempt) cancelPlay = undefined; }
    },
    pause: () => { if (closed || !ownsElement()) return; playRequested = false; invalidatePlay(); element.pause(); notify('paused'); emit(); },
    end, close, stats
  };
}
