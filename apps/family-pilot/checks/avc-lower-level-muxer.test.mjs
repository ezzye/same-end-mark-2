// Structural muxer contract with synthetic packet data; not a decoder test.
import test from 'node:test';import assert from 'node:assert/strict';
import {Output,Mp4OutputFormat,BufferTarget,EncodedVideoPacketSource,EncodedPacket} from 'mediabunny';
test('pinned muxer preserves lower-level AVCC description with the configured MIME',async()=>{
 const description=new Uint8Array([1,100,0,11,255,225,0,3,103,100,0,1,0,2,104,0]);let init;
 const source=new EncodedVideoPacketSource('avc'),out=new Output({format:new Mp4OutputFormat({fastStart:'fragmented',onMoov:b=>init=b.slice()}),target:new BufferTarget()});out.addVideoTrack(source,{frameRate:20});await out.start();
 await source.add(new EncodedPacket(new Uint8Array([0,0,0,1,101]),'key',0,.05,0),{decoderConfig:{codec:'avc1.64000c',codedWidth:160,codedHeight:90,description}});
 await source.add(new EncodedPacket(new Uint8Array([0,0,0,1,65]),'delta',.05,.05,1));await out.finalize();
 const bytes=Buffer.from(init),offset=bytes.indexOf(Buffer.from('avcC'));assert(offset>0);const length=bytes.readUInt32BE(offset-4);assert.deepEqual(bytes.subarray(offset+4,offset-4+length),Buffer.from(description));assert.match(await out.getMimeType(),/avc1\.64000c/);
});
