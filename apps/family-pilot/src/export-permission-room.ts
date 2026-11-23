import canonicalize from 'canonicalize';
import { b64, randomKey, verifySourceSignature } from './authority';
/** A short app-authorisation lease, not DRM or recall of an already shared copy. */
export type ExportBinding = {
    sourceKey: string;
    postId: string;
    sha256: string;
};
export type ExportPermissionContext = {
    roomId: string;
    sourceKey: string;
    privateKey?: CryptoKey;
    current: () => boolean;
    peers: () => string[];
    send: (peer: string, raw: string) => boolean;
    authority: (peer: string, sourceKey: string) => boolean;
    resolvePublished: (binding: ExportBinding) => boolean;
    consent: (binding: ExportBinding) => boolean;
    changed?: (revoked?: ExportBinding) => void;
    now?: () => number;
    wallNow?: () => number;
};
type Request = ExportBinding & {
    type: 'export-permission-request';
    version: 1;
    roomId: string;
    nonce: string;
    issuedAt: number;
};
type Decision = ExportBinding & {
    type: 'export-permission-grant' | 'export-permission-revoke';
    version: 1;
    roomId: string;
    nonce: string;
    issuedAt: number;
    expiresAt: number;
    signature: string;
};
const LEASE = 30000, LIMIT = 64, MAX_SIGNS = 8;
const enc = new TextEncoder();
const exact = (o: any, keys: string[]) => !!o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).length === keys.length && keys.every(k => Object.hasOwn(o, k));
const bindingKeys = ['sourceKey', 'postId', 'sha256'];
const validBinding = (b: any): boolean => !!b && typeof b.sourceKey === 'string' && /^[A-Za-z0-9_-]{43}$/.test(b.sourceKey) && typeof b.postId === 'string' && b.postId.length > 0 && b.postId.length <= 256 && typeof b.sha256 === 'string' && /^[a-f0-9]{64}$/.test(b.sha256);
const key = (b: ExportBinding) => JSON.stringify([b.sourceKey, b.postId, b.sha256]);
const payload = (d: Omit<Decision, 'signature'>) => enc.encode(canonicalize({ domain: 'same-end.export-permission.v1', decision: d }) || '');
const validTime = (n: any) => Number.isSafeInteger(n) && n >= 0;
const validNonce = (n: any) => typeof n === 'string' && /^[A-Za-z0-9_-]{43}$/.test(n);
const requestKeys = ['type', 'version', 'roomId', ...bindingKeys, 'nonce', 'issuedAt'];
const decisionKeys = [...requestKeys, 'expiresAt', 'signature'];
const pick = (b: ExportBinding): ExportBinding => ({ sourceKey: b.sourceKey, postId: b.postId, sha256: b.sha256 });
const allBinding = (sourceKey: string): ExportBinding => ({ sourceKey, postId: '*', sha256: '0'.repeat(64) });
const isAll = (b: ExportBinding) => b.postId === '*' && b.sha256 === '0'.repeat(64);
export function createExportPermissionRoom() {
    let ctx: ExportPermissionContext | undefined, generation = 0, pendingSigns = 0, pendingRevokes = 0, epoch = 0;
    const rates = new Map<string, {
        at: number;
        count: number;
    }>();
    const outbound = new Map<string, {peer:string; epoch:number}>();
    const pending = new Map<string, {
        peer: string;
        nonce: string;
        at: number;
    }>(), grants = new Map<string, {
        peer: string;
        decision: Decision;
        requestedAt: number;
    }>(), local = new Map<string, number>();
    // Leases the owner took by sending a file themselves. They stand without the outside-sharing consent.
    const ownPress = new Set<string>();
    // Either clock can expire a lease. The wall clock covers OS sleep where
    // performance.now() may pause; a rollback of either clock fails closed.
    let lastClock = -1, lastMonotonic = -1, lastWall = -1;
    const now = (c: ExportPermissionContext) => {
        const monotonic = c.now?.() ?? Math.floor(performance.now());
        const wall = c.wallNow?.() ?? Date.now();
        if (!validTime(monotonic) || !validTime(wall) ||
            (lastClock >= 0 && (monotonic < lastMonotonic || wall < lastWall))) {
            pending.clear();
            grants.clear();
            local.clear();
            generation++;
            return -1;
        }
        if (lastClock < 0) lastClock = monotonic;
        else lastClock += Math.max(monotonic - lastMonotonic, wall - lastWall);
        lastMonotonic = monotonic;
        lastWall = wall;
        return lastClock;
    };
    const active = (c: ExportPermissionContext, v: number) => ctx === c && generation === v && c.current();
    const peerActive = (c: ExportPermissionContext, p: string) => c.peers().includes(p);
    const notify = (c: ExportPermissionContext, revoked?: ExportBinding) => { try {
        c.changed?.(revoked);
    }
    catch { } };
    function prune(c: ExportPermissionContext) { const t = now(c); for (const [k, p] of pending)
        if (t < p.at || t - p.at >= LEASE || !peerActive(c, p.peer))
            pending.delete(k); for (const [k, g] of grants)
        if (t < g.requestedAt || t - g.requestedAt >= LEASE || !peerActive(c, g.peer) || !c.authority(g.peer, g.decision.sourceKey))
            grants.delete(k); for (const [k, end] of local)
        if (t >= end || t < end - LEASE)
            local.delete(k); }
    function send(c: ExportPermissionContext, p: string, m: unknown) {
        if (!peerActive(c, p)) return false;
        const raw=JSON.stringify(m), id=JSON.stringify([p,raw]);
        if(outbound.size>=256)outbound.delete(outbound.keys().next().value!);
        outbound.set(id,{peer:p,epoch});const sent=c.send(p,raw);if(!sent)outbound.delete(id);return sent;
    }
    async function sign(c: ExportPermissionContext, body: Omit<Decision, 'signature'>) { return { ...body, signature: b64(new Uint8Array(await crypto.subtle.sign('Ed25519', c.privateKey!, payload(body)))) }; }
    async function issue(c: ExportPermissionContext, v: number, peer: string, r: Request) { const b = pick(r), e = epoch; if (!c.privateKey || r.sourceKey !== c.sourceKey || isAll(b) || pendingSigns >= MAX_SIGNS || !c.resolvePublished(b) || !c.consent(b))
        return; pendingSigns++; try {
        const t = now(c);
        if (!validTime(t))
            return;
        const body: Omit<Decision, 'signature'> = { type: 'export-permission-grant', version: 1, roomId: c.roomId, ...b, nonce: r.nonce, issuedAt: t, expiresAt: t + LEASE };
        const d = await sign(c, body);
        if (!active(c, v) || !peerActive(c, peer) || epoch !== e || now(c) < t || now(c) >= body.expiresAt || !c.resolvePublished(b) || !c.consent(b))
            return;
        send(c, peer, d);
    }
    catch { }
    finally {
        pendingSigns--;
    } }
    async function revoke(b: ExportBinding) { const c = ctx, v = generation; if (!c?.current() || !c.privateKey || !validBinding(b) || b.sourceKey !== c.sourceKey)
        return false; epoch++; if (isAll(b))
        local.clear();
    else
        local.delete(key(b)); notify(c, pick(b)); if (pendingRevokes >= 2)
        return false; pendingRevokes++; try {
        const t = now(c);
        if (!validTime(t))
            return false;
        const body: Omit<Decision, 'signature'> = { type: 'export-permission-revoke', version: 1, roomId: c.roomId, ...pick(b), nonce: randomKey(), issuedAt: t, expiresAt: t + LEASE };
        const d = await sign(c, body);
        if (!active(c, v) || now(c) < t || now(c) >= d.expiresAt)
            return false;
        for (const p of c.peers().slice(0, LIMIT))
            send(c, p, d);
        return true;
    }
    catch {
        return false;
    }
    finally {
        pendingRevokes--;
    } }
    return {
        attach(c: ExportPermissionContext) { generation++; ctx = c; pending.clear(); grants.clear(); local.clear(); rates.clear(); outbound.clear(); lastClock = -1; lastMonotonic = -1; lastWall = -1; },
        detach() { generation++; ctx = undefined; pending.clear(); grants.clear(); local.clear(); rates.clear(); outbound.clear(); lastClock = -1; lastMonotonic = -1; lastWall = -1; },
        canSend(peer:string,raw:string) {
            const c=ctx;if(!c?.current()||!peerActive(c,peer))return false;
            const sent=outbound.get(JSON.stringify([peer,raw]));if(!sent||sent.epoch!==epoch)return false;
            let m:any;try{m=JSON.parse(raw)}catch{return false}
            const t=now(c);if(!validTime(t)||!validBinding(m)||m.sourceKey!==c.sourceKey)return false;
            if(m.type==='export-permission-request'){const p=pending.get(key(m));return !!p&&p.peer===peer&&p.nonce===m.nonce&&t>=p.at&&t-p.at<LEASE&&c.authority(peer,m.sourceKey)}
            if(m.type==='export-permission-grant')return !!c.privateKey&&validTime(m.expiresAt)&&t<m.expiresAt&&c.resolvePublished(m)&&c.consent(m);
            return m.type==='export-permission-revoke'&&!!c.privateKey&&validTime(m.expiresAt)&&t<m.expiresAt;
        },
        request(peer: string, b: ExportBinding) { const c = ctx; if (!c?.current() || !validBinding(b) || isAll(b) || !peerActive(c, peer) || !c.authority(peer, b.sourceKey))
            return false; prune(c); const k = key(b); if (!pending.has(k) && pending.size >= LIMIT)
            return false; const t = now(c); if (!validTime(t))
            return false; const nonce = randomKey(); pending.set(k, { peer, nonce, at: t }); grants.delete(k); const sent = send(c, peer, { type: 'export-permission-request', version: 1, roomId: c.roomId, ...pick(b), nonce, issuedAt: t }); if (!sent)
            pending.delete(k); notify(c); return sent; },
        /** `own` is the owner sending their own file themselves, which needs no standing consent for outside sharing. */
        issueLocal(b: ExportBinding, own = false) { const c = ctx; if (!c?.current() || !c.privateKey || !validBinding(b) || isAll(b) || c.sourceKey !== b.sourceKey || !c.resolvePublished(b) || !(own || c.consent(b)))
            return false; prune(c); const k = key(b), t = now(c); if (!validTime(t) || (!local.has(k) && local.size >= LIMIT))
            return false; local.set(k, t + LEASE); if (own) ownPress.add(k); else ownPress.delete(k); notify(c); return true; },
        canExport(b: ExportBinding) { const c = ctx; if (!c)
            return false; if (!c.current()) {
            pending.clear();
            grants.clear();
            local.clear();
            return false;
        } if (!validBinding(b) || isAll(b))
            return false; prune(c); const k = key(b); if (local.has(k) && c.privateKey && c.sourceKey === b.sourceKey && c.resolvePublished(b) && (ownPress.has(k) || c.consent(b)))
            return true; const g = grants.get(k); return !!g && c.authority(g.peer, b.sourceKey); },
        revoke, revokeAll() { const c = ctx; return c ? revoke(allBinding(c.sourceKey)) : Promise.resolve(false); },
        receive(peer: string, raw: string) { if (typeof raw !== 'string' || raw.length > 4096)
            return false; let m: any; try {
            m = JSON.parse(raw);
        }
        catch {
            return false;
        } if (!['export-permission-request', 'export-permission-grant', 'export-permission-revoke'].includes(m?.type))
            return false; const c = ctx, v = generation; if (!c?.current() || !peerActive(c, peer))
            return true; const t = now(c); prune(c); if (m.version !== 1 || m.roomId !== c.roomId || !validBinding(m) || !validNonce(m.nonce) || !validTime(m.issuedAt))
            return true; if (m.type === 'export-permission-request') {
            if (!exact(m, requestKeys))
                return true;
            for (const [p, r] of rates)
                if (t - r.at >= 10000 || t < r.at)
                    rates.delete(p);
            let rate = rates.get(peer);
            if (!rate) {
                if (rates.size >= LIMIT)
                    return true;
                rate = { at: t, count: 0 };
                rates.set(peer, rate);
            }
            if (++rate.count <= 20)
                void issue(c, v, peer, m);
            return true;
        } if (!exact(m, decisionKeys) || !validTime(m.expiresAt) || m.expiresAt <= m.issuedAt || m.expiresAt - m.issuedAt > LEASE || typeof m.signature !== 'string' || !c.authority(peer, m.sourceKey))
            return true; const { signature, ...body } = m; if (!verifySourceSignature(signature, payload(body), m.sourceKey))
            return true; const keys = isAll(m) ? [...new Set([...pending.keys(), ...grants.keys()])].filter(k => JSON.parse(k)[0] === m.sourceKey) : [key(m)]; if (m.type === 'export-permission-revoke') {
            for (const k of keys) {
                const p = pending.get(k), g = grants.get(k);
                if (p)
                    pending.delete(k);
                if (g)
                    grants.delete(k);
            }
            notify(c, pick(m));
            return true;
        } if (isAll(m))
            return true; const k = key(m), p = pending.get(k); if (!p || p.peer !== peer || p.nonce !== m.nonce)
            return true; pending.delete(k); if (!grants.has(k) && grants.size >= LIMIT)
            return true; grants.set(k, { peer, decision: m, requestedAt: p.at }); notify(c); return true; }
    };
}
