import { historyTuples, type HistoryProfile, type HistoryQuery } from './live-audio-history-contract';
import type { AudioTimebase } from './audio-mp4-timing';
import type { ObjectDescriptorV2 } from './contracts-v2';
type Group = {
    profile: HistoryProfile;
    recordingId: string;
    epochId: string;
    map: AudioTimebase;
    init: ObjectDescriptorV2;
    media: ObjectDescriptorV2[];
    lastProduced?: ObjectDescriptorV2;
};
type Stored = {
    bytes: Uint8Array;
    refs: number;
    sha: string;
};
const LIMIT = 64 * 1024 * 1024, MAX_ENTRIES = 8192, MAX_GROUPS = 6, META = 1024;
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const key = (profile: HistoryProfile, recordingId: string, epochId: string) => JSON.stringify([profile, recordingId, epochId]);
/** A source-owned memory archive. A grant never adds bytes or creates fetch permission. */
export function createAudioHistoryArchive(isPinned: (hash: string) => boolean = () => false, limits: {
    maxBytes?: number;
    maxEntries?: number;
} = {}) {
    const maxBytes = limits.maxBytes ?? LIMIT, maxEntries = limits.maxEntries ?? MAX_ENTRIES;
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 2048 || maxBytes > LIMIT || !Number.isSafeInteger(maxEntries) || maxEntries < 1 || maxEntries > MAX_ENTRIES)
        throw Error('Invalid history archive limits');
    const groups = new Map<string, Group>(), stored = new Map<string, Stored>();
    let byteCount = 0, count = 0, closed = false;
    const remove = (d: ObjectDescriptorV2) => { count--; const item = stored.get(d.infoHash); if (item && !--item.refs) {
        byteCount -= item.bytes.byteLength;
        stored.delete(d.infoHash);
    } };
    const evict = () => { for (const [k, g] of groups) {
        const i = g.media.findIndex(d => !isPinned(d.infoHash));
        if (i >= 0) {
            remove(g.media[i]);
            g.media.splice(i, 1);
            return true;
        }
    } return false; };
    const space = (bytes: number, entries: number) => { while ((byteCount + bytes + (count + entries) * META > maxBytes || count + entries > maxEntries) && evict()) { } return byteCount + bytes + (count + entries) * META <= maxBytes && count + entries <= maxEntries; };
    const save = (d: ObjectDescriptorV2, bytes: Uint8Array) => { const old = stored.get(d.infoHash); if (old && (old.sha !== d.sha256 || old.bytes.byteLength !== bytes.byteLength))
        throw Error('History archive hash conflict'); if (!space(bytes.byteLength, 1))
        return false; const kept = stored.get(d.infoHash); if (kept)
        kept.refs++;
    else {
        const copy = new Uint8Array(bytes);
        stored.set(d.infoHash, { bytes: copy, refs: 1, sha: d.sha256 });
        byteCount += copy.byteLength;
    } count++; return true; };
    function add(profile: HistoryProfile, recordingId: string, epochId: string, map: AudioTimebase, d: ObjectDescriptorV2, bytes: Uint8Array) {
        if (closed || d.track !== 'audio' || !bytes.byteLength || bytes.byteLength !== d.lengthBytes)
            return false;
        // Reuse the existing protocol validator for exact descriptor and map structure.
        historyTuples(d.kind === 'init' ? d : (groups.get(key(profile, recordingId, epochId))?.init as ObjectDescriptorV2), d.kind === 'media' ? [d] : [], profile, map);
        const k = key(profile, recordingId, epochId), g = groups.get(k);
        if (d.kind === 'init') {
            if (g)
                return false;
            if (groups.size >= MAX_GROUPS) {
                const old = [...groups.entries()].find(([, v]) => !isPinned(v.init.infoHash) && v.media.every(x => !isPinned(x.infoHash)));
                if (!old)
                    return false;
                for (const item of old[1].media)
                    remove(item);
                remove(old[1].init);
                groups.delete(old[0]);
            }
            if (!save(d, bytes))
                return false;
            groups.set(k, { profile, recordingId, epochId, map: clone(map), init: clone(d), media: [] });
            return true;
        }
        if (!g || JSON.stringify(g.map) !== JSON.stringify(map))
            return false;
        const last = g.lastProduced;
        if (last ? (d.sequence !== last.sequence + 1 || d.startTicks !== last.startTicks + last.durationTicks) : d.sequence !== 1)
            return false;
        // Record production even if quota/pins prevent storage. A later object may begin a new run.
        g.lastProduced = clone(d);
        if (!save(d, bytes))
            return false;
        g.media.push(clone(d));
        return true;
    }
    function range(query: HistoryQuery) {
        const g = groups.get(key(query.profile, query.recordingId, query.epochId));
        if (!g || !stored.has(g.init.infoHash))
            return undefined;
        let start = -1;
        if (query.fromSequence !== undefined)
            start = g.media.findIndex(d => d.sequence === query.fromSequence);
        else if (query.sourceTimeSeconds !== undefined) {
            const at = (ticks: number) => g.map.firstCommonTicks / g.map.commonTimescale + (ticks - g.map.firstPtsTicks) / g.map.timescale;
            const i = g.media.findIndex(d => at(d.startTicks) <= query.sourceTimeSeconds! && query.sourceTimeSeconds! < at(d.startTicks + d.durationTicks));
            if (i < 0)
                return undefined;
            start = i > 0 ? i - 1 : i;
            if (g.media[start].sequence > 1 && start === i)
                return undefined;
            if (start !== i && (g.media[start].sequence + 1 !== g.media[i].sequence || g.media[start].startTicks + g.media[start].durationTicks !== g.media[i].startTicks))
                return undefined;
        }
        if (start < 0)
            return undefined;
        const media: ObjectDescriptorV2[] = [];
        for (let i = start; i < g.media.length && media.length < 8; i++) {
            const d = g.media[i], last = media.at(-1);
            if (!stored.has(d.infoHash) || last && (d.sequence !== last.sequence + 1 || d.startTicks !== last.startTicks + last.durationTicks))
                break;
            media.push(d);
        }
        if (!media.length)
            return undefined;
        return { map: clone(g.map), ...historyTuples(g.init, media, query.profile, g.map), hashes: [g.init.infoHash, ...media.map(d => d.infoHash)] };
    }
    function load(hash: string) { const item = stored.get(hash); if (!item)
        return undefined; for (const g of groups.values()) {
        const descriptor = g.init.infoHash === hash ? g.init : g.media.find(d => d.infoHash === hash);
        if (descriptor && descriptor.track === 'audio')
            return { descriptor: { ...clone(descriptor), track: 'audio' as const }, bytes: new Uint8Array(item.bytes) };
    } return undefined; }
    function close() { closed = true; groups.clear(); stored.clear(); byteCount = count = 0; }
    return { add, range, load, close, stats: () => ({ bytes: byteCount, entries: count, groups: groups.size }) };
}
