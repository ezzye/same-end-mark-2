import {b64, unb64} from './b64url';
import {cleanNickname} from './nickname';
import {isTimeZone} from './local-time';

/**
 * Who this browser is to other people: a nickname they chose and a key that stays the same from visit to visit.
 * The sealing key lets others write to this person so that nobody in between can read it (ADR-119).
 */
export type Person = {nickname:string; publicKey?:string; privateKey?:CryptoKey; sealPublic?:string; sealPrivate?:CryptoKey;
  /** The time zone this person reads times in. Without one, times follow the device (ADR-121). */
  timeZone?:string};
type Seal = {sealPublic:string; sealPrivate:CryptoKey};
type KeyPairData = {publicKey:string; privateKey:CryptoKey};
type Saved = Person & {createdAt:number};

function hasKey(person:Person): person is Person & KeyPairData {
  const {publicKey, privateKey} = person;
  return isPersonKey(publicKey) &&
    privateKey?.type === 'private' && privateKey.algorithm?.name === 'Ed25519' &&
    !!privateKey.usages?.includes('sign') && privateKey.extractable === false;
}

export const isPersonKey = (value:unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(value);
/** An uncompressed P-256 public key: 65 bytes. */
export const isSealKey = (value:unknown): value is string =>
  typeof value === 'string' && /^B[A-P][A-Za-z0-9_-]{84}[AEIMQUYcgkosw048]$/.test(value);

function hasSeal(person:Person): person is Person & Seal {
  const {sealPublic, sealPrivate} = person;
  return isSealKey(sealPublic) && sealPrivate?.type === 'private' && sealPrivate.extractable === false &&
    sealPrivate.algorithm?.name === 'ECDH' && (sealPrivate.algorithm as EcKeyAlgorithm).namedCurve === 'P-256' &&
    !!sealPrivate.usages?.includes('deriveBits');
}

function withoutSeal<T extends Person>(person:T): Omit<T,'sealPublic'|'sealPrivate'> {
  const {sealPublic:_public, sealPrivate:_private, ...rest} = person;
  return rest;
}

function validSaved(value:unknown): value is Saved {
  const saved = value as Saved;
  return !!saved && typeof saved === 'object' && typeof saved.nickname === 'string' && saved.nickname === cleanNickname(saved.nickname) &&
    Number.isSafeInteger(saved.createdAt) &&
    (hasKey(saved) || saved.publicKey === undefined && saved.privateKey === undefined);
}

/** True when the saved private key signs for the saved public key. */
export async function ownsKey(person:Person):Promise<boolean> {
  if (!person.publicKey || !person.privateKey) return false;
  try {
    const publicKey = await crypto.subtle.importKey('raw', unb64(person.publicKey), 'Ed25519', false, ['verify']);
    const challenge = new TextEncoder().encode('same-end-person-v1');
    return await crypto.subtle.verify('Ed25519', publicKey, await crypto.subtle.sign('Ed25519', person.privateKey, challenge), challenge);
  } catch {
    return false;
  }
}

async function newKey():Promise<KeyPairData|undefined> {
  try {
    const pair = await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify']) as CryptoKeyPair;
    return {publicKey:b64(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))), privateKey:pair.privateKey};
  } catch { /* The browser cannot make this kind of key. The nickname still works. */ }
}

async function newSeal():Promise<Seal|undefined> {
  try {
    const pair = await crypto.subtle.generateKey({name:'ECDH', namedCurve:'P-256'}, false, ['deriveBits']) as CryptoKeyPair;
    return {sealPublic:b64(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))), sealPrivate:pair.privateKey};
  } catch { /* Rooms from this browser can still use ordinary join requests. */ }
}

/** Keep the previously released database version usable by already open tabs. */
function openPersonDb(factory:IDBFactory):Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open('same-end-person', 1);
    let blocked = false;
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('person')) db.createObjectStore('person');
    };
    request.onsuccess = () => {
      if (blocked) request.result.close();
      else {
        // Let another tab on a newer release upgrade the database.
        request.result.onversionchange = () => request.result.close();
        resolve(request.result);
      }
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => { blocked = true; reject(Error('Person storage is blocked')); };
  });
}

/** Keeps the nickname and, where supported, a non-exportable private CryptoKey in this browser profile. */
export function createPersonStore(options:{factory?:IDBFactory|null; now?:()=>number} = {}) {
  const now = options.now ?? Date.now;
  let factory:IDBFactory|null|undefined;
  try { factory = options.factory === undefined ? globalThis.indexedDB : options.factory; } catch { /* Storage is unavailable. */ }
  let memory:Person = {nickname:''};
  let keyUnavailable = false;
  let sealUnavailable = false;
  let generatedKey:Promise<KeyPairData|undefined>|undefined;
  let generatedSeal:Promise<Seal|undefined>|undefined;

  // Read and write in one transaction, so two tabs opened together agree on one key.
  async function update(change:(saved:Saved|undefined)=>Saved|undefined):Promise<Saved|undefined> {
    if (!factory) return;
    try {
      const db = await openPersonDb(factory);
      try {
        return await new Promise((resolve, reject) => {
          const tx = db.transaction('person', 'readwrite');
          const store = tx.objectStore('person');
          const get = store.get('me');
          let result:Saved|undefined;
          get.onsuccess = () => {
            const record = get.result;
            const saved = validSaved(record) ? (hasKey(record) && hasSeal(record) ? record : withoutSeal(record)) : undefined;
            result = change(saved);
            if (!result || result === saved) return;
            const put = (candidate:Saved) => {
              try {
                store.put(candidate, 'me');
                result = candidate;
              } catch (error) {
                if ((error as Error|null)?.name !== 'DataCloneError') {
                  tx.abort();
                } else if (hasSeal(candidate)) {
                  // An engine can support sealing but fail to save that CryptoKey. Keep the signing key.
                  sealUnavailable = true;
                  put(withoutSeal(candidate));
                } else if (hasKey(candidate)) {
                  keyUnavailable = true;
                  put({nickname:candidate.nickname, createdAt:candidate.createdAt});
                } else {
                  tx.abort();
                }
              }
            };
            put(result);
          };
          tx.oncomplete = () => resolve(result);
          tx.onerror = tx.onabort = () => reject(tx.error);
        });
      } finally { db.close(); }
    } catch { /* A browser without storage still has a person for this visit. */ }
  }

  async function load():Promise<Person> {
    const saved = await update(found => found);
    if (saved && hasKey(saved) && hasSeal(saved)) return memory = saved;
    const keys = (saved && hasKey(saved)) || keyUnavailable ? undefined : await (generatedKey ??= newKey());
    const seal = factory && !sealUnavailable && ((saved && hasKey(saved)) || keys)
      ? await (generatedSeal ??= newSeal()) : undefined;
    if (saved && !keys && !seal) return memory = saved;
    const kept = await update(found => {
      const signing = found && hasKey(found) ? found : saved && hasKey(saved) ? saved : keys;
      if (found && (hasKey(found) || !signing) && (hasSeal(found) || !seal)) return found;
      return {nickname:found?.nickname ?? saved?.nickname ?? memory.nickname, createdAt:found?.createdAt ?? saved?.createdAt ?? now(),
        ...(found?.timeZone ?? saved?.timeZone ? {timeZone:found?.timeZone ?? saved?.timeZone} : {}),
        ...(signing && {publicKey:signing.publicKey, privateKey:signing.privateKey}), ...(signing && seal)};
    });
    // An uncommitted sealing key must never appear in a public listing.
    return memory = kept ?? saved ?? {...withoutSeal(memory), ...keys};
  }

  return {
    load,
    /** Saves the nickname and returns the person as kept. An empty nickname is allowed: it clears the name. */
    async rename(nickname:unknown):Promise<Person> {
      const name = cleanNickname(nickname);
      const current = await load();
      const kept = await update(found => found?.nickname === name ? found :
        {...(found ?? current), nickname:name, createdAt:found?.createdAt ?? now()});
      return memory = kept ?? {...current, nickname:name};
    },
    /** Saves the time zone this person reads times in. Anything else goes back to following the device. */
    async setTimeZone(zone:unknown):Promise<Person> {
      const current = await load();
      const {timeZone:_previous, ...rest} = current;
      const next:Person = isTimeZone(zone) ? {...rest, timeZone:zone} : rest;
      const kept = await update(found => {
        if (found?.timeZone === next.timeZone) return found;
        const {timeZone:_saved, ...base} = found ?? {...current, createdAt:now()};
        return {...base, ...(next.timeZone ? {timeZone:next.timeZone} : {})};
      });
      return memory = kept ?? next;
    },
  };
}
