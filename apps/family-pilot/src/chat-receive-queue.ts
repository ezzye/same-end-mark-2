import {createChatReceiveLimit} from './chat-receive-limit';
type Timer=ReturnType<typeof setTimeout>;
type Options={current:()=>boolean;deliver:(raw:string)=>void;reject:(cause:'invalid-frame'|'clock'|'rate')=>void;now?:()=>number;setTimer?:(fn:()=>void,ms:number)=>Timer;clearTimer?:(timer:Timer)=>void};
type Item={raw:string;bytes:number;at:number};
// Enough for a normal recovery replay, but bounded per authenticated channel.
const MAX_FRAMES=128,MAX_BYTES=256*1024,MAX_AGE=8000,INTERVAL=50;
export function createChatReceiveQueue(options:Options){
 const now=options.now??(()=>performance.now()),set=options.setTimer??setTimeout,clear=options.clearTimer??clearTimeout,limit=createChatReceiveLimit(now),encoder=new TextEncoder();
 const queue:Item[]=[];let bytes=0,timer:Timer|undefined,closed=false,last=-1;
 function time(){let n:number;try{n=now()}catch{return}if(!Number.isFinite(n)||n<0||n<last)return;last=n;return n}
 function close(){closed=true;if(timer!==undefined)clear(timer);timer=undefined;queue.length=0;bytes=0}
 function reject(cause:'invalid-frame'|'clock'|'rate'){if(closed)return;close();options.reject(cause)}
 function active(){try{return !closed&&options.current()}catch{return false}}
 function schedule(){if(timer===undefined&&active())timer=set(drain,INTERVAL)}
 function drain(){timer=undefined;if(!active()){close();return}const at=time();if(at===undefined){reject('clock');return}
  while(queue.length&&active()){
   const item=queue[0],currentTime=time();if(currentTime===undefined){reject('clock');return}if(currentTime-item.at>=MAX_AGE){reject('rate');return}
   if(!limit.accept(item.raw)){if(limit.failure==='rate'){schedule();return}reject(limit.failure??'invalid-frame');return}
   queue.shift();bytes-=item.bytes;try{options.deliver(item.raw)}catch{/* A consumer failure must not stop cleanup. */}
  }
  if(!active())close();
 }
 return {receive(raw:unknown){if(!active()){close();return}if(typeof raw!=='string'||raw.length>4096){reject('invalid-frame');return}const n=encoder.encode(raw).length;if(n>4096){reject('invalid-frame');return}const at=time();if(at===undefined){reject('clock');return}
  if(queue.length&&at-queue[0].at>=MAX_AGE){reject('rate');return}
  if(!queue.length){if(limit.accept(raw)){try{options.deliver(raw)}catch{}return}if(limit.failure!=='rate'){reject(limit.failure??'invalid-frame');return}}
  if(queue.length>=MAX_FRAMES||bytes+n>MAX_BYTES){reject('rate');return}queue.push({raw,bytes:n,at});bytes+=n;schedule();
 },close,inspect(){return {frames:queue.length,bytes,closed}}};
}
