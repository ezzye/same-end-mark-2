import {b64, unb64} from './authority';

/** Who this browser is to other people: a nickname they chose and a key that stays the same from visit to visit. */
export type Person = {nickname:string; publicKey?:string; privateKey?:CryptoKey};
type KeyPairData = {publicKey:string; privateKey:CryptoKey};
type Saved = Person & {createdAt:number};

export const NICKNAME_LIMIT = 40;

/** One line, limited to the same 40 UTF-16 code units as the existing room messages. */
export function cleanNickname(value:unknown):string {
  if (typeof value !== 'string') return '';
  const line = value.normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim();
  return line.slice(0, NICKNAME_LIMIT).replace(/\p{Cs}$/u, '').trim();
}

function hasKey(person:Person): person is Person & KeyPairData {
  const {publicKey, privateKey} = person;
  return typeof publicKey === 'string' && /^[A-Za-z0-9_-]{43}$/.test(publicKey) &&
    privateKey?.type === 'private' && privateKey.algorithm?.name === 'Ed25519' &&
    !!privateKey.usages?.includes('sign') && privateKey.extractable === false;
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

function openBacking(factory:IDBFactory):Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open('same-end-person', 1);
    let blocked = false;
    request.onupgradeneeded = () => request.result.createObjectStore('person');
    request.onsuccess = () => {
      if (blocked) request.result.close();
      else resolve(request.result);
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
  let generatedKey:Promise<KeyPairData|undefined>|undefined;

  // Read and write in one transaction, so two tabs opened together agree on one key.
  async function update(change:(saved:Saved|undefined)=>Saved|undefined):Promise<Saved|undefined> {
    if (!factory) return;
    try {
      const db = await openBacking(factory);
      try {
        return await new Promise((resolve, reject) => {
          const tx = db.transaction('person', 'readwrite');
          const store = tx.objectStore('person');
          const get = store.get('me');
          let result:Saved|undefined;
          get.onsuccess = () => {
            const saved = validSaved(get.result) ? get.result : undefined;
            result = change(saved);
            if (!result || result === saved) return;
            try {
              store.put(result, 'me');
            } catch (error) {
              if ((error as Error|null)?.name !== 'DataCloneError' || !hasKey(result)) {
                tx.abort();
                return;
              }
              // Some engines can make a CryptoKey but cannot store it. The nickname is still writable.
              keyUnavailable = true;
              result = {nickname:result.nickname, createdAt:result.createdAt};
              try { store.put(result, 'me'); } catch { tx.abort(); }
            }
          };
          tx.oncomplete = () => resolve(result);
          tx.onerror = tx.onabort = () => reject(tx.error);
        });
      } finally { db.close(); }
    } catch { /* A browser without storage still has a person for this visit. */ }
  }

  async function load():Promise<Person> {
    const saved = await update(found => found);
    if (saved && hasKey(saved)) return memory = saved;
    const keys = keyUnavailable ? undefined : await (generatedKey ??= newKey());
    if (saved && !keys) return memory = saved;
    const candidate = {...(saved ?? memory), ...keys};
    const kept = await update(found => found && (hasKey(found) || !keys) ? found :
      {nickname:found?.nickname ?? candidate.nickname, createdAt:found?.createdAt ?? saved?.createdAt ?? now(), ...keys});
    return memory = kept ?? candidate;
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
  };
}
