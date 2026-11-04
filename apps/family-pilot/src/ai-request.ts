const RESPONSE_LIMIT=12*1024;
/** The deadline covers headers and body, including implementations that ignore abort. */
export async function boundedRequest(url:string,init:RequestInit,signal:AbortSignal):Promise<unknown>{
 let reader:ReadableStreamDefaultReader<Uint8Array>|undefined;
 const cancel=()=>{try{void reader?.cancel().catch(()=>{})}catch{}};
 let rejectAbort:(e:Error)=>void=()=>{};
 const interrupted=new Promise<never>((_,reject)=>{rejectAbort=reject});
 const onAbort=()=>{cancel();rejectAbort(Error('Request cancelled'))};
 signal.addEventListener('abort',onAbort,{once:true});
 if(signal.aborted)onAbort();
 const work=(async()=>{
  const response=await fetch(url,{...init,signal});
  if(signal.aborted){try{void response.body?.cancel().catch(()=>{})}catch{}throw Error('Request cancelled')}
  if(!response.ok){try{void response.body?.cancel().catch(()=>{})}catch{}throw Error('Request failed')}
  if(!response.body)throw Error('Response body missing');
  reader=response.body.getReader();let size=0;const chunks:Uint8Array[]=[];
  try{while(true){const part=await reader.read();if(signal.aborted)throw Error('Request cancelled');if(part.done)break;size+=part.value.byteLength;if(size>RESPONSE_LIMIT)throw Error('Response too large');chunks.push(part.value)}
   const joined=new Uint8Array(size);let offset=0;for(const chunk of chunks){joined.set(chunk,offset);offset+=chunk.byteLength}return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(joined));
  }catch(e){cancel();throw e}finally{try{reader.releaseLock()}catch{}}
 })();
 try{return await Promise.race([work,interrupted])}finally{signal.removeEventListener('abort',onAbort)}
}
