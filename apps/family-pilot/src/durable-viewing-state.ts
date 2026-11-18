import {parentKey, validParent, type ParentRef} from './room-feed';

/** Private device-only intent. No playback command, invitation, room key or media is stored. */
export type ViewingPosition = {
  post: string; asset: string; kind: 'video' | 'audio';
  seconds: number; duration: number; expires: number;
};
export type ViewingAnchor = {
  post: string; asset: string; offset: number; expires: number;
  detailsOpen?: true; pausedVideo?: string;
};
export type ViewingSelection = {post: string; asset: string; expires: number};
export type ReplyDraft = {parent: ParentRef; binding: string; expires: number; text: string};
export type ViewingState = {
  version: 1; until: number; draft: string; muted: boolean;
  selected: ViewingSelection | null; anchor: ViewingAnchor | null;
  positions: ViewingPosition[]; replyDrafts: ReplyDraft[];
};
export type ReplyDraftPatch = ReplyDraft;
const viewingFields = ['draft', 'muted', 'selected', 'anchor'] as const;
type ViewingField = typeof viewingFields[number];
type Field = ViewingField | 'positions' | 'replyDrafts';
type PositionKey = Pick<ViewingPosition, 'kind' | 'post' | 'asset'>;
type PositionChange = ViewingPosition | (PositionKey & {remove: true; observed?: readonly ViewingPosition[]});
const MAX_POSITIONS = 64;
// Leave room to clear a full set of existing bookmarks and queue a full replacement set.
const MAX_PENDING_POSITIONS = MAX_POSITIONS * 2;
export type ViewingChanges = {fields: readonly ViewingField[]; positions: readonly PositionChange[]};
type Store = {
  viewing: () => Promise<unknown>;
  saveViewing: (value: ViewingState, patches: readonly ReplyDraftPatch[], changes: ViewingChanges) => Promise<void | {rejected: ReplyDraft[]}>;
};
const id = (s: unknown): s is string => typeof s === 'string' && s.length > 0 && s.length <= 256;
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const positionKey = (p: PositionKey) => JSON.stringify([p.kind, p.post, p.asset]);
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
    empty.anchor = {post: a.post, asset: a.asset, offset: a.offset, expires: a.expires,
      ...(a.detailsOpen === true ? {detailsOpen: true} : {}),
      ...(id(a.pausedVideo) ? {pausedVideo: a.pausedVideo} : {})};
  if (Array.isArray(x.positions)) {
    const seen = new Set<string>();
    for (const p of x.positions.slice(0, MAX_POSITIONS)) {
      const position = cleanPosition(p, until, now);
      if (!position) continue;
      const key = positionKey(position);
      if (seen.has(key)) continue;
      seen.add(key);
      empty.positions.push(position);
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

function validPositionKey(p: PositionKey): boolean {
  return !!p && id(p.post) && id(p.asset) && (p.kind === 'video' || p.kind === 'audio');
}

function cleanPosition(p: ViewingPosition, until: number, now: number): ViewingPosition | undefined {
  if (!validPositionKey(p) || !finite(p.seconds) || !finite(p.duration) || p.seconds < 0 || p.duration <= 0 || p.duration > 181 ||
      p.seconds >= p.duration || !Number.isSafeInteger(p.expires) || p.expires <= now || p.expires > until) return;
  return {post: p.post, asset: p.asset, kind: p.kind, seconds: p.seconds, duration: p.duration, expires: p.expires};
}

function mergePositionChanges(saved: ViewingPosition[], changes: Iterable<PositionChange>, until: number, now: number) {
  const positions = new Map(saved.filter(p => p.expires > now).map(p => [positionKey(p), p]));
  for (const change of changes) {
    if (!validPositionKey(change)) continue;
    const key = positionKey(change);
    if ('remove' in change) {
      const current = positions.get(key);
      if (change.remove === true && current && (change.observed === undefined ||
          (Array.isArray(change.observed) && change.observed.some(p => validPositionKey(p) && positionKey(p) === key &&
            p.seconds === current.seconds && p.duration === current.duration && p.expires === current.expires)))) positions.delete(key);
      continue;
    }
    const position = cleanPosition(change, until, now);
    if (position) {
      positions.delete(key);
      positions.set(key, position);
    }
  }
  return [...positions.values()].slice(-MAX_POSITIONS);
}

/** Merge explicit edits into the current room record within the storage transaction. */
export function mergeViewingChanges(saved: unknown, incoming: ViewingState, changes: ViewingChanges, now: number): ViewingState {
  const current = cleanViewing(saved, incoming.until, now);
  for (const field of changes.fields) Object.assign(current, {[field]: incoming[field]});
  current.positions = mergePositionChanges(current.positions, changes.positions, incoming.until, now);
  return current;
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

/** One owner serializes edits; user changes during hydration win per field and asset. */
export function createDurableViewing(store: Store, until: number, options: {
  now?: () => number; delay?: number; changed?: (state: ViewingState, fields: readonly Field[]) => void; failed?: (reason?: 'position-capacity') => void;
  replyDraftsRejected?: (drafts: readonly ReplyDraft[]) => void;
  replyDraftWritesFailed?: (patches: readonly ReplyDraftPatch[]) => void;
} = {}) {
  const now = options.now ?? Date.now;
  let value = cleanViewing(null, until, now()), closed = false, hydrated = false, revision = 0;
  let timer: ReturnType<typeof setTimeout> | undefined, pending: Promise<boolean> | undefined;
  let hydration: Promise<void> | undefined, positionLimitReported = false;
  const touched = new Set<ViewingField>(), touchedReplies = new Set<string>();
  const dirtyFields = new Map<ViewingField, number>();
  const dirtyPositions = new Map<string, PositionChange>();
  let savedPositions: ViewingPosition[] = [];
  let writingPositions: Map<string, PositionChange> | undefined;
  const dirtyReplies = new Map<string, {patch: ReplyDraftPatch; revision: number}>();
  const snapshot = () => cleanViewing(value, until, now());
  const hasChanges = () => dirtyFields.size || dirtyPositions.size || dirtyReplies.size;
  function schedule() {
    if (closed || !hydrated || timer !== undefined) return;
    timer = setTimeout(() => { timer = undefined; void flush(); }, options.delay ?? 500);
  }
  async function flush() {
    if (timer !== undefined) { clearTimeout(timer); timer = undefined; }
    if (closed || !hydrated) return false;
    if (pending) return pending;
    pending = (async () => {
      while (!closed && hasChanges()) {
        const attempt = revision, copy = snapshot();
        const fields = [...dirtyFields], positions = new Map(dirtyPositions);
        const positionChanges = [...positions.values()];
        for (const [key, change] of dirtyReplies) if (change.patch.expires <= now()) dirtyReplies.delete(key);
        const changes = [...dirtyReplies].slice(0, 24);
        const editedFields = fields.map(([field]) => field).filter(field => value[field] === null || copy[field] !== null);
        try {
          writingPositions = positions;
          const result = await store.saveViewing(copy, changes.map(([, change]) => change.patch), {
            fields: editedFields, positions: positionChanges,
          });
          savedPositions = mergePositionChanges(savedPositions, positionChanges, until, now());
          for (const [field, stamp] of fields) if (dirtyFields.get(field) === stamp) dirtyFields.delete(field);
          for (const [key, change] of positions) if (dirtyPositions.get(key) === change) dirtyPositions.delete(key);
          if (dirtyPositions.size < MAX_PENDING_POSITIONS) positionLimitReported = false;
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
        } catch {
          if (changes.length) options.replyDraftWritesFailed?.(changes.map(([, change]) => change.patch));
          options.failed?.();
          if (revision !== attempt) schedule();
          return false;
        } finally { writingPositions = undefined; }
      }
      return !closed;
    })();
    try { return await pending; } finally { pending = undefined; }
  }
  function update<K extends ViewingField>(field: K, next: ViewingState[K]) {
    if (closed) return;
    touched.add(field);
    value = {...value, [field]: next};
    dirtyFields.set(field, ++revision);
    schedule();
  }
  function changePosition(patch: PositionChange) {
    const time = now();
    if (closed || until <= time || !validPositionKey(patch)) return false;
    const key = positionKey(patch);
    if (!dirtyPositions.has(key) && dirtyPositions.size >= MAX_PENDING_POSITIONS) {
      for (const [key, change] of dirtyPositions) {
        if (!('remove' in change) && change.expires <= time) dirtyPositions.delete(key);
      }
      if (dirtyPositions.size >= MAX_PENDING_POSITIONS) {
        if (!positionLimitReported) {
          positionLimitReported = true;
          options.failed?.('position-capacity');
        }
        return false;
      }
      positionLimitReported = false;
    }
    const positions = value.positions.filter(p => p.expires > time && positionKey(p) !== key);
    if (!('remove' in patch)) positions.push(patch);
    value.positions = positions.slice(-MAX_POSITIONS);
    dirtyPositions.delete(key);
    dirtyPositions.set(key, patch);
    revision++;
    schedule();
    return true;
  }
  return {
    hydrate() {
      if (hydration) return hydration;
      if (hydrated) return Promise.resolve();
      const operation = (async () => {
      const data = await store.viewing();
      if (closed) return;
      const saved = cleanViewing(data, until, now()), applied: Field[] = [];
      for (const field of viewingFields) {
        if (!touched.has(field)) { Object.assign(value, {[field]: saved[field]}); applied.push(field); }
      }
      savedPositions = saved.positions;
      value.positions = mergePositionChanges(savedPositions, dirtyPositions.values(), until, now());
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
      if (hasChanges()) schedule();
      })();
      hydration = operation;
      void operation.finally(() => { if (hydration === operation) hydration = undefined; }).catch(() => {});
      return operation;
    },
    waitForHydration() { return hydration; },
    get hydrated() { return hydrated; },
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
    pausedVideoAsset(post: string, expires: number, durationSeconds: number) {
      // Positions are kept in write order, including when hydrating old records.
      for (let i = value.positions.length - 1; i >= 0; i--) {
        const p = value.positions[i];
        if (p.kind === 'video' && p.post === post && p.expires === expires && p.expires > now() &&
            p.seconds > 0 && Math.abs(p.duration - durationSeconds) <= 0.25) return p.asset;
      }
    },
    finishVideo(post: string, asset: string, expires: number) {
      // Completing this post should not later offer an older pause in another size.
      for (const p of value.positions) {
        if (p.kind !== 'video' || p.post !== post || p.expires !== expires || p.asset === asset) continue;
        const key = positionKey(p);
        // Only the last position we read or saved, and our in-flight write, can match.
        // A buffered edit can disappear locally without overwriting another page first.
        const saved = savedPositions.find(mark => positionKey(mark) === key);
        const writing = writingPositions?.get(key);
        const observed: ViewingPosition[] = [];
        if (saved?.expires === expires) observed.push(saved);
        if (writing && !('remove' in writing) && writing.expires === expires) observed.push(writing);
        changePosition({kind: 'video', post, asset: p.asset, remove: true, observed});
      }
      return changePosition({kind: 'video', post, asset, remove: true});
    },
    setPosition(position: ViewingPosition) {
      const clean = cleanPosition(position, until, now());
      return !!clean && changePosition(clean);
    },
    removePosition(kind: ViewingPosition['kind'], post: string, asset: string) {
      return changePosition({kind, post, asset, remove: true});
    },
    close() { closed = true; if (timer !== undefined) clearTimeout(timer); timer = undefined; },
  };
}
