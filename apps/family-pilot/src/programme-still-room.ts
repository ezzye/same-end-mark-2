import canonicalize from 'canonicalize';
import {randomKey} from './authority';
import {validateClipJpeg} from './clip-jpeg';
import type {PeerEngine} from './contracts';
import {verifyObjectBytes} from './object-integrity';
import {createPacedRoomSnapshot} from './paced-room-snapshot';
import {
  PROGRAMME_STILL_ID,PROGRAMME_STILL_MAX_BYTES,PROGRAMME_STILL_LIMIT,programmeStillOrder,
  signProgrammeStillCard,validProgrammeStillCaption,validateProgrammeStillCard,verifiedProgrammeStillBytes,
  type ProgrammeStillCard,type ProgrammeStillCopy,type ProgrammeStillInput,type ProgrammeStillScope
} from './programme-still-contract';

export {PROGRAMME_STILL_LIMIT} from './programme-still-contract';
const HELLO = 'programme-still-hello';
const CARD = 'programme-still-card';
const RECEIPT = 'programme-still-receipt';

type Context = ProgrammeStillScope & {
  engine: PeerEngine;
  privateKey?: CryptoKey;
  current: () => boolean;
  peers: () => readonly string[];
  send: (peer: string, raw: string) => boolean;
  canForward: () => boolean;
  canOfferPost?: (id: string) => boolean;
  changed: () => void;
  selected?: () => string | undefined;
  retained?: (copy: ProgrammeStillCopy) => void;
};
type Entry = {card: ProgrammeStillCard; wire: string; canonical: string; bytes?: Uint8Array; suppliers: Set<string>; receipts: Set<string>};
type Frame = {type: string; stillId?: string};
const encode = new TextEncoder();
const aborted = () => new DOMException('Programme still cancelled','AbortError');

function readFrame(raw: string): Frame | undefined {
  if (typeof raw !== 'string' || raw.length > 4096 || encode.encode(raw).length > 4096) return;
  try {
    const frame = JSON.parse(raw);
    if (frame?.type === HELLO || frame?.type === CARD || frame?.type === RECEIPT) return frame;
  } catch {}
}

function validHello(frame: Frame) {
  return Object.keys(frame).length === 1 || Object.keys(frame).length === 2 &&
    typeof frame.stillId === 'string' && PROGRAMME_STILL_ID.test(frame.stillId);
}

/** All JPEG bytes use the peer object's verified media lane. Chat carries signed descriptions. */
export function createProgrammeStillRoom(added: (card: ProgrammeStillCard) => void = () => {},now: () => number = () => performance.now()) {
  const entries = new Map<string,Entry>();
  const compatible = new Set<string>();
  const rates = new Map<string,{at: number; count: number}>();
  const downloads = new Map<string,AbortController>();
  let context: Context | undefined;
  let roomScope = '';
  let publishing = false;
  let nextHello = 0;

  function active(c = context): c is Context {
    return !!c && c === context && c.current() && c.roomExpiresAtMs > Date.now();
  }
  function notify() {
    try { context?.changed(); } catch {}
  }
  function purge() {
    let changed = false;
    const now = Date.now();
    for (const [id,entry] of entries) {
      if (entry.card.expiresAtMs > now) continue;
      entries.delete(id);
      downloads.get(id)?.abort();
      changed = true;
    }
    return changed;
  }
  function retained(id: string) {
    purge();
    return entries.get(id);
  }
  function ordered() {
    purge();
    return [...entries.values()].sort((a,b) => programmeStillOrder(b.card,a.card));
  }
  function admit(input: ProgrammeStillCard,bytes?: Uint8Array) {
    if (entries.size >= PROGRAMME_STILL_LIMIT) {
      const oldest = ordered().at(-1);
      if (oldest && entries.size >= PROGRAMME_STILL_LIMIT) {
        if (programmeStillOrder(input,oldest.card) <= 0) return;
        entries.delete(oldest.card.stillId);
        downloads.get(oldest.card.stillId)?.abort();
      }
    }
    const card = Object.freeze({...input,imageDescriptor:Object.freeze({...input.imageDescriptor})});
    const entry = {card,wire:JSON.stringify(card),canonical:canonicalize(card)!,bytes,suppliers:new Set<string>(),receipts:new Set<string>()};
    entries.set(card.stillId,entry);
    return entry;
  }
  function forgetPeer(peer: string) {
    snapshot.forget(peer);
    compatible.delete(peer);
    rates.delete(peer);
    let changed = false;
    for (const entry of entries.values()) {
      entry.receipts.delete(peer);
      if (entry.suppliers.delete(peer)) changed = true;
    }
    if (changed) notify();
  }
  function resetConnection() {
    context = undefined;
    snapshot.clear();
    compatible.clear();
    rates.clear();
    nextHello = 0;
    for (const entry of entries.values()) {
      entry.suppliers.clear();
      entry.receipts.clear();
    }
    for (const operation of downloads.values()) operation.abort();
  }
  function canSend(peer: string,raw: string,unreceivedOnly = false) {
    const c = context;
    if (!active(c) || !c.peers().includes(peer)) return false;
    const frame = readFrame(raw);
    if (frame?.type === HELLO) return validHello(frame);
    if (!frame?.stillId || !compatible.has(peer)) return false;
    const entry = retained(frame.stillId);
    if (frame.type === RECEIPT) return Object.keys(frame).length === 2 && !!entry?.suppliers.has(peer);
    return !!entry?.bytes && c.canForward() && c.canOfferPost?.(entry.card.stillId) !== false && raw === entry.wire && (!unreceivedOnly || !entry.receipts.has(peer));
  }
  function send(peer: string,raw: string) {
    if (!canSend(peer,raw)) return false;
    try { return context?.send(peer,raw) === true; } catch { return false; }
  }
  function hello(peer: string) {
    const selected = context?.selected?.();
    const entry = selected ? retained(selected) : undefined;
    const wanted = selected && PROGRAMME_STILL_ID.test(selected) && !entry?.bytes && !entry?.suppliers.has(peer);
    send(peer,JSON.stringify({type:HELLO,...(wanted ? {stillId:selected} : {})}));
  }
  function offer(entry: Entry) {
    for (const peer of compatible) send(peer,entry.wire);
  }
  function retain(entry: Entry) {
    try { context?.retained?.({card:entry.card,bytes:entry.bytes}); } catch {}
  }
  function servable(hash: string) {
    const c = context;
    if (!active(c) || !c.canForward()) return;
    purge();
    return [...entries.values()].find(entry => entry.bytes && entry.card.imageDescriptor.infoHash === hash && c.canOfferPost?.(entry.card.stillId) !== false);
  }

  const snapshot = createPacedRoomSnapshot({
    peers: () => active() && context?.canForward() ? context.peers().filter(peer => compatible.has(peer)) : [],
    frames: () => ordered().filter(entry => entry.bytes).map(entry => entry.wire),
    // Local queue admission is not delivery. A peer receipt suppresses later sweeps
    // while a lost offer or receipt is repaired by the next bounded sweep.
    valid: (peer,raw) => canSend(peer,raw,true),
    send,
    now,
  });

  return {
    attach(c: Context) {
      resetConnection();
      const binding = JSON.stringify([c.roomId,c.sourceKey,c.roomExpiresAtMs]);
      if (roomScope !== binding) entries.clear();
      roomScope = binding;
      context = c;
      purge();
      notify();
    },
    detach: resetConnection,
    clear() {
      resetConnection();
      entries.clear();
      roomScope = '';
    },
    ready(peer: string) { hello(peer); },
    forgetPeer,
    tick() {
      if (purge()) notify();
      const c = context;
      if (!active(c)) return;
      const at = now();
      if (at >= nextHello) {
        nextHello = at+45_000;
        for (const peer of c.peers()) if (!compatible.has(peer)) hello(peer);
      }
      snapshot.tick();
    },
    canSend,
    receive(peer: string,raw: string) {
      const frame = readFrame(raw);
      if (!frame) return false;
      const c = context;
      if (!active(c) || !c.peers().includes(peer)) return true;
      const at = now();
      const rate = rates.get(peer);
      if (!rate || at-rate.at >= 10_000) rates.set(peer,{at,count:1});
      else if (++rate.count > 48) return true;
      if (frame.type === HELLO) {
        if (!validHello(frame)) return true;
        const first = !compatible.has(peer);
        compatible.add(peer);
        if (first) hello(peer);
        const target = frame.stillId && retained(frame.stillId);
        if (target) send(peer,target.wire);
        snapshot.start(peer);
        return true;
      }
      if (!compatible.has(peer) || typeof frame.stillId !== 'string' || !PROGRAMME_STILL_ID.test(frame.stillId)) return true;
      if (frame.type === RECEIPT) {
        // A receipt supplies no image bytes and only quiets offers to this peer.
        const entry = retained(frame.stillId);
        if (Object.keys(frame).length === 2 && entry?.bytes) entry.receipts.add(peer);
        return true;
      }
      try {
        let entry = retained(frame.stillId);
        let changed = false;
        if (entry) {
          if (entry.wire !== raw && entry.canonical !== canonicalize(frame)) return true;
          changed = !entry.suppliers.has(peer);
          entry.suppliers.add(peer);
        } else {
          entry = admit(validateProgrammeStillCard(frame,c));
          if (!entry) return true;
          entry.suppliers.add(peer);
          changed = true;
          retain(entry);
          try { added(entry.card); } catch {}
        }
        send(peer,JSON.stringify({type:RECEIPT,stillId:entry.card.stillId}));
        if (changed) notify();
      } catch {}
      return true;
    },
    async publish(input: ProgrammeStillInput,signal: AbortSignal,stillCurrent: () => boolean = () => true) {
      const c = context;
      if (!active(c) || !c.privateKey || publishing) throw Error('Programme still capture is unavailable');
      const requireCurrent = () => {
        if (!active(c) || signal.aborted || !stillCurrent()) throw aborted();
      };
      requireCurrent();
      const {width,height,capturedAtMs,caption} = input;
      if (!(input.bytes instanceof Uint8Array) || input.bytes.length > PROGRAMME_STILL_MAX_BYTES || !validProgrammeStillCaption(caption)) throw Error('Invalid programme still capture');
      const bytes = input.bytes.slice();
      validateClipJpeg(bytes,{width,height});
      publishing = true;
      try {
        const imageDescriptor = await c.engine.put({kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'image/jpeg',codecConfigId:'semk2-still/1',bytes});
        requireCurrent();
        if (!await verifyObjectBytes(bytes,imageDescriptor)) throw Error('Programme still integrity failed');
        requireCurrent();
        purge();
        if ([...entries.values()].some(entry => entry.card.imageDescriptor.sha256 === imageDescriptor.sha256)) throw Error('Programme still is a duplicate');
        const issuedAtMs = Date.now();
        const signed = await signProgrammeStillCard({type:CARD,version:'semk2-programme-still/1',roomId:c.roomId,
          sourceKey:c.sourceKey,stillId:randomKey(),issuedAtMs,expiresAtMs:c.roomExpiresAtMs,capturedAtMs,caption,width,height,imageDescriptor},c.privateKey);
        requireCurrent();
        const entry = admit(validateProgrammeStillCard(signed,c),bytes);
        if (!entry) throw Error('Programme still is outside the retained history');
        offer(entry);
        retain(entry);
        try { added(entry.card); } catch {}
        notify();
        return entry.card;
      } finally { publishing = false; }
    },
    async download(id: string,signal: AbortSignal,localOnly = false) {
      const c = context;
      const entry = retained(id);
      if (!active(c) || !entry || signal.aborted) throw aborted();
      if (entry.bytes) return entry.bytes.slice();
      if (localOnly || downloads.has(id) || downloads.size >= 2) throw Error('Programme still is unavailable locally');
      const suppliers = c.peers().filter(peer => compatible.has(peer) && entry.suppliers.has(peer));
      if (!suppliers.length) throw Error('Programme still has no connected supplier');
      const operation = new AbortController();
      const cancel = () => operation.abort();
      signal.addEventListener('abort',cancel,{once:true});
      downloads.set(id,operation);
      try {
        const bytes = await c.engine.fetch(entry.card.imageDescriptor,suppliers,operation.signal);
        if (!active(c) || operation.signal.aborted || retained(id) !== entry) throw aborted();
        const verified = await verifiedProgrammeStillBytes(bytes,entry.card);
        if (!active(c) || operation.signal.aborted || retained(id) !== entry) throw aborted();
        entry.bytes = verified;
        retain(entry);
        offer(entry);
        notify();
        return verified.slice();
      } finally {
        signal.removeEventListener('abort',cancel);
        downloads.delete(id);
      }
    },
    async restoreLocal(copies: readonly ProgrammeStillCopy[], current: () => boolean) {
      const c = context;
      if (!active(c) || !current()) return;
      let changed = false;
      for (const copy of copies) {
        if (!active(c) || !current()) return;
        try {
          const card = validateProgrammeStillCard(copy.card,c);
          let entry = retained(card.stillId);
          if (entry && (entry.canonical !== canonicalize(card) || entry.bytes || !copy.bytes)) continue;
          const bytes = copy.bytes && await verifiedProgrammeStillBytes(copy.bytes,card);
          if (!active(c) || !current() || card.expiresAtMs <= Date.now()) return;
          // A peer can deliver this card or its bytes while the disk copy is checked.
          entry = retained(card.stillId);
          if (entry) {
            if (entry.canonical !== canonicalize(card) || entry.bytes || !bytes) continue;
            entry.bytes = bytes;
          } else {
            entry = admit(card,bytes);
            if (!entry) continue;
            try { added(entry.card); } catch {}
          }
          if (bytes) offer(entry);
          changed = true;
        } catch { /* A bad local copy must not block the other photos. */ }
      }
      if (changed) notify();
    },
    localSnapshot(): ProgrammeStillCopy[] {
      return ordered().map(entry => ({card:entry.card,bytes:entry.bytes}));
    },
    list() { return ordered().map(entry => entry.card); },
    object(id: string) { return retained(id)?.card; },
    has(id: string) { return !!retained(id)?.bytes; },
    available(id: string) {
      const entry = retained(id);
      return entry && active() ? context!.peers().filter(peer => compatible.has(peer) && entry.suppliers.has(peer)).length : 0;
    },
    canServeHash(hash: string) { return !!servable(hash); },
    async authorizeObject(hash: string) { return !!servable(hash); },
    async loadObject(hash: string) {
      const entry = servable(hash);
      if (entry?.bytes) return {descriptor:entry.card.imageDescriptor,bytes:entry.bytes.slice()};
    },
  };
}
