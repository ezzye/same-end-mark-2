type TimerHandle=ReturnType<typeof setTimeout>;
export interface RoomMessageTimers { setTimeout?:(fn:()=>void,ms:number)=>TimerHandle; clearTimeout?:(handle:TimerHandle)=>void; valid?:(peer:string,raw:string)=>boolean }
type Frame={raw:string;bytes:number;queuedAt:number;transcript:boolean;correction:boolean};
type Peer={attempts:number[];transcripts:number[];frames:Frame[];bytes:number};
const WINDOW=1000,MAX_ATTEMPTS=16,TRANSCRIPT_WINDOW=10000,MAX_TRANSCRIPTS=30,MAX_PEERS=8,MAX_FRAMES=64,MAX_BYTES=128*1024,DEADLINE=10000,RETRY=50;

// Repeated history can be retried. Leave room for chat, receipts and withdrawals.
function transcriptFrame(raw:string){try{const frame=JSON.parse(raw);return {transcript:frame?.type==='automatic-transcript',correction:frame?.type==='automatic-transcript'&&Number.isInteger(frame.revision)&&frame.revision>0}}catch{return {transcript:false,correction:false}}}
function backgroundFrame(raw:string){
  try{return ['clip-card','clip-have','clip-still-card','clip-still-have','clip-still-v2-card','clip-still-v2-have','ai-clip-caption','clip-audio-asset-card','clip-audio-asset-have'].includes(JSON.parse(raw)?.type)}catch{return false}
}

/** A bounded local queue; true means queued locally, not received or acknowledged. */
export function createRoomMessageBudget(engineSend:(id:string,raw:string)=>boolean,now:()=>number=()=>performance.now(),timers:RoomMessageTimers={}) {
  const setTimer=timers.setTimeout??((fn:()=>void,ms:number)=>setTimeout(fn,ms));
  const clearTimer=timers.clearTimeout??((handle:TimerHandle)=>clearTimeout(handle));
  const peers=new Map<string,Peer>();let lastTime=-Infinity,timer:TimerHandle|undefined;
  function readTime():number|undefined {const time=now();if(!Number.isFinite(time)||time<lastTime)return;lastTime=time;return time}
  function cancelTimer(){if(timer!==undefined){clearTimer(timer);timer=undefined}}
  function prune(peer:Peer,time:number){while(peer.attempts.length&&peer.attempts[0]<=time-WINDOW)peer.attempts.shift();while(peer.transcripts.length&&peer.transcripts[0]<=time-TRANSCRIPT_WINDOW)peer.transcripts.shift();while(peer.frames.length&&peer.frames[0].queuedAt+DEADLINE<=time){const frame=peer.frames.shift()!;peer.bytes-=frame.bytes}}
  function clean(time:number){for(const [id,peer] of peers){prune(peer,time);if(!peer.frames.length&&!peer.attempts.length&&!peer.transcripts.length)peers.delete(id)}}
  function schedule(delay:number){cancelTimer();if(![...peers.values()].some(peer=>peer.frames.length))return;timer=setTimer(tick,Math.max(1,delay))}
  function tick(){timer=undefined;const time=readTime();if(time===undefined){schedule(RETRY);return}pump(time)}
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
      const frame=peer.frames[index];let valid=true;try{valid=timers.valid?.(id,frame.raw)!==false}catch{valid=false}if(!valid){peer.frames.splice(index,1);peer.bytes-=frame.bytes;progressed=true;continue}
      if(peer.attempts.length>=MAX_ATTEMPTS){delay=Math.min(delay,peer.attempts[0]+WINDOW-time);continue}
      peer.attempts.push(time);let accepted=false;try{accepted=engineSend(id,frame.raw)===true}catch{}
      if(accepted){if(frame.transcript)peer.transcripts.push(time);peer.frames.splice(index,1);peer.bytes-=frame.bytes;progressed=true}else{blocked.add(id);delay=Math.min(delay,RETRY)}
    }}
    for(const peer of peers.values())if(peer.frames.length)delay=Math.min(delay,peer.frames[0].queuedAt+DEADLINE-time);
    schedule(delay);
  }
  return {
    send(id:string,raw:string):boolean {
      if(typeof id!=='string'||!id||typeof raw!=='string'||raw.length>4096)return false;
      const bytes=new TextEncoder().encode(raw).length;if(bytes>4096)return false;
      let valid=true;try{valid=timers.valid?.(id,raw)!==false}catch{valid=false}if(!valid)return false;
      const time=readTime();if(time===undefined)return false;clean(time);
      let peer=peers.get(id);
      if(!peer){if(peers.size>=MAX_PEERS)return false;peer={attempts:[],transcripts:[],frames:[],bytes:0};peers.set(id,peer)}
      if(peer.frames.some(frame=>frame.raw===raw))return true;
      const background=backgroundFrame(raw);
      if(peer.frames.length>=(background?MAX_FRAMES-8:MAX_FRAMES)||peer.bytes+bytes>(background?MAX_BYTES-16384:MAX_BYTES))return false;
      peer.frames.push({raw,bytes,queuedAt:time,...transcriptFrame(raw)});peer.bytes+=bytes;pump(time);return true;
    },
    // Drops pending local frames only; it cannot revoke text already sent. Preserve signed
    // correction frames only within the same room; clear() discards every queued frame.
    discardTranscripts({preserveCorrections=false}:{preserveCorrections?:boolean}={}){for(const peer of peers.values()){const keep:Frame[]=[];for(const frame of peer.frames){if(frame.transcript&&!(preserveCorrections&&frame.correction))peer.bytes-=frame.bytes;else keep.push(frame)}peer.frames=keep}cancelTimer();if([...peers.values()].some(peer=>peer.frames.length))schedule(1)},
    forget(id:string){peers.delete(id);cancelTimer();if([...peers.values()].some(peer=>peer.frames.length))schedule(1)},
    clear(){peers.clear();cancelTimer()}
  };
}
