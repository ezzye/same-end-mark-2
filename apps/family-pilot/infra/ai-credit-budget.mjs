import {createHash} from 'node:crypto';

// Reserve before every outbound call, using verified grant identity, dates, pricing,
// and maximum request bounds. This only caps callers using this durable store, not
// organisation-wide spend. Never refund a reservation, even on uncertain failure.
// A new verified grant requires an explicit new identity; no calendar reset occurs.
// store.get(key) returns null or {version,data}; store.transact([op]) atomically
// compares expected version and returns false on conflict. Reservations return
// {ok:true,reservedMicroUsd,remainingMicroUsd} or {ok:false,reason}.
const MAX_BUDGET=190_000_000, RETENTION=366*24*60*60*1000, ATTEMPTS=50;
const int=Number.isSafeInteger;
export const validAiCreditGrant=g=>g && typeof g==='object' && !Array.isArray(g) && typeof g.id==='string' && g.id.length>0 && g.id.length<=256 && g.id.trim()===g.id && int(g.startMs) && g.startMs>=0 && int(g.endMs) && g.endMs>g.startMs && int(g.endMs+RETENTION) && int(g.budgetMicroUsd) && g.budgetMicroUsd>0 && g.budgetMicroUsd<=MAX_BUDGET;
const validLedger=d=>d && typeof d==='object' && !Array.isArray(d) && d.schema===1 && validAiCreditGrant(d.grant) && int(d.reservedMicroUsd) && d.reservedMicroUsd>=0 && d.reservedMicroUsd<=d.grant.budgetMicroUsd;
const same=(a,b)=>a.id===b.id && a.startMs===b.startMs && a.endMs===b.endMs && a.budgetMicroUsd===b.budgetMicroUsd;

export function openaiGrantBlockKey(grant){
 return grant&&typeof grant.id==='string'?'AI_PROVIDER_OPENAI#'+createHash('sha256').update(grant.id).digest('hex'):undefined;
}

export async function blockOpenaiGrant({store,grant}){
 const key=openaiGrantBlockKey(grant);
 try{if(await store.get(key)===null)await store.transact([{key,data:{blocked:true},expiresAtMs:grant.endMs+RETENTION}]);}
 catch{/* Ledger still applies; failed quota calls do not gain budget. */}
}

// An optional transaction preparation function rereads related records on each
// conflict. Its writes must commit with the grant increment or all fail together.
export async function reserveAiCredit({store,grant,maxMicroUsd,nowMs,now=Date.now,prepareTransaction}={}){
 if(!validAiCreditGrant(grant) || !int(maxMicroUsd) || maxMicroUsd<=0 || (nowMs!==undefined ? !int(nowMs) : typeof now!=='function')) return {ok:false,reason:'invalid_config'};
 if(!store || typeof store.get!=='function' || typeof store.transact!=='function') return {ok:false,reason:'store_unavailable'};
 const time=()=>nowMs===undefined?now():nowMs;
 const g={id:grant.id,startMs:grant.startMs,endMs:grant.endMs,budgetMicroUsd:grant.budgetMicroUsd};
 const active=ms=>int(ms)&&ms>=g.startMs&&ms<g.endMs;
 const key='AI_CREDIT_GRANT#'+createHash('sha256').update(g.id,'utf8').digest('hex');
 for(let i=0;i<ATTEMPTS;i++){
  if(!active(time())) return {ok:false,reason:'grant_inactive'};
  let current;
  try{current=await store.get(key)}catch{return {ok:false,reason:'store_unavailable'}}
  if(current!==null && (!current || !int(current.version) || current.version<1 || !validLedger(current.data))) return {ok:false,reason:'corrupt_ledger'};
  if(current!==null && !same(current.data.grant,g)) return {ok:false,reason:'grant_mismatch'};
  const reserved=current===null?0:current.data.reservedMicroUsd;
  if(maxMicroUsd>g.budgetMicroUsd-reserved) return {ok:false,reason:'budget_exhausted'};
  if(!active(time())) return {ok:false,reason:'grant_inactive'};
  const next=reserved+maxMicroUsd;
  const op={key,data:{schema:1,grant:g,reservedMicroUsd:next},expiresAtMs:g.endMs+RETENTION};
  if(current!==null) op.expected=current.version;
  try{
   const related=prepareTransaction?await prepareTransaction():{ok:true,operations:[]};
   if(!related.ok)return related;
   if(!active(time())) return {ok:false,reason:'grant_inactive'};
   if(await store.transact([op,...related.operations])) return {ok:true,reservedMicroUsd:next,remainingMicroUsd:g.budgetMicroUsd-next};
  }
  catch{return {ok:false,reason:'store_unavailable'}}
 }
 return {ok:false,reason:'store_contention'};
}
