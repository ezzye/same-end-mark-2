import {StreamingAudioRemux} from './experimental-audio';
import {signHeadV2} from './authority-v2';
import {validateWelcomeCapacityV2} from '../protocol-v2.mjs';
import type {AudioTimebase} from './audio-mp4-timing';
import type {MediaInput, MuxedTimingObject} from './contracts';
import type {LiveHeadV2, ObjectDescriptorV2, TrackHeadV2, TrackV2} from './contracts-v2';
import type {PeerEngineV2, MediaInputV2} from './peer-engine-v2';

interface SourceOptions {
  engine: PeerEngineV2;
  roomId: string;
  sourceKey: string;
  privateKey: CryptoKey;
  epochId: string;
  roomExpiresAtMs: number;
  iceServers: RTCIceServer[];
  signal: AbortSignal;
  isCurrent: () => boolean;
  sendHead: (head: LiveHeadV2) => void;
  onError: (error: Error) => void;
}

const AUDIO_MIME = 'audio/mp4; codecs="mp4a.40.2"';
const MAX_PENDING_BYTES = 32 * 1024 * 1024;
const WINDOW_OBJECTS = 32;
type TrackState = {map?: AudioTimebase; init?: ObjectDescriptorV2; media: ObjectDescriptorV2[]; state: TrackHeadV2['state']; error: string|null};
const emptyTrack = (): TrackState => ({media: [], state: 'running', error: null});

/** Joins source bytes with inspected timing before signing any live descriptor. */
export function createIndependentSource(options: SourceOptions) {
  const tracks = {audio: emptyTrack(), muxed: emptyTrack()};
  const pendingMuxed = new Map<number, MediaInput>();
  let pendingBytes = 0, disposed = false, sequence = 0;
  let pendingHeads = 0, observerError = '';
  let firstError: Error|undefined;
  let finalization: Promise<void>|undefined, discardedUnadvertised = 0;
  const cancellation = new AbortController();
  let headChain = Promise.resolve();
  let initBytes: MediaInput|undefined, audioConfig = '';
  let muxedTerminalAudioOnly = false;
  let readyDone = false, resolveReady!: () => void, rejectReady!: (error: Error) => void;
  const ready = new Promise<void>((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
  void ready.catch(() => {});
  const assertCurrent = () => {
    if (disposed || options.signal.aborted || !options.isCurrent()) throw new DOMException('Share cancelled', 'AbortError');
  };
  const reportError = (error: unknown) => {
    if (disposed || options.signal.aborted || !options.isCurrent()) return;
    // Finalization can expose consequences of the original failure. Preserve
    // that first cause instead of replacing it with a terminal-state error.
    if (firstError) return;
    const reason = error instanceof Error ? error : Error(String(error));
    firstError = reason;
    if (!readyDone) { readyDone = true; rejectReady(reason); }
    try { options.onError(reason); } catch (error) { observerError ||= error instanceof Error ? error.message : String(error); }
  };
  const trackHead = (track: TrackV2): TrackHeadV2|undefined => {
    const value = tracks[track];
    if (!value.init || !value.map) return;
    return {
      state: value.state, error: value.error,
      mime: value.init.mime, codecConfigId: value.init.codecConfigId,
      map: {...value.map}, init: {...value.init}, media: value.media.map(object => ({...object})),
    };
  };
  const signWithinDeadline = async (head: Omit<LiveHeadV2, 'signature'>) => {
    let timer: ReturnType<typeof setTimeout>|undefined;
    let abort = () => {};
    const cancelled = new Promise<never>((_, reject) => {
      abort = () => reject(new DOMException('Share cancelled', 'AbortError'));
      cancellation.signal.addEventListener('abort', abort, {once: true});
      options.signal.addEventListener('abort', abort, {once: true});
      if (cancellation.signal.aborted || options.signal.aborted) abort();
      timer = setTimeout(() => reject(Error('Source metadata signing timed out')), 5000);
    });
    try { return await Promise.race([signHeadV2(head, options.privateKey), cancelled]); }
    finally { clearTimeout(timer); cancellation.signal.removeEventListener('abort', abort); options.signal.removeEventListener('abort', abort); }
  };
  const publish = async () => {
    assertCurrent();
    if (pendingHeads >= 8) throw Error('Source metadata queue exceeded');
    pendingHeads++;
    const work = headChain.then(async () => {
      assertCurrent();
      const audio = trackHead('audio'), muxed = trackHead('muxed');
      if (!audio || !muxed) return;
      const now = Date.now();
      const head = await signWithinDeadline({
        version: 'semk2-pilot/2', roomId: options.roomId, sourceKey: options.sourceKey,
        epochId: options.epochId, sequence: sequence++, issuedAtMs: now,
        expiresAtMs: Math.min(now + 45000, options.roomExpiresAtMs), tracks: {audio, muxed},
      });
      assertCurrent();
      validateWelcomeCapacityV2(head, options.roomId, options.sourceKey, options.roomExpiresAtMs, options.iceServers);
      options.sendHead(head);
      if (!readyDone && audio.media.length && muxed.media.length) { readyDone = true; resolveReady(); }
    });
    // A failed head is observable, and cannot permanently poison later cleanup.
    headChain = work.catch(() => {});
    try { await work; } finally { pendingHeads--; }
  };
  const record = async (input: MediaInputV2, mapping: AudioTimebase) => {
    assertCurrent();
    const value = tracks[input.track];
    if (value.state !== 'running') throw Error('Source track is already terminal');
    if (value.map && JSON.stringify(value.map) !== JSON.stringify(mapping)) throw Error('Source time mapping changed');
    const descriptor = await options.engine.put(input);
    assertCurrent();
    if (value.state !== 'running') throw Error('Source track became terminal during object storage');
    value.map ??= {...mapping};
    if (input.kind === 'init') {
      if (value.init) throw Error('Source init was repeated');
      value.init = descriptor;
    } else {
      const previous = value.media.at(-1);
      if (!value.init || (previous && input.sequence !== previous.sequence + 1)) throw Error('Source media sequence gap');
      value.media.push(descriptor);
      if (value.media.length > WINDOW_OBJECTS) value.media.splice(0, value.media.length - WINDOW_OBJECTS);
    }
    await publish();
  };
  const audio = new StreamingAudioRemux({onObject: async object => {
    assertCurrent();
    if (object.kind === 'init') {
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', object.bytes as BufferSource));
      assertCurrent();
      audioConfig = 'aac-lc-' + Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
    }
    const fragment = object.fragment;
    if (object.kind === 'media' && !fragment) throw Error('Audio fragment timing is unavailable');
    const startTicks = fragment?.startTicks ?? 0, durationTicks = fragment?.durationTicks ?? 0;
    await record({
      kind: object.kind, track: 'audio', sequence: object.sequence, bytes: object.bytes,
      mime: AUDIO_MIME, codecConfigId: audioConfig,
      startTicks, durationTicks,
      mediaStartMs: Math.max(0, Math.round(startTicks / object.mapping.timescale * 1000)),
      durationMs: object.kind === 'init' ? 0 : Math.max(1, Math.ceil(durationTicks / object.mapping.timescale * 1000)),
    }, object.mapping);
  }});
  const onMuxedObject = async (object: MediaInput) => {
    assertCurrent();
    if (tracks.muxed.state !== 'running' || muxedTerminalAudioOnly) throw Error('Picture production is terminal');
    if (object.track !== 'muxed' || pendingMuxed.has(object.sequence) ||
        pendingMuxed.size >= 32 || pendingBytes + object.bytes.length > MAX_PENDING_BYTES) throw Error('Pending picture timing queue exceeded');
    const owned = {...object, bytes: object.bytes.slice()};
    pendingBytes += owned.bytes.length;
    pendingMuxed.set(owned.sequence, owned);
    if (owned.kind === 'init') initBytes = owned;
  };
  const onMuxedTimingObject = async (timing: MuxedTimingObject) => {
    assertCurrent();
    if (muxedTerminalAudioOnly || tracks.muxed.state !== 'running') throw Error('Picture production is terminal');
    const object = pendingMuxed.get(timing.sequence);
    if (!object || object.kind !== 'media' || (!tracks.muxed.init && !initBytes)) throw Error('Picture bytes and inspected timing do not match');
    if (!tracks.muxed.init) {
      const initial = initBytes!;
      await record({...initial, track: 'muxed', startTicks: 0, durationTicks: 0}, timing.mapping);
      assertCurrent();
      pendingMuxed.delete(initial.sequence); pendingBytes -= initial.bytes.length;
      initBytes = undefined;
    }
    await record({...object, track: 'muxed', ...timing.fragment}, timing.mapping);
    assertCurrent();
    pendingMuxed.delete(object.sequence); pendingBytes -= object.bytes.length;
  };
  // The publisher calls this only after it has validated the final AAC-only
  // fragment and completed native finalization. It must never enter a head.
  const onMuxedTerminalAudioOnly = async (sequence: number) => {
    assertCurrent();
    const object = pendingMuxed.get(sequence), last = tracks.muxed.media.at(-1);
    if (muxedTerminalAudioOnly || tracks.muxed.state !== 'running' || !last ||
        pendingMuxed.size !== 1 || !object || object.kind !== 'media' || sequence !== last.sequence + 1)
      throw Error('Invalid terminal audio-only picture object');
    muxedTerminalAudioOnly = true;
    pendingMuxed.delete(sequence); pendingBytes -= object.bytes.length;
    discardedUnadvertised++;
  };
  const failTrack = async (track: TrackV2, error: unknown) => {
    if (disposed || options.signal.aborted || !options.isCurrent()) return;
    if (tracks[track].state !== 'running') return;
    tracks[track].state = 'error'; tracks[track].error = track === 'audio' ? 'Sound production stopped' : 'Picture production stopped';
    reportError(error);
    await publish();
  };
  return {
    audio, ready, onMuxedObject, onMuxedTimingObject, onMuxedTerminalAudioOnly,
    onMuxedTimingError: (error: Error) => { void failTrack('muxed', error).catch(reportError); },
    heartbeat: async () => {
      const status = audio.status();
      if (status.state === 'failed' && tracks.audio.state === 'running') await failTrack('audio', Error(status.detail || 'Sound production stopped'));
      await publish();
    },
    finish: (ending: {videoState?: 'inactive'|'finished'|'failed'|'cancelled'; captureEnded?: boolean} = {}) => {
      if (finalization) return finalization;
      finalization = (async () => {
        assertCurrent();
        const status = await audio.whenSettled();
        assertCurrent();
        const videoState = ending.videoState ?? 'finished';
        const soundEnded = status.state === 'finished' || (ending.captureEnded === true && status.state === 'cancelled');
        const pictureEnded = (videoState === 'finished' && !pendingMuxed.size) || (ending.captureEnded === true && videoState === 'cancelled');
        for (const track of ['audio', 'muxed'] as TrackV2[]) {
          if (tracks[track].state !== 'running') continue;
          const normal = track === 'audio' ? soundEnded : pictureEnded;
          tracks[track].state = normal ? 'ended' : 'error';
          tracks[track].error = normal ? null : track === 'audio' ? 'Sound production stopped' : 'Picture production stopped';
        }
        // Abrupt capture end can cancel inspection of buffered, unadvertised bytes.
        // Final heads contain only objects whose storage/timing already completed.
        discardedUnadvertised += pendingMuxed.size;
        pendingMuxed.clear(); pendingBytes = 0; initBytes = undefined;
        if (!soundEnded || !pictureEnded) reportError(Error('The source could not finish both tracks normally'));
        await publish();
        if (!readyDone) { readyDone = true; rejectReady(Error('The cast ended before both tracks were ready')); }
      })();
      return finalization;
    },
    close: () => {
      if (disposed) return;
      disposed = true; cancellation.abort(); audio.cancel(); pendingMuxed.clear(); pendingBytes = 0; initBytes = undefined;
      if (!readyDone) { readyDone = true; rejectReady(new DOMException('Share cancelled', 'AbortError')); }
    },
    stats: () => ({pendingBytes, pendingHeads, observerError, discardedUnadvertised, pendingObjects: pendingMuxed.size, audioObjects: tracks.audio.media.length, muxedObjects: tracks.muxed.media.length}),
  };
}
