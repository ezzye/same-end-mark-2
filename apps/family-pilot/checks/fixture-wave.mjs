// Validate the locally generated fictional story before launching a browser.
import {readFile} from 'node:fs/promises';
export function inspectFixtureWave(buffer){
 if(!Buffer.isBuffer(buffer))throw Error('Fixture WAV must be a buffer');
 if(buffer.length<12||buffer.toString('ascii',0,4)!=='RIFF'||buffer.toString('ascii',8,12)!=='WAVE')throw Error('Fixture is not a RIFF/WAVE file');
 const end=buffer.readUInt32LE(4)+8;if(end!==buffer.length)throw Error('Fixture RIFF length does not match file');
 let offset=12,format,data;while(offset<end){if(offset+8>end)throw Error('Truncated WAV chunk header');const id=buffer.toString('ascii',offset,offset+4),size=buffer.readUInt32LE(offset+4),start=offset+8,stop=start+size;if(stop>end||stop+(size%2)>end)throw Error('Truncated WAV chunk');if(id==='fmt '){if(format||size<16)throw Error('Invalid WAV format chunk');format={encoding:buffer.readUInt16LE(start),channels:buffer.readUInt16LE(start+2),rate:buffer.readUInt32LE(start+4),byteRate:buffer.readUInt32LE(start+8),align:buffer.readUInt16LE(start+12),bits:buffer.readUInt16LE(start+14)}}if(id==='data'){if(data)throw Error('Multiple WAV data chunks');data=buffer.subarray(start,stop)}offset=stop+(size%2)}
 if(!format||!data||format.encoding!==1||format.channels!==1||format.rate!==16000||format.bits!==16||format.align!==2||format.byteRate!==32000)throw Error('Fixture must be mono 16 kHz 16-bit PCM');
 if(data.length%2||Math.abs(data.length/32000-72)>.1)throw Error('Fixture WAV must contain approximately 72 seconds of complete PCM');
 const sceneSamples=12*16000,scenes=[];for(let i=0;i<6;i++){let sum=0,peak=0,count=0;const from=i*sceneSamples,to=Math.min((i+1)*sceneSamples,data.length/2);for(let j=from;j<to;j++){const x=data.readInt16LE(j*2)/32768;sum+=x*x;peak=Math.max(peak,Math.abs(x));count++}const rms=Math.sqrt(sum/count);scenes.push({rms,peak});if(!Number.isFinite(rms)||rms<=.01||peak<=.05)throw Error(`Fixture WAV scene ${i+1} has insufficient audio`)}
 return {durationSeconds:data.length/32000,format,scenes};
}
export async function inspectFixtureWaveFile(path){return inspectFixtureWave(await readFile(path))}
