import {readFileSync, writeFileSync, renameSync, unlinkSync} from 'node:fs';
import {isAbsolute} from 'node:path';
import {randomBytes,createHmac} from 'node:crypto';

// An opt-in, single-process snapshot. This is metadata, never peer sockets or media.
const fields=['roomId','sourceKey','profile','expiresAtMs','pendingUntil','started','listing','directoryRequests','directJoinHash','directGeneration','directDisabled','admittedViewerSessions','publisherRegistry','publisherPostIndex','memberBindings'];
export function localRoomSnapshot(path,secret){
 if(!path)return null;
 if(!isAbsolute(path)||typeof secret!=='string'||secret.length<16)throw Error('PILOT_STATE_FILE requires an absolute path and a stable PILOT_CREATE_SECRET');
 const secretCheck=createHmac('sha256',secret).update('same-end-local-snapshot-v1').digest('hex');
 return {
  load(){let raw;try{raw=readFileSync(path,'utf8')}catch(e){if(e.code==='ENOENT')return [];throw e}const doc=JSON.parse(raw);if(doc.version!==1||doc.secretCheck!==secretCheck||!Array.isArray(doc.rooms))throw Error('Invalid local room snapshot');return doc.rooms.filter(r=>r.expiresAtMs>Date.now()&&(!r.pendingUntil||r.pendingUntil>Date.now())).map(r=>{if(typeof r.roomId!=='string'||!/^[a-f0-9]{64}$/.test(r.hostHash)||!/^[a-f0-9]{64}$/.test(r.viewerHash))throw Error('Invalid local room snapshot');return {...r,hostHash:Buffer.from(r.hostHash,'hex'),viewerHash:Buffer.from(r.viewerHash,'hex'),members:new Map(),membershipRevision:0,head:null,lastHeadSequence:-1,epochId:null}})},
  save(rooms){const records=[...rooms.values()].map(r=>{const item={};for(const f of fields)if(r[f]!==undefined)item[f]=r[f];item.hostHash=r.hostHash.toString('hex');item.viewerHash=r.viewerHash.toString('hex');return item});const temp=`${path}.${randomBytes(8).toString('hex')}.tmp`;try{writeFileSync(temp,JSON.stringify({version:1,secretCheck,rooms:records}),{mode:0o600,flag:'wx',flush:true});renameSync(temp,path)}catch(e){try{unlinkSync(temp)}catch{}throw e}}
 };
}
