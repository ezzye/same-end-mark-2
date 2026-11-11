import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { webcrypto } from 'node:crypto';
globalThis.crypto ??= webcrypto;
const source = '/Users/errolelliott/IdeaProjects/same-end-mark-2/.local/worktrees/same-end-adaptive-audio-20261109/apps/family-pilot/source-signature.mjs';
const built = await build({ stdin: { contents: "export * from './src/audio-archive-publication';export * from './src/live-audio-rendition-contract'", resolveDir: process.cwd(), loader: 'ts' }, bundle: true, platform: 'node', format: 'esm', write: false, plugins: [{ name: 'signature', setup(b) { b.onResolve({ filter: /source-signature\.mjs$/ }, () => ({ path: source })); } }] });
const a = await import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].contents).toString('base64'));
const group = { recordingId: 'R'.repeat(43), profile: 'aac96', epochId: 'R'.repeat(43) };
const map = { timescale: 48000, movieTimescale: 1000, editMediaTimeTicks: 0, firstPtsTicks: 0, firstCommonTicks: 0, commonTimescale: 48000 };
const init = [200, 'a'.repeat(40), 'b'.repeat(64)];
const media = (n, length = 200, duration = 48000) => [n, (n - 1) * 48000, duration, length, 'c'.repeat(39) + String(n % 10), 'd'.repeat(63) + String(n % 10)];
const desc = (t, kind) => a.expandAudioRenditionDescriptor(t, kind, 'aac96', map);
const tick = () => new Promise(r => setTimeout(r, 0));
function deferred() { let resolve; const promise = new Promise(r => resolve = r); return { promise, resolve }; }
function setup(extra = {}) {
  const proofs = [], gaps = [], commits = [];
  let current = true;
  const options = { scope: { roomId: 'room', sourceKey: 'S'.repeat(43) }, policy: { roomExpiresAtMs: 10000, forward: 'members-until-expiry' }, welcomeExpiresAtMs: 10000, key: { privateKeyMarker: true }, deletionGeneration: 0, current: () => current,
    sign: async body => ({ ...structuredClone(body), signature: 'A'.repeat(86) }), digest: async () => 'f'.repeat(64),
    commit: async (scope, record, objects) => { commits.push(structuredClone({ scope, record, objects })); return 'committed'; },
    onProof: (r, d) => proofs.push([r, d]), onGap: (...args) => gaps.push(args), ...extra };
  const queue = a.createAudioArchivePublication(options);
  const producer = () => current;
  const addInit = () => queue.submitOwnedObject(group, map, desc(init, 'init'), new Uint8Array(200).fill(1), producer);
  const add = (n, length = 200, duration = 48000) => queue.submitOwnedObject(group, map, desc(media(n, length, duration), 'media'), new Uint8Array(length).fill(n), producer);
  return { queue, proofs, gaps, commits, addInit, add, producer, stop: () => current = false };
}
test('owned snapshots, serial terminal and no private key in persistence', async () => {
  const gate = deferred(), s = setup({ sign: async body => { await gate.promise; return { ...structuredClone(body), signature: 'A'.repeat(86) }; } });
  assert.equal(s.addInit(), 'queued', JSON.stringify(s.gaps));
  const d = desc(media(1), 'media'), b = new Uint8Array(200).fill(7), g = { ...group }, m = { ...map };
  assert.equal(s.queue.submitOwnedObject(g, m, d, b, s.producer), 'queued');
  g.recordingId = 'Z'.repeat(43); m.timescale = 1; d.sequence = 9; b.fill(8);
  assert.equal(s.queue.sealTerminal(group, media(1), 'ended', s.producer), 'queued');
  gate.resolve(); await tick(); await tick();
  assert.deepEqual(s.commits.map(x => x.record.type), ['same-end-audio-archive', 'same-end-audio-archive-terminal']);
  assert.equal(s.commits[0].objects[1].bytes[0], 7); assert.equal(s.commits[0].record.media[0][0], 1);
  assert.ok(!JSON.stringify(s.commits).includes('privateKeyMarker')); assert.equal(s.proofs.length, 2);
});
test('bounded in-flight queue advances continuity even on dropped jobs', async () => {
  const gate = deferred(), s = setup({ sign: async body => { await gate.promise; return { ...body, signature: 'A'.repeat(86) }; } });
  s.addInit(); for (let n = 1; n <= 8; n++) assert.equal(s.add(n), 'queued');
  assert.equal(s.add(9), 'hole'); assert.equal(s.queue.usage().jobs, 8);
  gate.resolve(); await tick(); await tick(); assert.equal(s.add(10), 'queued'); await tick();
  assert.ok(s.gaps.some(x => x[1] === 9)); assert.equal(s.commits.at(-1).record.media[0][0], 10);
});
test('producer replacement and close fence pending work', async () => {
  for (const close of [false, true]) {
    const gate = deferred(), s = setup({ sign: async body => { await gate.promise; return { ...body, signature: 'A'.repeat(86) }; } });
    s.addInit(); s.add(1); await tick(); if (close) s.queue.close(); else s.stop(); gate.resolve(); await tick();
    assert.equal(s.commits.length, 0); assert.equal(s.proofs.length, 0); assert.ok(s.gaps.length);
  }
});
test('quota and short fragment terminal rules leave explicit gaps', async () => {
  const s = setup({ commit: async () => 'quota' }); s.addInit(); assert.equal(s.add(1, 200, 12000), 'queued');
  assert.equal(s.add(2), 'hole'); assert.equal(s.queue.sealTerminal(group, media(1, 200, 12000), 'ended', s.producer), 'queued');
  await tick(); await tick(); assert.equal(s.proofs.length, 0); assert.ok(s.gaps.some(x => x[2] === 'quota'));
});
test('policy mismatch, group conflicts, and byte pressure fail closed', () => {
  assert.throws(() => setup({ welcomeExpiresAtMs: 1 }), /policy/);
  const s = setup(); s.addInit(); assert.equal(s.add(1, 512 * 1024), 'hole');
  assert.equal(s.queue.usage().bytes, 200); assert.equal(s.queue.sealTerminal(group, null, 'ended', s.producer), 'queued');
});

test('disk completion after replacement emits a gap and no proof', async () => {
  const gate = deferred(), entered = deferred();
  const s = setup({ commit: async () => { entered.resolve(); await gate.promise; return 'committed'; } });
  s.addInit(); s.add(1); await entered.promise; s.stop(); gate.resolve(); await tick();
  assert.equal(s.proofs.length, 0); assert.ok(s.gaps.some(x => x[2] === 'stale'));
});

test('failed initial admission does not poison later retry', () => {
  const s = setup();
  let producer = false;
  const submit = () => s.queue.submitOwnedObject(group, map, desc(init, 'init'), new Uint8Array(200), () => producer);
  assert.equal(submit(), 'hole'); assert.equal(s.queue.usage().groups, 0);
  producer = true; assert.equal(submit(), 'queued'); assert.equal(s.queue.usage().groups, 1);
});
