import {settleCleanup} from './direct-owned-acquire.mjs';
// Independent tasks: a hung browser/context must not prevent local server cleanup.
export async function cleanupDirect({sockets,contexts,closeBrowser,closeServer,deadlineMs=75000}){
 let socketFailed=false,audit;
 for(const socket of sockets)try{socket.terminate()}catch{socketFailed=true}
 const tasks=[...contexts.map(c=>()=>c.close()),async()=>{audit=await closeBrowser()},closeServer];
 const outcome=await settleCleanup(()=>Promise.allSettled(tasks.map(fn=>Promise.resolve().then(fn))),deadlineMs);
 if(outcome.status==='unknown')return {status:'unknown',audit};
 if(outcome.status==='failed'||socketFailed||outcome.value.some(x=>x.status==='rejected'))return {status:'failed',audit};
 return {status:'closed',audit};
}
