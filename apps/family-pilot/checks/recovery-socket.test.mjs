import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundle = await build({ entryPoints: ['src/recovery-socket.ts'], bundle: true, platform: 'node', format: 'esm', write: false });
const { awaitOpenRecoverySocket } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
class Socket extends EventTarget {
  readyState = 0;
  listeners = new Map();
  closes = 0;
  addEventListener(type, fn, options) { super.addEventListener(type, fn, options); this.listeners.set(type, (this.listeners.get(type) || 0) + 1); }
  removeEventListener(type, fn, options) { super.removeEventListener(type, fn, options); this.listeners.set(type, (this.listeners.get(type) || 0) - 1); }
  close() { this.closes++; this.readyState = 3; }
  event(type, state) { if (state !== undefined) this.readyState = state; this.dispatchEvent(new Event(type)); }
  clean() { assert.deepEqual([...this.listeners.values()], [0, 0, 0]); }
}
const controller = () => new AbortController();
test('already open resolves and removes listeners', async () => {
  const s = new Socket(); s.readyState = 1;
  await awaitOpenRecoverySocket(s, controller().signal); s.clean(); assert.equal(s.closes, 0);
});
test('open resolves and ignores later stale events and abort', async () => {
  const s = new Socket(), c = controller(); const pending = awaitOpenRecoverySocket(s, c.signal);
  s.event('open', 1); await pending; s.event('error'); c.abort(); s.clean(); assert.equal(s.closes, 0);
});
test('initially closed and early close or error reject and clean up', async () => {
  for (const kind of ['initial', 'close', 'error', 'stale-open']) {
    const s = new Socket(); if (kind === 'initial') s.readyState = 3;
    const pending = awaitOpenRecoverySocket(s, controller().signal);
    if (kind === 'close' || kind === 'error') s.event(kind, 3);
    if (kind === 'stale-open') s.event('open', 3);
    await assert.rejects(pending); s.clean(); assert.equal(s.closes, 1);
  }
});
test('deadline rejects and closes', async () => {
  const s = new Socket(); await assert.rejects(awaitOpenRecoverySocket(s, controller().signal, 5), /timed out/); s.clean(); assert.equal(s.closes, 1);
});
test('abort wins before open and already aborted closes even an open socket', async () => {
  for (const already of [false, true]) {
    const s = new Socket(), c = controller(); if (already) { s.readyState = 1; c.abort(); }
    const pending = awaitOpenRecoverySocket(s, c.signal);
    if (!already) { c.abort(); s.event('open', 1); }
    await assert.rejects(pending, /aborted/); s.clean(); assert.equal(s.closes, 1);
  }
});
