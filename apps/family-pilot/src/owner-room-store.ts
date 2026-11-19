/** The owner's way back into their room (ADR-077). A room lives for a day; the page that created it may be closed,
 * reloaded or lose its tab share long before that. The host credential and the signing key are kept in this browser
 * profile only, in IndexedDB, and removed when the owner leaves the room, when the room expires, or when the server
 * no longer accepts them. Nothing here is sent anywhere. */
export type OwnerRoomRecord = {roomId:string; sourceKey:string; privateKey:CryptoKey; token:string; invitation:string; expiresAt:number; savedAt:number};
type Backing = {get:()=>Promise<unknown>; set:(value:OwnerRoomRecord)=>Promise<void>; clear:()=>Promise<void>};

const text = (value:unknown, max:number): value is string => typeof value === 'string' && value.length > 0 && value.length <= max;
export function validOwnerRoom(value:unknown, now:number): value is OwnerRoomRecord {
  const r = value as OwnerRoomRecord;
  return !!r && typeof r === 'object' && text(r.roomId, 128) && text(r.sourceKey, 64) && text(r.token, 128) && text(r.invitation, 2048) &&
    Number.isSafeInteger(r.expiresAt) && r.expiresAt > now && Number.isSafeInteger(r.savedAt) && r.savedAt <= now + 60_000 &&
    !!r.privateKey && typeof r.privateKey === 'object' && (r.privateKey as CryptoKey).type === 'private';
}
function indexedBacking(factory:IDBFactory|undefined):Backing|undefined {
  if (!factory) return undefined;
  const open = () => new Promise<IDBDatabase>((resolve, reject) => {
    const request = factory.open('same-end-owner-room', 1);
    request.onupgradeneeded = () => { request.result.createObjectStore('room'); };
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); request.onblocked = () => reject(Error('blocked'));
  });
  const run = async <T>(mode:IDBTransactionMode, work:(store:IDBObjectStore)=>IDBRequest<T>) => {
    const db = await open();
    try { return await new Promise<T>((resolve, reject) => { const tx = db.transaction('room', mode), request = work(tx.objectStore('room')); tx.oncomplete = () => resolve(request.result); tx.onerror = tx.onabort = () => reject(tx.error); }); }
    finally { db.close(); }
  };
  return {get: () => run('readonly', s => s.get('current')), set: async value => { await run('readwrite', s => s.put(value, 'current')); }, clear: async () => { await run('readwrite', s => s.delete('current')); }};
}
/** Every method is best effort: a browser without storage simply has no way back, as before. */
export function createOwnerRoomStore(options:{backing?:Backing; now?:()=>number} = {}) {
  const now = options.now ?? Date.now;
  let backing:Backing|undefined;
  try { backing = options.backing ?? indexedBacking(typeof indexedDB === 'undefined' ? undefined : indexedDB); } catch { backing = undefined; }
  return {
    async save(record:Omit<OwnerRoomRecord,'savedAt'>):Promise<boolean> {
      const value = {...record, savedAt: now()};
      if (!backing || !validOwnerRoom(value, now())) return false;
      try { await backing.set(value); return true; } catch { return false; }
    },
    /** The saved room, if it is still within its life. An expired or damaged record is removed. */
    async load():Promise<OwnerRoomRecord|undefined> {
      if (!backing) return undefined;
      try { const value = await backing.get(); if (validOwnerRoom(value, now())) return value; if (value !== undefined) await backing.clear(); } catch { /* No way back. */ }
      return undefined;
    },
    async clear(roomId?:string):Promise<void> {
      if (!backing) return;
      try { if (roomId !== undefined) { const value = await backing.get() as OwnerRoomRecord|undefined; if (value && value.roomId !== roomId) return; } await backing.clear(); } catch { /* Best effort. */ }
    },
  };
}
