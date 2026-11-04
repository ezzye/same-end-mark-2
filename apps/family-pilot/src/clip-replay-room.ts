import { randomKey } from './authority';
import type { ClipCard } from './clip-contract';
import { REPLAY_LIFETIME_MS, signClipReplay, validateClipReplay, type ClipReplay, type UnsignedClipReplay } from './clip-replay-contract';

export type ClipReplayRoomContext = {
  roomId: string; sourceKey: string; privateKey?: CryptoKey; current: () => boolean;
  peers: () => string[]; isHostPeer: (peer: string) => boolean; send: (peer: string, raw: string) => boolean;
  card: (clipId: string) => ClipCard | undefined; changed: () => void;
};
const MAX_EVENTS = 240, MAX_IDS = 2000, MAX_VISIBLE = 12, COOLDOWN = 30_000, MAX_PEERS = 8, FRAME_MS = 250;

export function createClipReplayRoom(added: (cue: ClipReplay) => void = () => {}) {
  let ctx: ClipReplayRoomContext | undefined, binding: string | undefined, generation = 0, nextSequence = 0;
  let pending: object | undefined;
  const events = new Map<string, ClipReplay>(), ids = new Set<string>(), sequences = new Set<number>();
  const issued: number[] = [];
  const rates = new Map<string, { at: number; count: number }>();
  const queues = new Map<string, { items: string[]; failures: number; timer?: ReturnType<typeof setTimeout> }>();
  function stopQueues() { for (const q of queues.values()) if (q.timer) clearTimeout(q.timer); queues.clear(); }
  function wipe() { events.clear(); ids.clear(); sequences.clear(); issued.length = 0; nextSequence = 0; rates.clear(); stopQueues(); }
  function purge() { const now = Date.now(); for (const [id, e] of events) if (e.expiresAtMs <= now) events.delete(id); }
  function apply(input: ClipReplay) {
    purge();
    if (ids.has(input.id) || sequences.has(input.sequence) || ids.size >= MAX_IDS || issued.length >= MAX_EVENTS ||
        issued.some(at => Math.abs(at - input.issuedAtMs) < COOLDOWN) || events.size >= MAX_VISIBLE) return false;
    const e = Object.freeze(structuredClone(input));
    ids.add(e.id); sequences.add(e.sequence); issued.push(e.issuedAtMs); nextSequence = Math.max(nextSequence, e.sequence + 1); events.set(e.id, e);
    try { added(e); } catch {} try { ctx?.changed(); } catch {} return true;
  }
  function validRaw(peer: string, raw: string) {
    const c = ctx; if (!c || !c.current() || !c.peers().includes(peer)) return false;
    try {
      const m = JSON.parse(raw);
      if (m.type === 'clip-replay-hello') return Object.keys(m).length === 1 && !c.privateKey && c.isHostPeer(peer);
      purge();
      if (!c.privateKey) return false;
      const e = events.get(m.id), card = c.card(m.clipId);
      if (!e || e.signature !== m.signature || !card) return false;
      validateClipReplay(m, c.roomId, c.sourceKey, card); return true;
    } catch { return false; }
  }
  function enqueue(peer: string, messages: string[]) {
    const c = ctx, v = generation;
    if (!c || !c.current() || !c.peers().includes(peer) || (!queues.has(peer) && queues.size >= MAX_PEERS)) return;
    let q = queues.get(peer); if (!q) { q = { items: [], failures: 0 }; queues.set(peer, q); }
    q.items = q.items.filter(raw => validRaw(peer, raw));
    for (const raw of messages) if (q.items.length < MAX_VISIBLE + 1 && !q.items.includes(raw) && validRaw(peer, raw)) q.items.push(raw);
    if (q.timer || !q.items.length) return;
    const queue = q;
    const pump = () => {
      queue.timer = undefined;
      if (ctx !== c || generation !== v || !c.current() || !c.peers().includes(peer)) { queues.delete(peer); return; }
      const raw = queue.items[0]; if (!raw) { queues.delete(peer); return; }
      if (!validRaw(peer, raw) || c.send(peer, raw)) { queue.items.shift(); queue.failures = 0; }
      else if (++queue.failures >= 40) { queues.delete(peer); return; }
      if (queue.items.length) queue.timer = setTimeout(pump, FRAME_MS); else queues.delete(peer);
    };
    queue.timer = setTimeout(pump, FRAME_MS);
  }
  function inventory() { purge(); return [...events.values()].sort((a,b) => a.sequence-b.sequence).map(e => JSON.stringify(e)); }
  return {
    attach(c: ClipReplayRoomContext) { pending = undefined; const b = JSON.stringify([c.roomId,c.sourceKey]); if (binding && binding !== b) wipe(); stopQueues(); rates.clear(); binding = b; ctx = c; generation++; purge(); },
    detach() { pending = undefined; ctx = undefined; generation++; stopQueues(); rates.clear(); },
    clearLeave() { pending = undefined; ctx = undefined; binding = undefined; generation++; wipe(); },
    list() { purge(); return [...events.values()].sort((a,b) => a.sequence-b.sequence); },
    async publish(clipId: string, stillCurrent: () => boolean = () => true) {
      const c = ctx, v = generation, now = Date.now();
      if (!c?.privateKey || !c.current() || !stillCurrent() || pending || nextSequence >= MAX_IDS || ids.size >= MAX_IDS || issued.length >= MAX_EVENTS || issued.some(at => Math.abs(at-now) < COOLDOWN)) throw Error('Replay unavailable');
      purge(); if (events.size >= MAX_VISIBLE) throw Error('Replay limit reached');
      const card = c.card(clipId); if (!card) throw Error('Replay card unavailable');
      const unsigned: UnsignedClipReplay = { type:'clip-replay', version:'semk2-clip-replay/1', roomId:c.roomId, sourceKey:c.sourceKey, id:randomKey(), sequence:nextSequence, clipId, manifestSha256:card.manifest.sha256, issuedAtMs:now, expiresAtMs:Math.min(now+REPLAY_LIFETIME_MS, card.expiresAtMs) };
      const operation = {}; pending = operation;
      const current = () => ctx === c && generation === v && c.current() && stillCurrent() && c.card(clipId)?.signature === card.signature;
      try {
        const cue = await signClipReplay(unsigned, c.privateKey, card, current);
        if (!cue || !current()) return;
        const currentCard = c.card(clipId);
        if (!currentCard) return;
        try { validateClipReplay(cue, c.roomId, c.sourceKey, currentCard); } catch { return; }
        if (!apply(cue)) throw Error('Replay rejected or limit reached');
        for (const peer of c.peers().slice(0, MAX_PEERS)) enqueue(peer, [JSON.stringify(cue)]);
        return cue;
      } finally { if (pending === operation) pending = undefined; }
    },
    ready(peer: string) { const c = ctx; if (c) enqueue(peer, c.privateKey ? inventory() : [JSON.stringify({type:'clip-replay-hello'})]); },
    receive(peer: string, raw: string) {
      if (typeof raw !== 'string' || raw.length > 2048 || new TextEncoder().encode(raw).length > 2048) return false;
      let m: any; try { m = JSON.parse(raw); } catch { return false; }
      if (m?.type !== 'clip-replay' && m?.type !== 'clip-replay-hello') return false;
      const c = ctx; if (!c || !c.current() || !c.peers().includes(peer)) return true;
      const now = Date.now(), rate = rates.get(peer);
      if (!rate || now-rate.at >= 10_000) { if (!rate && rates.size >= MAX_PEERS) return true; rates.set(peer, {at:now,count:1}); }
      else if (++rate.count > 40) return true;
      if (m.type === 'clip-replay-hello') { if (c.privateKey && Object.keys(m).length === 1) enqueue(peer, inventory()); return true; }
      if (!c.isHostPeer(peer)) return true;
      try { const card = c.card(m.clipId); if (card) apply(validateClipReplay(m, c.roomId, c.sourceKey, card, now)); } catch {}
      return true;
    },
    forgetPeer(peer: string) { rates.delete(peer); const q = queues.get(peer); if (q?.timer) clearTimeout(q.timer); queues.delete(peer); },
    canSend: validRaw,
  };
}
