import {createPlayout} from './playout';
import {createDelayLadder,createStepAdvisor,nextStep} from './delay-ladder';
import {createDeliveryMeter,streamButton} from './stream-readiness';
import type {DeviceClass,StreamingConfig} from './streaming-config';
import type {ObjectDescriptor,Playout} from './contracts';
export type StreamViewerSnapshot={available:boolean;bufferedSeconds:number;delaySeconds:number;rung:number;suppliers:number;state:string;pausedByUser:boolean;muted:boolean;networkPaused:boolean;qualityAdvice:'hold'|'lower-quality';stalled:boolean;failed:boolean};
/** Feed only verified, ordered objects from one signed source epoch. Sound is muted by default. */
export function createStreamViewer(o:{element:HTMLVideoElement;config:StreamingConfig;device:DeviceClass;bitsPerSecond:number;onChange?:(state:StreamViewerSnapshot)=>void;onSoundChange?:(unmuted:boolean)=>void;initialPaused?:boolean;playoutFactory?:typeof createPlayout;now?:()=>number}){
 const byId=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
 const panel=byId<HTMLElement>('room-live-player'),playButton=byId<HTMLButtonElement>('room-live-play'),pauseButton=byId<HTMLButtonElement>('room-live-pause'),soundButton=byId<HTMLButtonElement>('room-live-sound'),liveButton=byId<HTMLButtonElement>('room-live-go-live'),overlay=byId<HTMLElement>('room-live-overlay'),status=byId<HTMLElement>('room-live-status');
 const ladder=createDelayLadder({config:o.config,device:o.device,bitsPerSecond:o.bitsPerSecond,now:o.now});
 const meter=createDeliveryMeter({now:o.now}),now=o.now??(()=>performance.now()),advise=createStepAdvisor({config:o.config,now});
 let available=false,suppliers=0,pausedByUser=!!o.initialPaused,closed=false,playing=false,blocked=false,buffering=false,climbed=false,caughtUp=false,soundActive=false,networkPaused=false,failure='',qualityAdvice:'hold'|'lower-quality'='hold',steadySince:number|undefined;
 o.element.muted=true;
 // What the picture really costs, from the fragments that have arrived. The rendition's figure is a ceiling the
 // encoder often stays under, and a viewer keeping up with the real picture is not a slow one.
 const sizes:number[]=[];
 const streamBits=()=>sizes.length<3?o.bitsPerSecond:sizes.reduce((a,b)=>a+b,0)*8/(sizes.length*o.config.fragmentSeconds);
 let playout:Playout;
 const buffered=()=>Math.max(0,Number(playout?.stats().bufferedSeconds)||0);
 const bufferTarget=()=>{
  const target=ladder.delaySeconds()*o.config.ready.bufferFraction;
  // A stall can move the target further behind live. Refill enough to resume
  // without waiting to accumulate that entire delay at the stopped playhead.
  return buffering?Math.min(target,3*o.config.fragmentSeconds):target;
 };
 const ready=(seconds=buffered())=>{
  const target=bufferTarget();
  // Audio and video sample boundaries rarely produce the exact nominal
  // fragment duration in MSE, even when every expected fragment is present.
  const timingAllowance=Math.min(0.05,target*0.01);
  return streamButton({config:o.config,hasStream:available,bufferedSeconds:seconds+timingAllowance,
   delaySeconds:target/o.config.ready.bufferFraction,deliveryBitsPerSecond:meter.bitsPerSecond(),
   streamBitsPerSecond:streamBits(),caughtUp:buffering||caughtUp});
 };
 const snapshot=():StreamViewerSnapshot=>({available,bufferedSeconds:buffered(),delaySeconds:ladder.delaySeconds(),rung:ladder.rung(),suppliers,state:ready().state,pausedByUser,muted:o.element.muted,networkPaused,qualityAdvice,stalled:buffering,failed:!!failure});
 function syncSound(){const next=!closed&&!failure&&!buffering&&!networkPaused&&!pausedByUser&&!o.element.paused&&!o.element.muted;if(next!==soundActive){soundActive=next;o.onSoundChange?.(next)}}
 function render(){
  if(closed)return;const state=ready(),seconds=Math.floor(buffered());panel.hidden=!available;
  const advancing=!o.element.paused&&!buffering;const focusPlay=advancing&&document.activeElement===playButton,focusPause=pausedByUser&&document.activeElement===pauseButton;playButton.hidden=advancing;pauseButton.hidden=pausedByUser;if(focusPlay)pauseButton.focus();if(focusPause)playButton.focus();
  playButton.dataset.state=state.state;playButton.style.setProperty('--buffer-fill',`${Math.round(state.fill*100)}%`);playButton.textContent=blocked?'Play picture':state.state==='ready'?'Play picture':state.label;
  soundButton.textContent=o.element.muted?'Turn picture sound on':'Mute picture sound';soundButton.setAttribute('aria-pressed',String(!o.element.muted));
  overlay.hidden=!available||(!failure&&(pausedByUser||(!networkPaused&&!buffering&&!blocked&&(!o.element.paused||state.state==='ready'))));
  const message=failure|| (networkPaused?'Picture paused to keep sound steady. Retrying automatically.':blocked?'Press Play picture to allow playback.':qualityAdvice==='lower-quality'?'Picture is arriving slowly. You can keep reading and listening while it buffers.':climbed?'Playing a little further behind for a steadier picture.':state.state==='slow'?state.label:'Buffering picture.');
  overlay.textContent=`${message} ${seconds} of ${Math.ceil(bufferTarget())} seconds · D${ladder.rung()} · ${suppliers} ${suppliers===1?'peer':'peers'}`;
  status.textContent=failure?failure:pausedByUser?'Picture paused on this device.':networkPaused?'Picture paused to keep sound steady. Retrying automatically.':qualityAdvice==='lower-quality'?'Picture is arriving slowly. You can keep reading and listening while it buffers.':overlay.hidden?(o.element.paused?'Picture ready.':'Playing picture.') : overlay.textContent;
  syncSound();o.onChange?.(snapshot());
 }
 async function maybePlay(){
  if(closed||failure||!available||pausedByUser||networkPaused||blocked||playing||!o.element.paused||o.element.seeking)return;
  const state=ready().state;
  if(state==='filling'){
   // A gap can leave the paused playhead before a fully playable later range.
   // Subsequent appends cannot extend the earlier range across that gap.
   const ranges=o.element.buffered;
   for(let i=0;i<ranges.length;i++){
    const start=ranges.start(i);
    if(start<=o.element.currentTime)continue;
    // Seek just inside the range to allow for media timestamp rounding.
    const target=start+0.001;
    if(ready(ranges.end(i)-target).state==='ready'){o.element.currentTime=target;return}
   }
   return;
  }
  if(state!=='ready')return;
  playing=true;try{await playout.play();buffering=false;climbed=false}catch{blocked=true}finally{playing=false;render()}
 }
 playout=(o.playoutFactory??createPlayout)({element:o.element,maxForwardSeconds:o.config.delayLadderSeconds[ladder.topRung()-1]+o.config.fragmentSeconds*2,onState:(state)=>{
  if(closed)return;
  if(state==='buffering'&&!buffering&&!pausedByUser){buffering=true;steadySince=undefined;const speed=caughtUp?streamBits():meter.bitsPerSecond();const step=nextStep({state:'stalled',deliveryBitsPerSecond:speed,streamBitsPerSecond:streamBits(),rung:ladder.rung(),topRung:ladder.topRung()});climbed=(step==='raise-delay'||step==='lower-quality'&&o.config.climb.whenSlow)&&ladder.stall();playout.pause();}
  if(state==='playing'){buffering=false;climbed=false;steadySince=now()}
  if(state==='paused')steadySince=undefined;
  if(state==='play-blocked')blocked=true;
  if(state==='error'){failure='Picture unavailable on this device. Sound and posts can continue.';buffering=false;o.element.muted=true;playout.pause();}
  render();
 },onStats:()=>{render();void maybePlay()}});
 playButton.onclick=()=>{pausedByUser=false;blocked=false;render();void maybePlay()};
 pauseButton.onclick=()=>{pausedByUser=true;buffering=false;playout.pause();render()};
 soundButton.onclick=()=>{o.element.muted=!o.element.muted;render()};
 liveButton.onclick=()=>{ladder.goLive();const ranges=o.element.buffered;if(ranges.length){const i=ranges.length-1;const target=Math.max(ranges.start(i),ranges.end(i)-ladder.delaySeconds());if(target>o.element.currentTime)o.element.currentTime=target;}buffering=false;climbed=false;render();void maybePlay()};
 function tick(){
  if(closed||!available||failure||pausedByUser)return;
  const active=!o.element.paused&&!buffering;
  const speed=caughtUp?streamBits():meter.bitsPerSecond();
  qualityAdvice=advise({state:active?'playing':buffering?'stalled':'filling',deliveryBitsPerSecond:speed,streamBitsPerSecond:streamBits(),rung:ladder.rung(),topRung:ladder.topRung()})==='lower-quality'?'lower-quality':'hold';
  if(active&&steadySince!==undefined&&now()-steadySince>=o.config.descendAfterStableSeconds*1000&&ladder.canDescend()&&ladder.descend()){
   const ranges=o.element.buffered;if(ranges.length){const i=ranges.length-1,target=Math.max(ranges.start(i),ranges.end(i)-ladder.delaySeconds());if(target>o.element.currentTime)o.element.currentTime=target;}steadySince=now();
  }
  render();void maybePlay();
 }
 const timer=setInterval(tick,1000);
 render();
 return {
  tick,
  async append(descriptor:ObjectDescriptor,bytes:Uint8Array,transfer?:{beganMs:number;endedMs:number}){if(closed)throw Error('Stream viewer closed');await playout.append(descriptor,bytes);if(descriptor?.kind==='media'){sizes.push(bytes.length);if(sizes.length>15)sizes.shift()}if(transfer)meter.add(transfer.beganMs,transfer.endedMs,bytes.length);render();void maybePlay()},
  setStreamAvailable(value:boolean){available=value;render();void maybePlay()},
  setNetworkPaused(value:boolean){if(networkPaused===value)return;networkPaused=value;if(value){steadySince=undefined;playout.pause()}render();if(!value)void maybePlay()},
  setSuppliers(value:number){suppliers=Math.max(0,Math.floor(value));render()},
  setCaughtUp(value:boolean){caughtUp=value;render();void maybePlay()},
  snapshot,
  mute(){o.element.muted=true;render()},
  fail(detail?:string){failure=detail||'Picture unavailable on this device. Sound and posts can continue.';buffering=false;o.element.muted=true;playout.pause();render()},
  play(){pausedByUser=false;blocked=false;render();return maybePlay()},
  pause(){pausedByUser=true;playout.pause();render()},
  goLive(){liveButton.click()},
  async close(){if(closed)return;available=false;o.onChange?.(snapshot());closed=true;clearInterval(timer);panel.hidden=true;playButton.onclick=pauseButton.onclick=soundButton.onclick=liveButton.onclick=null;syncSound();o.element.muted=true;await playout.close()},
 };
}
