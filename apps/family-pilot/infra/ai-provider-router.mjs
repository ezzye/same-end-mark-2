import {createHash} from 'node:crypto';
import {createDeepseekCommentary} from '../deepseek-commentary.mjs';
import {createOpenaiCommentary} from '../openai-commentary.mjs';
import {reserveAiCredit} from './ai-credit-budget.mjs';

const unavailable=()=>Object.assign(new Error('COMMENTARY_UNAVAILABLE'),{code:'COMMENTARY_UNAVAILABLE'});
const hash=value=>createHash('sha256').update(value).digest('hex');
// Pricing verified 17 Nov 2026: Luna standard short-context $0.10 input,
// $0.50 output per million tokens; even 12-hour cache writes are $0.25.
// Complete JSON body <=48k UTF-8 bytes + 4096 framing-token allowance and
// <=1400 output tokens cost < $0.02 at those rates. Reserve the full $0.02
// permanently, including rejected output/timeouts; do not estimate refunds.
export const OPENAI_CALL_RESERVE_MICRO_USD=20_000;
export function boundedOpenaiRequest(body){
 return body?.model==='gpt-6-luna' && body.reasoning_effort==='none' && body.store===false && body.service_tier==='default' && body.stream===false && body.response_format?.type==='json_object' && Object.keys(body.response_format).length===1 &&
  Number.isSafeInteger(body.max_completion_tokens) && body.max_completion_tokens>0 && body.max_completion_tokens<=1400 &&
  Array.isArray(body.messages) && body.messages.length===2 && body.messages.every(m=>m && typeof m.content==='string' && ['system','user'].includes(m.role) && Object.keys(m).length===2) &&
  Buffer.byteLength(JSON.stringify(body),'utf8')<=48000 &&
  Object.keys(body).every(k=>['model','messages','reasoning_effort','store','service_tier','stream','max_completion_tokens','response_format'].includes(k));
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
 return async input=>{
  if(input?.signal?.aborted)throw unavailable();
  const deadline=now()+18000;
  // Luna editorial quality is not yet qualified; keep editor and commentary
  // on DeepSeek only. Clip captions and event selection use Luna, then prepaid DeepSeek.
  const order=['clip-caption','event-selection'].includes(input?.purpose)?['openai','deepseek']:['deepseek'];
  for(const provider of order){
   if(input?.signal?.aborted||now()>=deadline)break;
   try{
    if(provider==='openai'){
     if(!await openaiAllowed())continue;
     const generate=openaiFactory({apiKey:openaiApiKey,fetchImpl,standard,timeoutMs:Math.max(1,Math.min(14000,deadline-now())),beforeRequest:async body=>{
      if(!boundedOpenaiRequest(body)||!await openaiAllowed())throw unavailable();
      const reserved=await reserveAiCredit({store,grant,maxMicroUsd:OPENAI_CALL_RESERVE_MICRO_USD,nowMs:now()});
      if(!reserved.ok||!active()||input?.signal?.aborted||now()>=deadline)throw unavailable();
     }});
     return await generate(input);
    }
    if(!deepseekApiKey||!await checkDeepseekBalance({apiKey:deepseekApiKey,fetchImpl,signal:input?.signal,timeoutMs:Math.max(1,Math.min(1200,deadline-now()))}))continue;
    if(now()>=deadline||input?.signal?.aborted)break;
    return await deepseekFactory({apiKey:deepseekApiKey,fetchImpl,standard,timeoutMs:Math.max(1,Math.min(14000,deadline-now()))})(input);
   }catch(error){
    // A valid editorial refusal/empty result is not a reason to buy another opinion.
    if(['COMMENTARY_POLICY','COMMENTARY_RESPONSE','COMMENTARY_INPUT','COMMENTARY_ABORTED'].includes(error?.code))throw error;
    // Fail closed for either quota exhaustion or a 429 rate-limit response until
    // an operator verifies the account. A fresh billing grant uses a fresh latch.
    if(provider==='openai'&&[401,402,403,429].includes(error?.status))await blockOpenai();
   }
  }
  throw unavailable();
 };
}
