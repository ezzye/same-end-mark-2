import { b64, unb64 } from './authority';
import type { MemberHistoryEnvelope } from './member-history';
import type { RoomTextEntry } from './room-text-storage';

// A receiver pulls one small frame at a time. The inventory contains references
// only. Its time is a peer's observation for positioning a card, never evidence
// of authorship. The normal room validators still admit each complete record.
const TYPE = 'room-writing-history/1';
const PAGE = 20,
  MAX_ITEMS = 640,
  PART = 2500,
  MAX_BYTES = 32 * 1024;
const indexBelow = (n: unknown, limit: number): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < limit;
const signature = (s: unknown): s is string =>
  typeof s === 'string' && /^[A-Za-z0-9_-]{86}$/.test(s);
type Ref = [signature: string, position: number | null];
export type WritingHistoryEntry = RoomTextEntry | MemberHistoryEnvelope;
type RecordCopy = { entry: WritingHistoryEntry; position?: number };
type Options = {
  current: (peer: string) => boolean;
  canServe: () => boolean;
  canRead: () => boolean;
  host?: (peer: string) => boolean;
  records: () => RecordCopy[];
  send: (peer: string, raw: string) => boolean;
  position: (signature: string, time: number, peer: string) => void;
  accept: (entry: WritingHistoryEntry, time: number | null, peer: string) => void;
};
type Request = { page: number } | { sig: string; part: number };
type Reader = {
  page: number;
  more: boolean;
  refs: Ref[];
  parts: Uint8Array[];
  pending?: Request;
  timer?: ReturnType<typeof setTimeout>;
  tries: number;
};
export function createRoomWritingHistory(o: Options) {
  const readers = new Map<string, Reader>();
  const rescan = new Set<string>();
  const waiting = new Set<string>();
  const wireCache = new Map<string, { sig: string; bytes: Uint8Array }>();
  const inventories = new Map<string, string[]>();
  const lastQuery = new Map<string, number>();
  const hints = new Map<string, { time: number; host: boolean }>();
  const encoder = new TextEncoder();
  const send = (peer: string, fields: object) =>
    o.send(peer, JSON.stringify({ type: TYPE, ...fields }));
  function records() {
    return new Map(
      o
        .records()
        .slice(-MAX_ITEMS)
        .map((copy) => [copy.entry.signature, copy]),
    );
  }
  function advance() {
    if (readers.size) return;
    for (const peer of waiting) {
      waiting.delete(peer);
      if (o.current(peer) && o.canRead()) {
        ready(peer);
        return;
      }
    }
  }
  function stop(peer: string) {
    clearTimeout(readers.get(peer)?.timer);
    readers.delete(peer);
    waiting.delete(peer);
    rescan.delete(peer);
    inventories.delete(peer);
    wireCache.delete(peer);
    lastQuery.delete(peer);
    advance();
  }
  function request(peer: string, r: Reader, q: Request, delay = 175) {
    clearTimeout(r.timer);
    r.pending = q;
    r.timer = setTimeout(() => {
      if (!o.current(peer) || !o.canRead() || r.tries++ >= 4) {
        stop(peer);
        return;
      }
      request(peer, r, q, 2000);
      send(peer, { ask: q });
    }, delay);
  }
  function next(peer: string, r: Reader) {
    const held = records();
    while (r.refs.length) {
      const [sig] = r.refs[0];
      if (!held.has(sig)) {
        request(peer, r, { sig, part: r.parts.length });
        return;
      }
      r.refs.shift();
      r.parts = [];
    }
    if (r.more) request(peer, r, { page: r.page });
    else {
      clearTimeout(r.timer);
      readers.delete(peer);
      if (rescan.delete(peer)) waiting.add(peer);
      advance();
    }
  }
  function ready(peer: string) {
    if (!o.current(peer) || !o.canRead() || readers.has(peer)) return;
    if (readers.size) {
      waiting.add(peer);
      return;
    }
    const r: Reader = { page: 0, more: true, refs: [], parts: [], tries: 0 };
    readers.set(peer, r);
    request(peer, r, { page: 0 }, 0);
  }
  function serve(peer: string, q: { page?: number; sig?: string; part?: number }) {
    if (!o.canServe() || !q || typeof q !== 'object') return;
    const now = performance.now(),
      last = lastQuery.get(peer);
    if (last !== undefined && now - last < 40) return;
    lastQuery.set(peer, now);
    if (indexBelow(q.page, MAX_ITEMS / PAGE)) {
      const held = records();
      // Freeze the references for this read. A newer revision can replace its
      // payload while the reader is halfway through the list.
      if (!q.page)
        inventories.set(
          peer,
          [...held.values()]
            // A long match can have hundreds of excerpts. Give a newcomer
            // the times for the top of the feed before fetching older pages.
            .sort((a, b) => (b.position ?? 0) - (a.position ?? 0))
            .map((copy) => copy.entry.signature),
        );
      const keys = inventories.get(peer);
      if (!keys) return;
      const start = q.page * PAGE;
      const refs = keys.slice(start, start + PAGE).flatMap((sig) => {
        const copy = held.get(sig);
        return copy ? [[sig, copy.position ?? null]] : [];
      });
      send(peer, { page: q.page, refs, more: start + PAGE < keys.length });
    } else if (signature(q.sig) && indexBelow(q.part, Math.ceil(MAX_BYTES / PART))) {
      if (!inventories.get(peer)?.includes(q.sig)) return;
      const copy = records().get(q.sig);
      let data: Uint8Array | undefined;
      if (copy) {
        const cache = wireCache.get(peer);
        data = cache?.sig === q.sig ? cache.bytes : encoder.encode(JSON.stringify(copy.entry));
        if (data.length <= MAX_BYTES) wireCache.set(peer, { sig: q.sig, bytes: data });
      }
      const start = q.part * PART;
      if (!data || data.length > MAX_BYTES || start >= data.length) {
        send(peer, { sig: q.sig, part: q.part, skip: true });
        return;
      }
      send(peer, {
        sig: q.sig,
        part: q.part,
        data: b64(data.subarray(start, start + PART)),
        more: start + PART < data.length,
      });
    }
  }
  function receive(peer: string, raw: string) {
    if (!raw.startsWith('{"type":"' + TYPE + '"') || raw.length > 4096) return false;
    if (!o.current(peer)) return true;
    let m;
    try {
      m = JSON.parse(raw);
    } catch {
      return true;
    }
    if (m.type !== TYPE) return false;
    if (m.available === true) {
      if (readers.has(peer)) rescan.add(peer);
      else ready(peer);
      return true;
    }
    if (m.ask) {
      serve(peer, m.ask);
      return true;
    }
    const r = readers.get(peer),
      q = r?.pending;
    if (!r || !q || !o.canRead()) return true;
    if ('page' in q) {
      if (
        q.page !== m.page ||
        !Array.isArray(m.refs) ||
        m.refs.length > PAGE ||
        typeof m.more !== 'boolean' ||
        !m.refs.every(
          (p: unknown) =>
            Array.isArray(p) &&
            p.length === 2 &&
            signature(p[0]) &&
            (p[1] === null || Number.isSafeInteger(p[1])),
        )
      )
        return true;
      r.page = q.page + 1;
      r.more = m.more && r.page < MAX_ITEMS / PAGE;
      r.refs = m.refs;
      const held = records(),
        host = o.host?.(peer) === true;
      for (const [sig, time] of r.refs) {
        if (time === null) continue;
        const prior = hints.get(sig);
        if (!prior || (host && !prior.host)) {
          hints.set(sig, { time, host });
          if (hints.size > MAX_ITEMS) hints.delete(hints.keys().next().value!);
        }
        if (held.has(sig)) o.position(sig, time, peer);
      }
    } else {
      if (q.sig !== m.sig || q.part !== m.part) return true;
      try {
        if (m.skip !== true) {
          if (
            typeof m.more !== 'boolean' ||
            typeof m.data !== 'string' ||
            m.data.length > 3334 ||
            !/^[A-Za-z0-9_-]+$/.test(m.data)
          )
            return true;
          const part = unb64(m.data);
          if (
            part.length > PART ||
            (m.more && part.length !== PART) ||
            q.part * PART + part.length > MAX_BYTES
          )
            return true;
          r.parts.push(part);
          if (m.more) {
            r.tries = 0;
            request(peer, r, { sig: q.sig, part: r.parts.length });
            return true;
          }
          const data = new Uint8Array(q.part * PART + part.length);
          r.parts.forEach((piece, i) => data.set(piece, i * PART));
          const entry = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data));
          if (entry?.signature === q.sig) o.accept(entry, r.refs[0][1], peer);
        }
      } catch {
        /* An invalid copy cannot hold up the rest of the history. */
      }
      r.refs.shift();
      r.parts = [];
    }
    r.tries = 0;
    r.pending = undefined;
    clearTimeout(r.timer);
    next(peer, r);
    return true;
  }
  function canSend(peer: string, m: { ask?: unknown; sig?: string; skip?: boolean }) {
    if (!o.current(peer)) return false;
    if (m.ask) return o.canRead();
    if (!o.canServe()) return false;
    return !m.sig || m.skip === true || records().has(m.sig);
  }
  return {
    ready,
    receive,
    canSend,
    hint: (sig: string) => hints.get(sig),
    available(peer: string) {
      if (o.current(peer) && o.canServe()) send(peer, { available: true });
    },
    forget: stop,
    close() {
      for (const r of readers.values()) clearTimeout(r.timer);
      readers.clear();
      rescan.clear();
      waiting.clear();
      hints.clear();
      wireCache.clear();
      inventories.clear();
      lastQuery.clear();
    },
  };
}
