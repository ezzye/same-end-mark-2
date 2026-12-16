import {createNativeFrameCadence} from './native-frame-cadence';
import {TerminalAacFragment} from './terminal-aac-fragment';
import {TerminalAudioGuard} from './terminal-audio-guard';
import {trace} from './pipeline-trace';
import {selectMediaSource} from './viewing-capability';
import {MuxedVideoMp4Timing,verifyVideoSamplePts} from './video-mp4-timing';
import {fragmentMinimumSeconds} from './fragment-timing';
import {prepareVideoEncoder} from './encoder-preparation';
import {sameProgrammeConfig} from './encoder-profile';
import {abortReason, CaptureEndedError, createCaptureLifetime, selectCaptureTracks} from './capture-lifetime';
import type {CaptureLifetime} from './capture-lifetime';
import { AppendOnlyStreamTarget, MediaStreamAudioTrackSource, MediaStreamVideoTrackSource, Mp4OutputFormat, Output } from 'mediabunny';
import type {VideoEncodingConfig} from 'mediabunny';
import type { MediaInput, Publisher, PublisherOptions, MuxedTimingObject, MuxedTimingStatus } from './contracts';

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
    return {setVideoBitrate:bits=>publisher.setVideoBitrate?.(bits)??false, stop: async () => { try { await publisher.stop(); } finally {
      // Metadata callbacks may outlive stop(); keep parent cancellation wired
      // until their bounded chain settles, without holding up the caller.
      const settled = publisher.muxedTimingSettled?.();
      if (settled) void settled.then(() => activeLifetime.dispose(), () => activeLifetime.dispose());
      else activeLifetime.dispose();
    } },muxedTimingSettled:publisher.muxedTimingSettled};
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
  options.onState('starting', 'Preparing the live video encoder');
  const preparedConfig = await prepareVideoEncoder(options.signal, {width,height,frameRate,bitrate:videoBitrate,variableFrameTiming:options.videoFrameTiming==='native'});
  const videoConfig: VideoEncodingConfig = {codec: 'avc', fullCodecString: preparedConfig.codec, bitrate: videoBitrate, keyFrameInterval: fragmentSeconds, sizeChangeBehavior: 'contain', transform: {width, height, fit: 'contain', ...(options.videoFrameTiming==='native'?{process:createNativeFrameCadence(frameRate)}:{})}, onEncoderConfig: actual => {
    if(!sameProgrammeConfig(preparedConfig,actual)) throw Error('Live video encoder profile differs from preparation');
  }};
  // The audio encoder checks the first actual AudioData format. Track settings
  // can be missing or differ from the browser's audio capture path.
  if (options.signal.aborted) throw abortReason(options.signal);
  if (!audio) options.experimentalAudio?.skipNoAudio();
  const experimentalAudio = audio ? options.experimentalAudio : undefined;
  if (experimentalAudio) void experimentalAudio.start().catch(() => {});
  if (options.signal.aborted) { experimentalAudio?.cancel(); throw abortReason(options.signal); }
  let ftyp: Uint8Array | undefined, moof: {bytes: Uint8Array; timestamp: number} | undefined;
  let previous: {bytes: Uint8Array; timestamp: number; timing?: Omit<MuxedTimingObject,'sequence'>} | undefined;
  let lastEnd = 0, sequence = 0, queuedBytes = 0, error: unknown, stopping: Promise<void> | undefined;
  let output: Output;
  let muxedInit:Uint8Array|undefined;const terminalGuard=new TerminalAudioGuard();let terminalCandidate=false;
  let videoInspector:MuxedVideoMp4Timing|undefined,videoFirst:number|undefined,timingFailed=false,timingPending=0,timingChain=Promise.resolve();
  let timingDone=false,resolveTiming!:(status:MuxedTimingStatus)=>void;
  const timingSettled=new Promise<MuxedTimingStatus>(resolve=>{resolveTiming=resolve;});
  const settleTiming=(status:MuxedTimingStatus)=>{if(timingDone)return;timingDone=true;resolveTiming(status);};
  if(!options.onMuxedTimingObject)settleTiming({state:'inactive'});
  const videoPackets:{timestamp:number}[]=[];
  const timingError=(error:unknown)=>{if(timingFailed||timingDone)return;timingFailed=true;videoPackets.length=0;videoInspector=undefined;const reason=error instanceof Error?error:Error(String(error));settleTiming({state:'failed',detail:reason.message});try{options.onMuxedTimingError?.(reason);}catch{/* observer does not own the primary publisher */}};
  // stop() removes the capture abort listener before awaiting finalization, so
  // every queued observer must independently check the live session signal.
  const timingCurrent=()=>{
    if(options.signal.aborted&&!timingDone){timingFailed=true;videoPackets.length=0;videoInspector=undefined;settleTiming({state:'cancelled',detail:'Capture aborted'});}
    return !timingFailed&&!timingDone&&!options.signal.aborted;
  };
  const observerFailure=(error:unknown)=>{if(!timingCurrent())return;timingError(error);};
  const publishTiming=(object:MuxedTimingObject)=>{
    if(!options.onMuxedTimingObject||timingFailed)return;
    if(++timingPending>32){timingPending--;timingError(Error('Muxed timing queue exceeded'));return;}
    timingChain=timingChain.then(async()=>{if(!timingCurrent())return;await deadline(Promise.resolve(options.onMuxedTimingObject!(object)),5000,'Muxed timing consumer',options.signal);timingCurrent();}).catch(observerFailure).finally(()=>{timingPending--;});
  };
  const inspectVideo=(bytes:Uint8Array):Omit<MuxedTimingObject,'sequence'>|undefined=>{
    if(!options.onMuxedTimingObject||timingFailed)return;
    try{
      if(!videoInspector)throw Error('Muxed video initialization timing missing');
      if(!videoInspector.hasVideo(bytes)){if(!muxedInit)throw Error('Muxed initialization missing');new TerminalAacFragment(muxedInit).inspect(bytes);terminalGuard.observe('audio-only');terminalCandidate=true;return;}
      terminalGuard.observe('picture');const result=videoInspector.inspect(bytes),map=result.mapping;
      verifyVideoSamplePts(map,result.samples,videoPackets);
      videoPackets.splice(0,result.samples.length);return {mapping:map,fragment:result.fragment};
    }catch(error){timingError(error);return;}
  };
  let delivery = Promise.resolve();
  let resolveStartup!: () => void, rejectStartup!: (error: unknown) => void;
  const startup = new Promise<void>((resolve, reject) => { resolveStartup = resolve; rejectStartup = reject; });
  void startup.catch(() => {});
  const configId = crypto.randomUUID();
  const fail = (e: unknown) => { if (error) return; error = e; rejectStartup(e); options.onState('error', e instanceof Error ? e.message : String(e)); void stop().catch(() => {}); };
  const enqueue = (kind: 'init' | 'media', bytes: Uint8Array, start: number, duration: number, timing?:Omit<MuxedTimingObject,'sequence'>) => {
    queuedBytes += bytes.length;
    if (queuedBytes > MAX_PENDING_BYTES) throw new Error('Media delivery queue exceeded its limit.');
    const currentSequence = kind === 'init' ? 0 : ++sequence;
    trace('enqueue', {seq: currentSequence, bytes: bytes.length, mediaMs: Math.round(start * 1000)});
    delivery = delivery.then(async () => {
      if (error) throw error;
      const mime = await deadline(output.getMimeType(), DELIVERY_TIMEOUT_MS, 'Codec configuration');
      selectMediaSource(mime);
      const object: MediaInput = {kind, track: 'muxed', sequence: currentSequence, mediaStartMs: Math.max(0, Math.round(start * 1000)), durationMs: Math.max(0, Math.round(duration * 1000)), mime, codecConfigId: configId, bytes};
      await deadline(Promise.resolve(options.onObject(object)), DELIVERY_TIMEOUT_MS, 'Media delivery');
      if(timing)publishTiming({sequence:currentSequence,...timing});
      queuedBytes -= bytes.length;
      if (kind === 'init') resolveStartup();
    });
    void delivery.catch(fail);
    return currentSequence;
  };
  const format = new Mp4OutputFormat({fastStart: 'fragmented', minimumFragmentDuration: fragmentMinimumSeconds(fragmentSeconds, frameRate),
    onFtyp(data) { ftyp = box(data, 'ftyp'); },
    onMoov(data) { if (!ftyp) throw new Error('Missing ftyp before moov'); const init=concat(ftyp, box(data, 'moov')); muxedInit=init; if(options.onMuxedTimingObject&&!timingFailed){try{if(videoFirst===undefined)throw Error('Missing first video packet');videoInspector=new MuxedVideoMp4Timing(init,videoFirst);}catch(error){timingError(error);}} enqueue('init', init, 0, 0); ftyp = undefined; },
    onMoof(data, _position, timestamp) { trace('moof', {mediaMs: Math.round(timestamp * 1000), bytes: data.length}); if (moof || !Number.isFinite(timestamp)) throw new Error('Invalid fragment order'); moof = {bytes: box(data, 'moof'), timestamp}; },
    onMdat(data) {
      if (!moof) throw new Error('Missing moof before mdat');
      trace('mdat', {mediaMs: Math.round(moof.timestamp * 1000), bytes: data.length});
      const bytes=concat(moof.bytes, box(data, 'mdat'));const next = {bytes, timestamp: moof.timestamp, timing:inspectVideo(bytes)}; moof = undefined;
      if (previous) { const duration = next.timestamp - previous.timestamp; if (!(duration > 0)) throw new Error('Non-monotonic fragment timestamps'); enqueue('media', previous.bytes, previous.timestamp, duration,previous.timing); }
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
  const observeVideo=packetObserver('video-packet');let originSeen=false;const observeOrigin=()=>{if(!originSeen){originSeen=true;try{options.onMediaOrigin?.('latest')}catch{/* observer */}}};
  const v = new MediaStreamVideoTrackSource(video, {...videoConfig,
    ...(options.onVideoSample ? {onEncodedSample: sample=>{
      if(!options.signal.aborted&&!error&&!stopping)try{options.onVideoSample!(sample)}catch{/* An observer cannot interrupt encoding. */}
    }} : {}),
    onEncodedPacket: packet => { observeOrigin(); observeVideo(packet);if(options.onMuxedTimingObject&&!timingFailed){if(videoPackets.length>=512)timingError(Error('Muxed video timing queue exceeded'));else{videoFirst ??= packet.timestamp;videoPackets.push({timestamp:packet.timestamp});}} }}, {frameRate: options.videoFrameTiming === 'native' ? null : frameRate, timestampBase: 'synced-zero'});
  // Preserve the live input format. Forcing a format transform here activates
  // Mediabunny's five-second batch resampler, starving this live muxed stream.
  const observeAudio = packetObserver('audio-packet');
  const a = audio ? new MediaStreamAudioTrackSource(audio, {codec: 'aac', bitrate: audioBitrate,
    ...(options.onAudioSample ? {onEncodedSample: sample => {
      // Isolate sample lifetime and timestamp mutations from the primary encoder.
      // The observer must clone synchronously if it needs to retain this input.
      if (!options.signal.aborted && !error && !stopping) {
        let borrowed: typeof sample | undefined;
        try {
          borrowed = sample.clone();
          const result: unknown = options.onAudioSample!(borrowed);
          if (result && typeof (result as PromiseLike<unknown>).then === 'function') void Promise.resolve(result).catch(() => {});
        } catch { } finally { try { borrowed?.close(); } catch { } }
      }
    }} : {}),
    onEncoderConfig: config => trace('audio-config', {sampleRate: config.sampleRate, channels: config.numberOfChannels}), onEncodedPacket: (packet, meta) => { observeOrigin(); observeAudio(packet);
      try { options.onAudioPacket?.(packet.timestamp); } catch { /* Local diagnostics. */ }
      experimentalAudio?.tap(packet, meta); }}, {timestampBase: 'synced-zero'}) : undefined;
  output.addVideoTrack(v, options.videoFrameTiming==='native'?{}:{frameRate}); if (a) output.addAudioTrack(a);
  const abort = () => {
    if(options.onMuxedTimingObject&&!timingDone){timingFailed=true;videoPackets.length=0;videoInspector=undefined;settleTiming({state:'cancelled',detail:'Capture aborted'});}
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
        if(options.onMuxedTimingObject&&!timingFailed)terminalGuard.beginFinalization();
        await deadline(output.finalize(), 15000, 'Encoder finalization');
        if(options.onMuxedTimingObject&&!timingFailed)terminalGuard.finish(videoPackets.length);
        void experimentalAudio?.finish();
        if (moof) throw new Error('Incomplete final fragment');
        let finalSequence:number|undefined;
        if (previous) { const duration = lastEnd - previous.timestamp; if (!(duration > 0)) throw new Error(`Final fragment has no duration (end=${lastEnd}, start=${previous.timestamp})`); finalSequence=enqueue('media', previous.bytes, previous.timestamp, duration,previous.timing); previous = undefined; }
        await deadline(delivery, DELIVERY_TIMEOUT_MS, 'Final media delivery');
        if(options.onMuxedTimingObject&&!timingFailed){
          if(terminalCandidate){if(finalSequence===undefined||!options.onMuxedTerminalAudioOnly)throw Error('Terminal AAC consumer unavailable');const sequence=finalSequence;timingChain=timingChain.then(async()=>{if(!timingCurrent())return;await deadline(Promise.resolve(options.onMuxedTerminalAudioOnly!(sequence)),5000,'Terminal AAC consumer',options.signal);timingCurrent();}).catch(observerFailure);}
          if(videoPackets.length)timingError(Error('Unmatched video packets at end'));
          else void timingChain.then(()=>{if(timingCurrent())settleTiming({state:'finished'});});
        }
        options.onState('stopped');
      } catch (e) { if(options.onMuxedTimingObject&&!timingDone)timingError(e); experimentalAudio?.cancel(); if (!error) { error = e; options.onState('error', e instanceof Error ? e.message : String(e)); } try { await deadline(output.cancel(), 10000, 'Encoder cancellation'); } catch {} throw e; }
    })(); return stopping;
  };
  options.signal.addEventListener('abort', abort, {once: true});
  void v.errorPromise.catch(fail); if (a) void a.errorPromise.catch(fail);
  try {
    options.onState('starting', audio ? 'Checking captured audio and video' : 'Checking captured video');
    try{options.onMediaOrigin?.('earliest')}catch{/* observer */}
    await deadline(output.start(), 15000, 'Encoder start', options.signal);
    if (options.signal.aborted) throw abortReason(options.signal);
    await deadline(startup, 15000, 'Live encoder startup', options.signal);
    if (options.signal.aborted) throw abortReason(options.signal);
    // ADR-131: the same encoder, the same picture size and codec, a different target. The browser's encoder takes
    // a new target without starting again; Mediabunny has no call for it, so its encoder is reached directly.
    let videoTarget=videoBitrate,requestedTarget=videoBitrate,probeGeneration=0;
    const support=new Map<number,boolean|'pending'>();
    // A support probe may omit unrecognized fields. Do not silently configure a different profile.
    const preserves=(requested:unknown,reported:unknown):boolean=>{
      if(requested===undefined)return true;
      if(requested===null||typeof requested!=='object')return requested===reported;
      if(reported===null||typeof reported!=='object')return false;
      return Object.entries(requested).every(([key,value])=>preserves(value,(reported as Record<string,unknown>)[key]));
    };
    const setVideoBitrate=(bitsPerSecond:number)=>{
      try{
        if(stopping||error||!Number.isFinite(bitsPerSecond)||bitsPerSecond<50_000||bitsPerSecond>videoBitrate)return false;
        const target=Math.round(bitsPerSecond);
        if(target!==requestedTarget){requestedTarget=target;probeGeneration++;for(const [key,value] of support)if(value==='pending')support.delete(key);}
        if(target===videoTarget)return true;
        const wrapper=(v as unknown as {_encoder?:{encoder?:VideoEncoder|null;encoderConfig?:VideoEncoderConfig|null}})._encoder;
        const encoder=wrapper?.encoder,config=wrapper?.encoderConfig;
        if(!wrapper||!encoder||encoder.state!=='configured'||!config||typeof VideoEncoder?.isConfigSupported!=='function')return false;
        const next={...config,bitrate:target},checked=support.get(target);
        if(checked===undefined){
          const generation=probeGeneration;support.set(target,'pending');
          void Promise.resolve().then(()=>VideoEncoder.isConfigSupported(next)).then(result=>{
            if(stopping||error||generation!==probeGeneration||requestedTarget!==target)return;
            support.set(target,!!result.supported&&preserves(next,result.config));
          },()=>{if(generation===probeGeneration&&requestedTarget===target)support.delete(target);});
          return false;
        }
        if(checked!==true)return false;
        encoder.configure(next);wrapper.encoderConfig=next;videoTarget=target;
        return true;
      }catch{return false;}
    };
    options.onState('encoding'); return {stop,muxedTimingSettled:()=>timingSettled,setVideoBitrate};
  } catch (e) {
    cleanup(); if(options.onMuxedTimingObject&&!timingDone)timingError(e); experimentalAudio?.cancel(); rejectStartup(e);
    if (!error) { error = e; if (!(e instanceof CaptureEndedError) && !(e instanceof DOMException && e.name === 'AbortError')) options.onState('error', e instanceof Error ? e.message : String(e)); }
    // A browser operation may remain pending after cancellation. Release the
    // caller now; cancellation closes the encoder and any eventual work is
    // prevented from delivering more objects by the error guard above.
    void deadline(output.cancel(), 10000, 'Encoder cancellation').catch(() => {});
    throw e;
  }
}
