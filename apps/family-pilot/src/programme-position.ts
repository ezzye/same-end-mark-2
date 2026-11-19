import {ROOM_LIFETIME_MS} from '../room-lifetime.mjs';
import canonicalize from 'canonicalize';
import type {ClipCard} from './clip-contract';
import { b64, verifySourceSignature } from './authority';
import { createPacedRoomSnapshot } from './paced-room-snapshot';
export type ProgrammeSubjectKind = 'clip' | 'transcript';
export type ProgrammePosition = {
    type: 'programme-position';
    version: 'semk2-programme-position/1';
    roomId: string;
    sourceKey: string;
    subject: {
        kind: ProgrammeSubjectKind;
        id: string;
        signature: string;
    };
    recordingId: string;
    startMs: number;
    endMs: number;
    precision: 'exact' | 'estimated';
    uncertaintyMs: number;
    issuedAtMs: number;
    expiresAtMs: number;
    signature: string;
};
export type PositionInput = Pick<ProgrammePosition, 'recordingId' | 'startMs' | 'endMs' | 'precision' | 'uncertaintyMs'>;
export type PositionSubject = {
    signature: string;
    expiresAtMs?: number;
    durationMs?: number;
};
type Context = {
    roomId: string;
    sourceKey: string;
    privateKey?: CryptoKey;
    current: () => boolean;
    peers: () => string[];
    send: (peer: string, raw: string) => boolean;
    subject: (kind: ProgrammeSubjectKind, id: string) => PositionSubject | undefined;
    changed: (position?: ProgrammePosition) => void;
    canForward?: () => boolean;
};
type Unsigned = Omit<ProgrammePosition, 'signature'>;
const encoder = new TextEncoder();
const size = (s: string) => encoder.encode(s).byteLength;
const key = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9_-]{43}$/.test(s);
const signature = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9_-]{86}$/.test(s);
const integer = (n: unknown, min: number, max: number): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= min && n <= max;
const exact = (o: unknown, names: string[]) => !!o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).length === names.length && names.every(n => Object.prototype.hasOwnProperty.call(o, n));
const payload = (entry: Unsigned) => encoder.encode(canonicalize({ domain: 'same-end.programme-position.v1', entry }) || '');
// Offsets and lifetimes are bounded by the life of a room (a day, ADR-077); the name is historical.
const FOUR_HOURS = ROOM_LIFETIME_MS, LIMIT = 264;
const itemKey = (kind: ProgrammeSubjectKind, id: string) => `${kind}:${id}`;
/** Caller supplies an already authenticated local subject, including its current signature. */
export function validateProgrammePosition(value: unknown, roomId: string, sourceKey: string, subject: PositionSubject, now = Date.now()): ProgrammePosition {
    const e = value as ProgrammePosition;
    if (!exact(e, ['type', 'version', 'roomId', 'sourceKey', 'subject', 'recordingId', 'startMs', 'endMs', 'precision', 'uncertaintyMs', 'issuedAtMs', 'expiresAtMs', 'signature']) ||
        e.type !== 'programme-position' || e.version !== 'semk2-programme-position/1' || e.roomId !== roomId || e.sourceKey !== sourceKey || !key(sourceKey) ||
        !exact(e.subject, ['kind', 'id', 'signature']) || !['clip', 'transcript'].includes(e.subject.kind) || !key(e.subject.id) || !signature(e.subject.signature) ||
        !subject || subject.signature !== e.subject.signature || !key(e.recordingId) ||
        !integer(e.startMs, -300, FOUR_HOURS) || !integer(e.endMs, -299, FOUR_HOURS) || e.endMs <= e.startMs ||
        e.endMs - e.startMs > (e.subject.kind === 'clip' ? 180000 : 10000) ||
        (e.precision !== 'exact' && e.precision !== 'estimated') ||
        !integer(e.uncertaintyMs, e.precision === 'exact' ? 0 : 1, e.precision === 'exact' ? 0 : 10000) ||
        !integer(e.issuedAtMs, 0, Number.MAX_SAFE_INTEGER) || e.issuedAtMs > now + 60000 ||
        !integer(e.expiresAtMs, e.issuedAtMs + 1, Number.MAX_SAFE_INTEGER) || e.expiresAtMs <= now || e.expiresAtMs - e.issuedAtMs > FOUR_HOURS ||
        (e.subject.kind === 'clip' && (!integer(subject.expiresAtMs, 0, Number.MAX_SAFE_INTEGER) || !integer(subject.durationMs, 1, 180000))) ||
        (subject.expiresAtMs !== undefined && (!integer(subject.expiresAtMs, 0, Number.MAX_SAFE_INTEGER) || e.expiresAtMs > subject.expiresAtMs)) ||
        (subject.durationMs !== undefined && (!integer(subject.durationMs, 1, 180000) || Math.abs((e.endMs - e.startMs) - subject.durationMs) > 100 + 2 * e.uncertaintyMs)) ||
        size(JSON.stringify(e)) > 4096)
        throw Error('Invalid programme position');
    const { signature: signed, ...unsigned } = e;
    if (!verifySourceSignature(signed, payload(unsigned), sourceKey))
        throw Error('Programme position signature rejected');
    return e;
}
export function positionForClip(card: ClipCard | undefined, position: ProgrammePosition | undefined): ProgrammePosition | undefined {
    if (card && position?.roomId === card.roomId && position?.sourceKey === card.sourceKey &&
        position?.subject.kind === 'clip' && position.subject.id === card.clipId && position.subject.signature === card.signature)
        return position;
}

/** Relative to this capture session; independent of the match clock and live audio. */
export function formatRecordingWindow(position: Pick<ProgrammePosition,'startMs'|'endMs'|'precision'>): string {
    const clock = (ms:number) => {
        const seconds=Math.floor(Math.max(0,ms)/1000);
        return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
    };
    return `${position.precision==='estimated'?'About ':''}${clock(position.startMs)}–${clock(position.endMs)} into the sharer’s recording`;
}
/** Age is relative to the latest received sound, never wall-clock or an inferred live edge. */
export function formatProgrammeAge(ref: Pick<ProgrammePosition, 'recordingId' | 'endMs'> | undefined, latest: {
    recordingId: string;
    edgeMs: number;
} | undefined): string {
    if (!ref || !latest || !key(ref.recordingId) || ref.recordingId !== latest.recordingId || !integer(ref.endMs, -300, FOUR_HOURS) || !integer(latest.edgeMs, -300, FOUR_HOURS) || latest.edgeMs < ref.endMs)
        return 'Position unknown';
    const seconds = Math.floor((latest.edgeMs - ref.endMs) / 1000);
    if (seconds < 60)
        return `≈ ${seconds}s behind latest received sound`;
    const minutes = Math.floor(seconds / 60);
    return `≈ ${minutes}m${seconds % 60 ? ` ${seconds % 60}s` : ''} behind latest received sound`;
}
export function createProgrammePositions() {
    let ctx: Context | undefined, scope = '', generation = 0, pending = 0, rotation = 0, issuedClock = -1;
    const entries = new Map<string, ProgrammePosition>(), rates = new Map<string, {
        at: number;
        count: number;
    }>();
    // Keep only source-side issuance floors, with a fixed page-lifetime limit.
    // A different room must not inherit another room's wall-clock correction.
    const issuedFloors = new Map<string, number>();
    const notify = (position?: ProgrammePosition) => { try {
        ctx?.changed(position);
    }
    catch { } };
    const subjectFor = (c: Context, kind: ProgrammeSubjectKind, id: string) => { try {
        return c.subject(kind, id);
    }
    catch {
        return undefined;
    } };
    function purge(subjectSnapshot?: Context['subject']) {
        const c = ctx;
        if (!c)
            return;
        let changed = false;
        for (const [id, e] of entries) {
            try {
                const subject = subjectSnapshot ? subjectSnapshot(e.subject.kind, e.subject.id) : subjectFor(c, e.subject.kind, e.subject.id);
                if (!subject || subject.signature !== e.subject.signature || e.expiresAtMs <= Date.now() ||
                    (subject.expiresAtMs !== undefined && (subject.expiresAtMs < e.expiresAtMs || subject.expiresAtMs <= Date.now())) ||
                    (e.subject.kind === 'clip' && (subject.expiresAtMs === undefined || subject.durationMs === undefined)) ||
                    (subject.durationMs !== undefined && Math.abs(e.endMs - e.startMs - subject.durationMs) > 100 + 2 * e.uncertaintyMs))
                    throw Error();
            }
            catch {
                entries.delete(id);
                changed = true;
            }
        }
        if (changed)
            notify();
    }
    function validRaw(raw: string) {
        if (!ctx?.current() || size(raw) > 4096)
            return false;
        let e: ProgrammePosition;
        try {
            e = JSON.parse(raw);
        }
        catch {
            return false;
        }
        if (e?.type !== 'programme-position' || !e.subject || !['clip', 'transcript'].includes(e.subject.kind) || typeof e.subject.id !== 'string')
            return false;
        purge();
        const stored = entries.get(itemKey(e.subject.kind, e.subject.id));
        return !!stored && JSON.stringify(stored) === raw && (ctx.privateKey !== undefined || ctx.canForward?.() === true);
    }
    const sync = createPacedRoomSnapshot({
        peers: () => ctx?.current() ? ctx.peers().slice(0, 8) : [],
        frames: () => { purge(); const all = [...entries.values()]; if (!all.length)
            return []; const start = rotation % all.length; rotation = (start + 64) % all.length; return [...all.slice(start), ...all.slice(0, start)].map(e => JSON.stringify(e)); },
        valid: (_peer, raw) => validRaw(raw), send: (peer, raw) => ctx?.send(peer, raw) === true,
    });
    function apply(e: ProgrammePosition) {
        purge();
        const id = itemKey(e.subject.kind, e.subject.id), old = entries.get(id);
        if (old && old.subject.signature === e.subject.signature && old.issuedAtMs >= e.issuedAtMs)
            return false;
        if (!old && entries.size >= LIMIT)
            entries.delete(entries.keys().next().value!);
        entries.delete(id);
        entries.set(id, JSON.parse(JSON.stringify(e)));
        notify(e);
        return true;
    }
    return {
        attach(c: Context) { sync.clear(); generation++; const next = JSON.stringify([c.roomId, c.sourceKey]); if (scope && scope !== next)
            entries.clear(); scope = next; issuedClock = issuedFloors.get(scope) ?? -1; ctx = c; rates.clear(); purge(); },
        detach() { sync.clear(); generation++; ctx = undefined; rates.clear(); },
        clear() { sync.clear(); generation++; ctx = undefined; scope = ''; entries.clear(); rates.clear(); rotation = 0; issuedClock = -1; },
        get(kind: ProgrammeSubjectKind, id: string) { if (!ctx?.current())
            return undefined; purge(); const e = entries.get(itemKey(kind, id)); return e && JSON.parse(JSON.stringify(e)) as ProgrammePosition; },
        list() { if (!ctx?.current())
            return []; purge(); return [...entries.values()].map(e => JSON.parse(JSON.stringify(e)) as ProgrammePosition); },
        /** One checked, detached view for one synchronous render. */
        snapshot(subjects: Context['subject']) { const owner=ctx; if (!owner?.current()) return new Map<string, ProgrammePosition>();
            purge(subjects); if (ctx!==owner || !owner.current()) return new Map<string, ProgrammePosition>();
            return new Map([...entries].map(([id,e]) => [id, JSON.parse(JSON.stringify(e)) as ProgrammePosition])); },
        async publish(kind: ProgrammeSubjectKind, id: string, input: PositionInput, signal?: AbortSignal, stillCurrent: () => boolean = () => true) {
            const c = ctx, v = generation, subject = c && subjectFor(c, kind, id);
            if (!c?.privateKey || !c.current() || !subject || !key(id) || !['clip', 'transcript'].includes(kind) || pending >= 4 || signal?.aborted || !stillCurrent())
                throw Error('Programme position unavailable');
            const now = Date.now();
            // Reserve a signed, monotonic issuance before asynchronous signing. A
            // signature is an identity check, never an ordering key for corrections.
            const issuedAtMs = Math.max(now, issuedClock + 1, (entries.get(itemKey(kind, id))?.issuedAtMs ?? -1) + 1);
            if (!Number.isSafeInteger(issuedAtMs) || issuedAtMs > now + 60000)
                throw Error('Programme position clock unavailable');
            if (!issuedFloors.has(scope) && issuedFloors.size >= 32)
                throw Error('Programme position room limit reached');
            issuedClock = issuedAtMs;
            issuedFloors.set(scope, issuedAtMs);
            const unsigned: Unsigned = { type: 'programme-position', version: 'semk2-programme-position/1', roomId: c.roomId, sourceKey: c.sourceKey, subject: { kind, id, signature: subject.signature }, recordingId: input.recordingId, startMs: input.startMs, endMs: input.endMs, precision: input.precision, uncertaintyMs: input.uncertaintyMs, issuedAtMs, expiresAtMs: Math.min(now + FOUR_HOURS, subject.expiresAtMs ?? now + FOUR_HOURS) };
            pending++;
            try {
                const signed = b64(new Uint8Array(await crypto.subtle.sign('Ed25519', c.privateKey, payload(unsigned))));
                if (ctx !== c || generation !== v || !c.current() || signal?.aborted || !stillCurrent())
                    return;
                const currentSubject = subjectFor(c, kind, id);
                if (!currentSubject || canonicalize(currentSubject) !== canonicalize(subject))
                    return;
                const e = validateProgrammePosition({ ...unsigned, signature: signed }, c.roomId, c.sourceKey, currentSubject);
                if (!apply(e))
                    return;
                const raw = JSON.stringify(e);
                for (const peer of c.peers().slice(0, 8)) {
                    try {
                        if (validRaw(raw))
                            c.send(peer, raw);
                    }
                    catch { }
                }
                return JSON.parse(JSON.stringify(e)) as ProgrammePosition;
            }
            finally {
                pending--;
            }
        },
        restore(value: unknown) {
            const c = ctx;
            if (!c?.current()) return false;
            try {
                const e = value as ProgrammePosition;
                if (!e?.subject || !['clip', 'transcript'].includes(e.subject.kind) || typeof e.subject.id !== 'string') return false;
                const subject = subjectFor(c, e.subject.kind, e.subject.id);
                if (!subject) return false;
                return apply(validateProgrammePosition(e, c.roomId, c.sourceKey, subject));
            } catch { return false; }
        },
        canSend: validRaw,
        ready(peer: string) { if (ctx?.current() && ctx.peers().includes(peer))
            sync.start(peer); },
        forgetPeer(peer: string) { sync.forget(peer); rates.delete(peer); },
        tick() { purge(); sync.tick(); },
        receive(peer: string, raw: string) {
            if (size(raw) > 4096)
                return false;
            let e: ProgrammePosition;
            try {
                e = JSON.parse(raw);
            }
            catch {
                return false;
            }
            if (e?.type !== 'programme-position')
                return false;
            const c = ctx;
            if (!c?.current() || !c.peers().includes(peer))
                return true;
            const now = Date.now(), rate = rates.get(peer);
            if (!rate || now - rate.at >= 10000) {
                if (rates.size >= 16 && !rates.has(peer))
                    return true;
                rates.set(peer, { at: now, count: 1 });
            }
            else if (++rate.count > 40)
                return true;
            try {
                if (!e.subject || !['clip', 'transcript'].includes(e.subject.kind) || typeof e.subject.id !== 'string')
                    return true;
                const subject = subjectFor(c, e.subject.kind, e.subject.id);
                if (!subject)
                    return true;
                apply(validateProgrammePosition(e, c.roomId, c.sourceKey, subject, now));
            }
            catch { }
            return true;
        },
    };
}
