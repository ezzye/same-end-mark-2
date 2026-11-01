import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const built=await build({entryPoints:['src/terminal-aac-fragment.ts'],bundle:true,platform:'node',format:'esm',write:false});const {TerminalAacFragment}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const u=n=>{let x=Buffer.alloc(4);x.writeUInt32BE(n);return x},box=(s,...a)=>{let b=Buffer.concat(a);return Buffer.concat([u(b.length+8),Buffer.from(s),b])},full=(s,f,...a)=>box(s,Buffer.from([0,(f>>16)&255,(f>>8)&255,f&255]),...a);
const init=(oti=0x40)=>{const cfg=Buffer.from([oti,0x15,0,0,0,0,0,0,0,0,0,0,0,5,2,0x12,0x10]);const nested=Buffer.concat([Buffer.from([0,1,0,4,cfg.length]),cfg,Buffer.from([6,1,2])]);const esds=full('esds',0,Buffer.from([3,nested.length]),nested);const sample=box('mp4a',Buffer.alloc(28),esds);const trak=box('trak',full('tkhd',0,u(0),u(0),u(2)),box('mdia',full('mdhd',0,u(0),u(0),u(48000)),full('hdlr',0,u(0),Buffer.from('soun')),box('minf',box('stbl',full('stsd',0,u(1),sample)))));return new Uint8Array(box('moov',trak));};
const fragment=(id=2,size=3)=>{const run=offset=>full('trun',1,u(1),u(offset));const traf=offset=>box('traf',full('tfhd',0x020038,u(id),u(1024),u(size),u(0)),full('tfdt',0,u(0)),run(offset));let moof=box('moof',full('mfhd',0,u(1)),traf(0));moof=box('moof',full('mfhd',0,u(1)),traf(moof.length+8));return new Uint8Array(Buffer.concat([moof,box('mdat',Buffer.from([1,2,3]))]));};
test('accepts bounded exact AAC bytes and rejects wrong track/data',()=>{const p=new TerminalAacFragment(init());assert.deepEqual(p.inspect(fragment()),{trackId:2,sampleCount:1});assert.throws(()=>p.inspect(fragment(1)),/track/);assert.throws(()=>p.inspect(fragment(2,4)),/size/);assert.throws(()=>new TerminalAacFragment(init(0x6b)),/MPEG-4/);});
test('accepts bytes emitted by the pinned muxer for an AAC-only fragment',async()=>{
  const {Output,Mp4OutputFormat,BufferTarget,EncodedAudioPacketSource,EncodedPacket}=await import('mediabunny');
  let ftyp,moov,moof,fragment;const source=new EncodedAudioPacketSource('aac');
  const output=new Output({format:new Mp4OutputFormat({fastStart:'fragmented',onFtyp:b=>ftyp=b.slice(),onMoov:b=>moov=b.slice(),onMoof:b=>moof=b.slice(),onMdat:b=>fragment=new Uint8Array(Buffer.concat([moof,b]))}),target:new BufferTarget()});
  output.addAudioTrack(source);await output.start();
  const meta={decoderConfig:{codec:'mp4a.40.2',sampleRate:48000,numberOfChannels:2,description:new Uint8Array([0x11,0x90])}};
  await source.add(new EncodedPacket(new Uint8Array([1,2,3]),'key',0,1024/48000,0),meta);await source.add(new EncodedPacket(new Uint8Array([4,5,6,7]),'key',1024/48000,1024/48000,1));await output.finalize();
  const parser=new TerminalAacFragment(new Uint8Array(Buffer.concat([ftyp,moov])));assert.equal(parser.inspect(fragment).sampleCount,2);const corrupt=Buffer.from(fragment),group=corrupt.indexOf('sbgp');assert(group>0);corrupt.writeUInt32BE(999,group+16);assert.throws(()=>parser.inspect(new Uint8Array(corrupt)),/group/);
});

test('rejects duplicate tracks, malformed runs, empty data, and invalid offsets',()=>{
  const parser=new TerminalAacFragment(init()), original=Buffer.from(fragment()), moofSize=original.readUInt32BE(0), moof=original.subarray(0,moofSize), traf=moof.subarray(24), mdat=original.subarray(moofSize);
  assert.throws(()=>parser.inspect(new Uint8Array(Buffer.concat([box('moof',full('mfhd',0,u(1)),traf,traf),mdat]))),/one AAC fragment track|fragment header/);
  const offset=Buffer.from(original),trun=offset.indexOf('trun');offset.writeInt32BE(0,trun+12);assert.throws(()=>parser.inspect(new Uint8Array(offset)),/offset/);
  const empty=Buffer.from(original);empty.writeUInt32BE(0,trun+8);assert.throws(()=>parser.inspect(new Uint8Array(empty)),/count/);
  assert.throws(()=>parser.inspect(new Uint8Array(original.subarray(0,original.length-1))),/truncated/i);
  const badTime=Buffer.from(original),tfhd=badTime.indexOf('tfhd');badTime.writeUInt32BE(0,tfhd+12);assert.throws(()=>parser.inspect(new Uint8Array(badTime)),/sample/);
});
test('pinned muxer generates picture followed by a structurally valid AAC-only tail',async()=>{
  const {Output,Mp4OutputFormat,BufferTarget,EncodedVideoPacketSource,EncodedAudioPacketSource,EncodedPacket}=await import('mediabunny');
  const vb=await build({entryPoints:['src/video-mp4-timing.ts'],bundle:true,platform:'node',format:'esm',write:false});const {MuxedVideoMp4Timing}=await import('data:text/javascript;base64,'+Buffer.from(vb.outputFiles[0].contents).toString('base64'));
  let ftyp,initial,moof;const parts=[];const out=new Output({format:new Mp4OutputFormat({fastStart:'fragmented',minimumFragmentDuration:.5,onFtyp:b=>ftyp=b.slice(),onMoov:b=>initial=new Uint8Array(Buffer.concat([ftyp,b])),onMoof:b=>moof=b.slice(),onMdat:b=>parts.push(new Uint8Array(Buffer.concat([moof,b])))}),target:new BufferTarget()});
  const v=new EncodedVideoPacketSource('avc'),a=new EncodedAudioPacketSource('aac');out.addVideoTrack(v,{frameRate:20});out.addAudioTrack(a);await out.start();
  const vm={decoderConfig:{codec:'avc1.64000c',codedWidth:64,codedHeight:64,description:new Uint8Array([1,100,0,12,255,225,0])}},am={decoderConfig:{codec:'mp4a.40.2',sampleRate:48000,numberOfChannels:2,description:new Uint8Array([0x11,0x90])}};
  for(let i=0;i<10;i++){await v.add(new EncodedPacket(new Uint8Array([1,2,3]),'key',i*.05,.05,i),i===0?vm:undefined);await a.add(new EncodedPacket(new Uint8Array([4,5,6]),'key',i*.05,.05,i),i===0?am:undefined);}await v.close();
  for(let i=10;i<25;i++)await a.add(new EncodedPacket(new Uint8Array([4,5,6]),'key',i*.05,.05,i));await out.finalize();
  const video=new MuxedVideoMp4Timing(initial,0),aac=new TerminalAacFragment(initial);assert(video.hasVideo(parts[0]));assert(!video.hasVideo(parts.at(-1)));assert(aac.inspect(parts.at(-1)).sampleCount>0);
});
test('critic rejects truncated explicit-frequency AAC config',()=>{const bytes=Buffer.from(init());const pos=bytes.indexOf(Buffer.from([5,2,0x12,0x10]));assert.ok(pos>0);bytes[pos+2]=0x17;bytes[pos+3]=0x80;assert.throws(()=>new TerminalAacFragment(new Uint8Array(bytes)),/config|frequency|AAC/i);});
test('critic rejects trailing bytes in tfhd',()=>{const run=offset=>full('trun',1,u(1),u(offset));const traf=offset=>box('traf',full('tfhd',0x020038,u(2),u(1024),u(3),u(0),u(123)),full('tfdt',0,u(0)),run(offset));let moof=box('moof',full('mfhd',0,u(1)),traf(0));moof=box('moof',full('mfhd',0,u(1)),traf(moof.length+8));const bytes=new Uint8Array(Buffer.concat([moof,box('mdat',Buffer.from([1,2,3]))]));assert.throws(()=>new TerminalAacFragment(init()).inspect(bytes),/tfhd|header/i);});

test('critic rejects extra tfdt data',()=>{const run=offset=>full('trun',1,u(1),u(offset));const traf=offset=>box('traf',full('tfhd',0x020038,u(2),u(1024),u(3),u(0)),full('tfdt',0,u(0),u(123)),run(offset));let moof=box('moof',full('mfhd',0,u(1)),traf(0));moof=box('moof',full('mfhd',0,u(1)),traf(moof.length+8));const bytes=new Uint8Array(Buffer.concat([moof,box('mdat',Buffer.from([1,2,3]))]));assert.throws(()=>new TerminalAacFragment(init()).inspect(bytes),/tfdt|decode/i);});
