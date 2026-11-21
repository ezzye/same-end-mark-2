import { randomKey } from './authority';
import { MATCH_LIFETIME_MS, SCREEN_SCORE_HISTORY, matchBytes, signMatchUpdate, validateMatchUpdate, type MatchProgrammeEvent, type MatchScore, type MatchUpdate, type UnsignedMatchUpdate } from './match-contract';

export type MatchRoomContext = {
  roomId: string; sourceKey: string; privateKey?: CryptoKey; current: () => boolean;
  peers: () => string[]; isHostPeer: (peer: string) => boolean; send: (peer: string, raw: string) => boolean; changed: () => void;
};
export type EditorialInput = { id?: string; title: string; text: string; remove?: boolean };
const LIMIT = 2000, VISIBLE = 60, FRAME_MS = 250;

/** A bounded in-memory store; text must be rendered as text, never as HTML. */
export function createMatchRoom(added: (entry: MatchUpdate) => void = () => {}, accepted?: (entry: MatchUpdate) => void) {
  let ctx: MatchRoomContext | undefined, binding: string | undefined, generation = 0, nextSequence = 0;
  let pending: object | undefined;
  let latestScore: MatchUpdate | undefined, scoreHigh = -1;
  let latestScreenScore: MatchUpdate | undefined, screenScoreHigh = -1;
  const history = new Map<string, MatchUpdate>();
  // Keep the latest signed revision for reconciliation, even after it leaves the visible history.
  const retained = new Map<string, MatchUpdate>();
  const editorialIds = new Set<string>();
  const programmeEventKeys = new Set<string>();
  const eventKey = (event:MatchProgrammeEvent) => [event.captureId,event.kind,event.atMs].join(':');
  const revisions = new Map<string, { revision: number; sequence: number; kind: string }>();
  const sequences = new Map<number, string>();
  const rates = new Map<string, { at: number; count: number }>();
  const queues = new Map<string, { items: string[]; failures: number; timer?: ReturnType<typeof setTimeout> }>();
  const identity = (c: MatchRoomContext) => JSON.stringify([c.roomId, c.sourceKey]);
  function stopQueues() { for (const q of queues.values()) if (q.timer) clearTimeout(q.timer); queues.clear(); }
  function wipe() { history.clear(); retained.clear(); editorialIds.clear(); programmeEventKeys.clear(); revisions.clear(); sequences.clear(); latestScore = undefined; scoreHigh = -1; latestScreenScore = undefined; screenScoreHigh = -1; nextSequence = 0; rates.clear(); stopQueues(); }
  function purge() {
    const now = Date.now();
    for (const [id, entry] of history) if (entry.expiresAtMs <= now) history.delete(id);
    for (const [id, entry] of retained) if (entry.expiresAtMs <= now) retained.delete(id);
    if (latestScore && latestScore.expiresAtMs <= now) latestScore = undefined;
    if (latestScreenScore && latestScreenScore.expiresAtMs <= now) latestScreenScore = undefined;
  }
  function apply(input: MatchUpdate, restored = false) {
    // Do not retain mutable objects owned by a caller or a parsed message.
    const e = structuredClone(input);
    if (e.score) Object.freeze(e.score);
    if (e.editorial) Object.freeze(e.editorial);
    if (e.programmeEvent) {
      Object.freeze(e.programmeEvent.signals);
      if(e.programmeEvent.score)Object.freeze(e.programmeEvent.score);
      Object.freeze(e.programmeEvent);
    }
    Object.freeze(e);
    purge();
    const previous = revisions.get(e.id), known = sequences.get(e.sequence);
    const detection = e.programmeEvent && eventKey(e.programmeEvent);
    if ((detection && programmeEventKeys.has(detection)) || known !== undefined || sequences.size >= LIMIT || (e.kind === 'editorial' && !editorialIds.has(e.id) && editorialIds.size >= VISIBLE) || (previous && (previous.kind !== e.kind || e.revision <= previous.revision || e.sequence <= previous.sequence)) ||
        (e.kind === 'score' && e.sequence <= scoreHigh) || (e.kind === 'screen-score' && e.sequence <= screenScoreHigh)) return false;
    sequences.set(e.sequence, e.signature);
    revisions.set(e.id, { revision: e.revision, sequence: e.sequence, kind: e.kind });
    nextSequence = Math.max(nextSequence, e.sequence + 1);
    if (e.kind === 'score') { scoreHigh = e.sequence; latestScore = e; }
    else if (e.kind === 'screen-score') { screenScoreHigh = e.sequence; latestScreenScore = e; }
    else {
      if(e.kind==='editorial')editorialIds.add(e.id);
      if(detection)programmeEventKeys.add(detection);
      retained.set(e.id, e);
      const automatic=[...retained.values()].filter(entry=>entry.kind==='programme-event');
      while(automatic.length>24)retained.delete(automatic.shift()!.id);
    }
    history.delete(e.id);
    history.set(e.id, e);
    const screen = e.kind === 'screen-score';
    const group = [...history.values()].filter(item => (item.kind === 'screen-score') === screen);
    if (group.length > (screen ? SCREEN_SCORE_HISTORY : VISIBLE)) {
      const oldest = group.reduce((a,b) => a.sequence < b.sequence ? a : b);
      history.delete(oldest.id);
    }
    if (!restored) {
      try { added(e); } catch {}
      try { accepted?.(e); } catch {}
      try { ctx?.changed(); } catch {}
    }
    return true;
  }
  function stillRetained(raw: string) {
    try {
      const m = JSON.parse(raw);
      if (m.type !== 'match-update') return m.type === 'match-hello';
      return m.expiresAtMs > Date.now() && (m.kind === 'score' ? latestScore?.signature === m.signature : m.kind === 'screen-score' ? latestScreenScore?.signature === m.signature : retained.get(m.id)?.signature === m.signature);
    } catch { return false; }
  }
  function enqueue(peer: string, messages: string[]) {
    const c = ctx, v = generation;
    if (!c || !c.current() || !c.peers().includes(peer)) return;
    let q = queues.get(peer);
    if (!q) { q = { items: [], failures: 0 }; queues.set(peer, q); }
    q.items = q.items.filter(stillRetained);
    for (const raw of messages) {
      if (q.items.length >= VISIBLE + 2 || q.items.includes(raw) || matchBytes(raw) > 4096) continue;
      let isScore = false;
      try { const message = JSON.parse(raw); isScore = message.type === 'match-update' && message.kind === 'score'; } catch {}
      if (isScore) q.items.unshift(raw); else q.items.push(raw);
    }
    if (q.timer || !q.items.length) return;
    const queue = q;
    const pump = () => {
      queue.timer = undefined;
      if (ctx !== c || generation !== v || !c.current() || !c.peers().includes(peer)) { queues.delete(peer); return; }
      purge();
      const raw = queue.items[0];
      if (!raw) { queues.delete(peer); return; }
      // Revisions and expiry may change while an update waits for backpressure.
      const valid = stillRetained(raw);
      if (!valid || c.send(peer, raw)) { queue.items.shift(); queue.failures = 0; }
      else if (++queue.failures >= 40) { queues.delete(peer); return; }
      if (queue.items.length) queue.timer = setTimeout(pump, FRAME_MS); else queues.delete(peer);
    };
    // All sends, including the first, pass through the same pacing queue.
    queue.timer = setTimeout(pump, FRAME_MS);
  }
  function inventory() {
    purge();
    return [...(latestScore ? [latestScore] : []), ...(latestScreenScore ? [latestScreenScore] : []), ...[...retained.values()].sort((a,b) => Number(a.kind==='programme-event')-Number(b.kind==='programme-event') || a.sequence-b.sequence)].map(e => JSON.stringify(e));
  }
  function broadcast(e: MatchUpdate) { const c = ctx; if (c) for (const peer of c.peers()) enqueue(peer, [JSON.stringify(e)]); }
  async function publish(kind:MatchUpdate['kind'], score: MatchScore | null, editorial: MatchUpdate['editorial'], id: string, revision: number,
    stillCurrent: () => boolean, programmeEvent?:MatchProgrammeEvent) {
    const c = ctx, v = generation;
    if (!c?.privateKey || !c.current() || !stillCurrent() || pending || nextSequence >= LIMIT || sequences.size >= LIMIT) throw Error('Match updates unavailable');
    if ((kind === 'screen-score' || kind === 'programme-event') && nextSequence >= LIMIT - 200)
      throw Error('Automatic match updates unavailable; manual update capacity reserved');
    const now = Date.now(), unsigned: UnsignedMatchUpdate = { type:'match-update', version:'semk2-match/1', roomId:c.roomId, sourceKey:c.sourceKey, id, revision, sequence:nextSequence, issuedAtMs:now, expiresAtMs:now + MATCH_LIFETIME_MS, kind, score, editorial, ...(programmeEvent?{programmeEvent:structuredClone(programmeEvent)}:{}) };
    const operation = {};
    pending = operation;
    try {
      const entry = await signMatchUpdate(unsigned, c.privateKey, () => ctx === c && generation === v && c.current() && stillCurrent());
      if (!entry || ctx !== c || generation !== v || !c.current() || !stillCurrent()) return;
      if (!apply(entry)) throw Error('Match update rejected or session limit reached');
      broadcast(entry); return entry;
    } finally { if (pending === operation) pending = undefined; }
  }
  return {
    attach(c: MatchRoomContext) { pending = undefined; const b = identity(c); if (binding && binding !== b) wipe(); stopQueues(); rates.clear(); binding = b; ctx = c; generation++; purge(); },
    detach() { pending = undefined; ctx = undefined; generation++; stopQueues(); rates.clear(); },
    clearLeave() { pending = undefined; ctx = undefined; binding = undefined; generation++; wipe(); },
    list() { purge(); return [...history.values()].filter(e => !e.editorial?.removed).sort((a,b) => a.sequence-b.sequence); },
    storedUpdates() {
      purge();
      const current = new Map([...retained, ...history]);
      if (latestScore) current.set(latestScore.id,latestScore);
      return [...current.values()];
    },
    restore(value: unknown) {
      const c = ctx;
      if (!c?.current()) return;
      try {
        const entry = validateMatchUpdate(value,c.roomId,c.sourceKey);
        if (apply(entry,true)) return history.get(entry.id) ?? retained.get(entry.id);
      } catch { /* A stale or unauthenticated update cannot replace room state. */ }
    },
    score() { purge(); return latestScore; },
    isCurrent(id: string, signature: string) {
      const c = ctx;
      if (!c || !c.current()) return false;
      purge();
      return (latestScore?.id === id && latestScore.signature === signature) || (history.get(id)?.kind === 'screen-score' && history.get(id)?.signature === signature) || retained.get(id)?.signature === signature;
    },
    publishScore(score: MatchScore, stillCurrent: () => boolean = () => true) { return publish('score', score, null, randomKey(), 0, stillCurrent); },
    publishScreenScore(score: MatchScore, stillCurrent: () => boolean = () => true) { return publish('screen-score', score, null, randomKey(), 0, stillCurrent); },
    publishProgrammeEvent(event:MatchProgrammeEvent, stillCurrent:()=>boolean=()=>true) {
      if(programmeEventKeys.has(eventKey(event)))return Promise.resolve(undefined);
      if(pending)return Promise.reject(Error('Match update busy'));
      return publish('programme-event',null,null,randomKey(),0,stillCurrent,event);
    },
    publishEditorial(input: EditorialInput, stillCurrent: () => boolean = () => true) {
      const id = input.id || randomKey(), old = revisions.get(id);
      if ((input.id && (!old || old.kind !== 'editorial')) || (old && old.revision >= 99) || (input.remove && !old)) throw Error('Editorial revision unavailable');
      return publish('editorial', null, { title: input.remove ? '' : input.title, text: input.remove ? '' : input.text, removed: !!input.remove }, id, old ? old.revision + 1 : 0, stillCurrent);
    },
    ready(peer: string) { const c = ctx; if (!c) return; enqueue(peer, c.privateKey ? inventory() : [JSON.stringify({ type:'match-hello' })]); },
    receive(peer: string, raw: string) {
      if (matchBytes(raw) > 4096) return false;
      let m: any; try { m = JSON.parse(raw); } catch { return false; }
      if (m?.type !== 'match-update' && m?.type !== 'match-hello') return false;
      const c = ctx; if (!c || !c.current() || !c.peers().includes(peer)) return true;
      const now = Date.now(), rate = rates.get(peer);
      if (!rate || now-rate.at >= 10000) { rates.set(peer, { at:now, count:1 }); }
      else if (++rate.count > 40) return true;
      if (m.type === 'match-hello') { if (c.privateKey && Object.keys(m).length === 1) enqueue(peer, inventory()); return true; }
      if (!c.isHostPeer(peer)) return true;
      try { apply(validateMatchUpdate(m, c.roomId, c.sourceKey, now)); } catch {}
      return true;
    },
    forgetPeer(peer: string) { rates.delete(peer); const q = queues.get(peer); if (q?.timer) clearTimeout(q.timer); queues.delete(peer); },
  };
}
