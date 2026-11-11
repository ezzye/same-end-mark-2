/** Explicitly discards old unheard audio only after a person confirms.
 * resolve must independently authenticate a fresh head for the exact id.
 * This is a choice coordinator, not proof of source continuity or playback. */
export function createRetainedSourceChoice<T>(ports: {
    current: () => boolean;
    resolve: (sourceId: string) => T | undefined;
    stopPlayback: () => void;
    retire: () => Promise<{verified: boolean}>;
    activate: (source: T) => void;
    changed?: () => void;
}) {
    let offered: string | null = null;
    let busy = false, closed = false, generation = 0;
    let error: string | null = null;
    const notify = () => { try { ports.changed?.(); } catch { /* Observers do not own choice. */ } };
    const current = () => { try { return !closed && ports.current() === true; } catch { return false; } };
    const still = (token: number, id: string) => current() && generation === token && offered === id;
    function offer(id: string) {
        if (closed || typeof id !== 'string' || !id || id.length > 256) throw Error('Invalid source choice');
        if (offered === id) return;
        offered = id;
        error = null;
        generation++;
        notify();
    }
    function state() { return {offered, busy, closed, error}; }
    async function confirm() {
        if (busy || closed || !offered) return false;
        const id = offered, token = generation;
        busy = true;
        error = null;
        notify();
        try {
            if (!still(token, id)) return false;
            if (ports.resolve(id) === undefined) {
                if (still(token, id)) error = 'source-unavailable';
                return false;
            }
            if (!still(token, id)) return false;
            ports.stopPlayback();
            if (!still(token, id)) return false;
            const cleanup = await ports.retire();
            if (!still(token, id)) return false;
            if (cleanup?.verified !== true) { error = 'cleanup-unverified'; return false; }
            const fresh = ports.resolve(id);
            if (!still(token, id)) return false;
            if (fresh === undefined) { error = 'source-unavailable'; return false; }
            ports.activate(fresh);
            if (!still(token, id)) return false;
            offered = null;
            error = null;
            return true;
        } catch {
            if (still(token, id)) error = 'operation-failed';
            return false;
        } finally {
            busy = false;
            notify();
        }
    }
    function close() {
        if (closed) return;
        closed = true;
        generation++;
        offered = null;
        notify();
    }
    return {offer, state, confirm, close};
}
