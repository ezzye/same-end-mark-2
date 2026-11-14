import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
// Bundle separately so the test and helper use the same error class.
const bundle = await build({
  stdin: {
    contents: `export {fetchFromFragmentSuppliers} from './src/fragment-fetch'; export {PeerFetchUnavailable} from './src/peer-fetch-errors';`,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const { fetchFromFragmentSuppliers, PeerFetchUnavailable } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
);
const policy = {
  noProgressMs: 30,
  windowMs: 80,
  minimumWindowBytes: 4,
  maxSources: 8,
  isCleanAbort: (e) => e?.name === 'AbortError',
};
const descriptor = { lengthBytes: 12 };
const setup = () => {
  let valid = true;
  const pieces = new Map();
  return {
    alive: () => valid,
    get: (i) => pieces.get(i),
    put: (i, x) => {
      pieces.set(i, x);
      return true;
    },
    invalidate: () => {
      valid = false;
    },
  };
};
const aborted = () => new DOMException('Aborted', 'AbortError');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stalled = (signal) =>
  new Promise((_, reject) => {
    if (signal.aborted) return reject(aborted());
    signal.addEventListener('abort', () => reject(aborted()), { once: true });
  });
const run = (partial, complete, signal, progress, lease, fetch, overrides = {}) =>
  fetchFromFragmentSuppliers(descriptor, partial, complete, signal, progress, lease, fetch, {
    ...policy,
    ...overrides,
  });
test('stalled supplier yields to alternate with verified bytes retained and monotonic progress', async () => {
  const lease = setup(),
    seen = [],
    progress = [];
  const bytes = await run(
    ['slow'],
    ['fast'],
    new AbortController().signal,
    (p) => progress.push(p.verifiedBytes),
    lease,
    async (d, [id], signal, report, l) => {
      seen.push(id);
      if (id === 'slow') {
        l.put(0, new Uint8Array([1]));
        report({ verifiedBytes: 4, totalBytes: 12, remoteVerifiedBytes: 4 });
        return stalled(signal);
      }
      assert(l.get(0));
      report({ verifiedBytes: 4, totalBytes: 12, remoteVerifiedBytes: 0 });
      report({ verifiedBytes: 12, totalBytes: 12, remoteVerifiedBytes: 8 });
      return new Uint8Array(12);
    },
  );
  assert.equal(bytes.length, 12);
  assert.deepEqual(seen, ['slow', 'fast']);
  assert.deepEqual(progress, [4, 12]);
});
test('trickle progress is bounded by a throughput window', async () => {
  const seen = [];
  const start = Date.now();
  await run(
    ['slow'],
    ['fast'],
    new AbortController().signal,
    undefined,
    setup(),
    async (d, [id], signal, report) => {
      seen.push(id);
      if (id === 'fast') return new Uint8Array(12);
      let n = 0;
      while (!signal.aborted) {
        await sleep(15);
        if (!signal.aborted) report({ verifiedBytes: ++n, totalBytes: 12, remoteVerifiedBytes: n });
      }
      throw aborted();
    },
    { noProgressMs: 40, windowMs: 65, minimumWindowBytes: 10 },
  );
  assert.deepEqual(seen, ['slow', 'fast']);
  assert(Date.now() - start < 500);
});
test('healthy progress continues over windows', async () => {
  const seen = [];
  await run(
    ['one'],
    [],
    new AbortController().signal,
    undefined,
    setup(),
    async (d, [id], signal, report) => {
      seen.push(id);
      for (let n = 2; n <= 12; n += 2) {
        await sleep(15);
        assert(!signal.aborted);
        report({ verifiedBytes: n, totalBytes: 12, remoteVerifiedBytes: n });
      }
      return new Uint8Array(12);
    },
    { noProgressMs: 40, windowMs: 40, minimumWindowBytes: 4 },
  );
  assert.deepEqual(seen, ['one']);
});
test('dropout continues; a single stalled source terminates and candidates are deduplicated', async () => {
  const seen = [];
  await run(['gone', 'gone'], ['good'], new AbortController().signal, undefined, setup(), async (d, [id]) => {
    seen.push(id);
    if (id === 'gone') throw new PeerFetchUnavailable('left');
    return new Uint8Array(12);
  });
  assert.deepEqual(seen, ['gone', 'good']);
  await assert.rejects(
    run(['only'], [], new AbortController().signal, undefined, setup(), (d, s, signal) => stalled(signal)),
    PeerFetchUnavailable,
  );
});
test('corruption, unsafe abort and expired leases never fall through', async () => {
  for (const error of [Error('piece hash mismatch'), Error('cleanup failed')]) {
    const seen = [];
    await assert.rejects(
      run(['bad'], ['good'], new AbortController().signal, undefined, setup(), async (d, [id]) => {
        seen.push(id);
        throw error;
      }),
      (e) => e === error,
    );
    assert.deepEqual(seen, ['bad']);
  }
  const lease = setup();
  lease.invalidate();
  await assert.rejects(
    run(['a'], ['b'], new AbortController().signal, undefined, lease, async () => new Uint8Array()),
    /expired/,
  );
  await assert.rejects(
    run(['a'], ['b'], new AbortController().signal, undefined, setup(), (d, s, signal) => stalled(signal), {
      isCleanAbort: () => false,
    }),
    (e) => e.name === 'AbortError',
  );
});
test('parent cancellation stops retries and preserves cancellation error', async () => {
  const parent = new AbortController(),
    seen = [];
  const promise = run(['a'], ['b'], parent.signal, undefined, setup(), (d, [id], signal) => {
    seen.push(id);
    return stalled(signal);
  });
  parent.abort();
  await assert.rejects(promise, (e) => e.name === 'AbortError');
  assert.deepEqual(seen, ['a']);
});
test('last complete supplier may make slow verified progress across weak windows', async () => {
  const seen = [],
    failures = [],
    progress = [];
  const bytes = await run(
    ['left'],
    ['last'],
    new AbortController().signal,
    (p) => progress.push(p.verifiedBytes),
    setup(),
    async (d, [id], signal, report) => {
      seen.push(id);
      if (id === 'left') throw new PeerFetchUnavailable('departed');
      for (let n = 1; n <= 6; n++) {
        await sleep(20);
        assert.equal(signal.aborted, false);
        report({ verifiedBytes: n, totalBytes: 12, remoteVerifiedBytes: n });
      }
      return new Uint8Array(12);
    },
    {
      noProgressMs: 45,
      windowMs: 35,
      minimumWindowBytes: 10,
      onSupplierUnavailable: (...args) => failures.push(args),
    },
  );
  assert.equal(bytes.length, 12);
  assert.deepEqual(seen, ['left', 'last']);
  assert.deepEqual(failures, [['left', 'unavailable']]);
  assert.deepEqual(progress, [1, 2, 3, 4, 5, 6]);
});
test('a stalled partial holder is reported only after a clean abort', async () => {
  const failures = [];
  await run(
    ['slow'],
    ['good'],
    new AbortController().signal,
    undefined,
    setup(),
    async (d, [id], signal) => (id === 'slow' ? stalled(signal) : new Uint8Array(12)),
    { onSupplierUnavailable: (...args) => failures.push(args) },
  );
  assert.deepEqual(failures, [['slow', 'stalled']]);
});
