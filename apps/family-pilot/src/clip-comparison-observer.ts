/** Bounded, local-only diagnostics for the controlled clip comparison. */
type Stage = 'selected' | 'admitted' | 'progress' | 'remote-progress' | 'completed' | 'accepted' | 'settled' | 'invalid' | 'queue-snapshot';
type Entry = {stage: Stage; atMs: number; clip: number; object?: number; value?: number};
export function createClipComparisonObserver(now: () => number = () => performance.now()) {
  let enabled = false, generation = 0, overflow = false, nextObject = 0, lastAt = 0;
  let ids = new Map<string, number>(), events: Entry[] = [];
  const limit = 512;
  function record(id: string, stage: Stage, value?: number, object?: number) {
    if (!enabled || !id) return;
    if (!ids.has(id)) {
      if (ids.size >= 32) { overflow = true; return; }
      ids.set(id, ids.size + 1);
    }
    const atMs = now();
    if (!Number.isFinite(atMs) || atMs < lastAt || (value !== undefined && (!Number.isFinite(value) || value < 0))) { overflow = true; return; }
    if (events.length >= limit) { overflow = true; return; }
    lastAt = atMs;
    events.push({stage, atMs, clip: ids.get(id)!, ...(object === undefined ? {} : {object}), ...(value === undefined ? {} : {value})});
  }
  return {
    reset() { generation++; enabled = true; overflow = false; nextObject = 0; lastAt = 0; ids = new Map(); events = []; },
    stop() { generation++; enabled = false; },
    clip(id: string) {
      if (!enabled) return undefined;
      const fence = generation;
      return (stage: 'selected' | 'admitted' | 'progress' | 'remote-progress' | 'completed', value?: number) => {
        if (enabled && generation === fence) record(id, stage, value);
      };
    },
    object(id: string) {
      if (!enabled) return undefined;
      const fence = generation, object = ++nextObject;
      return (stage: 'accepted' | 'settled' | 'invalid' | 'queue-snapshot', value?: number) => {
        if (enabled && generation === fence) record(id, stage, value, object);
      };
    },
    ordinal(id: string) { return enabled ? ids.get(id) ?? null : null; },
    snapshot() { return {enabled, overflow, events: events.map(event => ({...event}))}; },
  };
}
