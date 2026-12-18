import {validDevices} from './room-devices.mjs';
import {openSync, readSync, closeSync, writeFileSync, renameSync, unlinkSync} from 'node:fs';
import {isAbsolute} from 'node:path';
import {randomBytes, createHmac, timingSafeEqual} from 'node:crypto';

// One operator process owns this private metadata file. It never contains media or sockets.
const MAX_BYTES = 16 * 1024 * 1024;
const FIELDS = ['roomId', 'sourceKey', 'profile', 'expiresAtMs', 'pendingUntil', 'started',
 'pageEpoch', 'followQuestion', 'listing', 'directoryIdentity', 'listingGeneration', 'listedJoinHash', 'directoryRequests', 'directJoinHash', 'legacyDirectJoinHash', 'directGeneration', 'directDisabled', 'undertakings', 'followers', 'devices', 'invites', 'viewerInviteSession',
 'admittedViewerSessions', 'lastHostId', 'sharing', 'publisherRegistry', 'publisherPostIndex', 'memberBindings'];
const KEYS = new Set([...FIELDS, 'hostHash', 'viewerHash']);
const hex = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const integer = value => Number.isSafeInteger(value) && value >= 0;

function validRoom(room) {
 if (!object(room) || Object.keys(room).some(key => !KEYS.has(key))) return false;
 if (!/^[A-Za-z0-9_-]{22}$/.test(room.roomId) || !/^[A-Za-z0-9_-]{43}$/.test(room.sourceKey)
  || !hex(room.hostHash) || !hex(room.viewerHash) || !integer(room.expiresAtMs)) return false;
 if (room.pageEpoch !== undefined && room.pageEpoch !== true) return false;
 if (room.profile !== undefined && !['semk2-room/1', 'independent-audio-v2'].includes(room.profile)) return false;
 if (room.pendingUntil != null && !integer(room.pendingUntil)) return false;
 if (room.started !== undefined && typeof room.started !== 'boolean') return false;
 if (room.listingGeneration !== undefined && !integer(room.listingGeneration)) return false;
 if (room.listedJoinHash !== undefined && !hex(room.listedJoinHash)) return false;
 if (room.directJoinHash !== undefined && !hex(room.directJoinHash)) return false;
 if (room.legacyDirectJoinHash !== undefined && !hex(room.legacyDirectJoinHash)) return false;
 if (room.directGeneration !== undefined && !integer(room.directGeneration)) return false;
 if (room.directDisabled !== undefined && typeof room.directDisabled !== 'boolean') return false;
 if (room.lastHostId !== undefined && !/^[A-Za-z0-9_-]{16}$/.test(room.lastHostId)) return false;
 if (room.sharing !== undefined) {
  const sharing = room.sharing;
  if (!object(sharing) || !['active', 'stopped'].includes(sharing.state) || !integer(sharing.sequence)
   || sharing.sequence < 1 || !/^[A-Za-z0-9_-]{16}$/.test(sharing.hostId)) return false;
 }
 if (room.followQuestion !== undefined && (typeof room.followQuestion !== 'string' || room.followQuestion.length > 200 || /[\x00-\x1f\x7f]/.test(room.followQuestion))) return false;
 if (room.listing !== undefined && !object(room.listing)) return false;
 if (room.viewerInviteSession !== undefined && !(hex(room.viewerInviteSession) || room.viewerInviteSession === 'spent')) return false;
 if (room.devices !== undefined && (!room.pageEpoch || !validDevices(room.devices))) return false;
 if (room.invites !== undefined && (!Array.isArray(room.invites) || room.invites.length > 200 || room.invites.some(invite => !object(invite) || !hex(invite.hash)
  || (invite.session !== undefined && !(hex(invite.session) || invite.session === 'spent')) || (invite.plan !== undefined && !hex(invite.plan))
  || (invite.untilMs !== undefined && (!hex(invite.plan) || !integer(invite.untilMs))) || (invite.post !== undefined && invite.post !== true) || Object.keys(invite).some(key => !['hash','session','plan','untilMs','post'].includes(key))))) return false;
 if (room.undertakings !== undefined && (!object(room.undertakings) || room.undertakings.ownContent !== true || !integer(room.undertakings.atMs)
  || Object.keys(room.undertakings).length !== 2)) return false;
 if (room.directoryRequests !== undefined && (!Array.isArray(room.directoryRequests) || room.directoryRequests.filter(request => request?.status === 'pending').length > 24)) return false;
 if (room.admittedViewerSessions !== undefined && (!Array.isArray(room.admittedViewerSessions) || room.admittedViewerSessions.length > 256
  || room.admittedViewerSessions.some(item => !object(item) || !hex(item.sessionHash) || !hex(item.tokenHash) || (item.request !== undefined && item.request !== true)))) return false;
 for (const key of ['directoryIdentity', 'publisherRegistry', 'publisherPostIndex', 'memberBindings']) {
  if (room[key] !== undefined && !object(room[key])) return false;
 }
 return true;
}

function boundedRead(path) {
 const fd = openSync(path, 'r');
 try {
  const buffer = Buffer.alloc(MAX_BYTES + 1);
  let length = 0, count;
  while (length < buffer.length && (count = readSync(fd, buffer, length, buffer.length - length, null)) > 0) length += count;
  if (length > MAX_BYTES) throw Error('Local room snapshot too large');
  return buffer.toString('utf8', 0, length);
 } finally { closeSync(fd); }
}

export function localRoomSnapshot(path, secret, maxRooms) {
 if (!path) return null;
 if (!isAbsolute(path) || typeof secret !== 'string' || secret.length < 16)
  throw Error('PILOT_STATE_FILE requires an absolute path and a stable PILOT_CREATE_SECRET');
 const mac = payload => createHmac('sha256', secret).update('same-end-local-snapshot-v2\0').update(payload).digest();
 const validate = records => {
  if (!Array.isArray(records) || records.length > maxRooms || records.some(room => !validRoom(room))
   || new Set(records.map(room => room.roomId)).size !== records.length) throw Error('Invalid local room snapshot');
 };
 return {
  load() {
   let raw;
   try { raw = boundedRead(path); } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
   const envelope = JSON.parse(raw);
   if (!object(envelope) || Object.keys(envelope).sort().join(',') !== 'mac,payload,version'
    || envelope.version !== 2 || typeof envelope.payload !== 'string' || !hex(envelope.mac)) throw Error('Invalid local room snapshot');
   const expected = mac(envelope.payload), received = Buffer.from(envelope.mac, 'hex');
   if (!timingSafeEqual(received, expected)) throw Error('Invalid local room snapshot authentication');
   const records = JSON.parse(envelope.payload);
   validate(records);
   return records.filter(room => room.expiresAtMs > Date.now() && (!room.pendingUntil || room.pendingUntil > Date.now()))
    .map(room => ({...room, hostHash: Buffer.from(room.hostHash, 'hex'), viewerHash: Buffer.from(room.viewerHash, 'hex'),
     members: new Map(), membershipRevision: 0, head: null, lastHeadSequence: -1, epochId: null}));
  },
  save(rooms) {
   const records = [...rooms.values()].map(room => {
    const record = {};
    for (const field of FIELDS) if (room[field] !== undefined && !(field==='followers'&&room.pageEpoch)) record[field] = room[field];
    record.hostHash = room.hostHash.toString('hex');
    record.viewerHash = room.viewerHash.toString('hex');
    return record;
   });
   validate(records);
   const payload = JSON.stringify(records);
   const contents = JSON.stringify({version: 2, payload, mac: mac(payload).toString('hex')});
   if (Buffer.byteLength(contents) > MAX_BYTES) throw Error('Local room snapshot too large');
   const temp = `${path}.${randomBytes(8).toString('hex')}.tmp`;
   try {
    writeFileSync(temp, contents, {mode: 0o600, flag: 'wx', flush: true});
    renameSync(temp, path);
   } catch (error) { try { unlinkSync(temp); } catch {} throw error; }
  }
 };
}
