import {inspectFixtureWave} from './fixture-wave.mjs';

// Verify the original match audio is unchanged and every new retrospective passage is audible.
function pcm(buffer){
 if(!Buffer.isBuffer(buffer)||buffer.length<12||buffer.toString('ascii',0,4)!=='RIFF'||buffer.toString('ascii',8,12)!=='WAVE'||buffer.readUInt32LE(4)+8!==buffer.length)throw Error('Invalid extended WAV');
 let off=12,data,format;while(off<buffer.length){if(off+8>buffer.length)throw Error('Invalid WAV chunk');const id=buffer.toString('ascii',off,off+4),n=buffer.readUInt32LE(off+4),start=off+8,end=start+n;if(end+(n%2)>buffer.length)throw Error('Invalid WAV chunk');if(id==='fmt '){if(format||n<16)throw Error('Invalid WAV format');format=buffer.subarray(start,end)}if(id==='data'){if(data)throw Error('Multiple WAV data chunks');data=buffer.subarray(start,end)}off=end+(n%2)}
 if(!format||!data||format.readUInt16LE(0)!==1||format.readUInt16LE(2)!==1||format.readUInt32LE(4)!==16000||format.readUInt32LE(8)!==32000||format.readUInt16LE(12)!==2||format.readUInt16LE(14)!==16||data.length%2)throw Error('Expected mono 16 kHz 16-bit PCM');return data;
}
export function inspectExtendedFixtureWave(original,extended){
 const originalInfo=inspectFixtureWave(original),a=pcm(original),b=pcm(extended);if(b.length!==200*32000)throw Error('Extended WAV must be 200 seconds');if(!b.subarray(0,a.length).equals(a))throw Error('Original match PCM changed');
 const passages=[90,120,150,180].map(start=>{let sum=0,peak=0;for(let i=start*16000;i<(start+10)*16000;i++){const x=b.readInt16LE(i*2)/32768;sum+=x*x;peak=Math.max(peak,Math.abs(x))}const rms=Math.sqrt(sum/(10*16000));if(rms<=.005||peak<=.05)throw Error(`Retrospective passage ${start}s is inaudible`);return {startSeconds:start,endSeconds:start+10,rms,peak}});
 return {durationSeconds:200,originalDurationSeconds:originalInfo.durationSeconds,originalPcmUnchanged:true,passages};
}
