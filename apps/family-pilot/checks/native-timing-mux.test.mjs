import test from 'node:test';import assert from 'node:assert/strict';
import {Output,Mp4OutputFormat,BufferTarget,EncodedVideoPacketSource,EncodedAudioPacketSource,EncodedPacket,Input,BufferSource,ALL_FORMATS,EncodedPacketSink} from 'mediabunny';
test('variable timing preserves sub-40ms video positions and audio alignment in actual MP4',async()=>{
 const target=new BufferTarget(),out=new Output({format:new Mp4OutputFormat({fastStart:'in-memory'}),target});
 const v=new EncodedVideoPacketSource('avc'),a=new EncodedAudioPacketSource('aac');out.addVideoTrack(v,{});out.addAudioTrack(a);await out.start();
 const vm={decoderConfig:{codec:'avc1.64000c',codedWidth:64,codedHeight:64,description:new Uint8Array([1,100,0,12,255,225,0,3,103,100,0,1,0,2,104,0])}},am={decoderConfig:{codec:'mp4a.40.2',sampleRate:48000,numberOfChannels:2,description:new Uint8Array([0x11,0x90])}};
 const times=[0,.016,.033,.05,.066,.1];for(let i=0;i<times.length;i++){
 await v.add(new EncodedPacket(new Uint8Array([1,2,3]),'key',times[i],.016,i),i===0?vm:undefined);
 await a.add(new EncodedPacket(new Uint8Array([4,5,6]),'key',times[i],.016,i),i===0?am:undefined);
 }await out.finalize();
 const input=new Input({source:new BufferSource(target.buffer),formats:ALL_FORMATS});const vt=await input.getPrimaryVideoTrack(),at=await input.getPrimaryAudioTrack();assert(vt&&at);
 const video=[],audio=[];for await(const packet of new EncodedPacketSink(vt).packets())video.push(packet.timestamp);for await(const packet of new EncodedPacketSink(at).packets())audio.push(packet.timestamp);
 assert.equal(video.length,times.length);assert.equal(audio.length,times.length);for(let i=0;i<times.length;i++){assert(Math.abs(video[i]-times[i])<.001,`${i}: ${video[i]} vs ${times[i]}`);assert(Math.abs(video[i]-audio[i])<.001)}await input.dispose();
});
