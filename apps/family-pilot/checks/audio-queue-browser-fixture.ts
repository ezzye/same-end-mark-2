import {Output, WebMOutputFormat, BufferTarget, MediaStreamAudioTrackSource} from 'mediabunny';
type Stall={busyMs:number;idleMs:number;sliceMs:number};
(window as any).runCapture=async(seconds:number,stall?:Stall)=>{
  const ac=new AudioContext({sampleRate:44100}),osc=ac.createOscillator(),gain=ac.createGain(),dest=ac.createMediaStreamDestination();
  osc.frequency.value=440;gain.gain.value=0.3;osc.connect(gain);gain.connect(dest);osc.start();await ac.resume();
  const track=dest.stream.getAudioTracks()[0];
  const target=new BufferTarget(),output=new Output({format:new WebMOutputFormat(),target});
  const source=new MediaStreamAudioTrackSource(track,{codec:'opus',bitrate:96000});source.errorPromise.catch(()=>{});
  output.addAudioTrack(source);await output.start();
  const end=performance.now()+seconds*1000;let longest=0,stalled=0;
  if(stall){
    // The page's own work: back-to-back tasks that each hold the main thread, then a pause.
    while(performance.now()<end){
      const busyEnd=performance.now()+stall.busyMs;
      while(performance.now()<busyEnd&&performance.now()<end){const t=performance.now();while(performance.now()-t<stall.sliceMs){/* hold the main thread */}longest=Math.max(longest,performance.now()-t);stalled+=performance.now()-t;await new Promise(r=>setTimeout(r,0))}
      await new Promise(r=>setTimeout(r,stall.idleMs));
    }
  }else await new Promise(r=>setTimeout(r,seconds*1000));
  await new Promise(r=>setTimeout(r,(window as any).drainMs??0));
  track.stop();await output.finalize();await ac.close();
  const bytes=new Uint8Array(target.buffer!);let s='';for(let i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
  return {webm:btoa(s),stalledMs:Math.round(stalled),longestMs:Math.round(longest)};
};
