// Diagnostic only: pinned Mediabunny internals are deliberately inspected here, never by the app.
// Run with node --expose-gc --max-old-space-size=768 checks/muxer-retention-benchmark.mjs RATE SECONDS finalize|cancel
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { Input, BufferSource, ALL_FORMATS, EncodedPacketSink, Output, Mp4OutputFormat, StreamTarget, EncodedVideoPacketSource, EncodedAudioPacketSource } from 'mediabunny';
const [rateArg='48000', secondsArg='5400', action='finalize', resultPath] = process.argv.slice(2);
const rate=Number(rateArg), seconds=Number(secondsArg);
assert([44100,48000].includes(rate)); assert(Number.isInteger(seconds)&&seconds>0&&seconds<=14400); assert(['finalize','cancel'].includes(action));
assert(global.gc, 'Run Node with --expose-gc');
const file=`.local/pilot/muxer-retention/fixture-${rate}.mp4`;
const input=new Input({source:new BufferSource(await readFile(file)),formats:ALL_FORMATS});
const vt=await input.getPrimaryVideoTrack(), at=await input.getPrimaryAudioTrack();
const vConfig=await vt.getDecoderConfig(), aConfig=await at.getDecoderConfig();
assert.equal(aConfig.sampleRate,rate);
const video=[], audio=[];
for await(const p of new EncodedPacketSink(vt).packets()) if(p.timestamp>=0) video.push(p);
for await(const p of new EncodedPacketSink(at).packets()) if(p.timestamp>=0 && Math.abs(p.duration-1024/rate)<0.00001) audio.push(p);
assert.equal(video.length,50); assert(audio.length>50); assert(video[0].type==='key');
let written=0, writes=0, mdatBytes=0, mdatPayload=0, mdats=0, inputBytes=0;
let target=new StreamTarget(new WritableStream({write(chunk){ written+=chunk.data.byteLength; writes++; }}));
let output=new Output({format:new Mp4OutputFormat({fastStart:'fragmented',onMdat(data){mdatBytes+=data.byteLength; const view=new DataView(data.buffer,data.byteOffset,data.byteLength); const size=view.getUint32(0); mdatPayload+=data.byteLength-(size===1?16:8); mdats++;}}),target});
let vs=new EncodedVideoPacketSource('avc'), as=new EncodedAudioPacketSource('aac');
output.addVideoTrack(vs); output.addAudioTrack(as); await output.start();
const mem=()=>{const m=process.memoryUsage();return {rss:m.rss,heapUsed:m.heapUsed,heapTotal:m.heapTotal,external:m.external,arrayBuffers:m.arrayBuffers}};
const snapshot=()=>{const withoutExplicitGC=mem();global.gc();return {withoutExplicitGC,afterExplicitGC:mem()}};
const baseline=snapshot(), started=performance.now();
const videoCount=seconds*25, audioCount=Math.ceil(seconds*rate/1024);
// Small, time-aligned batches allow both track writers to make progress while respecting backpressure.
for(let second=0;second<seconds;second++){
  const vStart=second*25, vEnd=Math.min(videoCount,(second+1)*25);
  const aStart=Math.ceil(second*rate/1024), aEnd=Math.min(audioCount,Math.ceil((second+1)*rate/1024));
  await Promise.all([
    (async()=>{for(let i=vStart;i<vEnd;i++){const p=video[i%video.length];inputBytes+=p.byteLength; await vs.add(p.clone({timestamp:i/25,duration:1/25,sequenceNumber:i}),i===0?{decoderConfig:vConfig}:undefined)}})(),
    (async()=>{for(let i=aStart;i<aEnd;i++){const p=audio[i%audio.length];inputBytes+=p.byteLength; await as.add(p.clone({timestamp:i*1024/rate,duration:1024/rate,sequenceNumber:i}),i===0?{decoderConfig:aConfig}:undefined)}})()
  ]);
  if(process.memoryUsage().rss>1024**3) throw new Error('Stopped: RSS exceeded 1 GiB');
  if(performance.now()-started>115000) throw new Error('Stopped: benchmark exceeded 115 seconds');
}
const inspect=()=>{
 const mux=output._muxer, global=mux.finalizedChunks;
 assert(Array.isArray(global)); let globalSamples=0, finalizedDataCount=0, finalizedDataBytes=0;
 for(const c of global) for(const s of c.samples){globalSamples++; if(s.data!==null){finalizedDataCount++;finalizedDataBytes+=s.data.byteLength}}
 const tracks=mux.trackDatas.map(t=>({type:t.type, finalizedChunks:t.finalizedChunks.length,finalizedSamples:t.finalizedChunks.reduce((n,c)=>n+c.samples.length,0),currentSamples:t.currentChunk?.samples.length??0,currentDataBytes:t.currentChunk?.samples.reduce((n,s)=>n+(s.data?.byteLength??0),0)??0, samplesArray:t.samples.length, sampleQueue:t.sampleQueue.length,timestampProcessingQueue:t.timestampProcessingQueue.length}));
 const trackChunks=mux.trackDatas.flatMap(t=>t.finalizedChunks); assert.equal(trackChunks.length,global.length); const chunkSet=new Set(trackChunks); assert.equal(chunkSet.size,global.length); assert(global.every(c=>chunkSet.has(c)));
 assert.equal(finalizedDataCount,0); assert.equal(finalizedDataBytes,0);
 return {globalChunks:global.length,globalSamples,finalizedDataCount,finalizedDataBytes,tracks,sharedChunkReferencesVerified:true};
};
const preMemory=snapshot(), before=inspect();
await output[action]();
const postMemory=snapshot(), after=inspect();
if(action==='finalize') {assert.equal(mdatPayload,inputBytes); assert.equal(after.globalSamples,videoCount+audioCount);}
assert(written>0 && writes>0 && mdats>0); assert(mdatPayload<=inputBytes);
const state=output.state; output=null; vs=null; as=null; target=null;
await new Promise(resolve => setImmediate(resolve));
const afterDroppingOutputReferences=snapshot();
const result={rate,seconds,action,elapsedSeconds:(performance.now()-started)/1000,fixture:{videoPackets:video.length,audioPackets:audio.length,videoCodec:vConfig.codec,audioCodec:aConfig.codec},submitted:{videoCount,audioCount,inputBytes},callbacks:{written,writes,mdatBytes,mdatPayload,mdats},baseline,preMemory,postMemory,afterDroppingOutputReferences,before,after,state,notes:['Metadata counts include references retained while Output remains reachable. Track and global chunk arrays share chunk objects; do not add counts.','Fixture packet bytes are reused; no output bytes or cloned packets are retained by this harness.','Memory reflects Node process, fixture, library and allocator; RSS is not browser/device memory. GC snapshots are process-wide and not a precise object-size measurement.','Cancellation does not finalize pending samples; payload callback equality is only expected on finalize.', 'After dropping Output, track source and target references, GC memory is a process-wide observation, not proof about all application references.']};
const text=JSON.stringify(result,null,2); if(resultPath) await writeFile(resultPath,text+'\n'); console.log(text);
