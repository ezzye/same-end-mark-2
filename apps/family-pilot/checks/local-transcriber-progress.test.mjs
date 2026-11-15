import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';

// Exercise the real preparation module with pinned fixture bytes, a virtual
// clock and a controllable reader. No network, browser or model is required.
const bytes = new Uint8Array(4 * 1024 * 1024).fill(37);
const digest = data => createHash('sha256').update(data).digest('hex');
const hash = digest(bytes);
let version = 0;
const tick = () => new Promise(resolve => setImmediate(resolve));

async function fixture({parts = 1, response, overallHash, holdDigestAt} = {}) {
  const all = Buffer.concat(Array.from({length: parts}, () => bytes));
  const manifest = {
    bytes: all.length,
    sha256: overallHash ?? digest(all),
    parts: Array.from({length: parts}, (_, i) => ({
      path: `/part-${i}`, bytes: bytes.length, sha256: hash,
    })),
  };
  const bundle = await build({
    entryPoints: ['src/local-transcriber.ts'],
    bundle: true, format: 'esm', platform: 'browser', write: false,
    plugins: [{
      name: 'fixture-model',
      setup(builder) {
        builder.onLoad({filter: /asr-assets\.mjs$/}, () => ({
          contents: `export const ASR_MODEL = ${JSON.stringify(manifest)}; export const ASR_RUNTIME = {};`,
          loader: 'js',
        }));
      },
    }],
  });
  const saved = new Map();
  function replace(key, value) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {configurable: true, writable: true, value});
  }
  function close() {
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }

  let now = 0, nextId = 0, digestCalls = 0;
  const timers = new Map(), requests = [], readers = [];
  replace('setTimeout', (fn, ms, ...args) => {
    const id = ++nextId;
    timers.set(id, {at: now + ms, fn: () => fn(...args)});
    return id;
  });
  replace('clearTimeout', id => timers.delete(id));
  replace('performance', {now: () => now});
  replace('crypto', {subtle: {
    async digest(algorithm, data) {
      assert.equal(algorithm, 'SHA-256');
      if (++digestCalls === holdDigestAt) return new Promise(() => {});
      return Uint8Array.from(createHash('sha256').update(new Uint8Array(data)).digest()).buffer;
    },
  }});
  replace('location', new URL('https://example.test/'));
  replace('caches', undefined);
  replace('fetch', async (path, options) => {
    requests.push({path, options});
    const state = {cancelled: false, emitted: 0};
    readers.push(state);
    const reader = {
      read: () => response(state),
      cancel() {
        state.cancelled = true;
        return new Promise(() => {});
      },
    };
    return {ok: true, body: {getReader: () => reader}};
  });

  const source = bundle.outputFiles[0].text + `\n// fixture ${++version}`;
  const module = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

  async function advance(ms) {
    const end = now + ms;
    while (true) {
      const next = [...timers.entries()]
        .filter(([, timer]) => timer.at <= end)
        .sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      const [id, timer] = next;
      now = timer.at;
      timers.delete(id);
      timer.fn();
      await tick();
    }
    now = end;
    await tick();
  }
  function start(signal) {
    const outcome = {state: 'pending'}, progress = [];
    module.prepareLocalTranscriber({
      signal, onProgress: (loaded, total) => progress.push([loaded, total]),
    }).then(
      value => Object.assign(outcome, {state: 'success', value}),
      error => Object.assign(outcome, {state: 'error', error}),
    );
    return {outcome, progress};
  }
  return {module, start, advance, requests, readers, digestCalls: () => digestCalls, time: () => now, close};
}
const later = (ms, value) => new Promise(resolve => setTimeout(() => resolve(value), ms));
function stream({interval=2500, chunkSize=262144, mutate=false, length=bytes.length, finalDelay=0, empty=false}={}) {
  return state => {
    if (empty) return later(interval, {done:false, value:new Uint8Array(0)});
    if (state.emitted >= length) return later(finalDelay, {done:true});
    const n=Math.min(chunkSize, length-state.emitted), offset=state.emitted;
    state.emitted += n;
    const value = new Uint8Array(n).fill(37);
    if (mutate && offset===0) value[0]^=1;
    return later(interval,{done:false,value});
  };
}
async function runUntil(f, run, limit, step=1000) { await tick(); while (run.outcome.state==='pending' && f.time()<limit) await f.advance(Math.min(step,limit-f.time())); }

test('steady 4 MiB download progressing for 40 seconds succeeds and reports verified size', async () => {
  const f=await fixture({response:stream()});
  try {
    const run=f.start();
    await runUntil(f,run,50000);
    assert.equal(run.outcome.state,'success',run.outcome.error?.message);
    assert.deepEqual(run.outcome.value,{modelBytes:bytes.length,fromCache:false});
    assert(f.time()>30000);
    assert.equal(f.module.localTranscriberPrepared(),true);
    assert(run.progress.some(([n])=>n>0&&n<bytes.length));
    assert.deepEqual(run.progress.at(-1),[bytes.length,bytes.length]);
    assert.equal(f.requests[0].options.redirect,'error');
    assert.equal(f.requests[0].options.credentials,'omit');
  } finally {
    f.close();
  }
});

test('zero-length chunks cannot reset the 30 second idle deadline', async () => {
  const f=await fixture({response:stream({interval:5000,empty:true})});
  try {
    const run=f.start();
    await runUntil(f,run,31000);
    assert.equal(run.outcome.state,'error');
    assert.match(run.outcome.error.message,/timed out/i);
    assert(f.readers[0].cancelled);
    assert.equal(f.module.localTranscriberPrepared(),false);
  } finally {
    f.close();
  }
});

test('drip-feeding real bytes still reaches the 120 second per-shard limit', async () => {
  const f=await fixture({response:stream({interval:20000,chunkSize:1})});
  try {
    const run=f.start();
    await runUntil(f,run,119000);
    assert.equal(run.outcome.state,'pending','real progress must survive beyond the idle limit');
    await runUntil(f,run,121000);
    assert.equal(run.outcome.state,'error');
    assert.match(run.outcome.error.message,/timed out/i);
    assert(f.readers[0].cancelled);
    assert(f.readers[0].emitted>1);
    assert.equal(f.module.localTranscriberPrepared(),false);
  } finally {
    f.close();
  }
});

for(const [label,config,pattern] of [
  ['short body',{interval:1,length:bytes.length-1},/incomplete/i],
  ['oversized body',{interval:1,length:bytes.length+1},/size limit/i],
  ['tampered body',{interval:1,mutate:true},/integrity/i],
]) test(`${label} never prepares the model`,async()=>{
  const f=await fixture({response:stream(config)});
  try {
    const run=f.start();
    await runUntil(f,run,5000,100);
    assert.equal(run.outcome.state,'error');
    assert.match(run.outcome.error.message,pattern);
    assert.equal(f.module.localTranscriberPrepared(),false);
  } finally {
    f.close();
  }
});

test('a correctly sized body with a wrong overall digest is rejected',async()=>{
  const f=await fixture({overallHash:'0'.repeat(64),response:stream({interval:1})});
  try {
    const run=f.start();
    await runUntil(f,run,5000,100);
    assert.equal(run.outcome.state,'error');
    assert.match(run.outcome.error.message,/integrity/i);
    assert.equal(f.module.localTranscriberPrepared(),false);
  } finally {
    f.close();
  }
});

test('a stalled final end-of-stream read is idle even after all bytes arrived',async()=>{
  const f=await fixture({response:stream({interval:1,finalDelay:60000})});
  try {
    const run=f.start();
    await tick();
    await f.advance(1000);
    assert.equal(f.readers[0].emitted,bytes.length);
    assert.equal(run.outcome.state,'pending');
    await runUntil(f,run,31000);
    assert.equal(run.outcome.state,'error');
    assert.match(run.outcome.error.message,/timed out/i);
    assert(f.readers[0].cancelled);
    assert.equal(f.module.localTranscriberPrepared(),false);
  } finally {
    f.close();
  }
});

test('abort while waiting for end-of-stream cancels reader and never prepares',async()=>{
  const f=await fixture({response:stream({interval:1,finalDelay:60000})});
  try {
    const abort=new AbortController(),run=f.start(abort.signal);
    await tick();
    await f.advance(1000);
    assert.equal(f.readers[0].emitted,bytes.length);
    assert.equal(run.outcome.state,'pending');
    abort.abort();
    await tick();
    assert.equal(run.outcome.state,'error');
    assert.equal(run.outcome.error.name,'AbortError');
    assert(f.readers[0].cancelled);
    assert.equal(f.module.localTranscriberPrepared(),false);
  } finally {
    f.close();
  }
});

test('whole network preparation is bounded at ten minutes across shards',async()=>{
  // Every part individually finishes under 120 s and has steady progress.
  const f=await fixture({parts:7,response:stream({interval:6250,chunkSize:262144})});
  try {
    const run=f.start();
    await runUntil(f,run,599000);
    assert.equal(run.outcome.state,'pending','individual transfers must remain active');
    assert(f.readers.length >= 6, 'five shards should have completed');
    await runUntil(f,run,601000);
    assert.equal(run.outcome.state,'error');
    assert.match(run.outcome.error.message,/timed out/i);
    assert(f.readers.at(-1).cancelled);
    assert.equal(f.module.localTranscriberPrepared(),false);
  } finally {
    f.close();
  }
});


test('stalled final digest cannot exceed the ten minute preparation deadline', async () => {
  const f = await fixture({response:stream({interval:1}), holdDigestAt:2});
  try {
    const run = f.start();
    await runUntil(f, run, 1000, 100);
    assert.equal(f.digestCalls(), 2);
    assert.equal(run.outcome.state, 'pending');
    await runUntil(f, run, 601000);
    assert.equal(run.outcome.state, 'error');
    assert.match(run.outcome.error.message, /timed out/i);
    assert.equal(f.module.localTranscriberPrepared(), false);
  } finally {
    f.close();
  }
});

test('cancellation interrupts a stalled final digest without preparing', async () => {
  const f = await fixture({response:stream({interval:1}), holdDigestAt:2});
  try {
    const abort = new AbortController();
    const run = f.start(abort.signal);
    await runUntil(f, run, 1000, 100);
    assert.equal(f.digestCalls(), 2);
    assert.equal(run.outcome.state, 'pending');
    abort.abort();
    await tick();
    assert.equal(run.outcome.state, 'error');
    assert.equal(run.outcome.error.name, 'AbortError');
    assert.equal(f.module.localTranscriberPrepared(), false);
  } finally {
    f.close();
  }
});
