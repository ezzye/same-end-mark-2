import {ROOM_LIFETIME_MS} from '../room-lifetime.mjs';
import {CHAT_ROOM_PROFILE, ROOM_ID_PATTERN} from '../room-profile.mjs';
import {unb64} from './authority';

/** The owner's way back into a watch room in this browser profile. */
export type OwnerRoomRecord = {roomId:string; sourceKey:string; privateKey:CryptoKey; token:string; invitation:string; expiresAt:number; savedAt:number};

const key = (value:unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
export function validOwnerRoom(value:unknown, now:number, origin:string): value is OwnerRoomRecord {
  const room = value as OwnerRoomRecord;
  if (!room || typeof room !== 'object' || typeof room.roomId !== 'string' || !ROOM_ID_PATTERN.test(room.roomId) ||
    !key(room.sourceKey) || !key(room.token) || typeof room.invitation !== 'string' || room.invitation.length > 2048 ||
    !Number.isSafeInteger(room.expiresAt) || room.expiresAt <= now ||
    !Number.isSafeInteger(room.savedAt) || room.savedAt < 0 || room.savedAt > now + 60_000 ||
    room.expiresAt > room.savedAt + ROOM_LIFETIME_MS + 60_000 ||
    room.privateKey?.type !== 'private' || room.privateKey.algorithm?.name !== 'Ed25519' ||
    !room.privateKey.usages?.includes('sign')) return false;
  try {
    const link = new URL(room.invitation);
    const params = new URLSearchParams(link.hash.slice(1));
    const join = params.get('join');
    return link.origin === origin && link.pathname === '/' && !link.search && !link.username && !link.password &&
      [...params].length === 4 && params.get('room') === room.roomId && params.get('mode') === CHAT_ROOM_PROFILE &&
      params.get('source') === room.sourceKey && key(join) && join !== room.token;
  } catch {
    return false;
  }
}

export async function matchesOwnerSigningKey(room:OwnerRoomRecord):Promise<boolean> {
  try {
    const publicKey = await crypto.subtle.importKey('raw', unb64(room.sourceKey), 'Ed25519', false, ['verify']);
    const challenge = new TextEncoder().encode('same-end-owner-return-v1');
    const signature = await crypto.subtle.sign('Ed25519', room.privateKey, challenge);
    return await crypto.subtle.verify('Ed25519', publicKey, signature, challenge);
  } catch {
    return false;
  }
}

function openBacking(factory:IDBFactory):Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open('same-end-owner-room', 1);
    let blocked = false;
    request.onupgradeneeded = () => request.result.createObjectStore('room');
    request.onsuccess = () => {
      if (blocked) request.result.close();
      else resolve(request.result);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => { blocked = true; reject(Error('Room storage is blocked')); };
  });
}

export function createOwnerRoomStore(options:{factory?:IDBFactory|null; now?:()=>number; origin?:string} = {}) {
  const now = options.now ?? Date.now;
  const origin = options.origin ?? globalThis.location?.origin ?? '';
  let factory:IDBFactory|null|undefined;
  try { factory = options.factory === undefined ? globalThis.indexedDB : options.factory; } catch { /* Storage is unavailable. */ }

  // Read and write in the same transaction so one tab's cleanup cannot delete another tab's room.
  async function update(change:(rooms:OwnerRoomRecord[])=>OwnerRoomRecord[]):Promise<OwnerRoomRecord[]|undefined> {
    if (!factory) return;
    try {
      const db = await openBacking(factory);
      try {
        return await new Promise((resolve, reject) => {
          const tx = db.transaction('room', 'readwrite');
          const store = tx.objectStore('room');
          const get = store.get('current');
          let result:OwnerRoomRecord[];
          get.onsuccess = () => {
            const saved = get.result;
            const values = Array.isArray(saved) ? saved : saved ? [saved] : [];
            const rooms = values.filter(value => validOwnerRoom(value, now(), origin));
            result = change(rooms);
            if (result !== rooms || rooms.length !== values.length) {
              if (result.length) store.put(result, 'current');
              else store.delete('current');
            }
          };
          tx.oncomplete = () => resolve(result);
          tx.onerror = tx.onabort = () => reject(tx.error);
        });
      } finally { db.close(); }
    } catch { /* A browser can still create and use rooms without storage. */ }
  }

  return {
    async save(record:Omit<OwnerRoomRecord,'savedAt'>):Promise<boolean> {
      const savedAt = now();
      const value = {...record, savedAt};
      if (!validOwnerRoom(value, savedAt, origin)) return false;
      return !!await update(rooms => [...rooms.filter(room => room.roomId !== value.roomId), value]);
    },
    async load(roomId?:string):Promise<OwnerRoomRecord|undefined> {
      const rooms = await update(rooms => rooms);
      return roomId === undefined ? rooms?.at(-1) : rooms?.find(room => room.roomId === roomId);
    },
    async clear(roomId:string):Promise<void> {
      await update(rooms => rooms.filter(room => room.roomId !== roomId));
    },
  };
}
