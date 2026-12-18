import {createHmac, randomBytes, timingSafeEqual} from 'node:crypto';
import {pageRoomId,pageChallengeBytes,pageDeleteBytes,verifyPageProof,verifyPageBytes} from '../page-manifest.mjs';
import {approvalNeeded,memberLink} from './room-directory.mjs';
import {readPlannedClaim} from './plan-invitations.mjs';
import {admissionToken,invitationAccess,InvitationUsedError,tokenHash,viewerSessionHash} from './room-invitations.mjs';
import {deviceAccess} from './room-devices.mjs';
import {pageDirectoryKey,pageInboxKey,pageFollowersKey} from './page-directory-state.mjs';
import {CHAT_ROOM_PROFILE} from '../room-profile.mjs';

export const PAGE_ENDPOINT='/api/page';
const shape=(value,...keys)=>value && typeof value==='object' && !Array.isArray(value) &&
  Object.keys(value).length===keys.length && keys.every(key=>Object.hasOwn(value,key));
const same=(a,b)=>typeof a==='string' && typeof b==='string' && a.length===b.length &&
  a.length===Buffer.byteLength(a) && timingSafeEqual(Buffer.from(a),Buffer.from(b));
const result=(status,data)=>({status,data});
const bad=()=>result(400,{error:'Invalid page request'});
const forbidden=()=>result(403,{error:'Page credentials required'});
const viewerDenied=sessionHash=>sessionHash?result(403,{error:'Page credentials required',code:'link-unavailable'}):forbidden();
const conflict=()=>result(409,{error:'The page has changed. Reload its current revision.'});
const deleted=()=>result(410,{error:'This room has been deleted.',code:'page-deleted'});
export const pageKey=id=>'PAGE#'+id;
const challengeTtl=60_000;

// The durable item contains no post list or content. The same room's signaling
// item, used challenges and membership retain their own short-lived TTLs.
export function makePageCoordinator({store,secret,epoch,requestedEpoch,deletion,now=Date.now}) {
  const mac=(...parts)=>createHmac('sha256',secret).update(JSON.stringify(parts)).digest('base64url');
  function validChallenge(roomId,challenge) {
    if (typeof challenge!=='string' || challenge.length>180) return false;
    const [expiry,nonce,tag,...extra]=challenge.split('.');
    const at=now(), until=Number(expiry);
    return !extra.length && Number.isSafeInteger(until) && until>at && until<=at+challengeTtl &&
      /^[A-Za-z0-9_-]{32}$/.test(nonce) && same(tag,mac('page-challenge/1',roomId,expiry,nonce));
  }
  async function credentials(record,owner,grant,ownerInvite=false,deviceId) {
    const {roomId,sourceKey}=record;
    const viewerToken=mac('page-viewer/1',roomId,sourceKey);
    const hostFor=expiresAtMs=>mac('page-host/1',roomId,sourceKey,expiresAtMs);
    const expiresAtMs=await epoch({roomId,sourceKey,viewerToken,hostFor});
    if (expiresAtMs===null) return conflict();
    return result(200,{roomId,sourceKey,viewerToken:grant??viewerToken,expiresAtMs,profile:CHAT_ROOM_PROFILE,...(ownerInvite?{ownerInvite:true}:{}),...(deviceId?{deviceId}:{}),...(owner?{hostToken:hostFor(expiresAtMs),registration:mac('page-registration/1',roomId)}:{})});
  }
  return async (body,{canRegister=false,boundDeviceOnly=false}={})=>{
    const {roomId,action}=body??{};
    if (typeof roomId!=='string' || !/^[A-Za-z0-9_-]{21}[AQgw]$/.test(roomId)) return bad();
    const key=pageKey(roomId);
    const restored=typeof body.registration==='string' && same(body.registration,mac('page-registration/1',roomId));
    const registrationFields=Object.hasOwn(body,'registration')?['registration']:[];
    const stored=await store.get(key), record=stored?.data;
    // Keep only the room ID and deletion state so an old registration receipt cannot recreate the room.
    if (record?.deleted===true) return deleted();
    if (action==='head' && shape(body,'action','roomId')) return record?result(200,record):result(404,{error:'Page unavailable'});
    if (action==='viewer' && shape(body,'action','roomId','viewerToken',...(Object.hasOwn(body,'viewerSessionKey')?['viewerSessionKey']:[]))) {
      const {viewerToken}=body, sessionHash=viewerSessionHash(body.viewerSessionKey);
      if (!record || !admissionToken(viewerToken) || (body.viewerSessionKey!==undefined&&!sessionHash))return viewerDenied(sessionHash);
      const access=(await store.get(pageDirectoryKey(roomId)))?.data;
      const device=deviceAccess(access,viewerToken,sessionHash,now());
      if(boundDeviceOnly&&!device?.session)return viewerDenied(sessionHash);
      if(device)return credentials(record,false,viewerToken,false,device.id);
      const viewerHash=tokenHash(mac('page-viewer/1',roomId,record.sourceKey));
      const invitation=invitationAccess({...access,viewerHash},viewerToken,sessionHash);
      if (invitation==='used') {
        const error=new InvitationUsedError();
        return result(error.status,{code:error.code,error:error.message});
      }
      if (invitation) {
        try { await readPlannedClaim(store,{...access,roomId},viewerToken,sessionHash,now()); }
        catch (error) { if(error.status===403)return result(403,{code:error.code,error:error.message});throw error; }
        return credentials(record,false,viewerToken,true);
      }
      let expiresAtMs;
      try { expiresAtMs=await requestedEpoch?.(record,viewerToken,sessionHash); }
      catch (error) { if(error.status===403)return result(403,{code:error.code,error:error.message});throw error; }
      if (expiresAtMs && expiresAtMs>now())return result(200,{roomId,sourceKey:record.sourceKey,viewerToken,expiresAtMs,profile:CHAT_ROOM_PROFILE});
      if (access&&memberLink(access,viewerToken))return result(403,approvalNeeded({...access,roomId}));
      return viewerDenied(sessionHash);
    }
    if (action==='challenge' && shape(body,'action','roomId',...registrationFields)) {
      if (!record && !canRegister && !restored) return forbidden();
      const expiry=String(now()+challengeTtl), nonce=randomBytes(24).toString('base64url');
      return result(200,{challenge:[expiry,nonce,mac('page-challenge/1',roomId,expiry,nonce)].join('.')});
    }
    if (action==='delete' && shape(body,'action','roomId','sourceKey','challenge','signature',...registrationFields)) {
      const {sourceKey,challenge,signature}=body;
      if ((!record && !restored) || (record && sourceKey!==record.sourceKey) ||
          !validChallenge(roomId,challenge) || await pageRoomId(sourceKey).catch(()=>null)!==roomId ||
          !await verifyPageBytes(sourceKey,pageDeleteBytes(challenge,roomId),signature)) return forbidden();
      const [linked,transport]=await Promise.all([
        Promise.all([pageDirectoryKey(roomId),pageInboxKey(roomId),pageFollowersKey(roomId)].map(async key=>({key,row:await store.get(key)}))),
        deletion?.(roomId,sourceKey)
      ]);
      const ok=await store.transact([
        {key,expected:stored?.version,data:{deleted:true},durable:true},
        ...linked.map(({key,row})=>({key,expected:row?.version,...(row?{remove:true}:{check:true})})),
        ...(transport?.writes??[]),
        {key:'PAGE-CLAIM#'+mac('page-spent/1',challenge),data:{spent:true},expiresAtMs:Number(challenge.split('.')[0])}
      ]);
      if (!ok) return (await store.get(key))?.data?.deleted===true?deleted():conflict();
      await transport?.close?.();
      return result(200,{deleted:true});
    }
    const open=action==='open';
    if (!(open?shape(body,'action','roomId','sourceKey','proof','challenge','signature',...registrationFields):
      action==='publish'&&shape(body,'action','roomId','proof'))) return bad();
    const sourceKey=open?body.sourceKey:record?.sourceKey, proof=body.proof;
    if (!record && !(open&&(canRegister||restored))) return forbidden();
    if (typeof sourceKey!=='string' || !/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(sourceKey) ||
        proof?.roomId!==roomId || (record && sourceKey!==record.sourceKey) || await pageRoomId(sourceKey)!==roomId ||
        !await verifyPageProof(proof,sourceKey)) return forbidden();
    const head={roomId,sourceKey,revision:proof.revision,hash:proof.hash};
    const current=record && record.revision===head.revision && record.hash===head.hash;
    if (!open) {
      if (current) return result(200,record);
      if (proof.revision!==record.revision+1 || proof.previousHash!==record.hash) return conflict();
      if (await store.transact([{key,expected:stored.version,data:head,durable:true}])) return result(200,head);
      const winner=(await store.get(key))?.data;
      return winner?.revision===head.revision && winner.hash===head.hash ? result(200,winner) : conflict();
    }
    if (!validChallenge(roomId,body.challenge) || !await verifyPageBytes(sourceKey,pageChallengeBytes(body.challenge,proof),body.signature)) return forbidden();
    if (record && !current) return conflict();
    const spentKey='PAGE-CLAIM#'+mac('page-spent/1',body.challenge);
    const ok=await store.transact([
      record?{key,expected:stored.version,check:true}:{key,data:head,durable:true},
      {key:spentKey,data:{spent:true},expiresAtMs:Number(body.challenge.split('.')[0])}
    ]);
    if (!ok) return conflict();
    return credentials(head,true);
  };
}
