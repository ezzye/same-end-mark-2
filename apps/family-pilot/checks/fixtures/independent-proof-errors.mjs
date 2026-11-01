// Preserve first occurrences, count repeats, and make loss of distinct errors explicit.
export function createErrorLedger(limit = 128) {
  const entries = [];
  let overflow = false;
  return {
    record(message, at = Date.now()) {
      const text = String(message);
      const existing = entries.find(entry => entry.message === text);
      if (existing) { existing.count++; existing.lastAt = at; return; }
      if (entries.length >= limit) { overflow = true; return; }
      entries.push({ at, lastAt: at, message: text, count: 1 });
    },
    snapshot() { return { errors: entries.map(entry => ({ ...entry })), overflow }; },
  };
}
export function assertDrainHealth(source, viewer) {
  if (!source || !Array.isArray(source.errors) || typeof source.overflow !== 'boolean' ||
      !viewer || !Array.isArray(viewer.errors) || typeof viewer.overflow !== 'boolean') {
    throw Error('drain health unavailable');
  }
  const first = [source.errors[0] && { ...source.errors[0], side: 'source' }, viewer.errors[0] && { ...viewer.errors[0], side: 'viewer' }]
    .filter(Boolean).sort((a,b) => a.at - b.at)[0];
  if (first) throw Error(first.side + ' health: ' + first.message);
  if (source.overflow || viewer.overflow) throw Error('error evidence overflow');
}

// Two bounded snapshots after a detected failure prevent a mixed-time first read
// from hiding an earlier error recorded on the other side.
export async function inspectDrain({ pump, state, sourceHealth, viewerHealth, now = Date.now, deadline = Infinity, callLimitMs = 1000 }) {
  const rpcErrors = [], rounds = [];
  let currentState;
  const bounded = async (operation, name) => {
    const remaining = deadline - now();
    if (remaining <= 0) throw Error(name + ' deadline exceeded');
    let timer;
    try {
      return await Promise.race([
        Promise.resolve().then(operation),
        new Promise((_, reject) => { timer = setTimeout(() => reject(Error(name + ' timeout')), Math.min(callLimitMs, remaining)); }),
      ]);
    } finally { clearTimeout(timer); }
  };
  for (const [name, operation] of [['pump', pump], ['state', state]]) {
    try { const value = await bounded(operation, name); if (name === 'state') { if (!value) throw Error('state unavailable'); currentState = value; } }
    catch (error) { rpcErrors.push({ at: now(), name, message: String(error?.message || error) }); }
  }
  const collect = async () => {
    const settled = await Promise.allSettled([bounded(sourceHealth, 'source health'), bounded(viewerHealth, 'viewer health')]);
    return settled.map((result, index) => {
      const side = index ? 'viewer' : 'source';
      if (result.status === 'rejected') { rpcErrors.push({ at: now(), name: side + ' health', message: String(result.reason?.message || result.reason) }); return null; }
      const value = result.value;
      if (!value || !Array.isArray(value.errors) || typeof value.overflow !== 'boolean') {
        rpcErrors.push({ at: now(), name: side + ' health', message: 'health unavailable' }); return null;
      }
      return value;
    });
  };
  rounds.push(await collect());
  if (rpcErrors.length || rounds[0].some(x => !x || x.overflow || x.errors.length)) rounds.push(await collect());
  const recorded = rounds.flatMap(round => round.flatMap((value, index) => value?.errors.map(error => ({ ...error, side: index ? 'viewer' : 'source' })) || []));
  recorded.sort((a,b) => a.at - b.at);
  const first = recorded[0], rpc = rpcErrors[0];
  const overflow = rounds.some(round => round.some(value => value?.overflow));
  let failure;
  if (first && (!rpc || first.at <= rpc.at)) failure = first.side + ' health: ' + first.message;
  else if (rpc) failure = rpc.name + ': ' + rpc.message;
  else if (overflow) failure = 'error evidence overflow';
  if (failure && rpcErrors.length) failure += ' (RPC errors retained in drain evidence)';
  return { state: currentState, failure, rounds, rpcErrors, overflow };
}
