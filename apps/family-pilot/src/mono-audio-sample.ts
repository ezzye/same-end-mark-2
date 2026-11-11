import {AudioSample} from 'mediabunny';

const MAX_CHUNK_FRAMES = 1024;
/** Create one owned mono chunk, without mutating or closing the caller's sample. */
export function monoAudioSample(sample:AudioSample, frameOffset:number):AudioSample {
  const {numberOfFrames,numberOfChannels,sampleRate,timestamp}=sample;
  if(!Number.isSafeInteger(numberOfFrames)||numberOfFrames<=0||!Number.isSafeInteger(sampleRate)||sampleRate<=0||
    (numberOfChannels!==1&&numberOfChannels!==2)||!Number.isFinite(timestamp)||
    !Number.isSafeInteger(frameOffset)||frameOffset<0||frameOffset>=numberOfFrames) throw Error('Invalid mono audio input');
  const count=Math.min(MAX_CHUNK_FRAMES,numberOfFrames-frameOffset);
  const interleaved=new Float32Array(count*numberOfChannels);
  sample.copyTo(interleaved,{planeIndex:0,frameOffset,frameCount:count,format:'f32'});
  const mono=new Float32Array(count);
  for(let i=0;i<count;i++) {
    const left=interleaved[i*numberOfChannels],right=numberOfChannels===2?interleaved[i*2+1]:left;
    if(!Number.isFinite(left)||!Number.isFinite(right))throw Error('Non-finite audio sample');
    mono[i]=numberOfChannels===1?left:(left+right)/2;
  }
  const start=timestamp+frameOffset/sampleRate;
  if(!Number.isFinite(start))throw Error('Invalid mono audio timestamp');
  return new AudioSample({data:mono,format:'f32',sampleRate,numberOfChannels:1,timestamp:start});
}
