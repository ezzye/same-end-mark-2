import {earliestReceipt} from './post-receipt-time';
import { validateClipRenditionCard, validateClipRenditionManifest, type ClipRenditionCard } from './clip-rendition-contract';
import { verifyObjectBytes } from './object-integrity';
import { LEGACY_CLIP_LIFETIME_MS, validateClipCard, validateClipManifest, type ClipCard } from './clip-contract';
import type { ObjectDescriptor } from './contracts';
import { CLIP_ROOM_CARD_LIMIT, CLIP_ROOM_RETAINED_BYTES } from './clip-policy';
export const CLIP_DB_NAME = 'same-end-temporary-clips-v1', CLIP_DISK_CAP = 128 * 1024 * 1024;
class ClipStorageFull extends Error {
    constructor() { super('Temporary browser storage is full'); }
}
export function fitsClipDiskQuota(total: number, roomCount: number, bytes: number) {
    return Number.isSafeInteger(total)
        && total >= 0
        && Number.isSafeInteger(roomCount)
        && roomCount >= 0
        && roomCount < CLIP_ROOM_CARD_LIMIT
        && Number.isSafeInteger(bytes)
        && bytes > 0
        && bytes <= CLIP_ROOM_RETAINED_BYTES
        && total + bytes <= CLIP_DISK_CAP;
}
/** Plan only same-room evictions; caller commits deletions and insertion atomically. */
export function planDiskEvictions(candidates: readonly {id:string;bytes:number;issuedAtMs:number}[], total: number, bytes: number, protectedIds: readonly string[] = [], otherRoomBytes = 0, otherRoomCount = 0, preferredIds: readonly string[] = []) {
    if (!Number.isSafeInteger(total) || total < 0 || !Number.isSafeInteger(bytes) || bytes <= 0 || bytes > CLIP_ROOM_RETAINED_BYTES || candidates.some(x=>!Number.isSafeInteger(x.bytes)||x.bytes<=0||!Number.isSafeInteger(x.issuedAtMs))) throw Error('Invalid temporary storage quota');
    if (!Number.isSafeInteger(otherRoomBytes) || otherRoomBytes < 0 || !Number.isSafeInteger(otherRoomCount) || otherRoomCount < 0) throw Error('Invalid temporary storage quota');
    let count=candidates.length+otherRoomCount, roomBytes=candidates.reduce((n,x)=>n+x.bytes,otherRoomBytes);
    if (!Number.isSafeInteger(roomBytes) || roomBytes>total) throw Error('Invalid temporary storage quota');
    const selected:string[]=[], protectedSet=new Set(protectedIds), preferredSet=new Set(preferredIds);
    for (const h of [...candidates].sort((a,b)=>Number(preferredSet.has(a.id))-Number(preferredSet.has(b.id)) || a.issuedAtMs-b.issuedAtMs || a.id.localeCompare(b.id))) {
        if (count<CLIP_ROOM_CARD_LIMIT && roomBytes+bytes<=CLIP_ROOM_RETAINED_BYTES) break;
        if (protectedSet.has(h.id)) continue;
        selected.push(h.id);count--;roomBytes-=h.bytes;total-=h.bytes;
    }
    if (count>=CLIP_ROOM_CARD_LIMIT || roomBytes+bytes>CLIP_ROOM_RETAINED_BYTES || total+bytes>CLIP_DISK_CAP) throw new ClipStorageFull();
    return selected;
}
export type DiskPart = {
    descriptor: ObjectDescriptor;
    bytes: Uint8Array;
};
export type DiskHeader = {
    format?: 'clip-family/1' | 'clip-room-deadline/1';
    receivedAtMs?: number;
    ns: string;
    id: string;
    card: ClipCard;
    family?: { kind: 'small-video/1' | 'video-ladder/2'; parent: ClipCard; envelope: ClipRenditionCard };
    caption?: unknown;
    count: number;
    bytes: number;
    expiresAtMs: number;
    writeId: string;
};
type Namespace = {
    ns: string;
    epoch: number;
};
const expiredTransactions = new WeakSet<IDBTransaction>();
const assertTransaction = (tx: IDBTransaction) => {
    if (expiredTransactions.has(tx))
        throw Error('Temporary storage transaction timed out');
};
const request = <T>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error || Error('Storage request failed'));
});
function completed(tx: IDBTransaction) {
    const p = new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
            expiredTransactions.add(tx);
            try {
                tx.abort();
            }
            catch {
            }
            ;
            reject(Error('Temporary storage transaction timed out'));
        }, 8000);
        tx.oncomplete = () => {
            clearTimeout(timer);
            resolve();
        };
        // Request errors can bubble before IndexedDB sets the transaction's abort reason.
        tx.onabort = () => {
            clearTimeout(timer);
            reject(tx.error || Error('Storage transaction failed'));
        };
    });
    void p.catch(() => {
    });
    return p;
}
async function bounded<T>(work: Promise<T>) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        return await Promise.race([work, new Promise<never>((_, reject) => {
                timer = setTimeout(() => reject(Error('Temporary storage read timed out')), 8000);
            })]);
    }
    finally {
        if (timer)
            clearTimeout(timer);
    }
}
const namespace = (roomId: string, sourceKey: string, ownerKey?: string) => JSON.stringify(ownerKey && ownerKey !== sourceKey ? [roomId, ownerKey, sourceKey] : [roomId, sourceKey]);
function openDatabase(create: boolean, onReady?: (db: IDBDatabase) => void, onVersionChange?: () => void): Promise<IDBDatabase | null> {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') { reject(Error('Temporary browser storage is unavailable')); return; }
        let done = false, activeUpgrade: IDBTransaction | undefined, upgradeDb: IDBDatabase | undefined, activeRequest: IDBOpenDBRequest | undefined;
        let waitingRequest: IDBOpenDBRequest | undefined, pendingError: Error | undefined, grace: ReturnType<typeof setTimeout> | undefined;
        const settleFailure = () => {
            if (!pendingError) return;
            const error = pendingError; pendingError = undefined; waitingRequest = undefined;
            if (grace) clearTimeout(grace);
            reject(error);
        };
        const timer = setTimeout(() => finish(Error('Temporary browser storage could not be opened')), 5000);
        const finish = (error?: Error, db?: IDBDatabase | null) => {
            if (done) { db?.close(); return; }
            done = true; clearTimeout(timer);
            // Give an aborted versionchange request time to reach its terminal event
            // before a caller can immediately open the same database again.
            if (error && activeUpgrade && activeRequest) {
                pendingError = error; waitingRequest = activeRequest;
                grace = setTimeout(settleFailure, 1000);
            }
            if (error && activeUpgrade) { try { activeUpgrade.abort(); } catch {} }
            if (error && upgradeDb) { try { upgradeDb.close(); } catch {} }
            activeUpgrade = undefined; upgradeDb = undefined; activeRequest = undefined;
            if (error) { if (!pendingError) reject(error); } else resolve(db ?? null);
        };
        const ready = (db: IDBDatabase) => {
            if (done) { db.close(); return; }
            db.onversionchange = () => { db.close(); onVersionChange?.(); };
            try { onReady?.(db); finish(undefined, db); } catch (e) { db.close(); finish(e instanceof Error ? e : Error('Storage initialization failed')); }
        };
        const createStores = (db: IDBDatabase) => {
            db.createObjectStore('namespaces-v2', {keyPath:'ns'});
            db.createObjectStore('clips-v2', {keyPath:['ns','id']});
            db.createObjectStore('parts-v2', {keyPath:['ns','id','index']});
        };
        let attempts = 0;
        const inspect = () => {
        if (done) return;
        let open: IDBOpenDBRequest;
        try { open = indexedDB.open(CLIP_DB_NAME); } catch (error) { finish(error instanceof Error ? error : Error('Temporary browser storage could not be opened')); return; }
        open.onupgradeneeded = () => {
            if (done) { try { open.transaction?.abort(); } catch {} try { open.result.close(); } catch {} return; }
            activeUpgrade = open.transaction || undefined; upgradeDb = open.result; activeRequest = open;
            if (!create) { try { activeUpgrade?.abort(); } catch {} return; }
            try { createStores(open.result); } catch (error) { finish(error instanceof Error ? error : Error('Temporary storage initialization failed')); }
        };
        open.onblocked = () => finish(Error('Temporary browser storage is blocked by another page'));
        open.onerror = () => { if (waitingRequest === open) { settleFailure(); return; } if (upgradeDb) { try { upgradeDb.close(); } catch {} } activeUpgrade = undefined; upgradeDb = undefined; if (!create && open.error?.name === 'AbortError') finish(undefined, null); else finish(open.error || Error('Temporary browser storage could not be opened')); };
        open.onsuccess = () => {
            if (waitingRequest === open) { try { open.result.close(); } catch {} settleFailure(); return; }
            activeUpgrade = undefined; upgradeDb = undefined;
            const db = open.result;
            if (done) { db.close(); return; }
            const names = db.objectStoreNames;
            const all = Array.from(names);
            const current = all.length === 3 && ['namespaces-v2','clips-v2','parts-v2'].every(n => names.contains(n));
            const legacy = all.length === 3 && ['namespaces','clips','parts'].every(n => names.contains(n));
            if (current || (legacy && !create)) { ready(db); return; }
            if (!legacy || current || !create) { db.close(); finish(Error('Temporary browser storage format unavailable')); return; }
            const next = db.version + 1; db.close();
            let upgrade: IDBOpenDBRequest;
            try { upgrade = indexedDB.open(CLIP_DB_NAME, next); } catch (error) { finish(error instanceof Error ? error : Error('Temporary browser storage upgrade failed')); return; }
            upgrade.onblocked = () => finish(Error('Temporary browser storage upgrade is blocked by another page'));
            upgrade.onerror = () => { if (waitingRequest === upgrade) { settleFailure(); return; } if (upgradeDb) { try { upgradeDb.close(); } catch {} } activeUpgrade = undefined; upgradeDb = undefined; if (!done && upgrade.error?.name === 'VersionError' && ++attempts < 3) { inspect(); return; } finish(upgrade.error || Error('Temporary browser storage upgrade failed')); };
            upgrade.onupgradeneeded = () => {
                const target = upgrade.result, tx = upgrade.transaction!;
                if (done) { try { tx.abort(); } catch {} try { target.close(); } catch {} return; }
                activeUpgrade = tx; upgradeDb = target; activeRequest = upgrade;
                try {
                    if (!['namespaces','clips','parts'].every(n => target.objectStoreNames.contains(n)) || target.objectStoreNames.contains('clips-v2')) throw Error('Temporary storage changed during upgrade');
                    createStores(target);
                    // Keep the versionchange transaction alive with synchronous cursor callbacks.
                    const pairs: Array<[string,string]> = [['namespaces','namespaces-v2'],['clips','clips-v2'],['parts','parts-v2']];
                    let remaining = pairs.length;
                    for (const [oldName,newName] of pairs) {
                        const cursor = tx.objectStore(oldName).openCursor(), destination = tx.objectStore(newName);
                        cursor.onerror = () => finish(cursor.error || Error('Temporary storage upgrade failed'));
                        cursor.onsuccess = () => {
                            if (done) { try { tx.abort(); } catch {} return; }
                            try {
                                const row = cursor.result;
                                if (row) { destination.put(row.value); row.continue(); return; }
                                if (--remaining === 0) for (const [old] of pairs) target.deleteObjectStore(old);
                            } catch (error) { finish(error instanceof Error ? error : Error('Temporary storage upgrade failed')); }
                        };
                    }
                } catch (error) { finish(error instanceof Error ? error : Error('Temporary storage upgrade failed')); }
            };
            upgrade.onsuccess = () => {
                if (waitingRequest === upgrade) { try { upgrade.result.close(); } catch {} settleFailure(); return; }
                activeUpgrade = undefined; upgradeDb = undefined;
                const result = upgrade.result;
                if (!['namespaces-v2','clips-v2','parts-v2'].every(n => result.objectStoreNames.contains(n))) { result.close(); if (!done && ++attempts < 3) inspect(); else finish(Error('Temporary storage changed during upgrade')); return; }
                ready(result);
            };
        };
        };
        inspect();
    });
}
function each(store: IDBObjectStore, fn: (cursor: IDBCursorWithValue) => void): Promise<void> {
    return new Promise((resolve, reject) => {
        const r = store.openCursor();
        r.onerror = () => reject(r.error || Error('Storage scan failed'));
        r.onsuccess = () => {
            const cursor = r.result;
            if (!cursor) {
                resolve();
                return;
            }
            try {
                assertTransaction(store.transaction);
                fn(cursor);
                cursor.continue();
            }
            catch (error) {
                reject(error);
            }
        };
    });
}
const unsupportedHeader = (h: unknown) => {
    if (!h || typeof h !== 'object') return false;
    const row = h as Record<string, unknown>;
    if (row.format !== undefined && row.format !== 'clip-family/1' && row.format !== 'clip-room-deadline/1') return true;
    if (row.family !== undefined) {
        const family = row.family as Record<string, unknown> | null;
        if (!family || typeof family !== 'object' || !['small-video/1','video-ladder/2'].includes(String(family.kind))) return true;
    }
    return false;
};
const validHeader = (h: DiskHeader) => !!h
    && typeof h.ns === 'string'
    && h.ns.length < 512
    && typeof h.id === 'string'
    && /^[A-Za-z0-9_-]{43}$/.test(h.id)
    && typeof h.writeId === 'string'
    && /^[a-f0-9-]{36}$/.test(h.writeId)
    && Number.isSafeInteger(h.count)
    && h.count >= 3
    && h.count <= 97
    && Number.isSafeInteger(h.bytes)
    && h.bytes > 0
    && h.bytes <= 32 * 1024 * 1024
    && Number.isSafeInteger(h.expiresAtMs)
    && h.expiresAtMs >= 0;
function validSignedHeader(h: DiskHeader, at = Date.now()) {
    try {
        const scope = JSON.parse(h.ns);
        if (!Array.isArray(scope) || (scope.length !== 2 && scope.length !== 3) || scope.some(x=>typeof x !== 'string'))
            return false;
        const c = validateClipCard(h.card, scope[0], scope.at(-1), at);
        if (h.family) {
            if (h.family.kind !== 'small-video/1' && h.family.kind !== 'video-ladder/2') return false;
            const e = validateClipRenditionCard(h.family.envelope, scope[0], scope.at(-1), h.family.parent, at);
            if ((h.family.kind === 'small-video/1') !== (e.version === 'semk2-clip-rendition/1') || JSON.stringify(e.child) !== JSON.stringify(c)) return false;
        }
        return c.clipId === h.id && c.expiresAtMs === h.expiresAtMs && h.count === c.objectCount + 1 && h.bytes === c.totalBytes + c.manifest.lengthBytes;
    }
    catch {
        return false;
    }
}
// Only the clip catalogue is read. Range deletion addresses this clip's parts by
// primary key, including the manifest. It never opens an archive or reads a Blob.
const EXPIRY_BATCH_SIZE = 16;
async function collectExpiredClipStorage(): Promise<number> {
    const db = await openDatabase(false);
    if (!db) return 0;
    const legacy = db.objectStoreNames.contains('clips');
    const clipStore = legacy ? 'clips' : 'clips-v2';
    const partStore = legacy ? 'parts' : 'parts-v2';
    let after: IDBValidKey | undefined;
    let removed = 0;
    try {
        for (;;) {
            const tx = db.transaction([clipStore, partStore], 'readwrite');
            const done = completed(tx);
            try {
                const clips = tx.objectStore(clipStore), parts = tx.objectStore(partStore);
                const range = after === undefined ? undefined : IDBKeyRange.lowerBound(after, true);
                const [keys, rows] = await Promise.all([
                    request(clips.getAllKeys(range, EXPIRY_BATCH_SIZE)),
                    request(clips.getAll(range, EXPIRY_BATCH_SIZE)),
                ]);
                for (const [index, key] of keys.entries()) {
                    const h: DiskHeader = rows[index];
                    if (unsupportedHeader(h) || !validHeader(h) || h.expiresAtMs > Date.now()) continue;
                    // Verify the signed deadline while the card was still valid. A
                    // mismatched header or an unknown future format must survive.
                    if (!Array.isArray(key) || key.length !== 2 || key[0] !== h.ns || key[1] !== h.id ||
                        !validSignedHeader(h, h.expiresAtMs - 1)) continue;
                    clips.delete(key);
                    parts.delete(IDBKeyRange.bound(key, [...key, []]));
                    removed++;
                }
                await done;
                if (keys.length < EXPIRY_BATCH_SIZE) return removed;
                after = keys[keys.length - 1];
            } catch (error) {
                abort(tx);
                await done.catch(() => {});
                throw error;
            }
            await new Promise(resolve => setTimeout(resolve, 0));
        }
    } finally {
        db.close();
    }
}

let expirySweep: Promise<number> | undefined;
export function collectExpiredClips(): Promise<number> {
    return expirySweep ??= collectExpiredClipStorage().finally(() => { expirySweep = undefined; });
}

function deletePartKeys(store: IDBObjectStore, ns: string, id?: string): Promise<void> {
    return new Promise((resolve, reject) => {
        const range = id === undefined ? IDBKeyRange.bound([ns], [ns + '\u0000'], false, true) : IDBKeyRange.bound([ns, id], [ns, id + '\u0000'], false, true);
        const r = store.openKeyCursor(range);
        r.onerror = () => reject(r.error || Error('Temporary copy cleanup failed'));
        r.onsuccess = () => {
            const c = r.result;
            if (!c) {
                resolve();
                return;
            }
            try {
                assertTransaction(store.transaction);
                store.delete(c.primaryKey);
                c.continue();
            }
            catch (error) {
                reject(error);
            }
        };
    });
}
async function fence(store: IDBObjectStore, ns: string, epoch: number) {
    const state = await request(store.get(ns)) as Namespace | undefined;
    if (!state || state.epoch !== epoch)
        throw Error('Temporary copies changed in another page; enable storage again');
}
function abort(tx: IDBTransaction) {
    try {
        tx.abort();
    }
    catch {
    }
}
export async function openClipStorage(roomId: string, sourceKey: string, onInvalidated?: () => void, ownerKey?: string) {
    const ns = namespace(roomId, sourceKey, ownerKey), owner = ownerKey || sourceKey;
    let epoch = 0, closed = false, initialization: Promise<void> | undefined;
    // Initialize the namespace when the connection opens. Explicit deletion uses
    // a versionchange transaction to fence earlier open connections.
    const opened = await openDatabase(true, db => {
        const tx = db.transaction('namespaces-v2', 'readwrite'), done = completed(tx), store = tx.objectStore('namespaces-v2');
        initialization = (async () => {
            const state = await request(store.get(ns)) as Namespace | undefined;
            assertTransaction(tx);
            epoch = state?.epoch ?? 0;
            if (!state)
                store.put({ ns, epoch });
            await done;
        })();
        void initialization.catch(() => {
        });
    }, () => {
        closed = true;
        onInvalidated?.();
    });
    if (!opened || !initialization)
        throw Error('Temporary browser storage unavailable');
    const db: IDBDatabase = opened;
    try {
        await bounded(initialization);
    }
    catch (error) {
        db.close();
        throw error;
    }
    const ensure = () => {
        if (closed)
            throw Error('Temporary browser storage is closed');
    };
    async function headers() {
        ensure();
        const tx = db.transaction(['namespaces-v2', 'clips-v2', 'parts-v2'], 'readwrite'),
            done = completed(tx),
            names = tx.objectStore('namespaces-v2'),
            clips = tx.objectStore('clips-v2'),
            parts = tx.objectStore('parts-v2'),
            found: DiskHeader[] = [],
            cleanup: Promise<void>[] = [];
        try {
            await fence(names, ns, epoch);
            assertTransaction(tx);
            await each(clips, c => {
                const h = c.value as DiskHeader;
                if (!Array.isArray(c.primaryKey) || c.primaryKey[0] !== ns) return;
                if (unsupportedHeader(h)) return;
                if (!validHeader(h) || !Array.isArray(c.primaryKey) || c.primaryKey[0] !== h.ns || c.primaryKey[1] !== h.id) {
                    const k = c.primaryKey;
                    c.delete();
                    if (Array.isArray(k) && typeof k[0] === 'string' && typeof k[1] === 'string')
                        cleanup.push(deletePartKeys(parts, k[0], k[1]));
                    return;
                }
                if (h.expiresAtMs <= Date.now() || !validSignedHeader(h)) {
                    c.delete();
                    cleanup.push(deletePartKeys(parts, h.ns, h.id));
                }
                else if (h.ns === ns)
                    found.push(h);
            });
            await Promise.all(cleanup);
            await done;
            return found;
        }
        catch (e) {
            abort(tx);
            await done.catch(() => {
            });
            throw e;
        }
    }
    async function save(card: ClipCard, items: DiskPart[], signal?: AbortSignal, protectedIds: readonly string[] = [], family?: DiskHeader['family'], receivedAtMs?:number, preferredIds: readonly string[] = []) {
        ensure();
        if (signal?.aborted)
            throw new DOMException('Cancelled', 'AbortError');
        validateClipCard(card, roomId, sourceKey);
        if (items.length !== card.objectCount + 1 || JSON.stringify(items[0]?.descriptor) !== JSON.stringify(card.manifest) || items[0].bytes.length !== card.manifest.lengthBytes)
            throw Error('Invalid temporary clip');
        if (family && new TextEncoder().encode(JSON.stringify(family)).length > 8192) throw Error('Temporary family metadata too large');
        const manifest = family
            ? await validateClipRenditionManifest(items[0].bytes, family.envelope, roomId, sourceKey, family.parent)
            : validateClipManifest(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(items[0].bytes)), card);
        if (family && ((family.kind === 'small-video/1') !== (family.envelope.version === 'semk2-clip-rendition/1') || JSON.stringify(family.envelope.child) !== JSON.stringify(card))) throw Error('Temporary family mismatch');
        for (const item of items) if (!await verifyObjectBytes(item.bytes, item.descriptor)) throw Error('Temporary clip integrity failed');
        for (let i = 0; i < manifest.objects.length; i++)
            if (JSON.stringify(items[i + 1]?.descriptor) !== JSON.stringify(manifest.objects[i]) || items[i + 1].bytes.length !== manifest.objects[i].lengthBytes)
                throw Error('Invalid temporary clip');
        const tx = db.transaction(['namespaces-v2', 'clips-v2', 'parts-v2'], 'readwrite'),
            done = completed(tx),
            names = tx.objectStore('namespaces-v2'),
            clips = tx.objectStore('clips-v2'),
            parts = tx.objectStore('parts-v2');
        const cancel = () => abort(tx);
        signal?.addEventListener('abort', cancel, { once: true });
        try {
            if (signal?.aborted)
                throw new DOMException('Cancelled', 'AbortError');
            await fence(names, ns, epoch);
            assertTransaction(tx);
            let total = 0, otherRoomBytes = 0, otherRoomCount = 0;
            const cleanup: Promise<void>[] = [], candidates: DiskHeader[] = [], evicted: DiskHeader[] = [];
            const protectedSet = new Set(protectedIds);
            await each(clips, c => {
                const key = c.primaryKey, h = c.value as DiskHeader;
                const own = Array.isArray(key) && key[0] === ns;
                if (unsupportedHeader(h)) throw Error('Temporary storage format cannot be verified');
                // Never delete or undercount another namespace, even if its data is malformed.
                if (!own) {
                    if (!validHeader(h) || !Array.isArray(key) || key[0] !== h.ns || key[1] !== h.id)
                        throw Error('Temporary storage quota cannot be verified');
                    const scope = JSON.parse(h.ns);
                    if (!Array.isArray(scope) || (scope.length !== 2 && scope.length !== 3) || scope.some(x=>typeof x !== 'string')) throw Error('Temporary storage quota cannot be verified');
                    const sameOwner=scope[0] === roomId && scope[1] === owner;
                    if (sameOwner && h.expiresAtMs <= Date.now()) { c.delete(); cleanup.push(deletePartKeys(parts,h.ns,h.id)); return; }
                    total += h.bytes;
                    if (sameOwner) { otherRoomBytes += h.bytes; otherRoomCount++; }
                    return;
                }
                if (!validHeader(h) || key[1] !== h.id || h.ns !== ns) {
                    c.delete();
                    if (typeof key[1] === 'string') cleanup.push(deletePartKeys(parts, ns, key[1]));
                    return;
                }
                if (h.expiresAtMs <= Date.now() || !validSignedHeader(h)) {
                    if (protectedSet.has(h.id)) throw Error('Temporary clip is in use');
                    c.delete();cleanup.push(deletePartKeys(parts, ns, h.id));evicted.push(h);
                    return;
                }
                if (h.id === card.clipId) return;
                total += h.bytes;candidates.push(h);
            });
            await Promise.all(cleanup);
            assertTransaction(tx);
            const bytes = items.reduce((n, x) => n + x.bytes.byteLength, 0);
            if (items.length < 3 || items.length > 97 || bytes !== card.totalBytes + card.manifest.lengthBytes || bytes > CLIP_ROOM_RETAINED_BYTES)
                throw Error('Invalid temporary clip size');
            const selected = planDiskEvictions(candidates.map(h=>({id:h.id,bytes:h.bytes,issuedAtMs:h.card.issuedAtMs})), total, bytes, protectedIds, otherRoomBytes, otherRoomCount, preferredIds);
            const byId = new Map(candidates.map(h=>[h.id,h]));
            for (const id of selected) {
                const h=byId.get(id)!;clips.delete([ns,id]);await deletePartKeys(parts,ns,id);assertTransaction(tx);evicted.push(h);
            }
            const old = await request(clips.get([ns, card.clipId])) as DiskHeader | undefined;
            if (old && protectedSet.has(card.clipId)) throw Error('Temporary clip is in use');
            if (old)
                await deletePartKeys(parts, ns, card.clipId);
            assertTransaction(tx);
            if (card.expiresAtMs <= Date.now())
                throw Error('Clip expired');
            const samePost = !!old && JSON.stringify(old.card) === JSON.stringify(card);
            const receipt = earliestReceipt(samePost ? old.receivedAtMs : undefined, receivedAtMs);
            // Old tabs skip unfamiliar formats; without the marker they can discard a valid long clip as invalid.
            const format = card.expiresAtMs - card.issuedAtMs > LEGACY_CLIP_LIFETIME_MS ? 'clip-room-deadline/1' : undefined;
            const h: DiskHeader = { ns, id: card.clipId, card, ...(format ? {format} : {}), ...(receipt === undefined ? {} : {receivedAtMs:receipt}), ...(family ? {family} : {}), ...(samePost && old.caption ? {caption:old.caption} : {}), count: items.length, bytes, expiresAtMs: card.expiresAtMs, writeId: crypto.randomUUID() };
            clips.put(h);
            items.forEach((part, index) => parts.put({ ns, id: card.clipId, index, descriptor: part.descriptor, data: new Blob([part.bytes as BlobPart]) }));
            await done;
            return { ...h, evicted };
        }
        catch (e) {
            abort(tx);
            await done.catch(() => {
            });
            throw e;
        }
        finally {
            signal?.removeEventListener('abort', cancel);
        }
    }
    async function read(id: string, index: number, expected: ObjectDescriptor, expectedWriteId?: string) {
        ensure();
        const tx = db.transaction(['namespaces-v2', 'clips-v2', 'parts-v2'], 'readonly'), done = completed(tx);
        try {
            await fence(tx.objectStore('namespaces-v2'), ns, epoch);
            const h = await request(tx.objectStore('clips-v2').get([ns, id])) as DiskHeader | undefined;
            if (!validHeader(h!) || (expectedWriteId && h!.writeId !== expectedWriteId) || h!.expiresAtMs <= Date.now() || index < 0 || index >= h!.count)
                throw Error('Temporary clip unavailable');
            const p = await request(tx.objectStore('parts-v2').get([ns, id, index])) as {
                descriptor: ObjectDescriptor;
                data: Blob;
            } | undefined;
            if (!p
                || !(p.data instanceof Blob)
                || !Number.isSafeInteger(expected.lengthBytes)
                || expected.lengthBytes < 1
                || expected.lengthBytes > (index === 0 ? 65536 : 8 * 1024 * 1024)
                || p.data.size !== expected.lengthBytes
                || JSON.stringify(p.descriptor) !== JSON.stringify(expected))
                throw Error('Temporary clip incomplete');
            await done;
            const bytes = new Uint8Array(await bounded(p.data.arrayBuffer()));
            await validClip(id, h!.writeId);
            if (h!.expiresAtMs <= Date.now())
                throw Error('Temporary clip expired');
            return { header: h!, descriptor: p.descriptor, bytes };
        }
        catch (e) {
            abort(tx);
            await done.catch(() => {
            });
            throw e;
        }
    }
    async function valid() {
        ensure();
        const tx = db.transaction('namespaces-v2', 'readonly'), done = completed(tx);
        try {
            await fence(tx.objectStore('namespaces-v2'), ns, epoch);
            await done;
        }
        catch (e) {
            abort(tx);
            await done.catch(() => {
            });
            throw e;
        }
    }
    async function validClip(id: string, writeId: string) {
        ensure();
        const tx = db.transaction(['namespaces-v2','clips-v2'], 'readonly'), done = completed(tx);
        try {
            await fence(tx.objectStore('namespaces-v2'), ns, epoch);
            const h = await request(tx.objectStore('clips-v2').get([ns,id])) as DiskHeader | undefined;
            if (!validHeader(h!) || h!.writeId !== writeId || h!.expiresAtMs <= Date.now()) throw Error('Temporary clip changed');
            await done;
        } catch (e) { abort(tx); await done.catch(()=>{}); throw e; }
    }
    async function saveCaption(id:string, writeId:string, caption:unknown, allowed:()=>boolean) {
        ensure();
        if (new TextEncoder().encode(JSON.stringify(caption)).length > 4096) throw Error('Temporary caption too large');
        const tx=db.transaction(['namespaces-v2','clips-v2'],'readwrite'), done=completed(tx);
        try {
            await fence(tx.objectStore('namespaces-v2'),ns,epoch);
            const clips=tx.objectStore('clips-v2'), h=await request(clips.get([ns,id])) as DiskHeader | undefined;
            assertTransaction(tx);
            if (!h || !validHeader(h) || h.writeId!==writeId || h.expiresAtMs<=Date.now() || !allowed()) throw Error('Temporary clip changed');
            clips.put({...h,caption});
            await done;
        } catch(e) { abort(tx); await done.catch(()=>{}); throw e; }
    }
    async function remove(id: string, expectedWriteId?: string) {
        ensure();
        const tx = db.transaction(['namespaces-v2', 'clips-v2', 'parts-v2'], 'readwrite'), done = completed(tx);
        try {
            await fence(tx.objectStore('namespaces-v2'), ns, epoch);
            const clips = tx.objectStore('clips-v2'), parts = tx.objectStore('parts-v2'), h = await request(clips.get([ns, id])) as DiskHeader | undefined;
            assertTransaction(tx);
            if (h && (!expectedWriteId || h.writeId === expectedWriteId)) {
                clips.delete([ns, id]);
                await deletePartKeys(parts, ns, id);
            }
            await done;
        }
        catch (e) {
            abort(tx);
            await done.catch(() => {
            });
            throw e;
        }
    }
    async function clear() {
        ensure();
        const tx = db.transaction(['namespaces-v2', 'clips-v2', 'parts-v2'], 'readwrite'), done = completed(tx);
        try {
            const names = tx.objectStore('namespaces-v2'), state = await request(names.get(ns)) as Namespace | undefined;
            assertTransaction(tx);
            const next = (state?.epoch ?? 0) + 1;
            if (!Number.isSafeInteger(next))
                throw Error('Temporary storage generation exhausted');
            names.put({ ns, epoch: next });
            await each(tx.objectStore('clips-v2'), c => {
                const key = c.primaryKey;
                if (Array.isArray(key) && key[0] === ns)
                    c.delete();
            });
            await deletePartKeys(tx.objectStore('parts-v2'), ns);
            await done;
            epoch = next;
        }
        catch (e) {
            abort(tx);
            await done.catch(() => {
            });
            throw e;
        }
    }
    return {
        headers: () => bounded(headers()),
        async save(card: ClipCard, items: DiskPart[], signal?: AbortSignal, protectedIds?: readonly string[], family?: DiskHeader['family'], receivedAtMs?: number, preferredIds: readonly string[] = []) {
            const snapshot = [...preferredIds];
            const write = () => bounded(save(card, items, signal, protectedIds, family, receivedAtMs, snapshot));
            try {
                return await write();
            } catch (error) {
                const quota = error instanceof ClipStorageFull ||
                    (error instanceof DOMException && error.name === 'QuotaExceededError');
                if (!quota || signal?.aborted) throw error;
                // Commit reclamation separately: a failed write rolls back its own deletions.
                if (await collectExpiredClips() === 0) throw error;
                return write();
            }
        },
        read: (id: string, index: number, expected: ObjectDescriptor, expectedWriteId?: string) => bounded(read(id, index, expected, expectedWriteId)),
        valid: () => bounded(valid()),
        validClip: (id: string, writeId: string) => bounded(validClip(id, writeId)),
        saveCaption: (id:string, writeId:string, caption:unknown, allowed:()=>boolean) => bounded(saveCaption(id,writeId,caption,allowed)),
        remove: (id: string, expectedWriteId?: string) => bounded(remove(id, expectedWriteId)),
        clear: () => bounded(clear()),
        close() {
            closed = true;
            db.close();
        } };
}
/** Delete-only access, including after a reload without enabling storage. */
class UpgradeSupersededError extends Error {}
function upgradeDelete(version: number, ns: string, entireRoom = false): Promise<void> {
    return new Promise((resolve, reject) => {
        let settled = false, tx: IDBTransaction | undefined, deletion: Promise<void> | undefined;
        const r = indexedDB.open(CLIP_DB_NAME, version), timer = setTimeout(() => finish(Error('Temporary storage deletion is blocked by another page')), 8000);
        function finish(error?: Error) {
            if (settled)
                return;
            settled = true;
            clearTimeout(timer);
            if (error) {
                try {
                    tx?.abort();
                }
                catch {
                }
                reject(error);
            }
            else
                resolve();
        }
        r.onupgradeneeded = () => {
            tx = r.transaction!;
            if (settled) {
                abort(tx);
                return;
            }
            const active = tx, done = completed(active);
            deletion = (async () => {
                try {
                    const names = active.objectStore('namespaces-v2');
                    const [room, owner] = JSON.parse(ns), scopes = new Set<string>([ns]);
                    if (entireRoom) await each(names, c => {
                        const key = c.primaryKey;
                        if (typeof key !== 'string') throw Error('Temporary storage scope cannot be verified');
                        let scope: unknown; try { scope = JSON.parse(key); } catch { throw Error('Temporary storage scope cannot be verified'); }
                        if (!Array.isArray(scope) || (scope.length !== 2 && scope.length !== 3) || scope.some(x=>typeof x !== 'string')) throw Error('Temporary storage scope cannot be verified');
                        if (scope[0] === room && scope[1] === owner) scopes.add(key);
                    });
                    assertTransaction(active);
                    for (const scope of scopes) {
                        const state = await request(names.get(scope)) as Namespace | undefined;
                        const epoch = (state?.epoch ?? 0) + 1;
                        if (!Number.isSafeInteger(epoch)) throw Error('Temporary storage generation exhausted');
                        names.put({ ns: scope, epoch });
                    }
                    await each(active.objectStore('clips-v2'), c => {
                        const key = c.primaryKey;
                        if (Array.isArray(key) && typeof key[0] === 'string' && scopes.has(key[0]))
                            c.delete();
                    });
                    for (const scope of scopes) await deletePartKeys(active.objectStore('parts-v2'), scope);
                    await done;
                }
                catch (error) {
                    abort(active);
                    await done.catch(() => {
                    });
                    throw error;
                }
            })();
            void deletion.catch(() => {
            });
        };
        r.onerror = () => finish(r.error || Error('Temporary storage deletion failed'));
        r.onsuccess = () => {
            r.result.close();
            if (settled)
                return;
            if (!deletion) {
                finish(new UpgradeSupersededError('Another deletion changed the database version'));
                return;
            }
            void deletion.then(() => finish(), error => finish(error instanceof Error ? error : Error('Temporary storage deletion failed')));
        };
    });
}
async function deleteClipStorageInner(roomId: string, sourceKey: string, entireRoom = false) {
    const ns = namespace(roomId, sourceKey);
    let last: unknown;
    // A versionchange waits for every earlier connection to close, including a tab
    // whose open-success callback has not yet run. It changes no other room records.
    for (let attempt = 0; attempt < 3; attempt++) {
        const db = await openDatabase(true);
        if (!db)
            throw Error('Temporary storage unavailable');
        const next = db.version + 1;
        db.close();
        if (!Number.isSafeInteger(next))
            throw Error('Temporary storage version exhausted');
        try {
            await upgradeDelete(next, ns, entireRoom);
            return;
        }
        catch (error) {
            last = error;
            if (!(error instanceof UpgradeSupersededError) && !(error instanceof DOMException && error.name === 'VersionError'))
                throw error;
        }
    }
    throw last || Error('Temporary storage deletion failed');
}
export const deleteClipStorage = deleteClipStorageInner;
