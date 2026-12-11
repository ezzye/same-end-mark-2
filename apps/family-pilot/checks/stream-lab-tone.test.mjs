import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
import {readFile} from 'node:fs/promises';
import {installToneProbe, programmeToneWorklet, programmeToneWorkletPath as path, serveProgrammeToneWorklet} from './stream-lab-tone.mjs';

function frames(sampleRate, frequency, amplitude = 0.02) {
  const windows = [];
  let Processor;
  const scope = {
    sampleRate, currentFrame: 0,
    AudioWorkletProcessor: class {port = {postMessage: data => windows.push(data)}},
    registerProcessor(name, fn) {
      assert.equal(name, 'sameend-programme-tone');
      Processor = fn;
    },
  };
  runInNewContext(programmeToneWorklet, scope);
  const processor = new Processor();
  for (; scope.currentFrame < sampleRate * 0.4; scope.currentFrame += 128) {
    const input = Float32Array.from({length:128}, (_, n) =>
      amplitude * Math.sin(2 * Math.PI * (scope.currentFrame + n) * frequency / sampleRate));
    const output = new Float32Array(128);
    assert(processor.process([[input]], [[output]]));
    assert.deepEqual(output, input);
  }
  return windows;
}

async function observe(capture) {
  let meter, click;
  const track = {getAudioTracks: () => [{}]}, video = {};
  const stream = Promise.resolve(track);
  const scope = {
    window: {}, document: {getElementById: () => video, addEventListener: (_, f) => {click = f}},
    navigator: {mediaDevices: {getDisplayMedia: () => stream}},
    AudioContext: class {
      resume() {}
      close() { return Promise.resolve(); }
      audioWorklet = {addModule(url) {assert.equal(url, path)}};
      createGain() {return {gain:{},connect() {}}}
      createMediaStreamSource(m) {assert.equal(m, track); return {connect: node => node}}
      createMediaElementSource(m) {assert.equal(m, video); return {connect: node => node}}
    },
    AudioWorkletNode: class {
      constructor() {this.port = {}; meter = this}
      connect(node) {assert.equal(node.gain.value, capture ? 0 : 1); return node}
    },
  };
  runInNewContext('(' + installToneProbe.toString() + ')({capture:' + capture + ',path:' + JSON.stringify(path) + '})', scope);
  if (capture) assert.equal(scope.navigator.mediaDevices.getDisplayMedia(), stream);
  else {
    click({isTrusted: false, target: {closest: () => true}});
    assert.equal(meter, undefined);
    click({isTrusted: true, target: {closest: selector => selector === '#room-live-sound'}});
  }
  await new Promise(resolve => setImmediate(resolve));
  return {signal: data => meter.port.onmessage?.({data}), state: scope.window.__labProgrammeTone};
}

for (const capture of [true, false]) {
  for (const rate of [44100, 48000]) {
    test((capture ? 'captured tab' : 'playing viewer') + ' needs contiguous 440 Hz PCM at ' + rate, async () => {
      const {signal, state} = await observe(capture);
      for (const bad of [frames(rate, 0), frames(rate, 440, 0.00001), frames(rate, 880)]) {
        bad.forEach(signal);
        assert.equal(state.windows.length, 0);
      }
      const good = frames(rate, 440);
      assert.deepEqual(good.map(w => w.endSeconds), [0.1, 0.2, 0.3, 0.4]);
      good.slice(0,3).forEach(signal);
      assert.equal(state.windows.length, 3);
      signal({...good[3], endSeconds:0.5});
      assert.equal(state.windows.length, 1);
      good.forEach(signal);
      assert.equal(state.windows.length, 4);
      assert.equal(state.error, null);
      assert.equal(state.windows[0].endSeconds, 0.1);
    });
  }
}

test('the observer module is only served to the loopback test browser', () => {
  const server = new EventEmitter();
  let passed = 0;
  server.on('request', () => passed++);
  serveProgrammeToneWorklet(server);
  let body;
  function request(method, url, remoteAddress) {
    server.emit('request', {url, method, socket:{localAddress:'127.0.0.1', remoteAddress}}, {
      writeHead(code, headers) {assert.equal(code, 200); assert.equal(headers['Cache-Control'], 'no-store')},
      end(data) {body = data},
    });
  }
  request('POST', path, '127.0.0.1');
  request('GET', '/', '127.0.0.1');
  request('GET', path, '192.0.2.1');
  assert.equal(passed, 3);
  assert.equal(body, undefined);
  request('GET', path, '127.0.0.1');
  assert.equal(body, programmeToneWorklet);
});

test('the real harness removes the default mute flag in sound rooms and checks every viewer', async () => {
  const harness = await readFile(new URL('./stream-lab.mjs', import.meta.url), 'utf8');
  assert.match(harness, /withSound \? \{ignoreDefaultArgs: \['--mute-audio'\]\}/);
  assert.match(harness, /activeViewers\.map\(async id => \[id, await checkViewerSound/);
});
