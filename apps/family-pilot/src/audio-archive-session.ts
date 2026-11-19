import {ROOM_LIFETIME_MS} from '../room-lifetime.mjs';
import {ROOM_ID_PATTERN} from '../room-profile.mjs';
/** Current coordinator membership is network authority, never a playback owner. */
export type ArchiveMember = Readonly<{
    id: string;
    role: 'host' | 'viewer';
    forwarding: boolean;
    roomChatVersion?: 1;
}>;
export type ArchivePeer = ArchiveMember & Readonly<{
    incarnation: number;
    chatGeneration: number;
    chatReady: boolean;
    archiveLaneGeneration: number;
    archiveLaneReady: boolean;
}>;
type Options = {
    roomId: string;
    sourceKey: string;
    role: 'host' | 'viewer';
    generation: number;
    current: () => boolean;
    canForward: () => boolean;
    now?: () => number;
    clock?: () => number;
    onInvalidated?: () => void;
};
const MAX_ROOM_MS = ROOM_LIFETIME_MS;
const MAX_MEMBERS = 8;
const peerId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{16}$/.test(value);
const integer = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
function own(value: unknown, key: string): unknown {
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw Error('Invalid archive membership');
    const d = Object.getOwnPropertyDescriptor(value, key);
    if (!d || !('value' in d) || !d.enumerable) throw Error('Invalid archive membership field');
    return d.value;
}
function member(raw: unknown): ArchiveMember {
    const id = own(raw, 'id'), role = own(raw, 'role'), forwarding = own(raw, 'forwarding');
    if (!peerId(id) || !['host', 'viewer'].includes(role as string) || typeof forwarding !== 'boolean')
        throw Error('Invalid archive peer');
    const version = Object.getOwnPropertyDescriptor(raw as object, 'roomChatVersion');
    if (version && (!('value' in version) || !version.enumerable || version.value !== 1)) throw Error('Invalid archive chat version');
    return Object.freeze({id, role: role as ArchiveMember['role'], forwarding, ...(version ? {roomChatVersion: 1 as const} : {})});
}

/** Construct only from the authenticated welcome. Local replay has its own owner. */
export function createAudioArchiveSession(welcome: unknown, options: Options) {
    const now = options.now ?? Date.now, clock = options.clock ?? (() => performance.now());
    const initialWall = now(), initialClock = clock();
    const roomId = own(welcome, 'roomId'), sourceKey = own(welcome, 'sourceKey'), selfId = own(welcome, 'selfId');
    const expiresAtMs = own(welcome, 'expiresAtMs'), revision = own(welcome, 'revision'), roster = own(welcome, 'peers');
    // Local rooms use a random suffix; AWS rooms add their bounded storage slot.
    if (roomId !== options.roomId || sourceKey !== options.sourceKey || own(welcome, 'role') !== options.role ||
        own(welcome, 'profile') !== 'semk2-room/1' || typeof roomId !== 'string' || !ROOM_ID_PATTERN.test(roomId) ||
        typeof sourceKey !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(sourceKey) || !peerId(selfId) ||
        !integer(options.generation) || !integer(initialWall) || !Number.isFinite(initialClock) || initialClock < 0 ||
        !integer(expiresAtMs) || expiresAtMs <= initialWall || expiresAtMs - initialWall > MAX_ROOM_MS ||
        !integer(revision) || !Array.isArray(roster) || Object.getPrototypeOf(roster) !== Array.prototype ||
        roster.length >= MAX_MEMBERS || Reflect.ownKeys(roster).length !== roster.length + 1)
        throw Error('Archive welcome rejected');
    const expiry = expiresAtMs;
    const deadline = initialClock + expiry - initialWall;
    if (!Number.isFinite(deadline)) throw Error('Invalid archive deadline');
    const peers = new Map<string, ArchivePeer>();
    let serial = 0, closed = false, lifetimeClosed = false, lastWall = initialWall, lastClock = initialClock;
    let forwardingGeneration = 0;
    function invalidate() {
        if (closed) return;
        closed = true;
        peers.clear();
        try { options.onInvalidated?.(); } catch { /* Observer does not own authority. */ }
    }
    function times() {
        if (lifetimeClosed) return null;
        try {
            const wall = now(), mono = clock();
            if (!integer(wall) || !Number.isFinite(mono) || mono < lastClock || wall < lastWall ||
                wall >= expiry || mono >= deadline) { lifetimeClosed = true; invalidate(); return null; }
            lastWall = wall; lastClock = mono;
            return {wall, mono};
        } catch { lifetimeClosed = true; invalidate(); return null; }
    }
    function currentForNetwork() {
        if (closed || !times()) return false;
        try { if (options.current() === true && !closed && times()) return true; } catch { /* Retire this session on callback failure. */ }
        invalidate();
        return false;
    }
    function nextGeneration() {
        if (++serial > 65536) { invalidate(); throw Error('Archive peer generations exhausted'); }
        return serial;
    }
    function install(raw: unknown) {
        const value = member(raw);
        if (closed || value.id === selfId || peers.size >= MAX_MEMBERS - 1 && !peers.has(value.id)) {
            invalidate(); throw Error('Archive membership capacity exceeded');
        }
        const previous = peers.get(value.id);
        if (previous && previous.role === value.role && previous.forwarding === value.forwarding &&
            previous.roomChatVersion === value.roomChatVersion) return;
        peers.set(value.id, Object.freeze({...value, incarnation: nextGeneration(),
            chatGeneration: nextGeneration(), chatReady: false,
            archiveLaneGeneration: nextGeneration(), archiveLaneReady: false}));
    }
    for (let index = 0; index < roster.length; index++) {
        const d = Object.getOwnPropertyDescriptor(roster, String(index));
        if (!d || !('value' in d) || !d.enumerable) throw Error('Invalid archive roster entry');
        const value = member(d.value);
        if (value.id === selfId || peers.has(value.id)) throw Error('Duplicate archive peer');
        install(value);
    }
    /** Bind before installing a channel's callbacks; replaced callbacks cannot ready a new channel. */
    function bindChannel(id: string, kind: 'chat' | 'archive') {
        if (!currentForNetwork()) return null;
        const previous = peers.get(id);
        if (!previous || previous.roomChatVersion !== 1 || kind === 'archive' && !previous.chatReady) return null;
        const generation = nextGeneration();
        peers.set(id, Object.freeze(kind === 'chat'
            ? {...previous, chatGeneration: generation, chatReady: false,
                // A chat incarnation cannot carry its old archive permissions.
                archiveLaneGeneration: nextGeneration(), archiveLaneReady: false}
            : {...previous, archiveLaneGeneration: generation, archiveLaneReady: false}));
        let ended = false;
        const owns = () => {
            const p = peers.get(id);
            return !ended && !closed && !!p && p.incarnation === previous.incarnation &&
                (kind === 'chat' ? p.chatGeneration === generation : p.archiveLaneGeneration === generation);
        };
        return Object.freeze({current: owns, ready(ready: boolean) {
            if (typeof ready !== 'boolean' || !currentForNetwork() || !owns()) return false;
            const p = peers.get(id)!;
            peers.set(id, Object.freeze(kind === 'chat'
                ? {...p, chatReady: ready, ...(ready ? {} : {archiveLaneGeneration: nextGeneration(), archiveLaneReady: false})}
                : {...p, archiveLaneReady: ready}));
            if (!ready) ended = true;
            return true;
        }});
    }
    function peer(id: string): ArchivePeer | null {
        return currentForNetwork() ? peers.get(id) ?? null : null;
    }
    /** These local closures cannot be persisted or supplied by another peer. */
    function lease(id: string, purpose: 'receive' | 'serve', durationMs = 12000) {
        const time = times(), selected = peer(id);
        if (!time || !selected || !selected.chatReady || !selected.archiveLaneReady || selected.roomChatVersion !== 1 ||
            !Number.isSafeInteger(durationMs) || durationMs < 1 || durationMs > 12000 ||
            purpose !== 'receive' && purpose !== 'serve') return null;
        const forwardingAllowed = () => {
            try { return purpose === 'receive' ? selected.forwarding : options.canForward() === true; } catch { return false; }
        };
        if (!forwardingAllowed() || !currentForNetwork() || peers.get(id) !== selected) return null;
        const untilWall = Math.min(expiry, time.wall + durationMs), untilClock = Math.min(deadline, time.mono + durationMs);
        const forwardingFence = forwardingGeneration;
        let alive = true;
        return Object.freeze({expiresAtMs: untilWall, current: () => {
            if (!alive) return false;
            const at = times();
            const valid = !!at && at.wall < untilWall && at.mono < untilClock && currentForNetwork() &&
                peers.get(id) === selected && (purpose !== 'serve' || forwardingGeneration === forwardingFence) && forwardingAllowed();
            // Caller callbacks may replace channels or retire this session synchronously.
            const after = times();
            alive = valid && !closed && !!after && after.wall < untilWall && after.mono < untilClock &&
                peers.get(id) === selected && (purpose !== 'serve' || forwardingGeneration === forwardingFence);
            return alive;
        }});
    }
    return Object.freeze({roomId, sourceKey, selfId, expiresAtMs: expiry, generation: options.generation, revision,
        currentForNetwork, peer, lease,
        // The existing local owner may outlive a socket, never this room's deadline.
        roomLifetimeCurrent: () => !!times(),
        // Caller applies only deltas accepted by the app's revisioned roster.
        acceptPeer(raw: unknown) { if (!currentForNetwork()) return; try { install(raw); } catch (error) { invalidate(); throw error; } },
        forgetPeer(id: string) { peers.delete(id); },
        bindChat(id: string) { return bindChannel(id, 'chat'); },
        bindArchive(id: string) { return bindChannel(id, 'archive'); },
        // Call on every user forwarding change, including off/on between sends.
        forwardingChanged() { forwardingGeneration = nextGeneration(); },
        invalidate,
    });
}
export type AudioArchiveSession = ReturnType<typeof createAudioArchiveSession>;
