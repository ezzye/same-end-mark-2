/** Private device-only intent. No playback command, invitation, room key or media is stored. */
export type ViewingPosition = {
  post: string; asset: string; kind: 'video' | 'audio';
  seconds: number; duration: number; expires: number;
};
export type ViewingAnchor = {post: string; asset: string; offset: number; expires: number};
export type ViewingSelection = {post: string; asset: string; expires: number};
export type ViewingState = {
  version: 1; until: number; draft: string; muted: boolean;
  selected: ViewingSelection | null; anchor: ViewingAnchor | null;
  positions: ViewingPosition[];
};
type Store = {viewing: () => Promise<unknown>; saveViewing: (value: ViewingState) => Promise<void>};
type Field = 'draft' | 'muted' | 'selected' | 'anchor' | 'positions';
const id = (s: unknown): s is string => typeof s === 'string' && s.length > 0 && s.length <= 256;
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const positionKey = (p: ViewingPosition) => JSON.stringify([p.kind, p.post, p.asset]);

export function cleanViewing(value: unknown, until: number, now = Date.now()): ViewingState {
  const empty: ViewingState = {version: 1, until, draft: '', muted: false, selected: null, anchor: null, positions: []};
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
  return empty;
}

/** One owner serializes snapshots; user changes during hydration win per field and asset. */
export function createDurableViewing(store: Store, until: number, options: {
  now?: () => number; delay?: number; changed?: (state: ViewingState, fields: readonly Field[]) => void; failed?: () => void;
} = {}) {
  const now = options.now ?? Date.now;
  let value = cleanViewing(null, until, now()), closed = false, hydrated = false, revision = 0, written = 0;
  let timer: ReturnType<typeof setTimeout> | undefined, pending: Promise<boolean> | undefined;
  const touched = new Set<Field>(), touchedPositions = new Set<string>();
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
      while (!closed && written !== revision) {
        const stamp = revision, copy = snapshot();
        try { await store.saveViewing(copy); written = stamp; } catch { options.failed?.(); return false; }
      }
      return !closed;
    })();
    try { return await pending; } finally { pending = undefined; }
  }
  function update<K extends Field>(field: K, next: ViewingState[K]) {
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
    async hydrate() {
      const data = await store.viewing();
      if (closed) return;
      const saved = cleanViewing(data, until, now()), applied: Field[] = [];
      for (const field of ['draft', 'muted', 'selected', 'anchor'] as Field[]) {
        if (!touched.has(field)) { (value as any)[field] = saved[field]; applied.push(field); }
      }
      const retained = saved.positions.filter(p => !touchedPositions.has(positionKey(p)));
      value.positions = [...retained, ...value.positions].slice(-64);
      applied.push('positions'); hydrated = true;
      options.changed?.(snapshot(), applied);
      if (revision !== written) schedule();
    },
    update, snapshot, flush,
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
