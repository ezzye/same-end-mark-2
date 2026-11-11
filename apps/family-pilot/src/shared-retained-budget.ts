export class SharedRetainedCapacityWait extends Error { constructor(){super('Shared retained audio capacity exceeded');this.name='SharedRetainedCapacityWait'} }
/** Session-local accounting, not a browser or process RSS measurement. */
export function createSharedRetainedBudget() {
    const maxBytes = 64 * 1024 * 1024, maxEntries = 4096;
    let bytes = 0, entries = 0;
    const claims = new Map<object, {bytes: number; entries: number}>();
    const valid = (n: number) => Number.isSafeInteger(n) && n >= 0;
    const pool = {
        account() {
            if (claims.size >= maxEntries) throw new SharedRetainedCapacityWait();
            const token = Object.freeze({});
            claims.set(token, {bytes: 0, entries: 0});
            return token
        },
        replace(changes: {account: object; bytes: number; entries: number}[]) {
            let nextBytes = bytes, nextEntries = entries;
            const seen = new Set<object>();
            for (const c of changes) {
                const old = claims.get(c.account);
                if (!old || seen.has(c.account) || !valid(c.bytes) || !valid(c.entries))
                    throw Error('Invalid shared retained budget claim');
                seen.add(c.account);
                nextBytes += c.bytes - old.bytes;
                nextEntries += c.entries - old.entries
            }
            if (nextBytes > maxBytes || nextEntries > maxEntries)
                throw new SharedRetainedCapacityWait();
            bytes = nextBytes;
            entries = nextEntries;
            for (const c of changes) claims.set(c.account, {bytes: c.bytes, entries: c.entries});
        },
        close(account: object) {
            const old = claims.get(account);
            if (!old) return;
            bytes -= old.bytes;
            entries -= old.entries;
            claims.delete(account)
        },
        status() { return {bytes, entries, maxBytes, maxEntries} },
    };
    return pool;
}
export type SharedRetainedBudget = ReturnType<typeof createSharedRetainedBudget>;
