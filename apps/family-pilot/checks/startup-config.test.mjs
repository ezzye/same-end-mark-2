import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const result = await build({entryPoints:['src/startup-config.ts'], bundle:true, write:false, platform:'node', format:'esm'});
const {createStartupConfig} = await import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64'));
const good = () => new Response(JSON.stringify({ok:true}), {status:200});
const valid = value => value?.ok === true;
function deferred() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return {promise, resolve};
}
function fixture(request, extra = {}) {
  const states = [], values = [];
  const loader = createStartupConfig({
    request, valid, status: state => states.push(state), ready: value => values.push(value),
    delayMs:0, timeoutMs:10, ...extra,
  });
  return {loader, states, values};
}

test('transient network and server failures retry and accept validated configuration once', async () => {
  let calls = 0;
  const f = fixture(async () => {
    calls++;
    if (calls === 1) throw Error('offline');
    if (calls === 2) return new Response('unavailable', {status:503});
    return good();
  });
  await f.loader.start();
  assert.equal(calls, 3);
  assert.deepEqual(f.states, ['loading', 'retrying', 'retrying', 'ready']);
  assert.deepEqual(f.values, [{ok:true}]);
  await f.loader.start();
  assert.equal(calls, 3);
});

test('persistent failures stop after three and explicit retry can recover', async () => {
  let calls = 0, online = false;
  const f = fixture(async () => { calls++; return online ? good() : new Response('', {status:503}); });
  await f.loader.start();
  assert.equal(calls, 3);
  assert.equal(f.states.at(-1), 'failed');
  online = true;
  await f.loader.start();
  assert.equal(calls, 4);
  assert.equal(f.states.at(-1), 'ready');
});

for (const [name, response] of [
  ['client error', () => new Response('', {status:403})],
  ['malformed', () => new Response('{', {status:200})],
  ['invalid', () => new Response('{}', {status:200})],
]) {
  test(`${name} is terminal until deliberate retry`, async () => {
    let calls = 0;
    const f = fixture(async () => { calls++; return response(); });
    await f.loader.start();
    assert.equal(calls, 1);
    assert.equal(f.states.at(-1), 'invalid');
    await f.loader.start();
    assert.equal(calls, 2);
  });
}

test('timeout retries even if request ignores abort', async () => {
  let calls = 0;
  const f = fixture(() => ++calls === 1 ? new Promise(() => {}) : Promise.resolve(good()));
  await f.loader.start();
  assert.equal(calls, 2);
  assert.equal(f.states.at(-1), 'ready');
});

test('suspend prevents delayed completion and restoration starts a fresh request', async () => {
  let calls = 0;
  const held = deferred();
  const f = fixture(() => ++calls === 1 ? held.promise : Promise.resolve(good()));
  const first = f.loader.start();
  f.loader.suspend();
  const resumed = f.loader.resume();
  held.resolve(good());
  await Promise.all([first, resumed]);
  assert.equal(calls, 2);
  assert.equal(f.values.length, 1);
  assert.equal(f.states.at(-1), 'ready');
});

test('suspend cancels pending retry and repeated start does not overlap', async () => {
  let calls = 0;
  const retrying = deferred();
  const f = fixture(async () => { calls++; throw Error('offline'); }, {
    delayMs:10000,
    status: state => { f.states.push(state); if (state === 'retrying') retrying.resolve(); },
  });
  const first = f.loader.start();
  await f.loader.start();
  await retrying.promise;
  f.loader.suspend();
  await first;
  assert.equal(calls, 1);
  assert.equal(f.states.at(-1), 'retrying');
});

test('timeout covers a stalled response body and aborts that request', async () => {
  let calls = 0, firstSignal;
  const f = fixture(signal => {
    calls++;
    if (calls === 1) {
      firstSignal = signal;
      return Promise.resolve({ok:true, json:() => new Promise(() => {})});
    }
    return Promise.resolve(good());
  });
  await f.loader.start();
  assert.equal(calls, 2);
  assert.equal(firstSignal.aborted, true);
  assert.equal(f.states.at(-1), 'ready');
});

test('restoring a page does not automatically retry a finished terminal failure', async () => {
  let calls = 0;
  const f = fixture(async () => { calls++; return new Response('', {status:403}); });
  await f.loader.start();
  f.loader.suspend();
  await f.loader.resume();
  assert.equal(calls, 1);
  assert.equal(f.states.at(-1), 'invalid');
});

test('network failure while reading the response body retries', async () => {
  let calls = 0;
  const f = fixture(async () => {
    calls++;
    return calls === 1 ? {ok:true, json:async () => { throw new TypeError('connection lost'); }} : good();
  });
  await f.loader.start();
  assert.equal(calls, 2);
  assert.deepEqual(f.states, ['loading', 'retrying', 'ready']);
  assert.equal(f.values.length, 1);
});

for (const callback of ['valid', 'ready']) {
  test(`${callback} callback failure is reported without replay or unhandled rejection`, async () => {
    let calls = 0;
    const f = fixture(async () => { calls++; return good(); }, {
      [callback]: () => { throw Error('preparation failed'); },
    });
    await f.loader.start();
    assert.equal(f.states.at(-1), 'error');
    await f.loader.start();
    assert.equal(calls, 1);
  });
}
