import { ROOM_ID_PATTERN } from '../room-profile.mjs';
import { isSealKey } from './person-store';

const prefix = 'same-end:join-request:';
// An away-page request can wait for a day, then receive a decision in a day-long room.
const receiptLifetime = 48 * 60 * 60 * 1000;

export type RequestReceipt = {
  roomId: string;
  id: string;
  token: string;
  title: string;
  expiresAtMs: number;
  followOwner?: {key:string; nickname:string; seal?:string; sealProof?:string; joinOnly?:true};
};

function decode(value: string | null, roomId: string): RequestReceipt | undefined {
  if (!value) return;
  try {
    const record = JSON.parse(value);
    if (record?.roomId !== roomId || !ROOM_ID_PATTERN.test(roomId) ||
        typeof record.id !== 'string' || !/^[\w-]{16}$/.test(record.id) ||
        typeof record.token !== 'string' || !/^[\w-]{43}$/.test(record.token) ||
        typeof record.title !== 'string' || record.title.length > 80 ||
        !Number.isSafeInteger(record.expiresAtMs) || record.expiresAtMs <= Date.now()) return;
    const {id, token, title, expiresAtMs, followOwner} = record;
    const owner = typeof followOwner?.key === 'string' && /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(followOwner.key) &&
      typeof followOwner.nickname === 'string' && followOwner.nickname.length <= 60
      ? {key:followOwner.key, nickname:followOwner.nickname,...(isSealKey(followOwner.seal)&&typeof followOwner.sealProof==='string'&&
        /^[A-Za-z0-9_-]{85}[AQgw]$/.test(followOwner.sealProof)?{seal:followOwner.seal,sealProof:followOwner.sealProof}:{}),
        ...(followOwner.joinOnly===true?{joinOnly:true as const}:{})} : undefined;
    return {roomId, id, token, title, expiresAtMs, ...(owner ? {followOwner:owner} : {})};
  } catch {
    return;
  }
}

export function requestReceipts() {
  let storage: Storage | undefined;
  try { storage = globalThis.localStorage; } catch { /* Storage may be blocked. */ }

  const read = (roomId: string) => {
    try { return decode(storage?.getItem(prefix + roomId) ?? null, roomId); }
    catch { return; }
  };

  function load(): RequestReceipt[] {
    const receipts: RequestReceipt[] = [];
    try {
      if (!storage) return receipts;
      const keys = Array.from({length: storage.length}, (_, index) => storage!.key(index));
      for (const key of keys) {
        if (!key?.startsWith(prefix)) continue;
        const receipt = read(key.slice(prefix.length));
        if (receipt) receipts.push(receipt);
        else storage.removeItem(key);
      }
    } catch { /* Use any readable receipts. */ }
    return receipts;
  }

  return {
    load,
    read,
    from: (fields: Omit<RequestReceipt, 'expiresAtMs'>): RequestReceipt =>
      ({...fields, expiresAtMs: Date.now() + receiptLifetime}),
    remember(receipt: RequestReceipt) {
      try {
        if (!storage) return false;
        storage.setItem(prefix + receipt.roomId, JSON.stringify(receipt));
        return true;
      } catch { return false; }
    },
    remove(receipt: RequestReceipt) {
      try {
        const current = read(receipt.roomId);
        if (current?.id === receipt.id && current.token === receipt.token) storage?.removeItem(prefix + receipt.roomId);
      } catch { /* Admission and expiry are still enforced by the coordinator. */ }
    },
    changed(event: StorageEvent) {
      if (storage && event.storageArea === storage && event.key?.startsWith(prefix)) return event.key.slice(prefix.length);
    },
  };
}
