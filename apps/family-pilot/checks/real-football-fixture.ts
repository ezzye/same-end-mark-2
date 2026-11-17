import {qualifyClipDecode} from '../src/clip-decode-qualification';
import {repetitiveSpeech} from '../speech-concern.mjs';
import {validateClipCard, type ClipCard} from '../src/clip-contract';
import {prepareLocalTranscriber, acquireLocalSpeechLease} from '../src/local-transcriber';
import {validateProgrammePosition, type ProgrammePosition} from '../src/programme-position';
import {createLiveTranscriptPublisher} from '../src/live-transcript-publisher';
import {validateTranscript, type TranscriptEntry} from '../src/transcript-room';
import type {SpeechResult} from '../src/shared-speech-worker';
import {MuxedVideoMp4Timing} from '../src/video-mp4-timing';

const unbase64 = (value: string) => Uint8Array.from(atob(value), c => c.charCodeAt(0));

export function clipObjects(encoded: string[], durationMs: number) {
  const parts = encoded.map(unbase64);
  const timing = new MuxedVideoMp4Timing(parts[0], 0);
  const avcc = parts[0].findIndex((_, i, bytes) => bytes[i] === 97 && bytes[i+1] === 118 && bytes[i+2] === 99 && bytes[i+3] === 67 && bytes[i+4] === 1);
  if (avcc < 0) throw Error('Missing AVC configuration.');
  const codec = Array.from(parts[0].subarray(avcc + 5, avcc + 8), n => n.toString(16).padStart(2,'0')).join('');
  const mime = `video/mp4; codecs="avc1.${codec}, mp4a.40.2"`;
  const config = {track:'muxed' as const, mime, codecConfigId:'recorded-football-check'};
  return parts.map((bytes, index) => {
    if (!index) return {...config, bytes, kind:'init' as const, sequence:0, mediaStartMs:0, durationMs:0};
    const {mapping, fragment} = timing.inspect(bytes);
    const mediaStartMs = Math.round((fragment.startTicks - mapping.firstPtsTicks) * 1000 / mapping.timescale);
    const objectDurationMs = Math.round(fragment.durationTicks * 1000 / mapping.timescale);
    if (Math.abs(mediaStartMs - (index - 1) * 2000) > 60 || Math.abs(objectDurationMs - 2000) > 60 ||
        (index === parts.length - 1 && Math.abs(mediaStartMs + objectDurationMs - durationMs) > 60)) throw Error('Recorded fixture has unexpected fragment timing.');
    return {...config, bytes, kind:'media' as const, sequence:index, mediaStartMs, durationMs:objectDurationMs};
  });
}

type Window = SpeechResult & {startMs:number; endMs:number; elapsedMs:number; concern:boolean};
const state = {model:null as Awaited<ReturnType<typeof prepareLocalTranscriber>> | null, windows:[] as Window[], released:false};

async function recognize(encoded: string) {
  const bytes = unbase64(encoded);
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const samples = bytes.length / 2;
  state.model = await prepareLocalTranscriber();
  const lease = acquireLocalSpeechLease('clip');
  try {
    await lease.ready;
    // Round the number of windows up and spread the tail across them. Every
    // input sample is decoded once without padding or silently dropping a tail.
    const count = Math.ceil(samples / 160000);
    for (let i = 0; i < count; i++) {
      const start = Math.floor(i * samples / count), end = Math.floor((i + 1) * samples / count);
      const pcm = new Float32Array(end - start);
      for (let j = start; j < end; j++) pcm[j-start] = view.getInt16(2*j,true) / 32768;
      const started = performance.now();
      const result = await new Promise<SpeechResult>((resolve,reject) => lease.submit(pcm,{result:resolve,error:reject}));
      const startMs = start / 16;
      const concern = repetitiveSpeech(result.segments.map(segment => segment.text).join(' '));
      state.windows.push({...result, startMs, endMs:end / 16, elapsedMs:Math.round(performance.now()-started), concern,
        segments:result.segments.map(segment => ({...segment, startMs:segment.startMs + startMs, endMs:segment.endMs + startMs}))});
    }
  } finally {
    lease.release();
    state.released = true;
  }
  return state;
}

async function publishRecognizedWindows<T>(windows: Window[], publish: (text:string,startMs:number,endMs:number)=>Promise<T>) {
  const publisher=createLiveTranscriptPublisher();
  const records: {text:string; startMs:number; endMs:number; result:T}[]=[];
  publisher.start({current:()=>true,status:()=>{},publish:async (text,startMs,endMs)=>{
    const result=await publish(text,Math.round(startMs),Math.round(endMs));
    records.push({text,startMs:Math.round(startMs),endMs:Math.round(endMs),result});
    return result;
  }});
  let eligibleSegments=0;
  try {
    for (const window of windows) {
      if (window.omittedSegments || window.concern) continue;
      const evidence={continuity:0,startMs:window.startMs,endMs:window.endMs,omittedSegments:0};
      for (const segment of window.segments) {
        if (!segment.text.trim() || Math.round(segment.endMs)<=Math.round(segment.startMs)) continue;
        if (publisher.enqueue(segment,evidence)) eligibleSegments++;
      }
    }
    const deadline=performance.now()+18000;
    let stats=publisher.stats();
    while (stats.inFlight || stats.queuedGroups || stats.rawSegments) {
      if (performance.now()>=deadline) throw Error('Recognized words did not finish publishing.');
      await new Promise(resolve=>setTimeout(resolve,50));
      stats=publisher.stats();
    }
    return {eligibleSegments, records, stats};
  } finally { publisher.stop(); }
}

function verify(card: ClipCard, expected: {roomId:string; sourceKey:string}, position?: ProgrammePosition, entries: {entry:TranscriptEntry; position:ProgrammePosition}[] = []) {
  const {roomId,sourceKey}=expected;
  validateClipCard(card,roomId,sourceKey);
  if (!position) return entries.length===0;
  validateProgrammePosition(position,roomId,sourceKey,card);
  if (position.subject.kind!=='clip' || position.subject.id!==card.clipId || position.startMs!==0 || position.endMs!==card.durationMs) return false;
  for (const item of entries) {
    validateTranscript(item.entry,roomId,sourceKey);
    validateProgrammePosition(item.position,roomId,sourceKey,item.entry);
    if (item.position.subject.kind!=='transcript' || item.position.subject.id!==item.entry.id || item.position.recordingId!==position.recordingId ||
        item.position.startMs!==item.entry.startMs || item.position.endMs!==item.entry.endMs || item.position.endMs>position.endMs) return false;
  }
  return true;
}

if (typeof window !== 'undefined') Object.assign(window, {__realFootball:{clipObjects, qualify:async (parts:string[],durationMs:number)=>qualifyClipDecode(clipObjects(parts,durationMs),new AbortController().signal), recognize, publishRecognizedWindows, verify, speechState:() => state}});
