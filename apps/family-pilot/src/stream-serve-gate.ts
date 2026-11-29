/** Fair, bounded admission for live-stream uploads only. Existing clip/audio
 * transfers use their own paths. Waiting is bounded below the wire timeout. */
export function createStreamServeGate(limit:number, waitMs=6000){
 if(!Number.isSafeInteger(limit)||limit<1||limit>64)throw Error('invalid stream serving limit');
 type Waiter={peer:string;current:()=>boolean;resolve:(release:(()=>void)|null)=>void;deadline:number};
 const queue:Waiter[]=[];let active=0,closed=false,lastPeer='',timer:ReturnType<typeof setInterval>|undefined;
 const safe=(w:Waiter)=>{try{return w.current()}catch{return false}};
 function pump(){
  const now=Date.now();
  for(let i=queue.length-1;i>=0;i--)if(closed||queue[i].deadline<=now||!safe(queue[i]))queue.splice(i,1)[0].resolve(null);
  while(!closed&&active<limit&&queue.length){
   let i=queue.findIndex(w=>w.peer!==lastPeer);if(i<0)i=0;
   const w=queue.splice(i,1)[0];if(!safe(w)){w.resolve(null);continue;}
   active++;lastPeer=w.peer;let released=false;
   w.resolve(()=>{if(released)return;released=true;active--;pump()});
  }
  if(!queue.length&&timer){clearInterval(timer);timer=undefined;}
 }
 return {
  acquire(peer:string,current:()=>boolean):Promise<(()=>void)|null>{
   if(closed||queue.length>=64)return Promise.resolve(null);
   return new Promise(resolve=>{queue.push({peer,current,resolve,deadline:Date.now()+waitMs});pump();if(queue.length&&!timer)timer=setInterval(pump,100);});
  },
  close(){closed=true;pump();},
 };
}
