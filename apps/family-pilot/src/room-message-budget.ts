type TimerHandle=ReturnType<typeof setTimeout>;
export interface RoomMessageTimers {
  setTimeout?:(fn:()=>void,ms:number)=>TimerHandle;
  clearTimeout?:(handle:TimerHandle)=>void;
  valid?:(peer:string,raw:string)=>boolean;
  onFailure?:(reason:'queue-full'|'expired'|'clock'|'invalidated')=>void;
  // Whether the local connection accepted this write, independent of delivery.
  onAttempt?:(peer:string,accepted:boolean)=>void;
  onDiscardedText?:(peer:string,id:string)=>void;
  onExpired?:(peer:string,raw:string)=>void;
}
type Frame={raw:string;bytes:number;queuedAt:number;transcript:boolean;correction:boolean};
type Peer={attempts:number[];transcripts:number[];frames:Frame[];bytes:number;nextAt:number};
const ROOM_QUEUE_FRAMES=512,ROOM_QUEUE_BYTES=1024*1024;
const WINDOW=1000,MAX_ATTEMPTS=16,TRANSCRIPT_WINDOW=10000,MAX_TRANSCRIPTS=30,PACE_MS=65,MAX_FRAMES=64,MAX_BYTES=128*1024,DEADLINE=10000,RETRY=50;

// A repeated v1 hello asks for full audio heads. A v2 already ahead of it in
// the queue cannot advertise compact support for the new handshake.
const legacyHello=JSON.stringify({type:'live-audio-hello',version:1});
const compactHello=JSON.stringify({type:'live-audio-hello',version:2});
function alreadyQueued(frames:Frame[],raw:string) {
  for(let i=frames.length-1;i>=0;i--){
    if(frames[i].raw===raw)return true;
    if(raw===compactHello&&frames[i].raw===legacyHello)return false;
  }
  return false;
}

// Repeated history can be retried. Leave room for chat, receipts and withdrawals.
function transcriptFrame(raw:string){try{const frame=JSON.parse(raw);return {transcript:frame?.type==='automatic-transcript',correction:frame?.type==='automatic-transcript'&&Number.isInteger(frame.revision)&&frame.revision>0}}catch{return {transcript:false,correction:false}}}
function backgroundFrame(raw:string){
  try{const frame=JSON.parse(raw);const type=(frame?.type==='source-clip/1'||frame?.type==='source-asset/1'||frame?.type==='source-caption/1'||frame?.type==='source-retained-caption/1'||frame?.type==='source-retained-still/1'||frame?.type==='source-retained/1')?frame.payload?.type:frame?.type;return ['room-writing-history/1','clip-card','clip-have','clip-fragments','clip-audio-fragment-card','clip-audio-fragment-have','clip-rendition-card','clip-rendition-have','clip-still-card','clip-still-have','clip-still-v2-card','clip-still-v2-have','programme-still-card','programme-still-receipt','ai-clip-caption','clip-audio-asset-card','clip-audio-asset-have'].includes(type)}catch{return false}
}

/** A bounded local queue; true means queued locally, not received or acknowledged. */
export function createRoomMessageBudget(engineSend:(id:string,raw:string)=>boolean,now:()=>number=()=>performance.now(),timers:RoomMessageTimers={}) {
  const setTimer=timers.setTimeout??((fn:()=>void,ms:number)=>setTimeout(fn,ms));
  const clearTimer=timers.clearTimeout??((handle:TimerHandle)=>clearTimeout(handle));
  const peers=new Map<string,Peer>();let lastTime=-Infinity,timer:TimerHandle|undefined,clockNotified=false;
  let queuedFrames=0,queuedBytes=0;
  function releaseFrame(peer:Peer,frame:Frame){peer.bytes-=frame.bytes;queuedBytes-=frame.bytes;queuedFrames--}
  function readTime():number|undefined {let time:number;try{time=now()}catch{return}if(!Number.isFinite(time)||time<lastTime)return;lastTime=time;clockNotified=false;return time}
  function cancelTimer(){if(timer!==undefined){clearTimer(timer);timer=undefined}}
  function report(reason:'queue-full'|'expired'|'clock'|'invalidated'){try{timers.onFailure?.(reason)}catch{/* Observers cannot change queue cleanup. */}}
  function reportClock(){if(!clockNotified){clockNotified=true;report('clock')}}
  function discarded(peer:string,raw:string){try{const m=JSON.parse(raw);if((m?.type==='text'||m?.type==='reply'||m?.type==='member-post/1')&&typeof m.id==='string'&&/^[a-f0-9-]{36}$/.test(m.id))timers.onDiscardedText?.(peer,m.id)}catch{/* Cleanup must not depend on observers or message parsing. */}}
  function prune(peer:Peer,time:number,id:string){while(peer.attempts.length&&peer.attempts[0]<=time-WINDOW)peer.attempts.shift();while(peer.transcripts.length&&peer.transcripts[0]<=time-TRANSCRIPT_WINDOW)peer.transcripts.shift();while(peer.frames.length&&peer.frames[0].queuedAt+DEADLINE<=time){const frame=peer.frames.shift()!;releaseFrame(peer,frame);let valid=true;try{valid=timers.valid?.(id,frame.raw)!==false}catch{valid=false}report(valid?'expired':'invalidated');if(valid)try{timers.onExpired?.(id,frame.raw)}catch{/* Observers cannot change queue cleanup. */}discarded(id,frame.raw)}}
  function clean(time:number){for(const [id,peer] of peers){prune(peer,time,id);if(!peer.frames.length&&!peer.attempts.length&&!peer.transcripts.length)peers.delete(id)}}
  function schedule(delay:number){cancelTimer();if(![...peers.values()].some(peer=>peer.frames.length))return;timer=setTimer(tick,Math.max(1,delay))}
  function tick(){timer=undefined;const time=readTime();if(time===undefined){reportClock();schedule(RETRY);return}pump(time)}
  function pump(time:number){
    clean(time);let delay=DEADLINE;
    // One attempt per peer per round. A quota-blocked transcript may be passed only by non-transcript frames.
    const blocked=new Set<string>();let progressed=true;
    while(progressed){progressed=false;for(const [id,peer] of peers){
      if(!peer.frames.length||blocked.has(id))continue;
      let index=0;
      if(peer.frames[0].transcript&&peer.transcripts.length>=MAX_TRANSCRIPTS){
        delay=Math.min(delay,peer.transcripts[0]+TRANSCRIPT_WINDOW-time);
        index=peer.frames.findIndex(frame=>!frame.transcript);if(index<0)continue;
      }
      const frame=peer.frames[index];let valid=true;try{valid=timers.valid?.(id,frame.raw)!==false}catch{valid=false}if(!valid){report('invalidated');discarded(id,frame.raw);peer.frames.splice(index,1);releaseFrame(peer,frame);progressed=true;continue}
      if(time<peer.nextAt){delay=Math.min(delay,peer.nextAt-time);continue}
      if(peer.attempts.length>=MAX_ATTEMPTS){delay=Math.min(delay,peer.attempts[0]+WINDOW-time);continue}
      peer.attempts.push(time);peer.nextAt=time+PACE_MS;let accepted=false;try{accepted=engineSend(id,frame.raw)===true}catch{}
      try{timers.onAttempt?.(id,accepted)}catch{/* Observers cannot change queue cleanup. */}
      if(accepted){if(frame.transcript)peer.transcripts.push(time);peer.frames.splice(index,1);releaseFrame(peer,frame);progressed=true}else{blocked.add(id);delay=Math.min(delay,RETRY)}
    }}
    for(const peer of peers.values())if(peer.frames.length)delay=Math.min(delay,peer.frames[0].queuedAt+DEADLINE-time);
    schedule(delay);
  }
  return {
    inspect(){let frames=0,bytes=0;for(const peer of peers.values()){frames+=peer.frames.length;bytes+=peer.bytes}return {peers:peers.size,frames,bytes};},
    send(id:string,raw:string):boolean {
      if(typeof id!=='string'||!id||typeof raw!=='string'||raw.length>4096)return false;
      const bytes=new TextEncoder().encode(raw).length;if(bytes>4096)return false;
      let valid=true;try{valid=timers.valid?.(id,raw)!==false}catch{valid=false}if(!valid){report('invalidated');return false;}
      const time=readTime();if(time===undefined){reportClock();return false}clean(time);
      let peer=peers.get(id);
      if(!peer){peer={attempts:[],transcripts:[],frames:[],bytes:0,nextAt:time};peers.set(id,peer)}
      if(alreadyQueued(peer.frames,raw))return true;
      const background=backgroundFrame(raw);
      if(peer.frames.length>=(background?MAX_FRAMES-8:MAX_FRAMES)||peer.bytes+bytes>(background?MAX_BYTES-16384:MAX_BYTES)){report('queue-full');return false;}
      if(queuedFrames>=ROOM_QUEUE_FRAMES||queuedBytes+bytes>ROOM_QUEUE_BYTES){report('queue-full');return false}
      queuedFrames++;queuedBytes+=bytes;
      peer.frames.push({raw,bytes,queuedAt:time,...transcriptFrame(raw)});peer.bytes+=bytes;pump(time);return true;
    },
    // Drops pending local frames only; it cannot revoke text already sent. Preserve signed
    // correction frames only within the same room; clear() discards every queued frame.
    discardTranscripts({preserveCorrections=false}:{preserveCorrections?:boolean}={}){for(const peer of peers.values()){const keep:Frame[]=[];for(const frame of peer.frames){if(frame.transcript&&!(preserveCorrections&&frame.correction))releaseFrame(peer,frame);else keep.push(frame)}peer.frames=keep}cancelTimer();if([...peers.values()].some(peer=>peer.frames.length))schedule(1)},
    forget(id:string){const peer=peers.get(id);if(peer)for(const frame of peer.frames){releaseFrame(peer,frame);discarded(id,frame.raw)}peers.delete(id);cancelTimer();if([...peers.values()].some(peer=>peer.frames.length))schedule(1)},
    clear(reportDiscarded=false){if(reportDiscarded)for(const [id,peer] of peers)for(const frame of peer.frames)discarded(id,frame.raw);peers.clear();queuedFrames=0;queuedBytes=0;cancelTimer()}
  };
}
