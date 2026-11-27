import {b64, unb64} from './authority';

/** Who this browser is to other people: a nickname they chose and a key that stays the same from visit to visit. */
export type Person = {nickname:string; publicKey?:string; privateKey?:CryptoKey};
type Saved = {nickname:string; publicKey:string; privateKey:CryptoKey; createdAt:number};

export const NICKNAME_LIMIT = 40;

/** One line of ordinary characters, at most forty. Anything else a person types is trimmed away, never refused. */
export function cleanNickname(value:unknown):string {
  if (typeof value !== 'string') return '';
  const line = value.normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim();
  return [...line].slice(0, NICKNAME_LIMIT).join('').trim();
}

const key = (value:unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
function validSaved(value:unknown): value is Saved {
  const saved = value as Saved;
  return !!saved && typeof saved === 'object' && typeof saved.nickname === 'string' && saved.nickname === cleanNickname(saved.nickname) &&
    key(saved.publicKey) && saved.privateKey?.type === 'private' && saved.privateKey.algorithm?.name === 'Ed25519' &&
    !!saved.privateKey.usages?.includes('sign') && saved.privateKey.extractable === false;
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

async function newKey():Promise<Pick<Saved,'publicKey'|'privateKey'>|undefined> {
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

/**
 * The person kept in this browser profile. The private key cannot be exported, so the person cannot be copied out of
 * the browser; clearing the browser's data makes a new person. Without storage the person lasts as long as the page.
 */
export function createPersonStore(options:{factory?:IDBFactory|null; now?:()=>number} = {}) {
  const now = options.now ?? Date.now;
  let factory:IDBFactory|null|undefined;
  try { factory = options.factory === undefined ? globalThis.indexedDB : options.factory; } catch { /* Storage is unavailable. */ }
  let memory:Person = {nickname:''};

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
            if (result && result !== saved) store.put(result, 'me');
          };
          tx.oncomplete = () => resolve(result);
          tx.onerror = tx.onabort = () => reject(tx.error);
        });
      } finally { db.close(); }
    } catch { /* A browser without storage still has a person for this visit. */ }
  }

  async function load():Promise<Person> {
    const saved = await update(found => found);
    if (saved) return memory = saved;
    if (!memory.publicKey) memory = {...memory, ...await newKey()};
    const candidate = memory;
    if (!candidate.publicKey || !candidate.privateKey) return memory;
    const kept = await update(found => found ??
      {nickname:candidate.nickname, publicKey:candidate.publicKey!, privateKey:candidate.privateKey!, createdAt:now()});
    return memory = kept ?? memory;
  }

  return {
    load,
    /** Saves the nickname and returns the person as kept. An empty nickname is allowed: it clears the name. */
    async rename(nickname:unknown):Promise<Person> {
      const name = cleanNickname(nickname);
      await load();
      memory = {...memory, nickname:name};
      const kept = await update(found => found ? found.nickname === name ? found : {...found, nickname:name} : undefined);
      return memory = kept ?? memory;
    },
  };
}
