import assert from 'node:assert/strict';
import {build} from 'esbuild';
const b=await build({entryPoints:['src/video-mp4-timing.ts'],bundle:true,write:false,platform:'node',format:'esm'});
const {MuxedVideoMp4Timing,verifyVideoSamplePts}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
const u=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b;},i=n=>{const b=Buffer.alloc(4);b.writeInt32BE(n);return b;};
const box=(name,...parts)=>{const b=Buffer.concat(parts);return Buffer.concat([u(b.length+8),Buffer.from(name),b]);},full=(name,flags,...parts)=>box(name,Buffer.from([0,(flags>>16)&255,(flags>>8)&255,flags&255]),...parts);
const trak=(id,type,scale,editDuration=undefined)=>box('trak',full('tkhd',0,u(0),u(0),u(id)),...(editDuration===undefined?[]:[box('edts',full('elst',0,u(1),u(editDuration),i(0),Buffer.from([0,1,0,0])))]),box('mdia',full('mdhd',0,u(0),u(0),u(scale)),full('hdlr',0,u(0),Buffer.from(type))));
const init=(duration=undefined)=>new Uint8Array(Buffer.concat([box('ftyp',Buffer.from('isom')),box('moov',full('mvhd',0,u(0),u(0),u(57600),u(0)),trak(1,'vide',30,duration),trak(2,'soun',48000),box('mvex',full('trex',0,u(1),u(1),u(1)),full('trex',0,u(2),u(1),u(1024))))]));
const fragment=()=>new Uint8Array(Buffer.concat([box('moof',box('traf',full('tfhd',0,u(1)),full('tfdt',0,u(0)),full('trun',0,u(2))),box('traf',full('tfhd',0,u(2)),full('tfdt',0,u(0)),full('trun',0,u(2)))),box('mdat',Buffer.from([1]))]));
const m=new MuxedVideoMp4Timing(init(),.0123456784),r=m.inspect(fragment());assert.equal(r.mapping.commonTimescale,1e9);assert.equal(r.mapping.firstCommonTicks,12345678);assert.equal(r.mapping.timescale,30);assert.deepEqual(r.fragment,{startTicks:0,durationTicks:2});assert.equal(r.samples.length,2);
assert.doesNotThrow(()=>verifyVideoSamplePts(r.mapping,r.samples,[{timestamp:.0123456784,duration:1/30},{timestamp:.0123456784+1/30,duration:1/30}]));
assert.throws(()=>verifyVideoSamplePts(r.mapping,r.samples,[{timestamp:.0123456784,duration:1/30},{timestamp:.5,duration:1/30}]),/timing disagree/);
assert.doesNotThrow(()=>verifyVideoSamplePts(r.mapping,r.samples,[{timestamp:.0123456784,duration:0},{timestamp:.0123456784+1/30,duration:1/30}]));
assert.throws(()=>new MuxedVideoMp4Timing(init(1),0),/finite video edit/);assert.throws(()=>m.inspect(new Uint8Array([0,0,0,8,109,111,111,102])),/mdat|traf/);

// Stored MP4 durations are decode deltas, not packet duration hints. This includes
// a reordered PTS sequence and an independently encoded final-sample duration.
const exactMap={timescale:1000,firstPtsTicks:0,firstCommonTicks:0,commonTimescale:1e9,editMediaTimeTicks:0,movieTimescale:1000};
const samples=[{ptsTicks:0,durationTicks:40},{ptsTicks:80,durationTicks:40},{ptsTicks:40,durationTicks:25}];
const packets=[{timestamp:0,duration:.033},{timestamp:.08,duration:.033},{timestamp:.04,duration:.033}];
assert.doesNotThrow(()=>verifyVideoSamplePts(exactMap,samples,packets));
assert.throws(()=>verifyVideoSamplePts(exactMap,samples,packets.slice(0,2)),/lack source packets/);
assert.throws(()=>verifyVideoSamplePts(exactMap,samples,[packets[0],packets[0],packets[2]]),/timing disagree/);
assert.throws(()=>verifyVideoSamplePts(exactMap,samples,[packets[0],{...packets[1],timestamp:.09},packets[2]]),/timing disagree/);
const videoFragment=(durations,offsets=durations.map(()=>0),base=0)=>{
  const records=durations.flatMap((duration,n)=>[u(duration),i(offsets[n])]);
  const run=box('trun',Buffer.from([1,0,9,0]),u(durations.length),...records);
  return new Uint8Array(Buffer.concat([box('moof',box('traf',full('tfhd',0,u(1)),(base>0xffffffff?box('tfdt',Buffer.from([1,0,0,0]),Buffer.from([(BigInt(base)>>56n)&255n,(BigInt(base)>>48n)&255n,(BigInt(base)>>40n)&255n,(BigInt(base)>>32n)&255n,(BigInt(base)>>24n)&255n,(BigInt(base)>>16n)&255n,(BigInt(base)>>8n)&255n,BigInt(base)&255n].map(Number))):full('tfdt',0,u(base))),run)),box('mdat',Buffer.from([1]))]));
};
const inspect=bytes=>new MuxedVideoMp4Timing(init(),0).inspect(bytes);
assert.deepEqual(inspect(videoFragment([1,1,1],[0,1,-1],5)).samples,[{ptsTicks:5,durationTicks:1},{ptsTicks:7,durationTicks:1},{ptsTicks:6,durationTicks:1}]);
assert.equal(inspect(videoFragment([180])).fragment.durationTicks,180);
assert.throws(()=>inspect(videoFragment([0])),/Invalid video sample timing/);
assert.throws(()=>inspect(videoFragment([181])),/Invalid video sample timing/);
assert.throws(()=>inspect(videoFragment([100,100])),/fragment timing exceeds/);
assert.throws(()=>inspect(videoFragment([100,100],[0,-100])),/fragment timing exceeds/);
assert.throws(()=>inspect(videoFragment([1],[0],Number.MAX_SAFE_INTEGER)),/Invalid video sample timing/);
console.log('bounded muxed-video timing, PTS mapping and edit checks passed');
