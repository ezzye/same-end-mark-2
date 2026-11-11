/** Native AAC renderer for local C2 proofs and opt-in independent-audio rooms. */
export type NativeAudioState = 'idle'|'opening'|'ready'|'playing'|'paused'|'blocked'|'ending'|'ended'|'error'|'closed';
export type NativeAudioSnapshot = {state: NativeAudioState; intent: boolean; currentTime: number; buffered: [number, number][]; queuedBytes: number; detail?: string; observerError?: string};
export type NativeAudioRollingOptions = {retainSeconds:number; maxForwardSeconds:number; firstMediaSequence?:number};
const outstandingNativePlay = new WeakMap<HTMLAudioElement, Promise<void>>();
const owners = new WeakMap<HTMLAudioElement, {supersede: () => void}>();
const MAX_OBJECT = 2 * 1024 * 1024, MAX_QUEUE = 4 * 1024 * 1024, TIMEOUT = 10000;

/** MIME must come from a validated AAC configuration. No JS AudioDecoder is used. */
export function createExperimentalNativeAudio(element: HTMLAudioElement, mime: string, onState?: (state: NativeAudioSnapshot) => void, rolling?: NativeAudioRollingOptions) {
  if (rolling && (!Number.isFinite(rolling.retainSeconds)||rolling.retainSeconds<1||rolling.retainSeconds>120||!Number.isFinite(rolling.maxForwardSeconds)||rolling.maxForwardSeconds<1||rolling.maxForwardSeconds>120||!Number.isSafeInteger(rolling.firstMediaSequence??1)||(rolling.firstMediaSequence??1)<1)) throw Error('Invalid audio rolling limits');
  if (!/^audio\/mp4;\s*codecs="mp4a\.40\.2"$/i.test(mime) || !MediaSource.isTypeSupported(mime)) throw Error('Unsupported validated AAC MIME');
  let state: NativeAudioState = 'idle', detail: string | undefined, intent = false, closed = false, ending = false;
  let media: MediaSource | undefined, buffer: SourceBuffer | undefined, url: string | undefined;
  let queuedBytes = 0, sequence = 0, epoch = 0, firstMedia = true;
  let observerError: string | undefined, closing: Promise<void> | undefined;
  let cancelPlay: (() => void) | undefined;
  const playOperations=new Set<Promise<unknown>>();
  const trackPlay=<T>(p:Promise<T>)=>{playOperations.add(p);void p.then(()=>playOperations.delete(p),()=>playOperations.delete(p));return p;};
  const invalidatePlay = () => { epoch++; cancelPlay?.(); cancelPlay = undefined; };
  let superseded = false;
  const token = {supersede: () => { superseded = true; void close().catch(() => {}); }};
  const ownsSession = () => owners.get(element) === token;
  const ownsElement = () => ownsSession() && !!url && element.src === url;
  let chain = Promise.resolve();
  const abort = new AbortController();
  const snapshot = (): NativeAudioSnapshot => {
    const buffered: [number, number][] = [];
    for (let i = 0; i < element.buffered.length; i++) buffered.push([element.buffered.start(i), element.buffered.end(i)]);
    return {state, intent, currentTime: element.currentTime, buffered, queuedBytes, detail, observerError};
  };
  const notify = () => { try { onState?.(snapshot()); } catch (error) { observerError ??= error instanceof Error ? error.message : String(error); } };
  const emit = () => { if (ownsSession() && (!url || ownsElement())) notify(); };
  const set = (value: NativeAudioState, message?: string) => { if (!closed) { state = value; detail = message; emit(); } };
  const wait = (target: EventTarget, success: string, failures: string[], label: string, signal: AbortSignal = abort.signal): Promise<void> => new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = (error?: Error) => { if (timer) clearTimeout(timer); target.removeEventListener(success, ok); failures.forEach(e => target.removeEventListener(e, bad)); signal.removeEventListener('abort', cancel); error ? reject(error) : resolve(); };
    const ok = () => done(), bad = () => done(Error(`${label} failed`)), cancel = () => done(Error('Audio closed'));
    if (signal.aborted) return cancel();
    target.addEventListener(success, ok, {once: true}); failures.forEach(e => target.addEventListener(e, bad, {once: true}));
    signal.addEventListener('abort', cancel, {once: true}); timer = setTimeout(() => done(Error(`${label} timed out`)), TIMEOUT);
  });
  const update = async (fn: () => void) => {
    if (!buffer || buffer.updating) throw Error('Audio source buffer unavailable');
    const operationAbort = new AbortController();
    const cancel = () => operationAbort.abort();
    abort.signal.addEventListener('abort', cancel, {once: true});
    const pending = wait(buffer, 'updateend', ['error', 'abort'], 'Audio append', operationAbort.signal);
    try { fn(); await pending; } catch (error) { operationAbort.abort(); void pending.catch(() => {}); throw error; }
    finally { abort.signal.removeEventListener('abort', cancel); }
  };
  const fail = (error: unknown) => { if (!closed && state !== 'error') { intent = false; invalidatePlay(); abort.abort(); if (ownsElement()) { try { element.pause(); } catch (pauseError) { observerError ??= String(pauseError); } } set('error', error instanceof Error ? error.message : String(error)); } };
  const nativeError = () => { if (ownsElement()) fail(Error(`Native audio error ${element.error?.code ?? 'unknown'}`)); };
  const nativeEnded = () => { if (!closed && ownsElement() && state !== 'error') { intent = false; invalidatePlay(); set('ended'); } };
  element.addEventListener('error', nativeError); element.addEventListener('ended', nativeEnded); element.disableRemotePlayback = true;
  const append = (kind: 'init'|'media', index: number, bytes: Uint8Array): Promise<void> => {
    if (closed || !ownsSession() || ending || state === 'error') return Promise.reject(Error('Audio is closed, ending or failed'));
    if (!Number.isSafeInteger(index) || index < 0 || !(bytes instanceof Uint8Array) || !bytes.length || bytes.length > MAX_OBJECT || queuedBytes + bytes.length > MAX_QUEUE) return Promise.reject(Error('Invalid or oversized audio object'));
    const copy = bytes.slice(); queuedBytes += copy.length;
    const job = chain.then(async () => {
      if (closed || !ownsSession() || state === 'error') throw Error('Audio closed or failed');
      if (index !== sequence || (index === 0 ? kind !== 'init' : kind !== 'media')) throw Error('Unexpected audio object sequence');
      if (index === 0) {
        set('opening');
        if (closed || !ownsSession() || abort.signal.aborted) throw Error('Audio closed or superseded');
        media = new MediaSource();
        const openAbort = new AbortController();
        const cancelOpen = () => openAbort.abort();
        if (abort.signal.aborted) openAbort.abort(); else abort.signal.addEventListener('abort', cancelOpen, {once: true});
        const opened = wait(media, 'sourceopen', ['sourceclose'], 'Audio source opening', openAbort.signal);
        void opened.catch(() => {});
        url = URL.createObjectURL(media); element.src = url;
        try { if (media.readyState !== 'open') await opened; else { openAbort.abort(); await opened.catch(() => {}); } }
        finally { abort.signal.removeEventListener('abort', cancelOpen); }
        if (closed || !ownsElement()) throw Error('Audio closed or replaced');
        buffer = media.addSourceBuffer(mime); buffer.mode = 'segments';
      }
      if (rolling && kind === 'media' && buffer?.buffered.length) {
        const cutoff=element.currentTime-rolling.retainSeconds;
        if (cutoff>0 && buffer.buffered.start(0)<cutoff) await update(()=>buffer!.remove(0,cutoff));
        if (closed || !ownsElement()) throw Error('Audio closed or replaced');
        if (!firstMedia && buffer.buffered.length && buffer.buffered.end(buffer.buffered.length-1)-element.currentTime>rolling.maxForwardSeconds) throw Error('Audio forward buffer limit exceeded; rejoin live');
      }
      await update(() => buffer!.appendBuffer(copy));
      if (closed || !ownsElement()) throw Error('Audio closed or replaced');
      if (rolling && kind === 'media') {
        if (firstMedia && buffer!.buffered.length && element.currentTime<buffer!.buffered.start(0)) element.currentTime=buffer!.buffered.start(0);
        firstMedia=false;
        if (buffer!.buffered.length && buffer!.buffered.end(buffer!.buffered.length-1)-element.currentTime>rolling.maxForwardSeconds) throw Error('Audio forward buffer limit exceeded; rejoin live');
      }
      sequence=index===0?(rolling?.firstMediaSequence??1):index+1; if (state === 'opening') set('ready'); else emit();
    });
    chain = job.catch(fail);
    return job.finally(() => { queuedBytes -= copy.length; });
  };
  const playImpl = async () => {
    // A requested MediaSource EOS still permits playback of its retained tail.
    // Native ended remains authoritative: never implicitly replay that tail.
    if (closed || element.ended || state === 'error' || state === 'ended' || !ownsElement()) throw Error('Audio cannot play');
    if(outstandingNativePlay.has(element))throw Error('Previous native audio play is still pending');
    invalidatePlay(); const attempt = epoch; intent = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cancelled = new Promise<'cancelled'>(resolve => { cancelPlay = () => resolve('cancelled'); });
    const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(Error('Audio play timed out')), TIMEOUT); });
    try {
      const native = Promise.resolve(element.play());
      // Track the raw native promise and its late-resolution handling, not just the cancellation race.
      const completion=native.then(() => { if (attempt !== epoch && !intent && ownsElement()) { try { element.pause(); } catch (error) { fail(error); } } }, () => {});
      outstandingNativePlay.set(element,completion);
      void trackPlay(completion).then(()=>{if(outstandingNativePlay.get(element)===completion)outstandingNativePlay.delete(element)});
      const result = await Promise.race([native.then(() => 'played' as const), cancelled, timeout]);
      if (result === 'played' && !closed && ownsElement() && epoch === attempt && intent) set('playing');
    } catch (error) {
      if (closed || !ownsElement() || epoch !== attempt || !intent) return;
      intent = false; invalidatePlay(); if (ownsElement()) { try { element.pause(); } catch (pauseError) { observerError ??= String(pauseError); } }
      set('blocked', error instanceof Error ? error.message : String(error)); throw error;
    } finally { if (timer) clearTimeout(timer); if (attempt === epoch) cancelPlay = undefined; }
  };
  let activePlay: {epoch: number; promise: Promise<void>} | undefined;
  const play = () => {
    if (activePlay && activePlay.epoch === epoch && intent && !closed && !element.ended && state !== 'error' && state !== 'ended' && ownsElement()) return activePlay.promise;
    const previousEpoch = epoch;
    const promise = trackPlay(playImpl());
    if (epoch !== previousEpoch && intent && !closed && ownsElement()) {
      const entry = {epoch, promise}; activePlay = entry;
      void promise.then(() => { if (activePlay === entry) activePlay = undefined; }, () => { if (activePlay === entry) activePlay = undefined; });
    }
    return promise;
  };
  const pause = () => { if (closed || !ownsSession() || (url && !ownsElement())) return; intent = false; invalidatePlay(); if (ownsElement()) element.pause(); if (state !== 'error' && state !== 'ended') set('paused'); };
  const end = () => { if (closed || ending || state === 'error') return; ending = true; void chain.then(() => { if (closed || state === 'error' || state === 'ended' || element.ended || !ownsElement()) return; if (media?.readyState === 'open' && !buffer?.updating) media.endOfStream(); if ((state as NativeAudioState) !== 'ended' && !element.ended) set('ending'); }).catch(fail); };
  const close = (): Promise<void> => {
    if (closing) return closing;
    if (closed) return Promise.resolve(); // Reentrant callback while synchronous cleanup is in progress.
    closed = true; intent = false; invalidatePlay(); state = 'closed'; abort.abort();
    const errors: unknown[] = [];
    const attempt = (action: () => void) => { try { action(); } catch (error) { errors.push(error); } };
    attempt(() => element.removeEventListener('error', nativeError));
    attempt(() => element.removeEventListener('ended', nativeEnded));
    const owned = ownsElement(), ownedUrl = url;
    if (owned && ownsElement()) attempt(() => element.pause());
    attempt(() => { if (buffer?.updating) buffer.abort(); });
    if (owned && ownsElement()) attempt(() => element.removeAttribute('src'));
    // A callback triggered by a native operation may install a replacement. Never load it.
    if (owned && ownsSession() && (!element.src || element.src === ownedUrl)) attempt(() => element.load());
    if (ownedUrl) attempt(() => URL.revokeObjectURL(ownedUrl));
    url = undefined;
    if (owned && ownsSession() && !superseded) notify();
    if (ownsSession()) owners.delete(element);
    closing = (async () => {
      try { await chain; } catch (error) { errors.push(error); }
      if (observerError) errors.push(Error(`Audio observer: ${observerError}`));
      if (errors.length) throw new AggregateError(errors, 'Audio cleanup failed');
    })();
    return closing;
  };
  const previous = owners.get(element);
  previous?.supersede();
  owners.set(element, token);
  const whenSettled=async()=>{while(playOperations.size)await Promise.allSettled([...playOperations]);if(closing)await closing;return {pendingOperations:playOperations.size,verified:true};};
  return {append, play, pause, end, close, snapshot,whenSettled, ownsElement};
}
