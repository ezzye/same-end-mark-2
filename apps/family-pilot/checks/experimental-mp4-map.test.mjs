// Fixture parser checks: exact sample timestamps and rejection of unsupported edits.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const b=await build({entryPoints:['checks/fixtures/experimental-mp4-map.ts'],bundle:true,write:false,platform:'node',format:'esm'});
const {mapGeneratedMp4}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b;},i32=n=>{const b=Buffer.alloc(4);b.writeInt32BE(n);return b;};
const box=(name,...parts)=>{const p=Buffer.concat(parts);return Buffer.concat([u32(p.length+8),Buffer.from(name),p]);};
const full=(name,flags,...parts)=>box(name,Buffer.from([0,(flags>>16)&255,(flags>>8)&255,flags&255]),...parts);
const mvhd=full('mvhd',0,u32(0),u32(0),u32(57600),u32(0));
const tkhd=full('tkhd',0,u32(0),u32(0),u32(1));
const mdhd=full('mdhd',0,u32(0),u32(0),u32(48000));
const hdlr=full('hdlr',0,u32(0),Buffer.from('soun'));
const init=edit=>new Uint8Array(box('moov',mvhd,box('trak',tkhd,box('edts',full('elst',0,u32(1),u32(0),i32(edit),Buffer.from([0,1,0,0]))),box('mdia',mdhd,hdlr)),box('mvex',full('trex',0,u32(1),u32(1),u32(1024)))));
const fragment=new Uint8Array(box('moof',box('traf',full('tfhd',0,u32(1)),full('tfdt',0,u32(0)),full('trun',0,u32(3)))));
const result=mapGeneratedMp4([{bytes:init(2112)},{bytes:fragment}]);
assert.equal(result.movieTimescale,57600);assert.equal(result.tracks[0].timescale,48000);assert.equal(result.tracks[0].editMediaTime,2112);
assert.equal(result.tracks[0].sampleCount,3);assert.equal(result.tracks[0].first.nativeTime,-2112/48000);assert.equal(result.tracks[0].last.nativeTime,(2048-2112)/48000);
assert.throws(()=>mapGeneratedMp4([{bytes:init(-1)},{bytes:fragment}]),/Unsupported edit/);
console.log('fixture MP4 timeline parser checks passed');
