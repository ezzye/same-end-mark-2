const RESPONSE_LIMIT=12*1024, ERROR_LIMIT=512;
/** The only gateway failure eligible for the bounded clip-caption retry. */
export class CommentaryRetryableError extends Error {
 constructor(){super('AI request failed.');this.name='CommentaryRetryableError'}
}
export class CommentaryUnavailableError extends Error {
 constructor(){super('AI unavailable for this session. Local transcripts, clips and chat can continue.');this.name='CommentaryUnavailableError'}
}
export class CommentaryRateLimitError extends Error {
 constructor(readonly retryAfterMs:number){super('AI room is busy.');this.name='CommentaryRateLimitError'}
}
export class CommentaryPublicLimitError extends Error {
 constructor(){super('The shared daily AI allowance is reached. Video and chat can continue.');this.name='CommentaryPublicLimitError'}
}
export class CommentaryRoomDayLimitError extends Error {
 constructor(readonly retryAtMs:number){super('This room has reached its daily AI allowance. AI can resume after midnight UTC.');this.name='CommentaryRoomDayLimitError'}
}
const ROOM_DAY_MS=86_400_000;
export function isRoomAiResetAt(value:unknown,now=Date.now()):value is number {
 return typeof value==='number'&&Number.isSafeInteger(value)&&value%ROOM_DAY_MS===0&&value>=now-60_000&&value<=now+ROOM_DAY_MS+60_000;
}
/** The deadline covers headers and body, including implementations that ignore abort. */
export async function boundedRequest(url:string,init:RequestInit,signal:AbortSignal):Promise<unknown>{
 let reader:ReadableStreamDefaultReader<Uint8Array>|undefined;
 const cancel=()=>{try{void reader?.cancel().catch(()=>{})}catch{}};
 let rejectAbort:(e:Error)=>void=()=>{};
 const interrupted=new Promise<never>((_,reject)=>{rejectAbort=reject});
 const onAbort=()=>{cancel();rejectAbort(Error('Request cancelled'))};
 signal.addEventListener('abort',onAbort,{once:true});
 if(signal.aborted)onAbort();
 const readJson=async(response:Response,limit:number,exactFailure=false)=>{
  if(!response.body)throw Error('Response body missing');
  reader=response.body.getReader();let size=0;const chunks:Uint8Array[]=[];
  try{while(true){const part=await reader.read();if(signal.aborted)throw Error('Request cancelled');if(part.done)break;size+=part.value.byteLength;if(size>limit)throw Error('Response too large');chunks.push(part.value)}
   const joined=new Uint8Array(size);let offset=0;for(const chunk of chunks){joined.set(chunk,offset);offset+=chunk.byteLength}const text=new TextDecoder('utf-8',{fatal:true}).decode(joined);if(exactFailure&&!/^\s*\{\s*"code"\s*:\s*"(?:COMMENTARY_FAILED|COMMENTARY_UNAVAILABLE)"\s*\}\s*$/.test(text))throw Error('Invalid failure response');return JSON.parse(text);
  }catch(e){cancel();throw e}finally{try{reader.releaseLock()}catch{}reader=undefined}
 };
 const work=(async()=>{
  const response=await fetch(url,{...init,signal});
  if(signal.aborted){try{void response.body?.cancel().catch(()=>{})}catch{}throw Error('Request cancelled')}
  if(!response.ok){
   if(response.status===429&&/^application\/json(?:;\s*charset=utf-8)?$/i.test(response.headers.get('content-type')||'')){
    let body:unknown;try{body=await readJson(response,ERROR_LIMIT)}catch{throw Error('Request failed')}
    if(body&&typeof body==='object'&&!Array.isArray(body)&&Object.keys(body).length===1&&(body as {code?:unknown}).code==='COMMENTARY_PUBLIC_LIMIT')throw new CommentaryPublicLimitError();
    const daily=body as {code?:unknown;retryAtMs?:unknown};
    if(daily&&Object.keys(daily).sort().join(',')==='code,retryAtMs'&&daily.code==='COMMENTARY_ROOM_DAY_LIMIT'&&isRoomAiResetAt(daily.retryAtMs))throw new CommentaryRoomDayLimitError(daily.retryAtMs);
    const rate=body as {code?:unknown;retryAfterMs?:unknown};if(rate&&Object.keys(rate).sort().join(',')==='code,retryAfterMs'&&rate.code==='COMMENTARY_LIMIT'&&Number.isSafeInteger(rate.retryAfterMs)&&Number(rate.retryAfterMs)>=1&&Number(rate.retryAfterMs)<=60000)throw new CommentaryRateLimitError(Number(rate.retryAfterMs));
   }else if(response.status===503&&/^application\/json(?:;\s*charset=utf-8)?$/i.test(response.headers.get('content-type')||'')){
    let body:unknown;try{body=await readJson(response,ERROR_LIMIT,true)}catch{throw Error('Request failed')}
    if(body&&typeof body==='object'&&!Array.isArray(body)&&Object.keys(body).length===1&&(body as {code?:unknown}).code==='COMMENTARY_FAILED')throw new CommentaryRetryableError();
    if(body&&typeof body==='object'&&!Array.isArray(body)&&Object.keys(body).length===1&&(body as {code?:unknown}).code==='COMMENTARY_UNAVAILABLE')throw new CommentaryUnavailableError();
   }else try{void response.body?.cancel().catch(()=>{})}catch{}
   throw Error('Request failed');
  }
  return readJson(response,RESPONSE_LIMIT);
 })();
 try{return await Promise.race([work,interrupted])}finally{signal.removeEventListener('abort',onAbort)}
}
