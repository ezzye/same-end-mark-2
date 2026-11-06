import { openClipStorage, type DiskPart } from './clip-storage';
import { verifyObjectBytes } from './object-integrity';
import { validateClipCard, validateClipManifest, type ClipCard } from './clip-contract';
import type { ObjectDescriptor, PeerEngine } from './contracts';
import { CLIP_ROOM_CARD_LIMIT } from './clip-policy';
type Storage = Awaited<ReturnType<typeof openClipStorage>>;
type DiskClip = {
    card: ClipCard;
    descriptors: ObjectDescriptor[];
    bytes: number;
    writeId: string;
};
type Context = {
    roomId: string;
    sourceKey: string;
    engine: PeerEngine;
    current: () => boolean;
    status: (message: string) => void;
    released?: (hashes: string[]) => void;
    removed?: (ids: string[]) => void;
};
const decoder = new TextDecoder('utf-8', { fatal: true });
export function createClipDisk() {
    let storage: Storage | undefined, context: Context | undefined, version = 0, revoked = false;
    const entries = new Map<string, DiskClip>();
    // Retired handles stay open only while a committed-but-unaccepted save may
    // still require writeId-guarded cleanup.
    const activeSaves = new Map<Storage,number>(), retired = new Set<Storage>();
    const retainSave = (store:Storage) => {activeSaves.set(store,(activeSaves.get(store)||0)+1)};
    const releaseSave = (store:Storage) => {const n=(activeSaves.get(store)||1)-1;if(n)activeSaves.set(store,n);else{activeSaves.delete(store);if(retired.delete(store))store.close()}};
    const retire = (store:Storage|undefined) => {if(!store)return;if(activeSaves.has(store))retired.add(store);else store.close()};
    const pins = new Map<string, number>();
    const pin = (id: string) => { pins.set(id, (pins.get(id) || 0) + 1); return () => { const n=(pins.get(id)||1)-1; if(n)pins.set(id,n);else pins.delete(id); }; };
    const notifyRemoved = (c: Context | undefined, removed: Array<[string, DiskClip]>) => {
        if (!removed.length) return;
        try { c?.released?.(removed.flatMap(([,item])=>item.descriptors.map(d=>d.infoHash))); } catch { /* Observers do not undo committed storage. */ }
        try { c?.removed?.(removed.map(([id])=>id)); } catch { /* Observers do not undo committed storage. */ }
    };
    const current = (c: Context, v: number) => {
        if (context !== c || version !== v || !c.current())
            throw new DOMException('Storage operation cancelled', 'AbortError');
    };
    const disableOnError = (error: unknown) => {
        revoked = true;
        const removed = [...entries];
        entries.clear();
        notifyRemoved(context, removed);
        context?.status(error instanceof Error ? error.message : 'Temporary storage unavailable. Using memory only.');
    };
    async function verify(c: Context, v: number, store: Storage, id: string, index: number, descriptor: ObjectDescriptor, writeId: string) {
        current(c, v);
        const part = await store.read(id, index, descriptor, writeId);
        if (part.header.writeId !== writeId) throw Error('Temporary clip changed');
        current(c, v);
        if (!await verifyObjectBytes(part.bytes, descriptor))
            throw Error('Temporary clip integrity failed');
        current(c, v);
        await store.valid();
        current(c, v);
        return part.bytes;
    }
    async function enable(c: Context) {
        const v = ++version;
        retire(storage);
        storage = undefined;
        context = c;
        revoked = false;
        entries.clear();
        let opened: Storage | undefined;
        try {
            opened = await openClipStorage(c.roomId, c.sourceKey, () => {
                if (opened && storage === opened && context)
                    disableOnError(Error('Temporary storage changed in another page. Enable it again to use browser copies.'));
            });
            current(c, v);
            storage = opened;
            const headers = await opened.headers();
            current(c, v);
            for (const h of headers) {
                current(c, v);
                try {
                    const card = validateClipCard(h.card, c.roomId, c.sourceKey);
                    if (h.id !== card.clipId || h.count !== card.objectCount + 1 || h.bytes !== card.totalBytes + card.manifest.lengthBytes || h.expiresAtMs !== card.expiresAtMs)
                        throw Error('Temporary clip metadata is invalid');
                    const manifestBytes = await verify(c, v, opened, card.clipId, 0, card.manifest, h.writeId);
                    const manifest = validateClipManifest(JSON.parse(decoder.decode(manifestBytes)), card);
                    for (let i = 0; i < manifest.objects.length; i++)
                        await verify(c, v, opened, card.clipId, i + 1, manifest.objects[i], h.writeId);
                    current(c, v);
                    if (entries.size < CLIP_ROOM_CARD_LIMIT)
                        entries.set(card.clipId, { card, descriptors: [card.manifest, ...manifest.objects], bytes: h.bytes, writeId: h.writeId });
                }
                catch (error) {
                    current(c, v);
                    await opened.remove(h.id, h.writeId);
                    c.status('An incomplete or damaged temporary clip was removed.');
                }
            }
            current(c, v);
            c.status('Temporary browser copies enabled. Browsers may remove them.');
            return [...entries.values()].map(x => x.card);
        }
        catch (error) {
            opened?.close();
            if (storage === opened)
                storage = undefined;
            if (context === c && version === v) {
                entries.clear();
                revoked = true;
                c.status('Temporary storage unavailable. Clips remain in memory only.');
            }
            throw error;
        }
    }
    async function save(card: ClipCard, items: DiskPart[], signal?: AbortSignal, protectedIds: readonly string[] = []) {
        const c = context, store = storage, v = version;
        if (!c || !store || revoked)
            return false;
        let committed: Awaited<ReturnType<Storage['save']>> | undefined, accepted=false;
        retainSave(store);
        try {
            current(c, v);
            const header = committed = await store.save(card, items, signal, [...new Set([...protectedIds,...pins.keys()])]);
            // A same-room rebind can happen while the transaction commits. Reconcile
            // committed evictions by writeId before checking this operation's version.
            const live=context;
            if (storage===store && live?.roomId===c.roomId && live.sourceKey===c.sourceKey) {
                const removed: Array<[string, DiskClip]> = [];
                for (const old of header.evicted || []) {
                    const entry=entries.get(old.id);
                    if (entry && entry.writeId===old.writeId) { entries.delete(old.id); removed.push([old.id,entry]); }
                }
                notifyRemoved(live, removed);
            }
            current(c, v);
            if (signal?.aborted) throw new DOMException('Storage save cancelled','AbortError');
            await store.valid();
            current(c, v);
            if (signal?.aborted) throw new DOMException('Storage save cancelled','AbortError');
            entries.set(card.clipId, { card, descriptors: items.map(x => x.descriptor), bytes: items.reduce((n, x) => n + x.bytes.length, 0), writeId: header.writeId });
            accepted=true;
            return header.writeId;
        }
        catch (error) {
            if (committed && !accepted) {
                // Never remove a newer replacement: the storage transaction compares writeId.
                try { await store.remove(card.clipId, committed.writeId); }
                catch { if (context === c && version === v) c.status('Could not remove a cancelled temporary copy.'); }
            }
            if (context === c && version === v)
                c.status('Temporary storage unavailable or full. This clip stays in memory.');
            return false;
        } finally { releaseSave(store); }
    }
    async function authorize(hash: string) {
        const c = context, store = storage, v = version;
        if (revoked)
            return false;
        if (!store)
            return true;
        try {
            if (!c)
                return false;
            current(c, v);
            await store.valid();
            current(c, v);
            return true;
        }
        catch (error) {
            if (context === c && version === v)
                disableOnError(error);
            return false;
        }
    }
    async function load(hash: string) {
        const c = context, store = storage, v = version;
        if (!c || !store || revoked)
            return;
        expire();
        for (const [id, clip] of entries) {
            if (clip.card.expiresAtMs <= Date.now()) {
                expire();
                continue;
            }
            const index = clip.descriptors.findIndex(x => x.infoHash === hash);
            if (index < 0)
                continue;
            const unpin = pin(id);
            try {
                const manifestBytes = await verify(c, v, store, id, 0, clip.card.manifest, clip.writeId);
                const manifest = validateClipManifest(JSON.parse(decoder.decode(manifestBytes)), clip.card);
                if (JSON.stringify([clip.card.manifest, ...manifest.objects]) !== JSON.stringify(clip.descriptors))
                    throw Error('Temporary clip manifest changed');
                const bytes = index === 0 ? manifestBytes : await verify(c, v, store, id, index, clip.descriptors[index], clip.writeId);
                current(c, v);
                await store.valid();
                current(c, v);
                await store.validClip(id, clip.writeId);current(c, v);
                if (entries.get(id)!==clip || clip.card.expiresAtMs <= Date.now())
                    throw Error('Temporary clip expired or changed');
                return { descriptor: clip.descriptors[index], bytes };
            }
            catch (error) {
                if (context === c && version === v) {
                    try { await store.remove(id, clip.writeId); if (context===c && version===v && entries.get(id)===clip) { entries.delete(id); notifyRemoved(c, [[id,clip]]); } } catch { if(context===c && version===v) disableOnError(error); }
                    c.status('A temporary copy is unavailable or damaged.');
                }
                return;
            } finally { unpin(); }
        }
    }
    async function readClip(id: string, signal: AbortSignal) {
        const c = context, store = storage, v = version, clip = entries.get(id);
        if (!c || !store || !clip || revoked)
            throw Error('Temporary clip unavailable');
        const chunks: Uint8Array[] = [], unpin = pin(id);
        try {
            const manifestBytes = await verify(c, v, store, id, 0, clip.card.manifest, clip.writeId);
            const manifest = validateClipManifest(JSON.parse(decoder.decode(manifestBytes)), clip.card);
            if (JSON.stringify([clip.card.manifest, ...manifest.objects]) !== JSON.stringify(clip.descriptors))
                throw Error('Temporary clip manifest changed');
            for (let i = 1; i < clip.descriptors.length; i++) {
                if (signal.aborted || clip.card.expiresAtMs <= Date.now())
                    throw Error('Clip expired or cancelled');
                const part = await verify(c, v, store, id, i, clip.descriptors[i], clip.writeId);
                current(c, v);
                chunks.push(part);
            }
            await store.valid();
            current(c, v);
            await store.validClip(id, clip.writeId);current(c, v);
            if (entries.get(id)!==clip || signal.aborted || clip.card.expiresAtMs <= Date.now())
                throw Error('Clip expired or cancelled');
            return chunks;
        }
        catch (error) {
            if (!signal.aborted && context === c && version === v) {
                try { await store.remove(id, clip.writeId); if (context===c && version===v && entries.get(id)===clip) { entries.delete(id); notifyRemoved(c, [[id,clip]]); } } catch { if(context===c && version===v) disableOnError(error); }
                c.status('A temporary copy is unavailable or damaged.');
            }
            throw error;
        } finally { unpin(); }
    }
    const sameStoreContext = (store: Storage, c: Context | undefined) => storage===store && !!c && context?.roomId===c.roomId && context.sourceKey===c.sourceKey;
    async function clear() {
        const store=storage, c=context, snapshot=[...entries];version++;
        if (!store) return;
        await store.clear();
        if (sameStoreContext(store,c)) {
            const removed: Array<[string, DiskClip]>=[];
            for (const [id,item] of snapshot) if (entries.get(id)===item) { entries.delete(id);removed.push([id,item]); }
            notifyRemoved(context,removed);
        }
    }
    async function discard(id: string, writeId: string) {
        const store=storage, c=context;
        if (!store) return;
        await store.remove(id, writeId);
        const item=entries.get(id);
        if (sameStoreContext(store,c) && item?.writeId===writeId) { entries.delete(id);notifyRemoved(context,[[id,item]]); }
    }
    async function discardById(id: string) {
        const item=entries.get(id);
        if (!item) return;
        if (pins.has(id)) throw Error('Temporary clip is in use');
        await discard(id,item.writeId);
    }
    function expire() {
        const store=storage, c=context;
        if (!store || !c) return;
        for (const [id,item] of entries) if (item.card.expiresAtMs<=Date.now()) {
            void store.remove(id,item.writeId).then(()=>{
                if (sameStoreContext(store,c) && entries.get(id)===item) { entries.delete(id);notifyRemoved(context,[[id,item]]); }
            }).catch(()=>c.status('Could not remove an expired temporary copy; it will be checked next time.'));
        }
    }
    function rebind(c: Context) {
        if (storage) {
            version++;
            context = c;
        }
    }
    function close() {
        version++;
        entries.clear();
        retire(storage);
        storage = undefined;
        context = undefined;
        revoked = false;
    }
    return { enable, rebind, save, authorize, load, readClip, clear, discard, discardById, expire, close, has(id: string) {
            const c = entries.get(id);
            return !!c && c.card.expiresAtMs > Date.now() && !revoked;
        }, debugDescribe(id: string) {
            const item=entries.get(id);
            if(!item)return undefined;
            // Index-only observation: this does not read or verify disk payloads.
            return {validNow:!revoked&&item.card.expiresAtMs>Date.now(),indexed:true,descriptors:item.descriptors.slice(0,97).map(d=>({kind:d.kind,infoHash:d.infoHash,sha256:d.sha256})),truncated:item.descriptors.length>97};
        }, hasHash(hash: string) {
            return !revoked && [...entries.values()].some(x => x.card.expiresAtMs > Date.now() && x.descriptors.some(d => d.infoHash === hash));
        }, hashes() {
            return [...entries.values()].flatMap(item => item.descriptors.map(d => d.infoHash));
        }, get enabled() {
            return !!storage && !revoked;
        }, get bytes() {
            return [...entries.values()].filter(x => x.card.expiresAtMs > Date.now()).reduce((n, x) => n + x.bytes, 0);
        } };
}
