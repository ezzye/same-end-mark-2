// Exercises the installed, patched MediaBunny class with fake native capture and encoder gates.
// The old class is derived in memory from the same ESM by undoing only the two capture edits.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve, dirname} from 'node:path';

const modulePath = resolve('node_modules/mediabunny/dist/modules/src/media-source.js');
const source = await readFile(modulePath, 'utf8');
const encodePatch = 'return this._encoder.add(audioSample, true)';
const processorPatch = 'const processor = new MediaStreamTrackProcessor({ track: this._track, maxBufferSize: 3000 });';
assert.equal(source.split(encodePatch).length, 2, 'run postinstall first');
assert.equal(source.split(processorPatch).length, 2, 'run postinstall first');
async function loadClass(old) {
  let code = old ? source.replace(encodePatch, 'void this._encoder.add(audioSample, true)')
    .replace(processorPatch, 'const processor = new MediaStreamTrackProcessor({ track: this._track });') : source;
  code = code.replace(/(from\s+['"])(\.{1,2}\/[^'"]+)(['"])/g,
    (_, before, specifier, after) => before + pathToFileURL(resolve(dirname(modulePath), specifier)).href + after);
  return (await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))).MediaStreamAudioTrackSource;
}
const Current = await loadClass(false);
const Previous = await loadClass(true);
const saved = new Map();
function install(name, value) {
  if (!saved.has(name)) saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, {value, writable: true, configurable: true});
}
function restore() {
  for (const [name, descriptor] of saved) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
  }
  saved.clear();
}
const tick = () => new Promise(resolve => setImmediate(resolve));
async function until(predicate) {
  for (let i = 0; i < 100; i++) { if (predicate()) return; await tick(); }
  assert.fail('expected event did not occur');
}
class Track { constructor() { this.kind = 'audio'; } getSettings() { return {sampleRate: 48000}; } }
class Data {
  constructor(index) { this.format = 'f32'; this.sampleRate = 48000; this.numberOfFrames = 128;
    this.numberOfChannels = 1; this.timestamp = index * 128 / 48000 * 1e6; this.closed = false; }
  close() { this.closed = true; }
}
function setup(Class, count = 20) {
  const samples = Array.from({length: count}, (_, i) => new Data(i));
  let processor, next = 0, cancelled = false, active = 0, maxActive = 0;
  const pending = [], accepted = [], closed = [];
  install('MediaStreamTrack', Track); install('AudioData', Data);
  install('MediaStreamTrackProcessor', class {
    constructor(options) { this.options = options; processor = this;
      this.readable = new ReadableStream({
        pull(controller) { if (next < samples.length) controller.enqueue(samples[next++]); else controller.close(); },
        cancel() { cancelled = true; },
      }, {highWaterMark: 0});
    }
  });
  const track = new Track();
  const instance = new Class(track, {codec: 'aac', bitrate: 96000}, {timestampBase: 'zero'});
  const error = instance.errorPromise; error.catch(() => {});
  instance._encoder.getQueueSize = () => active;
  instance._encoder.add = (sample, owned) => {
    assert.equal(owned, true); active++; maxActive = Math.max(maxActive, active);
    accepted.push(sample.timestamp);
    return new Promise((resolve, reject) => pending.push({resolve, reject, sample})).finally(() => {
      active--; sample.close();
    });
  };
  instance._encoder.flushAndClose = async force => {
    closed.push(force); for (const item of pending.splice(0)) item.resolve();
  };
  return {instance, error, track, samples, pending, accepted, closed,
    get processor() {return processor;}, get cancelled() {return cancelled;}, get maxActive() {return maxActive;}};
}

test('real source propagates backpressure; previous source overruns its eight-item guard', async () => {
  try {
    for (const [Class, expected] of [[Current, 1], [Previous, 8]]) {
      const f = setup(Class); await f.instance._start();
      await until(() => f.accepted.length === expected);
      for (let i = 0; i < 10; i++) await tick();
      assert.equal(f.accepted.length, expected);
      assert.equal(f.maxActive, expected);
      assert.equal(f.processor.options.track, f.track);
      assert.equal(f.processor.options.maxBufferSize, Class === Current ? 3000 : undefined);
      if (Class === Previous) assert.ok(f.samples.slice(8).every(sample => sample.closed));
      await f.instance._flushAndClose(true);
      assert.deepEqual(f.closed, [true]);
      await until(() => f.cancelled || Class === Previous);
      assert.ok(f.samples.slice(0, expected).every(sample => sample.closed));
    }
  } finally { restore(); }
});

test('releasing the blocked encoder continues in order', async () => {
  try {
    const f = setup(Current, 3); await f.instance._start(); await until(() => f.pending.length === 1);
    f.pending.shift().resolve(); await until(() => f.pending.length === 1);
    f.pending.shift().resolve(); await until(() => f.pending.length === 1);
    assert.equal(f.accepted.length, 3); assert.ok(f.accepted[2] > f.accepted[1]);
    f.pending.shift().resolve(); await tick(); await f.instance._flushAndClose(false);
    assert.ok(f.samples.every(sample => sample.closed)); assert.deepEqual(f.closed, [false]);
  } finally { restore(); }
});

test('pause closes incoming samples and resume restores the state', async () => {
  try {
    const f = setup(Current, 1); f.instance.pause(); await f.instance._start();
    await until(() => f.samples[0].closed); assert.equal(f.accepted.length, 0);
    f.instance.resume(); assert.equal(f.instance.paused, false);
    await f.instance._flushAndClose(false);
  } finally { restore(); }
});

test('encoder rejection reaches the error promise and stops the producer', async () => {
  try {
    const f = setup(Current); await f.instance._start(); await until(() => f.pending.length === 1);
    const failure = new Error('encoder rejected'); f.pending.shift().reject(failure);
    await assert.rejects(f.error, error => error === failure);
    await until(() => f.cancelled); await f.instance._flushAndClose(true);
    assert.equal(f.accepted.length, 1); assert.ok(f.samples[0].closed);
  } finally { restore(); }
});

test('defensive encoder queue limit closes the sample without accepting it', async () => {
  try {
    const f = setup(Current, 1); f.instance._encoder.getQueueSize = () => 8;
    await f.instance._start(); await until(() => f.samples[0].closed);
    assert.equal(f.accepted.length, 0); await f.instance._flushAndClose(false);
  } finally { restore(); }
});

test('AudioContext fallback retains overload guard and disconnects on stop', async () => {
  try {
    const f = setup(Current, 0);
    install('MediaStreamTrackProcessor', undefined);
    let node, context;
    class Buffer {
      constructor() { this.numberOfChannels = 1; this.sampleRate = 48000; this.length = 128; this.duration = 128 / 48000; }
      copyFromChannel(target) { target.fill(0.25); }
    }
    install('AudioBuffer', Buffer);
    install('MediaStream', class { constructor(tracks) { this.tracks = tracks; } });
    install('window', {AudioContext: class {
      constructor() { context = this; this.state = 'running'; this.destination = {}; }
      createMediaStreamSource() { return {connect() {}}; }
      createScriptProcessor() { node = {connect() {}, disconnect() { node.disconnected = true; }}; return node; }
      async suspend() { this.suspended = true; }
    }});
    await f.instance._start();
    for (let i = 0; i < 10; i++) node.onaudioprocess({inputBuffer: new Buffer()});
    assert.equal(f.accepted.length, 8); assert.equal(f.maxActive, 8);
    await f.instance._flushAndClose(false);
    assert.equal(node.disconnected, true); assert.equal(context.suspended, true);
    assert.deepEqual(f.closed, [false]);
  } finally { restore(); }
});

test('close with a held write returns but capture cancellation waits for the write to settle', async () => {
  try {
    const f = setup(Current); f.instance._encoder.flushAndClose = async force => { f.closed.push(force); };
    await f.instance._start(); await until(() => f.pending.length === 1);
    await f.instance._flushAndClose(true);
    for (let i = 0; i < 3; i++) await tick();
    assert.equal(f.cancelled, false);
    assert.equal(f.samples[0].closed, false);
    f.pending.shift().resolve();
    await until(() => f.cancelled);
    assert.equal(f.samples[0].closed, true);
    assert.deepEqual(f.closed, [true]);
  } finally { restore(); }
});
