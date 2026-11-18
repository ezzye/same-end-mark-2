import {createHash} from 'node:crypto';
import {roomStorageKey} from '../room-storage-key.mjs';
import {reserveAiCredit} from './ai-credit-budget.mjs';

const DAY_MS=86_400_000;
const ATTEMPTS=50;
export const ROOM_AI_DAILY_PENCE=15;
// Budget at £0.90 per USD, above the November 2026 reference rate of ~£0.76.
// Round down to whole microdollars and apply one tariff to both providers.
const PENCE_PER_USD=90;
export const ROOM_AI_DAILY_MICRO_USD=Math.floor(ROOM_AI_DAILY_PENCE*1_000_000/PENCE_PER_USD);
const int=Number.isSafeInteger;
const failure=reason=>({ok:false,reason});
const dayOf=ms=>int(ms)&&ms>=0?Math.floor(ms/DAY_MS):undefined;

export const roomAiResetAt=day=>(day+1)*DAY_MS;

export function roomAiReservationCurrent(reservation,nowMs) {
 return reservation?.ok===true && int(reservation.day) && reservation.day===dayOf(nowMs);
}

// A new room incarnation gets a new immutable ID, even when it takes over an
// existing storage slot. Use the authorised room ID, never an input source ID.
// Failed and uncertain calls retain their reservations; nothing is refunded.
export async function reserveRoomAi({store,roomId,maxMicroUsd,grant,now=Date.now,prepareTransaction}={}) {
 if(!roomStorageKey(roomId)||!int(maxMicroUsd)||maxMicroUsd<=0||typeof now!=='function')return failure('invalid_config');
 if(!store||typeof store.get!=='function'||typeof store.transact!=='function')return failure('store_unavailable');
 const day=dayOf(now());
 if(day===undefined)return failure('invalid_config');
 const expiresAtMs=(day+3)*DAY_MS;
 if(!int(expiresAtMs))return failure('invalid_config');
 const key='AI_ROOM_DAY#'+day+'#'+createHash('sha256').update(roomId).digest('hex');
 const currentDay=()=>dayOf(now())===day;
 const limit=reason=>({ok:false,reason,retryAtMs:roomAiResetAt(day)});
 async function prepare(){
  if(!currentDay())return limit('day_changed');
  const current=await store.get(key);
  const previous=current===null?0:current?.data?.reservedMicroUsd;
  if(current!==null&&(!int(current?.version)||current.version<1||current.data?.schema!==1||current.data.day!==day||
    !int(previous)||previous<0||previous>ROOM_AI_DAILY_MICRO_USD))return failure('corrupt_ledger');
  if(maxMicroUsd>ROOM_AI_DAILY_MICRO_USD-previous)return limit('room_day_budget_exhausted');
  const related=prepareTransaction?await prepareTransaction():{ok:true,operations:[]};
  if(!related.ok)return related;
  if(!currentDay())return limit('day_changed');
  const operation={key,expected:current?.version,expiresAtMs,data:{schema:1,day,reservedMicroUsd:previous+maxMicroUsd}};
  return {ok:true,operations:[operation,...related.operations]};
 }

 // Keep the two budget checks and any route-specific claims in one transaction.
 // If one cannot be charged, neither ledger changes.
 if(grant!==undefined){
  const result=await reserveAiCredit({store,grant,maxMicroUsd,now,prepareTransaction:prepare});
  if(!result.ok)return result;
  return currentDay()?{ok:true,day}:limit('day_changed');
 }
 for(let i=0;i<ATTEMPTS;i++){
  try{
   const pending=await prepare();
   if(!pending.ok)return pending;
   if(!currentDay())return limit('day_changed');
   if(await store.transact(pending.operations))return currentDay()?{ok:true,day}:limit('day_changed');
  }catch{return failure('store_unavailable')}
 }
 return failure('store_contention');
}
