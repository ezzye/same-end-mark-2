import { openClipStorage, type DiskPart } from './clip-storage';
import { verifyObjectBytes } from './object-integrity';
import { validateClipCard, validateClipManifest, type ClipCard } from './clip-contract';
import type { ObjectDescriptor, PeerEngine } from './contracts';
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
};
const decoder = new TextDecoder('utf-8', { fatal: true });
export function createClipDisk() {
    let storage: Storage | undefined, context: Context | undefined, version = 0, revoked = false;
    const entries = new Map<string, DiskClip>();
    const current = (c: Context, v: number) => {
        if (context !== c || version !== v || !c.current())
            throw new DOMException('Storage operation cancelled', 'AbortError');
    };
    const disableOnError = (error: unknown) => {
        revoked = true;
        const hashes = [...entries.values()].flatMap(item => item.descriptors.map(d => d.infoHash));
        entries.clear();
        context?.released?.(hashes);
        context?.status(error instanceof Error ? error.message : 'Temporary storage unavailable. Using memory only.');
    };
    async function verify(c: Context, v: number, store: Storage, id: string, index: number, descriptor: ObjectDescriptor) {
        current(c, v);
        const part = await store.read(id, index, descriptor);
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
        storage?.close();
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
                    const manifestBytes = await verify(c, v, opened, card.clipId, 0, card.manifest);
                    const manifest = validateClipManifest(JSON.parse(decoder.decode(manifestBytes)), card);
                    for (let i = 0; i < manifest.objects.length; i++)
                        await verify(c, v, opened, card.clipId, i + 1, manifest.objects[i]);
                    current(c, v);
                    if (entries.size < 12)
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
    async function save(card: ClipCard, items: DiskPart[], signal?: AbortSignal) {
        const c = context, store = storage, v = version;
        if (!c || !store || revoked)
            return false;
        try {
            current(c, v);
            const header = await store.save(card, items, signal);
            current(c, v);
            await store.valid();
            current(c, v);
            entries.set(card.clipId, { card, descriptors: items.map(x => x.descriptor), bytes: items.reduce((n, x) => n + x.bytes.length, 0), writeId: header.writeId });
            return header.writeId;
        }
        catch (error) {
            if (context === c && version === v)
                c.status('Temporary storage unavailable or full. This clip stays in memory.');
            return false;
        }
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
            try {
                const manifestBytes = await verify(c, v, store, id, 0, clip.card.manifest);
                const manifest = validateClipManifest(JSON.parse(decoder.decode(manifestBytes)), clip.card);
                if (JSON.stringify([clip.card.manifest, ...manifest.objects]) !== JSON.stringify(clip.descriptors))
                    throw Error('Temporary clip manifest changed');
                const bytes = index === 0 ? manifestBytes : await verify(c, v, store, id, index, clip.descriptors[index]);
                current(c, v);
                await store.valid();
                current(c, v);
                if (clip.card.expiresAtMs <= Date.now())
                    throw Error('Temporary clip expired');
                return { descriptor: clip.descriptors[index], bytes };
            }
            catch (error) {
                if (context === c && version === v) {
                    entries.delete(id);
                    c.released?.(clip.descriptors.map(d => d.infoHash));
                    void store.remove(id, clip.writeId).catch(() => {
                    });
                    c.status('A temporary copy is unavailable or damaged.');
                }
                return;
            }
        }
    }
    async function readClip(id: string, signal: AbortSignal) {
        const c = context, store = storage, v = version, clip = entries.get(id);
        if (!c || !store || !clip || revoked)
            throw Error('Temporary clip unavailable');
        const chunks: Uint8Array[] = [];
        try {
            const manifestBytes = await verify(c, v, store, id, 0, clip.card.manifest);
            const manifest = validateClipManifest(JSON.parse(decoder.decode(manifestBytes)), clip.card);
            if (JSON.stringify([clip.card.manifest, ...manifest.objects]) !== JSON.stringify(clip.descriptors))
                throw Error('Temporary clip manifest changed');
            for (let i = 1; i < clip.descriptors.length; i++) {
                if (signal.aborted || clip.card.expiresAtMs <= Date.now())
                    throw Error('Clip expired or cancelled');
                const part = await verify(c, v, store, id, i, clip.descriptors[i]);
                current(c, v);
                chunks.push(part);
            }
            await store.valid();
            current(c, v);
            if (signal.aborted || clip.card.expiresAtMs <= Date.now())
                throw Error('Clip expired or cancelled');
            return chunks;
        }
        catch (error) {
            if (!signal.aborted && context === c && version === v) {
                entries.delete(id);
                c.released?.(clip.descriptors.map(d => d.infoHash));
                void store.remove(id, clip.writeId).catch(() => {
                });
                c.status('A temporary copy is unavailable or damaged.');
            }
            throw error;
        }
    }
    async function clear() {
        version++;
        entries.clear();
        const store = storage;
        if (!store)
            return;
        await store.clear();
    }
    async function discard(id: string, writeId: string) {
        if (entries.get(id)?.writeId === writeId)
            entries.delete(id);
        await storage?.remove(id, writeId);
    }
    function expire() {
        const store = storage, c = context;
        for (const [id, item] of entries)
            if (item.card.expiresAtMs <= Date.now()) {
                entries.delete(id);
                c?.released?.(item.descriptors.map(d => d.infoHash));
                if (store)
                    void store.remove(id, item.writeId).catch(() => c?.status('Could not remove an expired temporary copy; it will be checked next time.'));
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
        storage?.close();
        storage = undefined;
        context = undefined;
        revoked = false;
    }
    return { enable, rebind, save, authorize, load, readClip, clear, discard, expire, close, has(id: string) {
            const c = entries.get(id);
            return !!c && c.card.expiresAtMs > Date.now() && !revoked;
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
