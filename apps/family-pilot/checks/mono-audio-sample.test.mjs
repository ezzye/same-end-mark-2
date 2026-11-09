import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({stdin:{contents:"export {monoAudioSample} from './src/mono-audio-sample';export {AudioSample} from 'mediabunny'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {monoAudioSample,AudioSample}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const make=(data,channels=2,format='f32',timestamp=1.25)=>new AudioSample({data:new Float32Array(data),format,sampleRate:48000,numberOfChannels:channels,numberOfFrames:data.length/channels,timestamp});
const read=sample=>{const out=new Float32Array(sample.numberOfFrames);sample.copyTo(out,{planeIndex:0,format:'f32'});return Array.from(out)};
test('stereo interleaved and planar channels use the same exact mean',()=>{
 for(const [format,data] of [['f32',[1,3,-2,4,0.5,-0.5]],['f32-planar',[1,-2,0.5,3,4,-0.5]]]){
  const original=make(data,2,format);const mono=monoAudioSample(original,0);assert.deepEqual(read(mono),[2,1,0]);assert.equal(mono.timestamp,1.25);assert.equal(mono.sampleRate,48000);assert.equal(mono.numberOfChannels,1);mono.close();const copy=new Float32Array(6);original.copyTo(copy,{planeIndex:0,format:'f32'});assert.deepEqual(Array.from(copy),[1,3,-2,4,0.5,-0.5]);original.close();
 }
});
test('mono is unchanged and values outside unit range are not clamped',()=>{
 const input=make([1.5,-1.25,0.125],1);const output=monoAudioSample(input,0);assert.deepEqual(read(output),[1.5,-1.25,0.125]);output.close();assert.equal(input.numberOfFrames,3);input.close();
});
test('long input is fully covered by bounded chunks with source timestamps',()=>{
 const n=2051, values=Float32Array.from({length:n},(_,i)=>i/100);const input=make(values,1,'f32',-0.1);let offset=0,all=[];const sizes=[];
 while(offset<n){const chunk=monoAudioSample(input,offset);sizes.push(chunk.numberOfFrames);assert.equal(chunk.timestamp,-0.1+offset/48000);all.push(...read(chunk));offset+=chunk.numberOfFrames;chunk.close()}
 assert.deepEqual(sizes,[1024,1024,3]);assert.deepEqual(all,Array.from(values));input.close();
});
test('invalid bounds, channel counts and non-finite values are rejected without closing input',()=>{
 const input=make([0,NaN,1,2]);assert.throws(()=>monoAudioSample(input,0),/Non-finite/);assert.throws(()=>monoAudioSample(input,-1),/Invalid/);assert.throws(()=>monoAudioSample(input,2),/Invalid/);assert.equal(input.numberOfFrames,2);input.close();
 const three=make([0,0,0],3);assert.throws(()=>monoAudioSample(three,0),/Invalid/);three.close();
});
