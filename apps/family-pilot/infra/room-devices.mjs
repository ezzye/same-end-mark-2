import {randomBytes} from 'node:crypto';
import {admissionToken,tokenHash,viewerSessionHash,RoomLinkUnavailableError} from './room-invitations.mjs';

export const deviceActions=new Set(['pair-create','pair-list','pair-revoke','pair-stop']);
const lifetime=10*60_000,limit=8;
const id=value=>typeof value==='string'&&/^[a-f0-9]{24}$/.test(value);
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const active=(device,at)=>!!device.session||device.untilMs>at;
export function validDevices(value){
 return Array.isArray(value)&&value.length<=limit&&value.every(device=>device&&id(device.id)&&hash(device.hash)&&
  Number.isSafeInteger(device.untilMs)&&device.untilMs>0&&(device.session===undefined||hash(device.session))&&
  Object.keys(device).every(key=>['id','hash','untilMs','session'].includes(key)));
}

// A pairing link is never a guest invitation. First successful socket authentication
// binds it to this browser session, in the same transaction as ready membership.
export function deviceAccess(room,token,session,at){
 if(!hash(session)||!admissionToken(token)||!room?.devices?.length)return;
 const digest=tokenHash(token);
 return room.devices.find(device=>device.hash===digest&&active(device,at)&&(!device.session||device.session===session));
}
export function bindDevice(room,token,session,at){
 const device=deviceAccess(room,token,session,at);
 if(!device)throw new RoomLinkUnavailableError();
 if(!device.session)room.devices=room.devices.map(row=>row===device?{...row,session}:row);
}

export function manageDevices(room,body,host,peers,at){
 if(room.pageEpoch!==true)throw Error('Open a saved room first.');
 const check=(...fields)=>{
  if(Object.keys(body).some(key=>!['action','roomId',...fields].includes(key)))throw Error('Invalid pairing request');
 };
 const devices=(room.devices??[]).filter(device=>active(device,at));
 if(body.action==='pair-stop'){
  check('token','viewerSessionKey');
  const current=deviceAccess(room,body.token,viewerSessionHash(body.viewerSessionKey),at);
  if(!current?.session)throw new RoomLinkUnavailableError();
  room.devices=devices.filter(device=>device.id!==current.id);
  return {removed:true};
 }
 if(!host)throw Error('Host access required');
 if(body.action==='pair-revoke'){
  check('hostToken','pendingOnly','deviceId');
  if(!id(body.deviceId)||body.pendingOnly!==undefined&&body.pendingOnly!==true)throw Error('Invalid device');
  // Closing a QR sheet that has just been scanned must not unpair a newly attached browser.
  room.devices=devices.filter(device=>device.id!==body.deviceId||(body.pendingOnly&&device.session));
  return {removed:room.devices.length!==devices.length};
 }
 check('hostToken');
 if(body.action==='pair-create'){
  const paired=devices.filter(device=>device.session);
  if(paired.length>=limit)throw Error('Remove a device before pairing another.');
  const token=randomBytes(32).toString('base64url'),deviceId=randomBytes(12).toString('hex'),untilMs=at+lifetime;
  room.devices=[...paired,{id:deviceId,hash:tokenHash(token),untilMs}];
  return {token,deviceId,untilMs};
 }
 if(body.action!=='pair-list')throw Error('Invalid pairing request');
 return {devices:devices.map(device=>{
  if(!device.session)return {deviceId:device.id,untilMs:device.untilMs};
  const peer=peers.find(member=>member.role==='viewer'&&member.viewerTokenHash===device.hash&&member.sessionHash===device.session);
  return {deviceId:device.id,...(peer?{peerId:peer.id}:{})};
 })};
}

// Both transports remove only the bound member. A normal guest using the
// same browser for a different visit keeps their own grant.
export function revokedDevice(previous,room,action){
 if(action!=='pair-revoke'&&action!=='pair-stop')return;
 return previous?.find(device=>device.session&&!room.devices?.some(item=>item.id===device.id));
}
