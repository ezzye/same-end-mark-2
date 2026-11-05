import { validateClipCard, validateClipManifest, type ClipCard } from './clip-contract';
import type { ObjectDescriptor } from './contracts';
import { CLIP_ROOM_CARD_LIMIT, CLIP_ROOM_RETAINED_BYTES } from './clip-policy';
export const CLIP_DB_NAME = 'same-end-temporary-clips-v1', CLIP_DISK_CAP = 128 * 1024 * 1024;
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
export function planDiskEvictions(candidates: readonly {id:string;bytes:number;issuedAtMs:number}[], total: number, bytes: number, protectedIds: readonly string[] = []) {
    if (!Number.isSafeInteger(total) || total < 0 || !Number.isSafeInteger(bytes) || bytes <= 0 || bytes > CLIP_ROOM_RETAINED_BYTES || candidates.some(x=>!Number.isSafeInteger(x.bytes)||x.bytes<=0||!Number.isSafeInteger(x.issuedAtMs))) throw Error('Invalid temporary storage quota');
    let count=candidates.length, roomBytes=candidates.reduce((n,x)=>n+x.bytes,0);
    if (!Number.isSafeInteger(roomBytes) || roomBytes>total) throw Error('Invalid temporary storage quota');
    const selected:string[]=[], protectedSet=new Set(protectedIds);
    for (const h of [...candidates].sort((a,b)=>a.issuedAtMs-b.issuedAtMs || a.id.localeCompare(b.id))) {
        if (count<CLIP_ROOM_CARD_LIMIT && roomBytes+bytes<=CLIP_ROOM_RETAINED_BYTES) break;
        if (protectedSet.has(h.id)) continue;
        selected.push(h.id);count--;roomBytes-=h.bytes;total-=h.bytes;
    }
    if (count>=CLIP_ROOM_CARD_LIMIT || roomBytes+bytes>CLIP_ROOM_RETAINED_BYTES || total+bytes>CLIP_DISK_CAP) throw Error('Temporary browser storage is full');
    return selected;
}
export type DiskPart = {
    descriptor: ObjectDescriptor;
    bytes: Uint8Array;
};
export type DiskHeader = {
    ns: string;
    id: string;
    card: ClipCard;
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
        tx.onabort = tx.onerror = () => {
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
const namespace = (roomId: string, sourceKey: string) => JSON.stringify([roomId, sourceKey]);
function openDatabase(create: boolean, onReady?: (db: IDBDatabase) => void, onVersionChange?: () => void): Promise<IDBDatabase | null> {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') {
            reject(Error('Temporary browser storage is unavailable'));
            return;
        }
        let done = false;
        const r = indexedDB.open(CLIP_DB_NAME), timer = setTimeout(() => finish(Error('Temporary browser storage could not be opened')), 5000);
        function finish(error?: Error, db?: IDBDatabase | null) {
            if (done) {
                db?.close();
                return;
            }
            done = true;
            clearTimeout(timer);
            if (error)
                reject(error);
            else
                resolve(db ?? null);
        }
        r.onupgradeneeded = () => {
            if (!create) {
                r.transaction?.abort();
                return;
            }
            const db = r.result;
            db.createObjectStore('namespaces', { keyPath: 'ns' });
            db.createObjectStore('clips', { keyPath: ['ns', 'id'] });
            db.createObjectStore('parts', { keyPath: ['ns', 'id', 'index'] });
        };
        r.onblocked = () => finish(Error('Temporary browser storage is blocked by another page'));
        r.onerror = () => {
            if (!create && r.error?.name === 'AbortError')
                finish(undefined, null);
            else
                finish(r.error || Error('Temporary browser storage could not be opened'));
        };
        r.onsuccess = () => {
            const db = r.result;
            if (done) {
                db.close();
                return;
            }
            db.onversionchange = () => {
                db.close();
                onVersionChange?.();
            };
            try {
                onReady?.(db);
                finish(undefined, db);
            }
            catch (error) {
                db.close();
                finish(error instanceof Error ? error : Error('Storage initialization failed'));
            }
        };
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
function validLiveHeader(h: DiskHeader) {
    try {
        const scope = JSON.parse(h.ns);
        if (!Array.isArray(scope) || scope.length !== 2 || typeof scope[0] !== 'string' || typeof scope[1] !== 'string')
            return false;
        const c = validateClipCard(h.card, scope[0], scope[1]);
        return c.clipId === h.id && c.expiresAtMs === h.expiresAtMs && h.count === c.objectCount + 1 && h.bytes === c.totalBytes + c.manifest.lengthBytes;
    }
    catch {
        return false;
    }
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
export async function openClipStorage(roomId: string, sourceKey: string, onInvalidated?: () => void) {
    const ns = namespace(roomId, sourceKey);
    let epoch = 0, closed = false, initialization: Promise<void> | undefined;
    // Initialize the namespace when the connection opens. Explicit deletion uses
    // a versionchange transaction to fence earlier open connections.
    const opened = await openDatabase(true, db => {
        const tx = db.transaction('namespaces', 'readwrite'), done = completed(tx), store = tx.objectStore('namespaces');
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
        const tx = db.transaction(['namespaces', 'clips', 'parts'], 'readwrite'),
            done = completed(tx),
            names = tx.objectStore('namespaces'),
            clips = tx.objectStore('clips'),
            parts = tx.objectStore('parts'),
            found: DiskHeader[] = [],
            cleanup: Promise<void>[] = [];
        try {
            await fence(names, ns, epoch);
            assertTransaction(tx);
            await each(clips, c => {
                const h = c.value as DiskHeader;
                if (!Array.isArray(c.primaryKey) || c.primaryKey[0] !== ns) return;
                if (!validHeader(h) || !Array.isArray(c.primaryKey) || c.primaryKey[0] !== h.ns || c.primaryKey[1] !== h.id) {
                    const k = c.primaryKey;
                    c.delete();
                    if (Array.isArray(k) && typeof k[0] === 'string' && typeof k[1] === 'string')
                        cleanup.push(deletePartKeys(parts, k[0], k[1]));
                    return;
                }
                if (h.expiresAtMs <= Date.now() || !validLiveHeader(h)) {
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
    async function save(card: ClipCard, items: DiskPart[], signal?: AbortSignal, protectedIds: readonly string[] = []) {
        ensure();
        if (signal?.aborted)
            throw new DOMException('Cancelled', 'AbortError');
        validateClipCard(card, roomId, sourceKey);
        if (items.length !== card.objectCount + 1 || JSON.stringify(items[0]?.descriptor) !== JSON.stringify(card.manifest) || items[0].bytes.length !== card.manifest.lengthBytes)
            throw Error('Invalid temporary clip');
        const manifest = validateClipManifest(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(items[0].bytes)), card);
        for (let i = 0; i < manifest.objects.length; i++)
            if (JSON.stringify(items[i + 1]?.descriptor) !== JSON.stringify(manifest.objects[i]) || items[i + 1].bytes.length !== manifest.objects[i].lengthBytes)
                throw Error('Invalid temporary clip');
        const tx = db.transaction(['namespaces', 'clips', 'parts'], 'readwrite'),
            done = completed(tx),
            names = tx.objectStore('namespaces'),
            clips = tx.objectStore('clips'),
            parts = tx.objectStore('parts');
        const cancel = () => abort(tx);
        signal?.addEventListener('abort', cancel, { once: true });
        try {
            if (signal?.aborted)
                throw new DOMException('Cancelled', 'AbortError');
            await fence(names, ns, epoch);
            assertTransaction(tx);
            let total = 0, roomBytes = 0;
            const cleanup: Promise<void>[] = [], candidates: DiskHeader[] = [], evicted: DiskHeader[] = [];
            const protectedSet = new Set(protectedIds);
            await each(clips, c => {
                const key = c.primaryKey, h = c.value as DiskHeader;
                const own = Array.isArray(key) && key[0] === ns;
                // Never delete or undercount another namespace, even if its data is malformed.
                if (!own) {
                    if (!validHeader(h) || !Array.isArray(key) || key[0] !== h.ns || key[1] !== h.id)
                        throw Error('Temporary storage quota cannot be verified');
                    total += h.bytes;
                    return;
                }
                if (!validHeader(h) || key[1] !== h.id || h.ns !== ns) {
                    c.delete();
                    if (typeof key[1] === 'string') cleanup.push(deletePartKeys(parts, ns, key[1]));
                    return;
                }
                if (h.expiresAtMs <= Date.now() || !validLiveHeader(h)) {
                    if (protectedSet.has(h.id)) throw Error('Temporary clip is in use');
                    c.delete();cleanup.push(deletePartKeys(parts, ns, h.id));evicted.push(h);
                    return;
                }
                if (h.id === card.clipId) return;
                total += h.bytes;roomBytes += h.bytes;candidates.push(h);
            });
            await Promise.all(cleanup);
            assertTransaction(tx);
            const bytes = items.reduce((n, x) => n + x.bytes.byteLength, 0);
            if (items.length < 3 || items.length > 97 || bytes !== card.totalBytes + card.manifest.lengthBytes || bytes > CLIP_ROOM_RETAINED_BYTES)
                throw Error('Invalid temporary clip size');
            const selected = planDiskEvictions(candidates.map(h=>({id:h.id,bytes:h.bytes,issuedAtMs:h.card.issuedAtMs})), total, bytes, protectedIds);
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
            const h: DiskHeader = { ns, id: card.clipId, card, count: items.length, bytes, expiresAtMs: card.expiresAtMs, writeId: crypto.randomUUID() };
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
        const tx = db.transaction(['namespaces', 'clips', 'parts'], 'readonly'), done = completed(tx);
        try {
            await fence(tx.objectStore('namespaces'), ns, epoch);
            const h = await request(tx.objectStore('clips').get([ns, id])) as DiskHeader | undefined;
            if (!validHeader(h!) || (expectedWriteId && h!.writeId !== expectedWriteId) || h!.expiresAtMs <= Date.now() || index < 0 || index >= h!.count)
                throw Error('Temporary clip unavailable');
            const p = await request(tx.objectStore('parts').get([ns, id, index])) as {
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
        const tx = db.transaction('namespaces', 'readonly'), done = completed(tx);
        try {
            await fence(tx.objectStore('namespaces'), ns, epoch);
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
        const tx = db.transaction(['namespaces','clips'], 'readonly'), done = completed(tx);
        try {
            await fence(tx.objectStore('namespaces'), ns, epoch);
            const h = await request(tx.objectStore('clips').get([ns,id])) as DiskHeader | undefined;
            if (!validHeader(h!) || h!.writeId !== writeId || h!.expiresAtMs <= Date.now()) throw Error('Temporary clip changed');
            await done;
        } catch (e) { abort(tx); await done.catch(()=>{}); throw e; }
    }
    async function remove(id: string, expectedWriteId?: string) {
        ensure();
        const tx = db.transaction(['namespaces', 'clips', 'parts'], 'readwrite'), done = completed(tx);
        try {
            await fence(tx.objectStore('namespaces'), ns, epoch);
            const clips = tx.objectStore('clips'), parts = tx.objectStore('parts'), h = await request(clips.get([ns, id])) as DiskHeader | undefined;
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
        const tx = db.transaction(['namespaces', 'clips', 'parts'], 'readwrite'), done = completed(tx);
        try {
            const names = tx.objectStore('namespaces'), state = await request(names.get(ns)) as Namespace | undefined;
            assertTransaction(tx);
            const next = (state?.epoch ?? 0) + 1;
            if (!Number.isSafeInteger(next))
                throw Error('Temporary storage generation exhausted');
            names.put({ ns, epoch: next });
            await each(tx.objectStore('clips'), c => {
                const key = c.primaryKey;
                if (Array.isArray(key) && key[0] === ns)
                    c.delete();
            });
            await deletePartKeys(tx.objectStore('parts'), ns);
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
        save: (card: ClipCard, items: DiskPart[], signal?: AbortSignal, protectedIds?: readonly string[]) => bounded(save(card, items, signal, protectedIds)),
        read: (id: string, index: number, expected: ObjectDescriptor, expectedWriteId?: string) => bounded(read(id, index, expected, expectedWriteId)),
        valid: () => bounded(valid()),
        validClip: (id: string, writeId: string) => bounded(validClip(id, writeId)),
        remove: (id: string, expectedWriteId?: string) => bounded(remove(id, expectedWriteId)),
        clear: () => bounded(clear()),
        close() {
            closed = true;
            db.close();
        } };
}
/** Delete-only access, including after a reload without enabling storage. */
class UpgradeSupersededError extends Error {}
function upgradeDelete(version: number, ns: string): Promise<void> {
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
                    const names = active.objectStore('namespaces'), state = await request(names.get(ns)) as Namespace | undefined;
                    assertTransaction(active);
                    const epoch = (state?.epoch ?? 0) + 1;
                    if (!Number.isSafeInteger(epoch))
                        throw Error('Temporary storage generation exhausted');
                    names.put({ ns, epoch });
                    await each(active.objectStore('clips'), c => {
                        const key = c.primaryKey;
                        if (Array.isArray(key) && key[0] === ns)
                            c.delete();
                    });
                    await deletePartKeys(active.objectStore('parts'), ns);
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
async function deleteClipStorageInner(roomId: string, sourceKey: string) {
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
            await upgradeDelete(next, ns);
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
