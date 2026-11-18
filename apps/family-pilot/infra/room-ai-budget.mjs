import {createHash,randomUUID} from 'node:crypto';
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

function validDailyRow(row,day) {
 return int(row?.version)&&row.version>0&&row.data?.schema===1&&row.data.day===day&&
   int(row.data.reservedMicroUsd)&&row.data.reservedMicroUsd>=0&&row.data.reservedMicroUsd<=ROOM_AI_DAILY_MICRO_USD;
}

// A new room incarnation gets a new immutable ID, even when it takes over an
// existing storage slot. Use the authorised room ID, never an input source ID.
// Failed and uncertain calls retain the full reservation.
export async function reserveRoomAi({store,roomId,maxMicroUsd,grant,now=Date.now,prepareTransaction}={}) {
 if(!roomStorageKey(roomId)||!int(maxMicroUsd)||maxMicroUsd<=0||typeof now!=='function')return failure('invalid_config');
 if(!store||typeof store.get!=='function'||typeof store.transact!=='function')return failure('store_unavailable');
 const day=dayOf(now());
 if(day===undefined)return failure('invalid_config');
 const expiresAtMs=(day+3)*DAY_MS;
 if(!int(expiresAtMs))return failure('invalid_config');
 const key='AI_ROOM_DAY#'+day+'#'+createHash('sha256').update(roomId).digest('hex');
 const chargeKey='AI_ROOM_CHARGE#'+randomUUID();
 const charge={schema:1,roomDayKey:key,maxMicroUsd};
 const currentDay=()=>dayOf(now())===day;
 const limit=reason=>({ok:false,reason,retryAtMs:roomAiResetAt(day)});
 async function prepare(){
  if(!currentDay())return limit('day_changed');
  const current=await store.get(key);
  if(current!==null&&!validDailyRow(current,day))return failure('corrupt_ledger');
  const previous=current?.data.reservedMicroUsd??0;
  if(maxMicroUsd>ROOM_AI_DAILY_MICRO_USD-previous)return limit('room_day_budget_exhausted');
  const related=prepareTransaction?await prepareTransaction():{ok:true,operations:[]};
  if(!related.ok)return related;
  if(!currentDay())return limit('day_changed');
  const operation={key,expected:current?.version,expiresAtMs,data:{schema:1,day,reservedMicroUsd:previous+maxMicroUsd}};
  return {ok:true,operations:[operation,{key:chargeKey,expiresAtMs,data:charge},...related.operations]};
 }

 // The receipt and room balance change together. Retries cannot release the
 // same reservation twice. Keep the full amount if any check or write fails.
 async function settle(actualMicroUsd){
  if(!int(actualMicroUsd)||actualMicroUsd<=0||actualMicroUsd>=maxMicroUsd)return false;
  for(let i=0;i<8&&currentDay();i++){
   try{
    const [current,receipt]=await Promise.all([store.get(key),store.get(chargeKey)]);
    if(!int(receipt?.version)||receipt.version<1||receipt.data?.schema!==1||receipt.data.roomDayKey!==key||receipt.data.maxMicroUsd!==maxMicroUsd)return false;
    if(Object.hasOwn(receipt.data,'settledMicroUsd'))return receipt.data.settledMicroUsd===actualMicroUsd;
    if(!validDailyRow(current,day)||current.data.reservedMicroUsd<maxMicroUsd||!currentDay())return false;
    if(await store.transact([
     {key,expected:current.version,expiresAtMs,data:{...current.data,reservedMicroUsd:current.data.reservedMicroUsd-maxMicroUsd+actualMicroUsd}},
     {key:chargeKey,expected:receipt.version,expiresAtMs,data:{...charge,settledMicroUsd:actualMicroUsd}}
    ]))return true;
   }catch{return false}
  }
  return false;
 }
 const admitted=()=>currentDay()?{ok:true,day,settle}:limit('day_changed');

 // Keep the two budget checks and any route-specific claims in one transaction.
 // If one cannot be charged, neither ledger changes.
 if(grant!==undefined){
  const result=await reserveAiCredit({store,grant,maxMicroUsd,now,prepareTransaction:prepare});
  if(!result.ok)return result;
  return admitted();
 }
 for(let i=0;i<ATTEMPTS;i++){
  try{
   const pending=await prepare();
   if(!pending.ok)return pending;
   if(!currentDay())return limit('day_changed');
   if(await store.transact(pending.operations))return admitted();
  }catch{return failure('store_unavailable')}
 }
 return failure('store_contention');
}
