import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {build} from 'esbuild';

const built=await build({stdin:{contents:"export * from './src/native-frame-cadence';export {remuxClipWindow} from './src/clip-window-source';"+
 "export {BlobSource,BufferTarget,EncodedAudioPacketSource,EncodedPacketSink,EncodedVideoPacketSource,Input,MP4,Mp4OutputFormat,Output} from 'mediabunny';",
 resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {captureTiming,remuxClipWindow,BlobSource,BufferTarget,EncodedAudioPacketSource,EncodedPacketSink,EncodedVideoPacketSource,
 Input,MP4,Mp4OutputFormat,Output}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));

async function fixture(){
 const bytes=execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','testsrc2=size=160x90:rate=25',
  '-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','12','-c:v','libx264','-g','50','-bf','0',
  '-sc_threshold','0','-c:a','aac','-movflags','empty_moov+default_base_moof+frag_keyframe','-f','mp4','pipe:1']);
 const file=new Input({source:new BlobSource(new Blob([bytes])),formats:[MP4]});
 async function read(track){
  const packets=[];
  for await(const p of new EncodedPacketSink(track).packets())packets.push(p);
  return {packets,decoderConfig:await track.getDecoderConfig()};
 }
 try{return {v:await read(await file.getPrimaryVideoTrack()),a:await read(await file.getPrimaryAudioTrack())}}
 finally{file.dispose()}
}

// The first video sample falls half a frame after audio starts. The
// browser represents capture times in integer microseconds.
async function record({v,a},offset,timing){
 let head,part;
 const pieces=[];
 const format=new Mp4OutputFormat({fastStart:'fragmented',minimumFragmentDuration:1.8,
  onFtyp(d){head=d.slice()},
  onMoov(d){pieces.push({mediaStartMs:0,durationMs:0,bytes:Buffer.concat([head,d])})},
  onMoof(d,_,t){part={mediaStartMs:Math.round(t*1000),bytes:d.slice()}},
  onMdat(d){
   if(pieces.length>1)pieces.at(-1).durationMs=part.mediaStartMs-pieces.at(-1).mediaStartMs;
   pieces.push({...part,bytes:Buffer.concat([part.bytes,d])});
  }});
 const out=new Output({format,target:new BufferTarget()});
 const video=new EncodedVideoPacketSource('avc'),audio=new EncodedAudioPacketSource('aac');
 out.addVideoTrack(video,timing.metadata);out.addAudioTrack(audio);await out.start();
 async function feed(source,{packets,decoderConfig}){
  try{
   for(const [i,p] of packets.entries()){
    const data=source===video?{timestamp:Math.trunc((offset+.02+i/25)*1e6)/1e6,duration:.04}:{timestamp:offset+p.timestamp};
    await source.add(p.clone(data),i===0?{decoderConfig}:undefined);
   }
  }finally{source.close()}
 }
 await Promise.all([feed(video,v),feed(audio,a)]);await out.finalize();
 assert.ok(pieces.length>=6);
 const mime='video/mp4; codecs="'+v.decoderConfig.codec+', '+a.decoderConfig.codec+'"';
 return pieces.slice(0,5).map((p,i)=>({...p,bytes:new Uint8Array(p.bytes),sequence:i,kind:i?'media':'init',track:'muxed',codecConfigId:'test',mime}));
}

test('a half-frame start offset retains real picture and sound across fragment boundaries',async()=>{
 const streams=await fixture();
 const timing=captureTiming(25,{preciseClipTiming:true});
 assert.equal(timing.sampleRate,25);
 for(const offset of [0,4058,4096]){
  const fragments=await record(streams,offset,timing);
  const cut=await remuxClipWindow(fragments,new AbortController().signal);
  assert.ok(cut.durationMs>7950&&cut.durationMs<8100);
  assert.ok(Math.abs(cut.sourceStartMs-offset*1000)<45);
  assert.ok(cut.objects[0].mime.includes('mp4a'));
 }
});

test('a fine clock leaves live and native sampling alone',()=>{
 assert.deepEqual(captureTiming(25,{}),{sampleRate:25,variableFrameTiming:false,metadata:{frameRate:25}});
 assert.deepEqual(captureTiming(25,{videoFrameTiming:'native'}),{sampleRate:null,variableFrameTiming:true,metadata:{}});
 assert.deepEqual(captureTiming(25,{preciseClipTiming:true}),{sampleRate:25,variableFrameTiming:true,metadata:{}});
});
