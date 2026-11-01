import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['src/audio-mp4-timing.ts'],bundle:true,write:false,platform:'node',format:'esm'});
const {AudioMp4Timing}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const u=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b;},i=n=>{const b=Buffer.alloc(4);b.writeInt32BE(n);return b;};
const box=(name,...parts)=>{const b=Buffer.concat(parts);return Buffer.concat([u(b.length+8),Buffer.from(name),b]);};
const full=(name,flags,...parts)=>box(name,Buffer.from([0,(flags>>16)&255,(flags>>8)&255,flags&255]),...parts);
function init(rate,edit,editDuration=0){return new Uint8Array(Buffer.concat([box('ftyp',Buffer.from('isom')),box('moov',full('mvhd',0,u(0),u(0),u(57600),u(0)),box('trak',full('tkhd',0,u(0),u(0),u(1)),...(edit===null?[]:[box('edts',full('elst',0,u(1),u(editDuration),i(edit),Buffer.from([0,1,0,0])))]),box('mdia',full('mdhd',0,u(0),u(0),u(rate)),full('hdlr',0,u(0),Buffer.from('soun')))),box('mvex',full('trex',0,u(1),u(1),u(1024))))]));}
function fragment(start,count=2){return new Uint8Array(Buffer.concat([box('moof',box('traf',full('tfhd',0,u(1)),full('tfdt',0,u(start)),full('trun',0,u(count)))),box('mdat',Buffer.from([1]))]));}
for(const rate of [44100,48000])for(const first of [-2112,0,2048]){
  const map=new AudioMp4Timing(init(rate,first<0?-first:null),first/rate,rate),a=map.inspect(fragment(0)),b=map.inspect(fragment(2048));
  assert.equal(a.mapping.firstCommonTicks,first);assert.equal(a.mapping.commonTimescale,rate);assert.equal(a.mapping.firstPtsTicks,0);
  assert.equal(a.mapping.editMediaTimeTicks,first<0?-first:0);assert.equal(a.fragment.durationTicks,2048);assert.equal(b.fragment.startTicks,2048);
}
assert.throws(()=>new AudioMp4Timing(init(44100,null),.000001,44100),/sample grid/);
assert.throws(()=>new AudioMp4Timing(init(48000,-1),0,48000),/Unsupported audio edit/);
assert.throws(()=>new AudioMp4Timing(init(48000,0,1),0,48000),/finite audio edit/);
const m=new AudioMp4Timing(init(48000,null),0,48000);m.inspect(fragment(0));assert.throws(()=>m.inspect(fragment(3072)),/discontinuity/);
assert.throws(()=>new AudioMp4Timing(new Uint8Array([0,0,0,20,102,116,121,112]),0,48000),/truncated|Unsupported/i);
console.log('bounded AAC MP4 timing: 44.1/48k negative, zero, positive and rejection cases passed');
