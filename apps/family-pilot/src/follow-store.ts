import {cleanNickname} from './nickname';
import {isPersonKey} from './person-store';

/** `followers` may open ask-first rooms this browser starts. `following` are owners who accepted this person. */
export type PeopleList = 'followers' | 'following' | 'blocked';
export type KnownPerson = {key:string; nickname:string; since:number};
type Saved = KnownPerson & {list:PeopleList};
type Approval = {receiptId:string; key:string; expiresAtMs:number};
type Snapshot = {people:Map<string,Saved>; approvals:Map<string,Approval>};
type Change = (snapshot:Snapshot, store?:IDBObjectStore) => boolean;

const lists:readonly PeopleList[] = ['followers', 'following', 'blocked'];
const personId = (list:PeopleList, key:string) => `${list}:${key}`;
const approvalId = (receiptId:string) => `approval:${receiptId}`;
const isReceiptId = (value:unknown):value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{16}$/.test(value);
const validPerson = (value:unknown):value is Saved => {
  const saved = value as Saved;
  return !!saved && typeof saved === 'object' && lists.includes(saved.list) && isPersonKey(saved.key) &&
    typeof saved.nickname === 'string' && Number.isFinite(saved.since);
};
const validApproval = (value:unknown):value is Approval => {
  const saved = value as Approval;
  return !!saved && typeof saved === 'object' && isReceiptId(saved.receiptId) && isPersonKey(saved.key) &&
    Number.isSafeInteger(saved.expiresAtMs);
};
const empty = ():Snapshot => ({people:new Map(), approvals:new Map()});

function openFollowDb(factory:IDBFactory):Promise<IDBDatabase> {
  return new Promise((resolve,reject) => {
    const request = factory.open('same-end-follows',1);
    let blocked = false;
    request.onupgradeneeded = () => request.result.createObjectStore('people');
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) { db.close(); return; }
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => { blocked = true; reject(Error('Follow storage is blocked')); };
  });
}

/** Follow lists are local to this browser. Only a current durable snapshot may grant automatic access. */
export function createFollowStore(options:{factory?:IDBFactory|null; now?:()=>number; changed?:()=>void} = {}) {
  const now = options.now ?? Date.now;
  let factory:IDBFactory|null|undefined;
  try { factory = options.factory === undefined ? globalThis.indexedDB : options.factory; } catch { /* Storage is unavailable. */ }
  let known = empty();
  let tail = Promise.resolve();

  function queue<T>(run:()=>Promise<T>):Promise<T> {
    const next = tail.then(run);
    tail = next.then(() => {}, () => {});
    return next;
  }

  // A write reads the authoritative rows and updates them within the same transaction.
  // The UI is refreshed only after the transaction has committed.
  async function durable(change?:Change):Promise<{snapshot:Snapshot; accepted:boolean}|undefined> {
    if (!factory) return;
    try {
      const db = await openFollowDb(factory);
      try {
        return await new Promise((resolve,reject) => {
          const tx = db.transaction('people','readwrite');
          const store = tx.objectStore('people');
          const read = store.getAll();
          const snapshot = empty();
          let accepted = false;
          read.onsuccess = () => {
            try {
              const time = now();
              for (const saved of read.result) {
                if (validPerson(saved)) snapshot.people.set(personId(saved.list,saved.key),saved);
                else if (validApproval(saved)) {
                  if (saved.expiresAtMs <= time) store.delete(approvalId(saved.receiptId));
                  else snapshot.approvals.set(saved.receiptId,saved);
                }
              }
              accepted = change?.(snapshot,store) ?? true;
            } catch { tx.abort(); }
          };
          tx.oncomplete = () => resolve({snapshot,accepted});
          tx.onerror = tx.onabort = () => reject(tx.error);
        });
      } finally { db.close(); }
    } catch { /* A failed read or write grants no durable follow. */ }
  }

  function commit(change?:Change):Promise<boolean> {
    return queue(async () => {
      const saved = await durable(change);
      if (saved) known = saved.snapshot;
      else if (!factory) change?.(known);
      options.changed?.();
      return saved?.accepted ?? false;
    });
  }

  function addPerson(snapshot:Snapshot, store:IDBObjectStore|undefined, list:PeopleList, key:string, nickname:unknown) {
    const id = personId(list,key);
    const saved:Saved = {list,key,nickname:cleanNickname(nickname),since:snapshot.people.get(id)?.since ?? now()};
    snapshot.people.set(id,saved);
    store?.put(saved,id);
  }

  return {
    /** Refresh from disk before relying on `has` for authority. False means there was no current durable snapshot. */
    load: () => commit(),
    has: (list:PeopleList, key:unknown) => isPersonKey(key) && known.people.has(personId(list,key)),
    list: (list:PeopleList):KnownPerson[] => [...known.people.values()].filter(person => person.list === list)
      .sort((a,b) => a.nickname.localeCompare(b.nickname) || a.key.localeCompare(b.key))
      .map(({key,nickname,since}) => ({key,nickname,since})),
    /** Blocking also removes that follower in the same transaction. */
    add(list:PeopleList, key:unknown, nickname:unknown) {
      if (!isPersonKey(key)) return Promise.resolve(false);
      return commit((snapshot,store) => {
        if (list === 'followers' && snapshot.people.has(personId('blocked',key))) return false;
        addPerson(snapshot,store,list,key,nickname);
        if (list === 'blocked') {
          const follower = personId('followers',key);
          snapshot.people.delete(follower);
          store?.delete(follower);
        }
        return true;
      });
    },
    remove(list:PeopleList, key:string) {
      if (!isPersonKey(key)) return Promise.resolve(false);
      return commit((snapshot,store) => {
        const id = personId(list,key);
        snapshot.people.delete(id);
        store?.delete(id);
        return true;
      });
    },
    /** Consume a verified approval once. Re-reading it can never reverse a later Unfollow. */
    rememberFollowing(key:unknown, nickname:unknown, receiptId:string, expiresAtMs:number) {
      if (!isPersonKey(key) || !isReceiptId(receiptId) || !Number.isSafeInteger(expiresAtMs)) return Promise.resolve(false);
      return commit((snapshot,store) => {
        if (!store || expiresAtMs <= now()) return false;
        const prior = snapshot.approvals.get(receiptId);
        const following = snapshot.people.has(personId('following',key));
        if (prior) return prior.key === key && prior.expiresAtMs === expiresAtMs && following;
        if (!following) addPerson(snapshot,store,'following',key,nickname);
        const marker:Approval = {receiptId,key,expiresAtMs};
        snapshot.approvals.set(receiptId,marker);
        store.put(marker,approvalId(receiptId));
        return true;
      });
    },
  };
}
