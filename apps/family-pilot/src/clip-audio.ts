import {AudioSampleSink, BlobSource, Input, MP4} from 'mediabunny';
import {CLIP_MAX_BYTES, type ClipCard} from './clip-contract';
import type {ClipFocus} from './clip-focus';

export type ClipAudioWindow = {startMs:number; endMs:number; pcm:Float32Array};
export type ClipAudioFocus = ClipFocus;
const RATE = 16000;
const abortError = () => new DOMException('Clip audio cancelled.', 'AbortError');

/** Fixed, non-overlapping ranges. These describe sampled audio, never the whole match. */
export function clipAudioRanges(durationMs:number, focus?:ClipAudioFocus) {
  if (!Number.isSafeInteger(durationMs) || durationMs < 1 || durationMs > 180000) throw Error('Invalid clip duration.');
  if (focus && Number.isSafeInteger(focus.startMs) && Number.isSafeInteger(focus.endMs) && focus.startMs>=0 && focus.startMs<focus.endMs && focus.endMs<=durationMs) {
    if (focus.endMs-focus.startMs>20000) return [{startMs:focus.startMs,endMs:focus.startMs+10000},{startMs:focus.endMs-10000,endMs:focus.endMs}];
    const length=Math.min(durationMs,20000);
    const startMs=Math.max(0,Math.min(durationMs-length,Math.floor((focus.startMs+focus.endMs-length)/2)));
    const split=Math.min(startMs+10000,startMs+length);
    return split===startMs+length ? [{startMs,endMs:split}] : [{startMs,endMs:split},{startMs:split,endMs:startMs+length}];
  }
  // Keep a continuous central passage for automatic clips, rather than
  // presenting disconnected opening and closing samples as one event.
  const length=Math.min(durationMs,20000);
  const startMs=Math.floor((durationMs-length)/2);
  const split=Math.min(startMs+10000,startMs+length);
  return split===startMs+length ? [{startMs,endMs:split}] : [{startMs,endMs:split},{startMs:split,endMs:startMs+length}];
}

/** Local, seeked AAC decode. No AudioContext/full-program PCM allocation or network URL. */
export async function decodeClipAudio(card:ClipCard, parts:readonly Uint8Array[], signal:AbortSignal, focus?:ClipAudioFocus):Promise<ClipAudioWindow[]> {
  if (signal.aborted) throw abortError();
  const bytes=parts.reduce((n,p)=>n+p.byteLength,0);
  if (parts.some(p=>!(p.buffer instanceof ArrayBuffer)) || parts.length!==card.objectCount || bytes!==card.totalBytes || bytes>CLIP_MAX_BYTES) throw Error('Incomplete clip audio.');
  const input=new Input({source:new BlobSource(new Blob(parts.map(p=>new Uint8Array(p.buffer as ArrayBuffer,p.byteOffset,p.byteLength)))),formats:[MP4]});
  let rejectAbort:(e:Error)=>void=()=>{};
  const interrupted=new Promise<never>((_,reject)=>{rejectAbort=reject});
  const cancel=()=>{input.dispose();rejectAbort(abortError())};
  const timer=setTimeout(cancel,15000);
  signal.addEventListener('abort',cancel,{once:true});
  const run=async()=>{
    const track=await input.getPrimaryAudioTrack();
    if (!track || !await track.canDecode()) throw Error('This clip has no locally decodable audio.');
    const sink=new AudioSampleSink(track), windows:ClipAudioWindow[]=[];
    let decoded=0;
    for (const range of clipAudioRanges(card.durationMs,focus)) {
      const count=Math.ceil((range.endMs-range.startMs)*RATE/1000);
      const pcm=new Float32Array(count), filled=new Uint8Array(count);
      let previousEnd=-Infinity,sourceSeconds=0,iterations=0,sinceYield=0;
      for await (const sample of sink.samples(range.startMs/1000,range.endMs/1000)) {
        try {
          if (signal.aborted) throw abortError();
          if (++decoded>4096 || !Number.isFinite(sample.timestamp) || sample.sampleRate<8000 || sample.sampleRate>192000 || sample.numberOfChannels<1 || sample.numberOfChannels>2 || sample.numberOfFrames<1 || sample.numberOfFrames>8192) throw Error('Clip audio exceeds decode limits.');
          if(sample.timestamp<previousEnd-2/sample.sampleRate||sample.timestamp<range.startMs/1000-0.12||sample.timestamp>range.endMs/1000)throw Error('Clip audio samples overlap or are out of range.');
          sourceSeconds+=sample.numberOfFrames/sample.sampleRate;
          if(sourceSeconds>(range.endMs-range.startMs)/1000+0.25)throw Error('Clip audio exceeds the sample work limit.');
          previousEnd=sample.timestamp+sample.numberOfFrames/sample.sampleRate;
          const channels:Float32Array[]=[];
          for(let channel=0;channel<sample.numberOfChannels;channel++) {
            const data=new Float32Array(sample.numberOfFrames);
            sample.copyTo(data,{planeIndex:channel,format:'f32-planar'});channels.push(data);
          }
          const begin=Math.max(0,Math.ceil((sample.timestamp-range.startMs/1000)*RATE));
          const end=Math.min(count,Math.ceil((sample.timestamp+sample.numberOfFrames/sample.sampleRate-range.startMs/1000)*RATE));
          for(let j=begin;j<end;j++) {
            if(++iterations>count+RATE*0.15)throw Error('Clip audio exceeds the resampling work limit.');
            const at=(range.startMs/1000+j/RATE-sample.timestamp)*sample.sampleRate;
            const a=Math.floor(at),fraction=at-a;
            if(a<0||a>=sample.numberOfFrames)continue;
            let value=0;
            for(const channel of channels)value+=channel[a]*(1-fraction)+channel[Math.min(a+1,channel.length-1)]*fraction;
            value/=channels.length;
            if(!Number.isFinite(value)||Math.abs(value)>2)throw Error('Invalid clip audio sample.');
            pcm[j]=Math.max(-1,Math.min(1,value));filled[j]=1;
          }
          // Yield between bounded AAC frames so cancellation and capture remain responsive.
          sinceYield+=Math.max(0,end-begin);
          if(sinceYield>=32768){sinceYield=0;await new Promise(resolve=>setTimeout(resolve,0));if(signal.aborted)throw abortError()}
        } finally { sample.close(); }
      }
      // Padding for AAC priming/tail is small; gaps in the body must not become invented speech.
      let missing=0,longest=0,run=0,energy=0;
      for(let i=0;i<count;i++){if(!filled[i]){missing++;run++;longest=Math.max(longest,run)}else run=0;energy+=pcm[i]*pcm[i]}
      if(missing>RATE*0.15||longest>RATE*0.12)throw Error('Clip audio contains an unsupported gap.');
      if(count>=RATE && Math.sqrt(energy/count)>=0.002)windows.push({...range,pcm});
    }
    return windows;
  };
  try { return await Promise.race([run(),interrupted]); }
  finally { clearTimeout(timer);signal.removeEventListener('abort',cancel);input.dispose(); }
}
