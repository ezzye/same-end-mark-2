// Generated AAC only; this is not physical sound or peer-delivery evidence.
import {StreamingAudioRemux} from '../../src/experimental-audio';
import {AudioSample,AudioSampleSource,BufferTarget,Mp4OutputFormat,Output,Input,BufferSource,ALL_FORMATS,EncodedPacketSink} from 'mediabunny';
import type {StreamingAudioObject} from '../../src/experimental-audio';
const concat=(parts:Uint8Array[])=>{const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let at=0;for(const p of parts){out.set(p,at);at+=p.length;}return out;};
(window as any).runStreamingAudioCase=async(rate:number,offset:number)=>{
  const delivered:StreamingAudioObject[]=[],packets:{timestamp:number;duration:number}[]=[];
  const remux=new StreamingAudioRemux({onObject:async object=>{delivered.push(object);}});await remux.start();
  const source=new AudioSampleSource({codec:'aac',bitrate:64000,onEncodedPacket:(p,m)=>{packets.push({timestamp:p.timestamp,duration:p.duration});if(!remux.tap(p,m))throw Error('Streaming AAC tap rejected');}});
  const output=new Output({format:new Mp4OutputFormat({fastStart:'fragmented',minimumFragmentDuration:.5}),target:new BufferTarget()});output.addAudioTrack(source);
  let input:Input|undefined;
  try{
    await output.start();
    for(let n=0;n<80;n++){
      const length=rate/20,t=n/20,data=new Float32Array(length);for(let i=0;i<length;i++)data[i]=.2*Math.sin(2*Math.PI*440*(t+i/rate));
      const sample=new AudioSample({data,format:'f32',numberOfChannels:1,sampleRate:rate,timestamp:offset+t});try{await source.add(sample);}finally{sample.close();}
    }
    await output.finalize();await remux.finish();
    if(remux.status().state!=='finished')throw Error(remux.status().detail||'Streaming did not finish');
    const bytes=concat(delivered.map(x=>x.bytes));input=new Input({source:new BufferSource(bytes),formats:ALL_FORMATS});const track=await input.getPrimaryAudioTrack();if(!track)throw Error('No remuxed audio');
    const parsed:{timestamp:number;duration:number}[]=[];for await(const p of new EncodedPacketSink(track).packets())parsed.push({timestamp:p.timestamp,duration:p.duration});
    const maxDifference=Math.max(...packets.map((p,i)=>Math.abs(p.timestamp-(parsed[i]?.timestamp??Infinity))));
    return {rate,offset,status:remux.status(),objects:delivered.map(o=>({kind:o.kind,sequence:o.sequence,mapping:o.mapping,fragment:o.fragment,bytes:o.bytes.length})),packets:packets.length,parsed:parsed.length,firstPacket:packets[0],firstParsed:parsed[0],maxDifference,totalBytes:bytes.length};
  }finally{input?.dispose();if(remux.status().state==='running')remux.cancel();}
};

import {startPublisher} from '../../src/media-source';
(window as any).runMuxedTimingCase=async(hold:boolean,baseline=false)=>{
  const NativeVideoEncoder=window.VideoEncoder, trace:{event:string;at:number;state?:string;queue?:number;detail?:string}[]=[];
  const record=(event:string,encoder?:VideoEncoder,detail?:string)=>{if(trace.length<256)trace.push({event,at:performance.now(),state:encoder?.state,queue:encoder?.encodeQueueSize,detail});};
  let observed:VideoEncoder|undefined,traceTimer:ReturnType<typeof setInterval>|undefined;
  if(baseline){
    (window as any).encoderTrace=trace;
    class ObservedVideoEncoder extends NativeVideoEncoder {
      constructor(init:VideoEncoderInit){super({output:(chunk,meta)=>{record('output',observed);init.output(chunk,meta);},error:error=>{record('error',observed,error.message);init.error(error);}});observed=this;record('construct',this);}
      static isConfigSupported(config:VideoEncoderConfig){record('support-invoke',observed);const promise=NativeVideoEncoder.isConfigSupported(config);void promise.then(result=>record('support-settle',observed,String(result.supported)),error=>record('support-reject',observed,String(error)));return promise;}
      configure(config:VideoEncoderConfig){record('configure-before',this);try{super.configure(config);}finally{record('configure-after',this);}}
      encode(frame:VideoFrame,options?:VideoEncoderEncodeOptions){record('encode-before',this);try{super.encode(frame,options);}finally{record('encode-after',this);}}
      flush(){record('flush-invoke',this);const promise=super.flush();void promise.then(()=>record('flush-settle',this),error=>record('flush-reject',this,String(error)));return promise;}
      close(){record('close-before',this);try{super.close();}finally{record('close-after',this);}}
    }
    (window as any).VideoEncoder=ObservedVideoEncoder;
    traceTimer=setInterval(()=>record('sample',observed),250);
  }
  const canvas=document.createElement('canvas');canvas.width=160;canvas.height=90;const ctx=canvas.getContext('2d')!;
  let frame=0;const draw=()=>{ctx.fillStyle=frame++%2?'white':'black';ctx.fillRect(0,0,160,90);};draw();const timer=setInterval(draw,50);
  const ac=new AudioContext(),destination=ac.createMediaStreamDestination(),osc=ac.createOscillator();osc.frequency.value=440;osc.connect(destination);osc.start();await ac.resume();
  const stream=canvas.captureStream(20);stream.addTrack(destination.stream.getAudioTracks()[0]);
  const abort=new AbortController(),muxed:any[]=[],timings:any[]=[],audio:any[]=[],errors:string[]=[];let release:(()=>void)|undefined,held=0;
  const aux=new StreamingAudioRemux({onObject:async object=>{audio.push({kind:object.kind,sequence:object.sequence,mapping:object.mapping,fragment:object.fragment});}});
  let publisher:Awaited<ReturnType<typeof startPublisher>>|undefined;
  try {
    publisher=await startPublisher(stream,{signal:abort.signal,width:160,height:90,frameRate:20,videoBitrate:200000,audioBitrate:64000,fragmentSeconds:1,onState:(state,detail)=>{if(state==='error')errors.push(detail||state);},onObject:async object=>{muxed.push({kind:object.kind,sequence:object.sequence,bytes:object.bytes.length});},...(baseline?{}:{experimentalAudio:aux,onMuxedTimingObject:async (object:any)=>{timings.push(object);if(hold&&!held++){await new Promise<void>(resolve=>{release=resolve;});}},onMuxedTimingError:(error:Error)=>errors.push(error.message)})});
    await new Promise(r=>setTimeout(r,4000));const stoppedAt=performance.now();await publisher.stop();const stopMs=performance.now()-stoppedAt;if(hold&&!release)throw Error('Timing consumer was not held');release?.();const videoStatus=baseline?undefined:await publisher.muxedTimingSettled!();if(!baseline)await aux.whenSettled();publisher=undefined;
    return {baseline,hold,held,stopMs,videoStatus,audioStatus:baseline?undefined:aux.status(),muxed,timings,audio,errors};
  }finally{if(traceTimer)clearInterval(traceTimer);if(baseline)(window as any).VideoEncoder=NativeVideoEncoder;abort.abort();if(publisher)await publisher.stop().catch(()=>{});clearInterval(timer);stream.getTracks().forEach(t=>t.stop());osc.stop();await ac.close();}
};
