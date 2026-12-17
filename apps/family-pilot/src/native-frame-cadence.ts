import type {PublisherOptions} from './contracts';

// The capture timer and the MP4 clock are different decisions. Omitting
// frameRate on the muxer selects its fine timebase, and its encoder must
// then be prepared with that same metadata. Only native capture skips the timer.
export function captureTiming(frameRate:number,options:Pick<PublisherOptions,'preciseClipTiming'|'videoFrameTiming'>){
 const native=options.videoFrameTiming==='native';
 const variableFrameTiming=native||options.preciseClipTiming===true;
 return {sampleRate:native?null:frameRate,variableFrameTiming,metadata:variableFrameTiming?{}:{frameRate}};
}

/** Keep only real, monotonically timed frames at no more than the prepared FPS. */
export function createNativeFrameCadence<T extends {timestamp:number}>(frameRate:number){
 if(!Number.isFinite(frameRate)||frameRate<=0)throw Error('Invalid native video cadence');
 let last:number|undefined;
 return (sample:T):T|null=>{
  const time=sample.timestamp;if(!Number.isFinite(time)||time<0)throw Error('Invalid native video timestamp');
  if(last!==undefined){if(time<last)throw Error('Native video timestamp moved backwards');if(time-last<1/frameRate)return null}
  last=time;return sample;
 };
}
