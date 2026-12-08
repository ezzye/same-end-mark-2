/** Completion-based, bounded admission for live-stream uploads. */
/**
 * `earliestFirst` is true while the source is short of upload. Then the waiting request for the earliest fragment
 * goes next: after a break everyone needs the fragments in the order they play, and a later one sent first is
 * upload spent on footage nobody can show yet.
 */
export function createStreamServeGate(limit:number, waitMs=3000, earliestFirst?:()=>boolean){
 if(!Number.isSafeInteger(limit)||limit<1||limit>64)throw Error('invalid stream serving limit');
 if(!Number.isFinite(waitMs)||waitMs<0)throw Error('invalid stream serving wait');
 waitMs=Math.min(waitMs,3000);
 type Waiter={peer:string;order:number;preferred:boolean;urgent:()=>boolean;defer:()=>boolean;current:()=>boolean;admitted?:()=>void;resolve:(release:(()=>void)|null)=>void;since:number;deadline:number};
 const queue:Waiter[]=[];let active=0,closed=false,lastPeer='',timer:ReturnType<typeof setTimeout>|undefined;
 const safe=(w:Waiter)=>{try{return w.current()}catch{return false}};
 function pump(){
  if(timer){clearTimeout(timer);timer=undefined;}
  const now=Date.now();
  for(let i=queue.length-1;i>=0;i--)if(closed||queue[i].deadline<=now||!safe(queue[i]))queue.splice(i,1)[0].resolve(null);
  const flag=(fn:()=>boolean)=>{try{return fn()===true}catch{return false}};
  // Short of upload, one fragment at a time: two sent side by side both arrive late, and the earlier one is the
  // one every waiting viewer needs before it can show anything.
  const inTurn=!!earliestFirst&&flag(earliestFirst);
  while(!closed&&active<(inTurn?1:limit)&&queue.length){
   // Deferral is advisory and bounded independently of the admission timeout.
   const eligible=(w:Waiter)=>flag(w.urgent)||now-w.since>=Math.min(2000,waitMs/2)||!flag(w.defer);
   let i=-1;
   if(inTurn){
    for(let j=0;j<queue.length;j++)if(eligible(queue[j])&&(i<0||queue[j].order<queue[i].order))i=j;
   }
   if(i<0)i=queue.findIndex(w=>eligible(w)&&now-w.since>=1000);
   if(i<0)i=queue.findIndex(w=>eligible(w)&&flag(w.urgent));
   if(i<0)i=queue.findIndex(w=>eligible(w)&&w.preferred&&w.peer!==lastPeer);
   if(i<0)i=queue.findIndex(w=>eligible(w)&&w.preferred);
   if(i<0)i=queue.findIndex(w=>eligible(w)&&w.peer!==lastPeer);
   if(i<0)i=queue.findIndex(eligible);
   if(i<0)break;
   const w=queue.splice(i,1)[0];if(!safe(w)){w.resolve(null);continue;}
   active++;lastPeer=w.peer;let released=false;
   try{w.admitted?.();}catch{/* An optional route hint cannot block a grant. */}
   w.resolve(()=>{if(released)return;released=true;active--;pump()});
  }
  if(queue.length)timer=setTimeout(pump,Math.max(0,Math.min(100,Math.min(...queue.map(w=>w.deadline))-Date.now())));
 }
 return {
  acquire(peer:string,current:()=>boolean,preferred=false,urgent:()=>boolean=()=>false,defer:()=>boolean=()=>false,admitted?:()=>void,order=Infinity):Promise<(()=>void)|null>{
   if(closed||queue.length>=64)return Promise.resolve(null);
   return new Promise(resolve=>{const now=Date.now();queue.push({peer,order:Number.isFinite(order)?order:Infinity,current,preferred,urgent,defer,admitted,resolve,since:now,deadline:now+waitMs});pump();});
  },
  wake:pump,
  close(){closed=true;pump();},
 };
}
