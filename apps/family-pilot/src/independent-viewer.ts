import {combinedDemand, createTrackFreshness} from './delivery-health';
import {verifyHeadV2} from './authority-v2';
import {validateHeadTransitionV2} from '../protocol-v2.mjs';
import canonicalize from 'canonicalize';
import {AudioMp4Timing} from './audio-mp4-timing';
import {MuxedVideoMp4Timing} from './video-mp4-timing';
import {createAudioMasterPlayout} from './audio-master-playout';
import {chooseIndependentStart} from './independent-timeline';
import {selectMediaSource, ViewingUnavailableError} from './viewing-capability';
import type {LiveHeadV2, ObjectDescriptorV2, TimelineMapV2, TrackV2} from './contracts-v2';
import type {PeerEngineV2} from './peer-engine-v2';

interface ViewerOptions {
  initialWantsPlay?: boolean;
  element: HTMLVideoElement;
  engine: PeerEngineV2;
  roomId: string;
  sourceKey: string;
  signal: AbortSignal;
  isCurrent: () => boolean;
  suppliers: () => string[];
  onState: (state: string, detail?: string) => void;
  onStats: () => void;
  onError: (error: Error) => void;
}
type Inspector = AudioMp4Timing|MuxedVideoMp4Timing;
type Lane = {busy: boolean; initialized: boolean; next?: number; ended: boolean; failed: boolean; inspector?: Inspector};
const lane = (): Lane => ({busy: false, initialized: false, ended: false, failed: false});
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/** Independent verified fetch/append workers; one blocked video request cannot own audio. */
export function createIndependentViewer(options: ViewerOptions) {
  const lanes = {audio: lane(), muxed: lane()};
  let head: LiveHeadV2|undefined, closed = false, wantsPlay = options.initialWantsPlay ?? true, starting = false;
  let playBlocked = false, playAttempt = 0;
  const demandFreshness = createTrackFreshness();
  const rememberDemand = (next:LiveHeadV2) => {
    for (const track of ['audio', 'muxed'] as TrackV2[])
      demandFreshness.observe(track, next.tracks[track].media.at(-1)?.sequence, performance.now());
  };
  let player: ReturnType<typeof createAudioMasterPlayout>|undefined;
  let acceptChain = Promise.resolve(), pendingHeads = 0, receivedObjects = 0, lastError = '', firstLaneError = false;
  const active = () => !closed && !options.signal.aborted && options.isCurrent();
  const assertActive = () => { if (!active()) throw new DOMException('Viewing cancelled', 'AbortError'); };
  const notify = (callback: () => void) => { if (active()) try { callback(); } catch (error) { if (!firstLaneError) lastError = String(error); } };
  const failLane = (track: TrackV2, error: unknown) => {
    if (!active() || lanes[track].failed) return;
    lanes[track].failed = true;
    const detail = error instanceof Error ? error.message : String(error);
    const first = !firstLaneError;
    if (first) {firstLaneError = true; lastError = detail;}
    try {player?.end(track);} catch {}
    if (first) notify(() => options.onError(Error(`${track === 'audio' ? 'Sound' : 'Picture'}: ${detail}. Use Rejoin live.`)));
  };
  const verifyFragment = (track: TrackV2, descriptor: ObjectDescriptorV2, bytes: Uint8Array) => {
    if (!head || !lanes[track].inspector) throw Error('Track timing is not initialized');
    const expected = head.tracks[track].map;
    const actual = lanes[track].inspector!.inspect(bytes);
    for (const field of ['timescale', 'movieTimescale', 'editMediaTimeTicks', 'firstCommonTicks', 'commonTimescale'] as (keyof TimelineMapV2)[]) {
      if (actual.mapping[field] !== expected[field]) throw Error('Received track timing differs from its signed mapping');
    }
    // Late join lacks the first fragment, so the signed original anchor remains
    // source-authenticated; it cannot be rediscovered from a later tfdt alone.
    if (descriptor.sequence === 1 && actual.mapping.firstPtsTicks !== expected.firstPtsTicks) throw Error('Received first timing anchor differs');
    if (actual.fragment.startTicks !== descriptor.startTicks || actual.fragment.durationTicks !== descriptor.durationTicks) throw Error('Received fragment differs from signed sample ticks');
  };
  const maybePlay = async (userRequested = false) => {
    if (!active() || !wantsPlay || (!userRequested && (starting || playBlocked)) || !player || !head) return;
    const current = player.stats();
    // Intent can remain true when the browser suspends a native element.
    // Only an explicit Play request may resume it or retry delayed picture.
    if (!userRequested && current.intent) return;
    if (!player.readyToPlay(userRequested ? 0 : 1)) return;
    const attempt = ++playAttempt;
    starting = true;
    try { await player.play(); }
    catch (error) {
      if (active() && wantsPlay && attempt === playAttempt) {
        playBlocked = true;
        notify(() => options.onState('play-blocked', 'Press Enable sound and play to begin.'));
      }
    }
    finally { if (attempt === playAttempt) starting = false; }
  };
  const fetchObject = async (descriptor: ObjectDescriptorV2) => {
    let failure: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      assertActive();
      const suppliers = options.suppliers();
      if (!suppliers.length) return;
      try {
        const bytes = await options.engine.fetch(descriptor, suppliers, options.signal);
        assertActive(); return bytes;
      } catch (error) {
        if (!active() || options.signal.aborted) throw error;
        failure = error;
        if (attempt < 2) await wait(500);
      }
    }
    throw failure || Error('No participant supplied the required object');
  };
  const runLane = async (track: TrackV2) => {
    const state = lanes[track];
    if (state.busy || state.failed || state.ended || !player || !head || !active()) return;
    state.busy = true;
    try {
      while (active() && head && player && !state.failed && !state.ended) {
        if (head.expiresAtMs < Date.now()) throw Error('Live metadata expired');
        const value = head.tracks[track];
        const descriptor = state.initialized ? value.media.find(object => object.sequence === state.next) : value.init;
        if (!descriptor) {
          if (state.next !== undefined && value.media.length && state.next < value.media[0].sequence) throw Error('Retained media has moved past your position');
          if (value.state !== 'running') {
            state.ended = true; player.end(track);
            if (value.state === 'error') throw Error(value.error || 'Source track failed');
          }
          return;
        }
        const bytes = await fetchObject(descriptor);
        if (!bytes) return;
        assertActive();
        if (descriptor.kind === 'init') {
          const map = value.map;
          state.inspector = track === 'audio' ?
            new AudioMp4Timing(bytes, map.firstCommonTicks / map.commonTimescale, map.commonTimescale) :
            new MuxedVideoMp4Timing(bytes, map.firstCommonTicks / map.commonTimescale);
        } else verifyFragment(track, descriptor, bytes);
        await player.append(descriptor, bytes);
        assertActive(); receivedObjects++;
        if (descriptor.kind === 'init') state.initialized = true;
        else state.next = descriptor.sequence + 1;
        await maybePlay();
        notify(options.onStats);
      }
    } finally { state.busy = false; }
  };
  const pump = () => {
    if (!active()) return;
    for (const track of ['audio', 'muxed'] as TrackV2[]) void runLane(track).catch(error => failLane(track, error));
    void maybePlay().catch(error => { if (active()) notify(() => options.onError(error instanceof Error ? error : Error(String(error)))); });
  };
  const acceptHead = async (input: unknown) => {
    assertActive();
    if (pendingHeads >= 8) throw Error('Received metadata queue exceeded');
    pendingHeads++;
    const operation = acceptChain.then(async () => {
      assertActive();
      // Authenticate and validate freshness before considering ordering.
      const next = await verifyHeadV2(input, options.roomId, options.sourceKey);
      assertActive();
      if (head) {
        if(next.epochId !== head.epochId)throw Error('Live metadata epoch changed');
        if(next.sequence < head.sequence)return;
        if(next.sequence === head.sequence){
          const {signature: _newSignature,...newPayload}=next;
          const {signature: _oldSignature,...oldPayload}=head;
          if(canonicalize(newPayload)!==canonicalize(oldPayload))throw Error('Conflicting live metadata sequence');
          return;
        }
        validateHeadTransitionV2(next,head);
      }
      if (!player) {
        const start = chooseIndependentStart(next);
        if (!start) {
          rememberDemand(next); head = next;
          if (next.tracks.audio.state !== 'running' || next.tracks.muxed.state !== 'running') throw Error('Cast ended before enough shared picture and sound arrived');
          return;
        }
        selectMediaSource(next.tracks.muxed.mime);
        if (typeof MediaSource === 'undefined' || !MediaSource.isTypeSupported(next.tracks.audio.mime)) {
          throw new ViewingUnavailableError('This preview needs a browser with independent native sound playback. Try another device or use the standard cast mode.');
        }
        lanes.audio.next = start.firstSequence.audio; lanes.muxed.next = start.firstSequence.muxed;
        player = createAudioMasterPlayout({
          element: options.element, audioMap: next.tracks.audio.map, videoMap: next.tracks.muxed.map,
          startCommonSeconds: start.commonSeconds, firstAudioSequence: start.firstSequence.audio,
          onState: (state, detail) => {if(state==='ended'){wantsPlay=false;playAttempt++;starting=false;playBlocked=false;}notify(() => options.onState(state, detail));}, onStats: () => notify(options.onStats),
        });
        // Preview controls are owned by this coordinator; an internal alignment
        // pause must not be interpreted as a new user pause by the legacy binder.
        options.element.controls = false;
      }
      rememberDemand(next); head = next;
      pump();
    });
    acceptChain = operation.catch(() => {});
    try { await operation; } finally { pendingHeads--; }
  };
  return {
    acceptHead, pump,
    pictureWatchSnapshot: () => {
      const value = player?.stats(), audioElement = player?.audioElement;
      const sourceRunning = !!head && head.expiresAtMs >= Date.now() &&
        head.tracks.audio.state === 'running' && head.tracks.muxed.state === 'running' &&
        demandFreshness.fresh('audio', performance.now()) && demandFreshness.fresh('muxed', performance.now());
      return {
        sourceRunning,
        eligible: !!value && !!audioElement && sourceRunning && wantsPlay && value.intent && !playBlocked &&
          !audioElement.paused && !options.element.paused && !value.audioEnded && !value.videoEnded &&
          !value.failed && !lanes.audio.failed && !lanes.muxed.failed,
        audioTime: value?.audioTime,
        presentedFrames: value?.video.presentedFrames,
      };
    },
    deliveryDemand: () => head && demandFreshness.fresh('audio',performance.now()) && demandFreshness.fresh('muxed',performance.now()) && head.expiresAtMs >= Date.now() && head.tracks.audio.state === 'running' && head.tracks.muxed.state === 'running' ? combinedDemand([head.tracks.audio.media, head.tracks.muxed.media]) : undefined,
    play: async () => { if(player?.stats().audioEnded&&player.stats().videoEnded)return; wantsPlay = true; playBlocked = false; await maybePlay(true); },
    pause: () => { wantsPlay = false; playAttempt++; starting = false; player?.pause(); },
    close: async () => { if (closed) return; closed = true; wantsPlay = false; playAttempt++; starting = false; await player?.close(); },
    audioElement: () => player?.audioElement,
    resourceStats: () => {
      const stats=player?.stats();
      return {
        player: stats ? {audio: stats.audio ? {currentTime:stats.audio.currentTime,buffered:stats.audio.buffered.map(range=>[...range]),queuedBytes:stats.audio.queuedBytes} : null,
          video: {currentTime:stats.video.currentTime,queuedBytes:stats.video.queuedBytes},audioTime:stats.audioTime,videoTime:stats.videoTime} : null,
        lanes: {
          audio: {busy:lanes.audio.busy, initialized:lanes.audio.initialized, next:lanes.audio.next ?? null, ended:lanes.audio.ended, failed:lanes.audio.failed},
          muxed: {busy:lanes.muxed.busy, initialized:lanes.muxed.initialized, next:lanes.muxed.next ?? null, ended:lanes.muxed.ended, failed:lanes.muxed.failed},
        }, pendingHeads,
      };
    },
    stats: () => {
      const value = player?.stats();
      return {...value?.video, receivedObjects, pendingHeads, lastError,
        currentTime: value?.audioCommon ?? 0, audioTime: value?.audioTime ?? 0,
        audioState: value?.audio?.state ?? 'waiting', wantsPlay, playBlocked,
        audioFailed: lanes.audio.failed, videoFailed: lanes.muxed.failed};
    },
  };
}
