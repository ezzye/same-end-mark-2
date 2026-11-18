import {createHash} from 'node:crypto';
import {createDeepseekCommentary} from '../deepseek-commentary.mjs';
import {createOpenaiCommentary} from '../openai-commentary.mjs';
import {reportedAiCost} from './ai-reported-usage.mjs';
import {roomStorageKey} from '../room-storage-key.mjs';
import {reserveRoomAi,roomAiReservationCurrent,roomAiResetAt} from './room-ai-budget.mjs';

const unavailable=()=>Object.assign(new Error('COMMENTARY_UNAVAILABLE'),{code:'COMMENTARY_UNAVAILABLE'});
const dayLimit=retryAtMs=>Object.assign(Error('COMMENTARY_ROOM_DAY_LIMIT'),{code:'COMMENTARY_ROOM_DAY_LIMIT',retryAtMs});
const hash=value=>createHash('sha256').update(value).digest('hex');
// Pricing verified 17 Nov 2026: Luna standard short-context $0.10 input,
// $0.50 output per million tokens; even 12-hour cache writes are $0.25.
// Complete JSON body <=48k UTF-8 bytes + 4096 framing-token allowance and
// <=1400 output tokens cost < $0.02 at those rates. Reserve the full $0.02
// for admission and the grant. The daily ledger can reconcile complete usage.
export const OPENAI_CALL_RESERVE_MICRO_USD=20_000;
const boundedTextMessages=messages=>Array.isArray(messages)&&messages.length===2&&messages.every((m,i)=>
 m && typeof m.content==='string' && m.role===(i===0?'system':'user') && Object.keys(m).length===2);
const boundedTokens=(n,max)=>Number.isSafeInteger(n)&&n>0&&n<=max;
const jsonResponse=body=>body.response_format?.type==='json_object'&&Object.keys(body.response_format).length===1;
const wireBytes=body=>Buffer.byteLength(JSON.stringify(body),'utf8');

export function boundedOpenaiRequest(body){
 return body?.model==='gpt-6-luna' && body.reasoning_effort==='none' && body.store===false && body.service_tier==='default' && body.stream===false &&
  jsonResponse(body) && boundedTokens(body.max_completion_tokens,1400) && boundedTextMessages(body.messages) &&
  wireBytes(body)<=48000 &&
  Object.keys(body).every(k=>['model','messages','reasoning_effort','store','service_tier','stream','max_completion_tokens','response_format'].includes(k));
}

// DeepSeek Flash peak rates on 18 Nov 2026 were $0.30/M uncached tokens and
// $1.20/M output tokens. Use $0.40/M and $1.50/M with no cache discount.
// Count the entire JSON envelope by UTF-8 bytes, plus 4,096 framing tokens.
// https://api-docs.deepseek.com/quick_start/pricing/
export function deepseekRequestMaxMicroUsd(body){
 if(body?.model!=='deepseek-flash'||body.thinking?.type!=='disabled'||Object.keys(body.thinking).length!==1||
   body.stream!==false||!jsonResponse(body)||!boundedTokens(body.max_tokens,1400)||!boundedTextMessages(body.messages)||
   !Object.keys(body).every(k=>['model','messages','thinking','stream','max_tokens','response_format'].includes(k)))return undefined;
 const size=wireBytes(body);
 if(size>96_000)return undefined;
 return Math.ceil(((size+4096)*4+body.max_tokens*15)/10);
}

/** Credits are explicitly verified per billing grant; never reset on the calendar. */
export function openaiGrantFromEnv(env=process.env){
 try{
  if(env.OPENAI_FREE_CREDITS_ONLY!=='true')return undefined;
  const grant=JSON.parse(env.OPENAI_CREDIT_GRANT_JSON||'null');
  if(!grant || typeof grant!=='object' || Array.isArray(grant) || Object.keys(grant).sort().join(',')!=='budgetMicroUsd,endMs,id,startMs')return undefined;
  return grant;
 }catch{return undefined}
}

/** A balance lookup is free. Unknown/empty balance disables DeepSeek generation. */
export async function deepseekHasBalance({apiKey,fetchImpl=fetch,signal,timeoutMs=1200}={}){
 if(!apiKey||signal?.aborted)return false;
 const controller=new AbortController();let timer,reader,closed=false;
 const cancel=()=>{closed=true;controller.abort();void reader?.cancel().catch(()=>{})};
 const onAbort=()=>cancel();signal?.addEventListener('abort',onAbort,{once:true});
 const work=(async()=>{
  try{
   const response=await fetchImpl('https://api.deepseek.com/user/balance',{headers:{authorization:`Bearer ${apiKey}`},redirect:'error',signal:controller.signal});
   if(closed||!response?.ok||!response.body?.getReader){void response?.body?.cancel().catch(()=>{});return false}
   reader=response.body.getReader();const chunks=[];let length=0;
   while(true){const p=await reader.read();if(closed)return false;if(p.done)break;length+=p.value.byteLength;if(length>4096){cancel();return false}chunks.push(p.value)}
   const value=JSON.parse(Buffer.concat(chunks).toString('utf8'));
   return value.is_available===true && Array.isArray(value.balance_infos) && value.balance_infos.some(b=>['USD','CNY'].includes(b?.currency)&&typeof b.total_balance==='string'&&/^\d+(?:\.\d+)?$/.test(b.total_balance)&&Number(b.total_balance)>0);
  }catch{return false}
 })();
 try{return await Promise.race([work,new Promise(resolve=>{timer=setTimeout(()=>{cancel();resolve(false)},timeoutMs)})])}
 finally{clearTimeout(timer);signal?.removeEventListener('abort',onAbort);cancel()}
}

/** No media/chat inputs and no automatic top-ups. The shared store survives cold starts.
 * Application reservations cannot cover unrelated users of the API organisation;
 * enable only after checking free balance, purchased credits and Auto Recharge.
 */
export function createAiProviderRouter({store,openaiApiKey,deepseekApiKey,grant,fetchImpl=fetch,now=Date.now,openaiFactory=createOpenaiCommentary,deepseekFactory=createDeepseekCommentary,checkDeepseekBalance=deepseekHasBalance,standard='gist'}={}){
 const blockKey=grant&&typeof grant.id==='string'?'AI_PROVIDER_OPENAI#'+hash(grant.id):undefined;
 const active=()=>grant&&Number.isSafeInteger(grant.startMs)&&Number.isSafeInteger(grant.endMs)&&now()>=grant.startMs&&now()<grant.endMs;
 async function openaiAllowed(){
  if(!openaiApiKey||!active()||!blockKey)return false;
  try{return (await store.get(blockKey))===null}catch{return false}
 }
 async function blockOpenai(){
  try{const current=await store.get(blockKey);if(current===null)await store.transact([{key:blockKey,data:{blocked:true},expiresAtMs:grant.endMs+366*86400000}])}catch{/* ledger still applies; failed quota calls do not gain budget */}
 }
 return async (input,roomAuthorization)=>{
  const roomId=roomAuthorization?.roomId;
  if(input?.signal?.aborted||!roomStorageKey(roomId)||typeof roomAuthorization.check!=='function'||
    typeof store?.get!=='function'||typeof store?.transact!=='function')throw unavailable();
  const deadline=now()+18000;
  const live=()=>!input?.signal?.aborted&&now()<deadline;
  const beforeRequest=async(provider,body)=>{
   const isOpenai=provider==='openai';
   const maxMicroUsd=isOpenai?(boundedOpenaiRequest(body)?OPENAI_CALL_RESERVE_MICRO_USD:undefined):deepseekRequestMaxMicroUsd(body);
   if(!maxMicroUsd||!live()||(isOpenai&&!await openaiAllowed()))throw unavailable();
   const reservation=await reserveRoomAi({
    store,roomId,maxMicroUsd,now,...(isOpenai?{grant}:{}),
    prepareTransaction:async()=>{
     const authorization=await roomAuthorization.check();
     if(!live()||!authorization||(isOpenai&&!await openaiAllowed()))return {ok:false,reason:'unavailable'};
     return {ok:true,operations:[
      ...(roomAuthorization.store===store?[authorization]:[]),
      ...(isOpenai?[{key:blockKey,check:true}]:[])
     ]};
    }
   });
   if(!reservation.ok){
    if(['room_day_budget_exhausted','day_changed'].includes(reservation.reason))throw dayLimit(reservation.retryAtMs);
    throw unavailable();
   }
   if(!await roomAuthorization.check())throw unavailable();
   const maxInput=wireBytes(body)+4096;
   return {
    checkDispatch(){
     if(!live()||(isOpenai&&!active()))throw unavailable();
     if(!roomAiReservationCurrent(reservation,now()))throw dayLimit(roomAiResetAt(reservation.day));
    },
    async settleUsage(envelope){
     const cost=reportedAiCost(envelope,{model:body.model,maxInput,
      maxOutput:isOpenai?body.max_completion_tokens:body.max_tokens,
      inputRate:isOpenai?30:40,outputRate:isOpenai?60:150,deepseek:!isOpenai});
     if(cost!==undefined)await reservation.settle(cost);
    }
   };
  };
  // Luna editorial quality is not yet qualified; keep editor and commentary
  // on DeepSeek only. Clip captions and event selection use Luna, then prepaid DeepSeek.
  const order=['clip-caption','event-selection'].includes(input?.purpose)?['openai','deepseek']:['deepseek'];
  let limit;
  for(const provider of order){
   if(input?.signal?.aborted||now()>=deadline)break;
   try{
    if(provider==='openai'){
     if(!await openaiAllowed())continue;
     const generate=openaiFactory({apiKey:openaiApiKey,fetchImpl,standard,timeoutMs:Math.max(1,Math.min(14000,deadline-now())),beforeRequest:body=>beforeRequest('openai',body)});
     return await generate(input);
    }
    if(!deepseekApiKey||!await checkDeepseekBalance({apiKey:deepseekApiKey,fetchImpl,signal:input?.signal,timeoutMs:Math.max(1,Math.min(1200,deadline-now()))}))continue;
    if(now()>=deadline||input?.signal?.aborted)break;
    return await deepseekFactory({apiKey:deepseekApiKey,fetchImpl,standard,timeoutMs:Math.max(1,Math.min(14000,deadline-now())),beforeRequest:body=>beforeRequest('deepseek',body)})(input);
   }catch(error){
    if(error?.code==='COMMENTARY_ROOM_DAY_LIMIT'){limit=error;continue}
    // A valid editorial refusal/empty result is not a reason to buy another opinion.
    if(['COMMENTARY_POLICY','COMMENTARY_RESPONSE','COMMENTARY_INPUT','COMMENTARY_ABORTED'].includes(error?.code))throw error;
    // Fail closed for either quota exhaustion or a 429 rate-limit response until
    // an operator verifies the account. A fresh billing grant uses a fresh latch.
    if(provider==='openai'&&[401,402,403,429].includes(error?.status))await blockOpenai();
   }
  }
  throw limit??unavailable();
 };
}
