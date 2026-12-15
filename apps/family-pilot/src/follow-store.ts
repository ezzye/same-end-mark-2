import {cleanNickname, NICKNAME_LIMIT} from './nickname';
import {invitedFollowerName} from './invited-follow';
import {isPersonKey, isSealKey} from './person-store';
import {isPushAddress, type PushAddress} from './push-seal';

/** `followers` may open ask-first rooms this browser starts. `following` are owners who accepted this person. */
export type PeopleList = 'followers' | 'following' | 'blocked';
/** `seal` is the person's sealing key, once known. It lets the two of them share rooms kept off Home (ADR-122). */
/** `push` is where a follower asked to be told when this browser's person starts a room, and when they said so (ADR-123). */
export type KnownPush = PushAddress & {at:number};
export type KnownPerson = {key:string; nickname:string; since:number; seal?:string; push?:KnownPush};
const isKnownPush = (value:unknown):value is KnownPush => isPushAddress(value) && Number.isSafeInteger((value as KnownPush).at);
type Saved = KnownPerson & {list:PeopleList; pushAt?:number};
type Approval = {receiptId:string; key:string; expiresAtMs:number};
// The sharer's private address book for issued invitations. Never store a bearer link here.
type Invitation = {roomId:string; invitationHash:string; label:string; tokenHash?:string; person?:string; declined?:true};
const digest = (value:unknown):value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const invitationId = (roomId:string, hash:string) => 'invited:' + roomId + ':' + hash;
type Snapshot = {invitations:Map<string,Invitation>; people:Map<string,Saved>; approvals:Map<string,Approval>};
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
const empty = ():Snapshot => ({people:new Map(), approvals:new Map(), invitations:new Map()});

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
                else if (saved && typeof saved.roomId === 'string' && digest(saved.invitationHash) && typeof saved.label === 'string') {
                  snapshot.invitations.set(invitationId(saved.roomId,saved.invitationHash),saved);
                }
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

  function addPerson(snapshot:Snapshot, store:IDBObjectStore|undefined, list:PeopleList, key:string, nickname:unknown, seal?:unknown) {
    const id = personId(list,key), before = snapshot.people.get(id);
    const kept = isSealKey(seal) ? seal : before?.seal;
    const saved:Saved = {list,key,nickname:cleanNickname(nickname),since:before?.since ?? now(),...(isSealKey(kept) ? {seal:kept} : {}),
      ...(list === 'followers' && isKnownPush(before?.push) ? {push:before.push} : {}),
      ...(list === 'followers' && Number.isSafeInteger(before?.pushAt) ? {pushAt:before!.pushAt} : {})};
    snapshot.people.set(id,saved);
    store?.put(saved,id);
  }

  return {
    /** Refresh from disk before relying on `has` for authority. False means there was no current durable snapshot. */
    load: () => commit(),
    has: (list:PeopleList, key:unknown) => isPersonKey(key) && known.people.has(personId(list,key)),
    list: (list:PeopleList):KnownPerson[] => [...known.people.values()].filter(person => person.list === list)
      .sort((a,b) => a.nickname.localeCompare(b.nickname) || a.key.localeCompare(b.key))
      .map(({key,nickname,since,seal,push}) => ({key,nickname,since,...(isSealKey(seal) ? {seal} : {}),...(isKnownPush(push) ? {push} : {})})),
    /** Only a personal handoff or an adopted guest list authorises a future automatic follow. */
    registerInvitation(roomId:string, invitationHash:string, label:string) {
      if (!digest(invitationHash) || !roomId) return Promise.resolve(false);
      return commit((snapshot, store) => {
        if (!store) return false;
        const id = invitationId(roomId,invitationHash);
        // Calendar adoption can repeat. Never renew a consumed approval.
        if (!snapshot.invitations.has(id)) store.put({roomId,invitationHash,label:cleanNickname(label)},id);
        return true;
      });
    },
    /** Claim and save together. A retry cannot undo a later removal, switch keys, or rename an existing follower. */
    async acceptInvited(roomId:string, invitationHash:string, tokenHash:string, key:string, nickname:string, seal?:unknown) {
      if (!digest(invitationHash) || !digest(tokenHash) || !isPersonKey(key)) return 'declined' as const;
      let accepted = false;
      const saved = await commit((snapshot,store) => {
        if (!store) return false;
        const id = invitationId(roomId,invitationHash), issued = snapshot.invitations.get(id);
        if (!issued) return true;
        const existing = snapshot.people.has(personId('followers',key));
        const blocked = snapshot.people.has(personId('blocked',key));
        if (issued.tokenHash) {
          accepted = !blocked && !issued.declined && existing && issued.tokenHash === tokenHash && issued.person === key;
          return true;
        }
        if (!blocked && !existing) {
          const label = invitedFollowerName(issued.label,nickname,cleanNickname,NICKNAME_LIMIT);
          addPerson(snapshot,store,'followers',key,label,seal);
        }
        store.put({roomId,invitationHash,label:'',tokenHash,person:key,...(blocked?{declined:true}:{})},id);
        accepted = !blocked;
        return true;
      });
      return !saved ? 'retry' as const : accepted ? 'approved' as const : 'declined' as const;
    },
    /** Blocking also removes that follower in the same transaction. */
    add(list:PeopleList, key:unknown, nickname:unknown, seal?:unknown) {
      if (!isPersonKey(key)) return Promise.resolve(false);
      return commit((snapshot,store) => {
        if (list === 'followers' && snapshot.people.has(personId('blocked',key))) return false;
        addPerson(snapshot,store,list,key,nickname,seal);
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
    /**
     * Records where a follower asked to be told, or forgets it. Only someone already a follower, and only a newer word
     * from them than the one held. Leaving out the address forgets it.
     */
    setPush(key:unknown, at:number, address?:PushAddress) {
      if (!isPersonKey(key) || !Number.isSafeInteger(at) || (address !== undefined && !isPushAddress(address))) return Promise.resolve(false);
      return commit((snapshot,store) => {
        const id = personId('followers',key), saved = snapshot.people.get(id);
        if (!saved || Math.max(saved.pushAt ?? -1, saved.push?.at ?? -1) >= at) return false;
        const {push:_before, ...rest} = saved;
        const next:Saved = address ? {...rest, pushAt:at, push:{endpoint:address.endpoint, p256dh:address.p256dh, auth:address.auth, at}} : {...rest, pushAt:at};
        snapshot.people.set(id,next);
        store?.put(next,id);
        return true;
      });
    },
    /** Records the sealing key of someone already on a list. It never adds anyone. */
    setSeal(list:PeopleList, key:unknown, seal:unknown) {
      if (!isPersonKey(key) || !isSealKey(seal)) return Promise.resolve(false);
      if (known.people.get(personId(list,key))?.seal === seal) return Promise.resolve(true);
      return commit((snapshot,store) => {
        const saved = snapshot.people.get(personId(list,key));
        if (!saved) return false;
        if (saved.seal !== seal) addPerson(snapshot,store,list,key,saved.nickname,seal);
        return true;
      });
    },
    /** Consume a verified approval once. Re-reading it can never reverse a later Unfollow. */
    rememberFollowing(key:unknown, nickname:unknown, receiptId:string, expiresAtMs:number, seal?:unknown) {
      if (!isPersonKey(key) || !isReceiptId(receiptId) || !Number.isSafeInteger(expiresAtMs)) return Promise.resolve(false);
      return commit((snapshot,store) => {
        if (!store || expiresAtMs <= now()) return false;
        const prior = snapshot.approvals.get(receiptId);
        const following = snapshot.people.has(personId('following',key));
        if (prior) return prior.key === key && prior.expiresAtMs === expiresAtMs && following;
        if (!following) addPerson(snapshot,store,'following',key,nickname,seal);
        const marker:Approval = {receiptId,key,expiresAtMs};
        snapshot.approvals.set(receiptId,marker);
        store.put(marker,approvalId(receiptId));
        return true;
      });
    },
  };
}
