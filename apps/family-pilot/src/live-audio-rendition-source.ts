import {AudioSampleSource, Mp4OutputFormat, NullTarget, Output} from 'mediabunny';
import type {AudioSample, EncodedPacket} from 'mediabunny';
import {StreamingAudioRemux} from './experimental-audio';
import {monoAudioSample} from './mono-audio-sample';
import type {AudioCleanupStatus, ExperimentalAudioStatus, StreamingAudioObject} from './experimental-audio';

export const LIVE_AUDIO_RENDITION_BITRATE = 48000;

type State = 'running'|'finishing'|'finished'|'failed'|'cancelled';
export type RenditionSnapshot = {state:State; detail?:string; sampleRate?:number; queuedSamples:number; queuedBytes:number; samples:number; cleanup?:AudioCleanupStatus};
type EncoderCallbacks = {config:(config:AudioEncoderConfig)=>void; packet:(packet:EncodedPacket, metadata?:EncodedAudioChunkMetadata)=>void};
type Encoder = {start():Promise<void>; add(sample:AudioSample):Promise<void>; finish():Promise<void>; cancel():Promise<void>; state():string};
type Remux = {start():Promise<void>; tap(packet:EncodedPacket, metadata?:EncodedAudioChunkMetadata):boolean; finish():Promise<void>; cancel():void; status():ExperimentalAudioStatus; whenSettled():Promise<ExperimentalAudioStatus>; whenCleanup(waitMs?:number):Promise<AudioCleanupStatus>};
/** Injected ports exist for deterministic lifecycle checks; production uses the native implementation. */
export type RenditionRuntime = {encoder(callbacks:EncoderCallbacks):Encoder; remux(onObject:(object:StreamingAudioObject)=>Promise<void>):Remux};
export type RenditionOptions = {onObject:(object:StreamingAudioObject)=>Promise<void>; onState?:(snapshot:RenditionSnapshot)=>void; runtime?:RenditionRuntime; cleanupWaitMs?:number};
const MAX_SAMPLES=64, MAX_BYTES=2*1024*1024, MAX_AGE_MS=5000, CLOSE_MS=5000;
function deadline<T>(p:Promise<T>, ms:number):Promise<T> {return new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Audio rendition operation timed out')),ms);p.then(x=>{clearTimeout(timer);resolve(x)},e=>{clearTimeout(timer);reject(e)});});}
const nativeRuntime:RenditionRuntime = {
  encoder(callbacks) {
    const source=new AudioSampleSource({codec:'aac',bitrate:LIVE_AUDIO_RENDITION_BITRATE,onEncoderConfig:callbacks.config,onEncodedPacket:callbacks.packet});
    let cancelled=false;
    const output=new Output({format:new Mp4OutputFormat({fastStart:'fragmented'}),target:new NullTarget()});
    output.addAudioTrack(source);
    return {start:()=>output.start(),add:async sample=>{
      for(let offset=0;offset<sample.numberOfFrames;) {
        if(cancelled)return;
        const mono=monoAudioSample(sample,offset);
        try { if(cancelled)return; await source.add(mono); offset+=mono.numberOfFrames; }
        finally { mono.close(); }
      }
    },finish:()=>output.finalize(),cancel:()=>{cancelled=true;return output.cancel()},state:()=>output.state};
  },
  remux(onObject) {return new StreamingAudioRemux({onObject});}
};

type Item={sample:AudioSample;bytes:number;at:number};
/** Optional, isolated extra encoder. Input samples remain owned by the primary publisher. */
export function createLiveAudioRenditionSource(options:RenditionOptions) {
  let info:RenditionSnapshot={state:'running',queuedSamples:0,queuedBytes:0,samples:0};
  let queue:Item[]=[], inFlight:Item|undefined, worker:Promise<void>|undefined, timer:ReturnType<typeof setTimeout>|undefined;
  let started:Promise<void>, stopping:Promise<RenditionSnapshot>|undefined, encoder:Encoder|undefined, remux:Remux|undefined;
  let cleanup:Promise<RenditionSnapshot>|undefined, cleanupError:string|undefined;
  const operations=new Set<Promise<unknown>>();
  const track=<T>(p:Promise<T>, cancellation=false):Promise<T>=>{const raw=Promise.resolve(p);operations.add(raw);void raw.then(()=>operations.delete(raw),e=>{operations.delete(raw);if(cancellation)cleanupError=e instanceof Error?e.message:String(e)});return raw;};
  let resolveSettled!:(snapshot:RenditionSnapshot)=>void;
  const settled=new Promise<RenditionSnapshot>(resolve=>{resolveSettled=resolve});
  let finishConstruction!:()=>void;const construction=new Promise<void>(resolve=>{finishConstruction=resolve});
  const status=()=>({...info,...(info.cleanup?{cleanup:{...info.cleanup}}:{})});
  const notify=()=>{try{options.onState?.(status())}catch{/* An observer cannot own the encoder. */}};
  const active=()=>info.state==='running'||info.state==='finishing';
  const releaseQueued=()=>{for(const item of queue){try{item.sample.close()}catch{} info.queuedSamples--;info.queuedBytes-=item.bytes;}queue=[];};
  const cancelEncoder=()=>{try{if(encoder)void track(Promise.resolve(encoder.cancel()),true).catch(()=>{})}catch(e){cleanupError=e instanceof Error?e.message:String(e)}};
  const cancelPorts=()=>{try{remux?.cancel()}catch(e){cleanupError=e instanceof Error?e.message:String(e)} cancelEncoder();};
  const joinCleanup=()=>{if(cleanup)return cleanup;cleanup=(async()=>{
    await construction;
    const end=performance.now()+Math.max(1,Math.min(CLOSE_MS,options.cleanupWaitMs??CLOSE_MS));
    while(operations.size){const left=end-performance.now();if(left<=0)break;try{await deadline(Promise.allSettled([...operations]).then(()=>undefined),left)}catch{break}}
    let remuxCleanup:AudioCleanupStatus={verified:!remux,pendingOperations:0,outputState:remux?'unknown':'none'};
    if(remux){try{remuxCleanup=await deadline(remux.whenCleanup(Math.max(1,end-performance.now())),Math.max(1,end-performance.now()))}catch{remuxCleanup={verified:false,pendingOperations:0,outputState:'unknown',detail:'Remux cleanup did not settle'}}}
    const state=encoder?.state()??'none';
    const verified=!operations.size&&!cleanupError&&remuxCleanup.verified&&(state==='none'||state==='canceled'||state==='finalized');
    info.cleanup={verified,pendingOperations:operations.size+remuxCleanup.pendingOperations,outputState:`encoder:${state}; remux:${remuxCleanup.outputState}`,...(!verified?{detail:cleanupError??remuxCleanup.detail??'Audio rendition cleanup not verified'}:{})};
    notify();const snapshot=status();resolveSettled(snapshot);return snapshot;
  })();return cleanup;};
  const terminal=(state:'failed'|'cancelled', detail?:string)=>{if(!active())return;info.state=state;info.detail=detail;clearTimeout(timer);releaseQueued();cancelPorts();notify();void joinCleanup();};
  const fail=(error:unknown)=>terminal('failed',error instanceof Error?error.message:String(error));
  const arm=()=>{clearTimeout(timer);const item=inFlight??queue[0];if(item&&active())timer=setTimeout(()=>fail(Error('Audio rendition sample queue age exceeded')),Math.max(0,MAX_AGE_MS-(performance.now()-item.at)));};
  const pump=()=>{if(worker||!active())return;worker=track((async()=>{await started;while(active()&&queue.length){const item=queue.shift()!;inFlight=item;arm();try{await track(encoder!.add(item.sample));if(active())info.samples++;}finally{try{item.sample.close()}catch{}inFlight=undefined;info.queuedSamples--;info.queuedBytes-=item.bytes;arm();}}})().catch(fail).finally(()=>{worker=undefined;if(active()&&queue.length)pump()}));};
  try {
    const runtime=options.runtime??nativeRuntime;
    remux=runtime.remux(async object=>{if(!active())return;await track(Promise.resolve().then(()=>{if(active())return options.onObject(object)}))});
    encoder=runtime.encoder({config:config=>{try{if(!active())return;if(config.codec!=='mp4a.40.2'||config.numberOfChannels!==1||config.sampleRate!==info.sampleRate||config.bitrate!==LIVE_AUDIO_RENDITION_BITRATE)throw Error('Unexpected audio rendition encoder configuration');}catch(e){fail(e)}},packet:(packet,metadata)=>{try{if(!active())return;const config=metadata?.decoderConfig;if(config&&(config.codec!=='mp4a.40.2'||config.numberOfChannels!==1||config.sampleRate!==info.sampleRate))throw Error('Unexpected audio rendition decoder configuration');if(!remux!.tap(packet,metadata))throw Error(remux!.status().detail??'Audio rendition remux rejected packet');}catch(e){fail(e)}}});
    void remux.whenSettled().then(result=>{if(active()&&result.state!=='finished')fail(Error(result.detail??`Audio rendition remux ${result.state}`));},fail);
    started=track((async()=>{await deadline(track(remux!.start()),CLOSE_MS);if(!active())return;if(remux!.status().state!=='running')throw Error(remux!.status().detail??'Audio rendition remux failed to start');const rawStart=track(encoder!.start());
      const joinedStart=track(rawStart.then(()=>{if(!active())cancelEncoder()}));
      await deadline(joinedStart,CLOSE_MS);})());
    void started.catch(fail);
  } catch(e) {started=Promise.resolve();fail(e);}
  finally{if(!active())cancelPorts();finishConstruction();}
  const tap=(sample:AudioSample)=>{if(info.state!=='running')return;try{
    const rate=sample.sampleRate,channels=sample.numberOfChannels,frames=sample.numberOfFrames;
    if(!Number.isInteger(rate)||rate<=0||!Number.isInteger(channels)||channels<=0||!Number.isInteger(frames)||frames<=0||!Number.isFinite(sample.timestamp))throw Error('Invalid audio rendition input');
    if(info.sampleRate!==undefined&&info.sampleRate!==rate)throw Error('Audio rendition input sample rate changed');
    const bytes=frames*channels*4;if(!Number.isSafeInteger(bytes)||bytes>MAX_BYTES||info.queuedSamples+1>MAX_SAMPLES||info.queuedBytes+bytes>MAX_BYTES)throw Error('Audio rendition sample queue exceeded');
    const clone=sample.clone();info.sampleRate=rate;queue.push({sample:clone,bytes,at:performance.now()});info.queuedSamples++;info.queuedBytes+=bytes;arm();pump();
  }catch(e){fail(e)}};
  const stop=(reason:'finish'|'cancel'='finish'):Promise<RenditionSnapshot>=>{
    if(reason==='cancel'){terminal('cancelled','Audio rendition cancelled');return joinCleanup();}
    if(stopping)return stopping;
    if(info.state!=='running')return joinCleanup();
    info.state='finishing';notify();
    stopping=(async()=>{try{await deadline(started,CLOSE_MS);while(worker&&active())await deadline(worker,CLOSE_MS);if(!active())return joinCleanup();if(!info.samples)throw Error('No audio rendition samples received');await deadline(track(encoder!.finish()),CLOSE_MS);if(!active())return joinCleanup();await deadline(track(remux!.finish()),CLOSE_MS);if(!active())return joinCleanup();const result=remux!.status();if(result.state!=='finished')throw Error(result.detail??'Audio rendition remux did not finish');info.state='finished';clearTimeout(timer);notify();await joinCleanup();}catch(e){fail(e)}return joinCleanup();})();return stopping;
  };
  return {tap,stop,status,whenSettled:()=>settled};
}
