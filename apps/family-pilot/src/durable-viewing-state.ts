import {parentKey, validParent, type ParentRef} from './room-feed';

/** Private device-only intent. No playback command, invitation, room key or media is stored. */
export type ViewingPosition = {
  post: string; asset: string; kind: 'video' | 'audio';
  seconds: number; duration: number; expires: number;
};
export type ViewingAnchor = {post: string; asset: string; offset: number; expires: number};
export type ViewingSelection = {post: string; asset: string; expires: number};
export type ReplyDraft = {parent: ParentRef; binding: string; expires: number; text: string};
export type ViewingState = {
  version: 1; until: number; draft: string; muted: boolean;
  selected: ViewingSelection | null; anchor: ViewingAnchor | null;
  positions: ViewingPosition[]; replyDrafts: ReplyDraft[];
};
export type ReplyDraftPatch = ReplyDraft;
type Store = {viewing: () => Promise<unknown>; saveViewing: (value: ViewingState, patches: readonly ReplyDraftPatch[]) => Promise<void | {rejected: ReplyDraft[]}>};
type Field = 'draft' | 'muted' | 'selected' | 'anchor' | 'positions' | 'replyDrafts';
const id = (s: unknown): s is string => typeof s === 'string' && s.length > 0 && s.length <= 256;
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const positionKey = (p: ViewingPosition) => JSON.stringify([p.kind, p.post, p.asset]);
const replyKey = (parent: ParentRef, binding: string) => JSON.stringify([parentKey(parent), binding]);

export function cleanViewing(value: unknown, until: number, now = Date.now()): ViewingState {
  const empty: ViewingState = {version: 1, until, draft: '', muted: false, selected: null, anchor: null, positions: [], replyDrafts: []};
  const x = value as ViewingState;
  if (!x || x.version !== 1 || !Number.isSafeInteger(x.until) || x.until <= now || x.until !== until || until <= now) return empty;
  if (typeof x.draft === 'string' && x.draft.length <= 4000) empty.draft = x.draft;
  if (typeof x.muted === 'boolean') empty.muted = x.muted;
  const selected = x.selected;
  if (selected && id(selected.post) && id(selected.asset) && Number.isSafeInteger(selected.expires) && selected.expires > now && selected.expires <= until)
    empty.selected = {post: selected.post, asset: selected.asset, expires: selected.expires};
  const a = x.anchor;
  if (a && id(a.post) && id(a.asset) && finite(a.offset) && Math.abs(a.offset) <= 100000 && Number.isSafeInteger(a.expires) && a.expires > now && a.expires <= until)
    empty.anchor = {post: a.post, asset: a.asset, offset: a.offset, expires: a.expires};
  if (Array.isArray(x.positions)) {
    const seen = new Set<string>();
    for (const p of x.positions.slice(0, 64)) {
      if (!p || !id(p.post) || !id(p.asset) || (p.kind !== 'video' && p.kind !== 'audio') ||
          !finite(p.seconds) || !finite(p.duration) || p.seconds < 0 || p.duration <= 0 || p.duration > 181 ||
          p.seconds >= p.duration || !Number.isSafeInteger(p.expires) || p.expires <= now || p.expires > until) continue;
      const key = positionKey(p);
      if (seen.has(key)) continue;
      seen.add(key);
      empty.positions.push({post: p.post, asset: p.asset, kind: p.kind, seconds: p.seconds, duration: p.duration, expires: p.expires});
    }
  }
  if (Array.isArray(x.replyDrafts)) {
    const seen = new Set<string>();
    for (const d of x.replyDrafts.slice(0, 24)) {
      if (!d || !validParent(d.parent) || !id(d.binding) || !Number.isSafeInteger(d.expires) || d.expires <= now || d.expires > until || typeof d.text !== 'string' || !d.text.length || d.text.length > 1000) continue;
      const key = replyKey(d.parent, d.binding);
      if (seen.has(key)) continue;
      seen.add(key);
      empty.replyDrafts.push({parent: {...d.parent}, binding: d.binding, expires: d.expires, text: d.text});
    }
  }
  return empty;
}

/** Apply only explicit draft changes to the latest record inside the caller's transaction. */
export function mergeReplyDraftPatches(saved: unknown, value: ViewingState, patches: readonly ReplyDraftPatch[], now = Date.now()) {
  if (!Number.isSafeInteger(value.until) || value.until <= now || value.version !== 1 || !Array.isArray(patches) || patches.length > 24) throw Error('Invalid viewing draft patches');
  const current = cleanViewing(saved, value.until, now).replyDrafts, rejected: ReplyDraft[] = [];
  for (const patch of patches) {
    if (!patch || !validParent(patch.parent) || !id(patch.binding) || !Number.isSafeInteger(patch.expires) || patch.expires <= now || patch.expires > value.until || typeof patch.text !== 'string' || patch.text.length > 1000) throw Error('Invalid viewing draft patch');
    const key = replyKey(patch.parent, patch.binding), index = current.findIndex(d => replyKey(d.parent, d.binding) === key);
    if (!patch.text) { if (index >= 0) current.splice(index, 1); continue; }
    if (index < 0 && current.length >= 24) { rejected.push(patch); continue; }
    if (index >= 0) current.splice(index, 1);
    current.push({parent: {...patch.parent}, binding: patch.binding, expires: patch.expires, text: patch.text});
  }
  return {drafts: current, rejected};
}

/** One owner serializes snapshots; user changes during hydration win per field and asset. */
export function createDurableViewing(store: Store, until: number, options: {
  now?: () => number; delay?: number; changed?: (state: ViewingState, fields: readonly Field[]) => void; failed?: () => void;
  replyDraftsRejected?: (drafts: readonly ReplyDraft[]) => void;
  replyDraftWritesFailed?: (patches: readonly ReplyDraftPatch[]) => void;
} = {}) {
  const now = options.now ?? Date.now;
  let value = cleanViewing(null, until, now()), closed = false, hydrated = false, revision = 0, written = 0;
  let timer: ReturnType<typeof setTimeout> | undefined, pending: Promise<boolean> | undefined;
  let hydration: Promise<void> | undefined;
  const touched = new Set<Field>(), touchedPositions = new Set<string>(), touchedReplies = new Set<string>();
  const dirtyReplies = new Map<string, {patch: ReplyDraftPatch; revision: number}>();
  const snapshot = () => cleanViewing(value, until, now());
  function schedule() {
    if (closed || !hydrated || timer !== undefined) return;
    timer = setTimeout(() => { timer = undefined; void flush(); }, options.delay ?? 500);
  }
  async function flush() {
    if (timer !== undefined) { clearTimeout(timer); timer = undefined; }
    if (closed || !hydrated) return false;
    if (pending) return pending;
    pending = (async () => {
      while (!closed && (written !== revision || dirtyReplies.size)) {
        const stamp = revision, copy = snapshot();
        for (const [key, change] of dirtyReplies) if (change.patch.expires <= now()) dirtyReplies.delete(key);
        const changes = [...dirtyReplies.entries()].filter(([, change]) => change.revision <= stamp).slice(0, 24);
        try {
          const result = await store.saveViewing(copy, changes.map(([, change]) => change.patch));
          const rejectedKeys = new Set((result?.rejected ?? []).map(d => replyKey(d.parent, d.binding))), rejected: ReplyDraft[] = [];
          for (const [key, change] of changes) {
            if (dirtyReplies.get(key)?.revision !== change.revision) continue;
            dirtyReplies.delete(key);
            if (rejectedKeys.has(key)) {
              value.replyDrafts = value.replyDrafts.filter(d => replyKey(d.parent, d.binding) !== key);
              rejected.push(change.patch);
            }
          }
          if (rejected.length) options.replyDraftsRejected?.(rejected);
          written = stamp;
        } catch { if (changes.length) options.replyDraftWritesFailed?.(changes.map(([, change]) => change.patch)); options.failed?.(); return false; }
      }
      return !closed;
    })();
    try { return await pending; } finally { pending = undefined; }
  }
  function update<K extends Exclude<Field, 'replyDrafts'>>(field: K, next: ViewingState[K]) {
    if (closed) return;
    touched.add(field);
    if (field === 'positions') {
      const previous = new Map(value.positions.map(p => [positionKey(p), JSON.stringify(p)]));
      const current = new Map((next as ViewingPosition[]).map(p => [positionKey(p), JSON.stringify(p)]));
      for (const key of new Set([...previous.keys(), ...current.keys()]))
        if (previous.get(key) !== current.get(key)) touchedPositions.add(key);
    }
    value = {...value, [field]: next}; revision++; schedule();
  }
  return {
    claimPosition(kind: ViewingPosition['kind'], post: string, asset: string) {
      if (!hydrated && !closed) {
        touched.add('positions');
        touchedPositions.add(JSON.stringify([kind, post, asset]));
        revision++;
      }
    },
    hydrate() {
      if (hydration) return hydration;
      const operation = (async () => {
      const data = await store.viewing();
      if (closed) return;
      const saved = cleanViewing(data, until, now()), applied: Field[] = [];
      for (const field of ['draft', 'muted', 'selected', 'anchor'] as Field[]) {
        if (!touched.has(field)) { (value as any)[field] = saved[field]; applied.push(field); }
      }
      const retained = saved.positions.filter(p => !touchedPositions.has(positionKey(p)));
      value.positions = [...retained, ...value.positions].slice(-64);
      const savedKeys = new Set(saved.replyDrafts.map(d => replyKey(d.parent, d.binding)));
      const retainedReplies = saved.replyDrafts.filter(d => !touchedReplies.has(replyKey(d.parent, d.binding)));
      const existingEdits = value.replyDrafts.filter(d => savedKeys.has(replyKey(d.parent, d.binding)));
      const newEdits = value.replyDrafts.filter(d => !savedKeys.has(replyKey(d.parent, d.binding)));
      const room = 24 - retainedReplies.length - existingEdits.length;
      const rejectedReplies = newEdits.slice(room);
      value.replyDrafts = [...retainedReplies, ...existingEdits, ...newEdits.slice(0, room)];
      applied.push('positions', 'replyDrafts'); hydrated = true;
      options.changed?.(snapshot(), applied);
      if (rejectedReplies.length) { for (const d of rejectedReplies) dirtyReplies.delete(replyKey(d.parent, d.binding)); options.replyDraftsRejected?.(rejectedReplies); }
      if (revision !== written) schedule();
      })();
      hydration = operation;
      void operation.finally(() => { if (hydration === operation) hydration = undefined; }).catch(() => {});
      return operation;
    },
    waitForHydration() { return hydration; },
    update, snapshot, flush,
    setReplyDraft(parent: ParentRef, binding: string, expires: number, text: string) {
      if (closed || !validParent(parent) || !id(binding) || !Number.isSafeInteger(expires) || expires <= now() || expires > until || typeof text !== 'string' || text.length > 1000) return false;
      const key = replyKey(parent, binding);
      value.replyDrafts = snapshot().replyDrafts;
      if (text && !value.replyDrafts.some(d => replyKey(d.parent, d.binding) === key) && value.replyDrafts.length >= 24) return false;
      touchedReplies.add(key);
      value.replyDrafts = value.replyDrafts.filter(d => replyKey(d.parent, d.binding) !== key);
      if (text) value.replyDrafts.push({parent: {...parent}, binding, expires, text});
      revision++; dirtyReplies.set(key, {patch: {parent: {...parent}, binding, expires, text}, revision}); schedule();
      return true;
    },
    removePosition(kind: ViewingPosition['kind'], post: string, asset: string) {
      if (closed) return;
      touched.add('positions');
      touchedPositions.add(JSON.stringify([kind, post, asset]));
      value.positions = value.positions.filter(p => positionKey(p) !== JSON.stringify([kind, post, asset]));
      revision++; schedule();
    },
    close() { closed = true; if (timer !== undefined) clearTimeout(timer); timer = undefined; },
  };
}
