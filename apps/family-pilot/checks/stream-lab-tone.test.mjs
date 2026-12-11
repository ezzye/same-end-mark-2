import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
import {readFile} from 'node:fs/promises';
import {checkViewerSound, observeViewerSound, installToneProbe, programmeToneWorklet, programmeToneWorkletPath as path, serveProgrammeToneWorklet} from './stream-lab-tone.mjs';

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
  assert.match(harness, /soundProbe\?\.sample\(second/);
  assert.match(harness, /await soundProbe\.finish\(activeViewers\)/);
});

const moving = second => ({second, frames:second * 25, time:second, muted:true, paused:false, breakMode:'picture'});
const evidence = {windows: frames(48000, 440), additionalDecodedAudioBytes: 4200};

test('measure on moving picture after startup, without blocking sampling or losing a later pause', async () => {
  const calls = [], pending = {};
  const pages = {a:{}, b:{}}, people = {a:{samples:[]}, b:{samples:[]}};
  const sound = {programmeTone:{viewers:{}}};
  const probe = observeViewerSound(sound, (page, id) => {
    assert.equal(page, pages[id]);
    calls.push(id);
    return new Promise(resolve => {pending[id] = resolve});
  });
  for (let second = 0; second < 120; second++) {
    people.a.samples.push({...moving(second), paused:second >= 46 && second < 56 || second >= 118});
    people.b.samples.push({...moving(second), paused:second < 47});
    probe.sample(second, pages, people);
    if (second === 46) assert.deepEqual(calls, []);
    if (second === 51) assert.deepEqual(calls, ['b']);
  }
  assert.deepEqual(calls, ['b', 'a']);
  pending.a(evidence);
  pending.b(evidence);
  await probe.finish(['a','b']);
  assert.equal(sound.checks.a.second, 57);
  assert.equal(sound.checks.b.second, 48);
  assert.equal(sound.checks.a.additionalDecodedAudioBytes, 4200);
  assert.deepEqual(sound.programmeTone.viewers, {a:evidence.windows, b:evidence.windows});
  assert.equal(people.a.samples.length, 120);
  assert.equal(people.a.samples.at(-1).paused, true);
});

test('one failed viewer never erases a successful proof or causes another click attempt', async () => {
  const sound = {programmeTone:{viewers:{}, capture:evidence.windows}};
  const pages = {a:{}, b:{}}, people = {a:{samples:[]}, b:{samples:[]}};
  let clicks = 0;
  const probe = observeViewerSound(sound, async (_, id) => {
    clicks++;
    if (id === 'a') throw Error('no tone');
    return evidence;
  });
  for (let second = 0; second < 10; second++) {
    for (const person of Object.values(people)) person.samples.push(moving(second));
    probe.sample(second, pages, people);
  }
  await assert.rejects(probe.finish(['a','b']), /a.*no tone/);
  assert.equal(clicks, 2);
  assert.equal(sound.checks.a.error, 'no tone');
  assert.deepEqual(sound.programmeTone.viewers, {b:evidence.windows});
  assert.deepEqual(sound.programmeTone.capture, evidence.windows);
});

test('no sound credit for missing motion, a muted-state error or fallback', async () => {
  for (const defect of [{paused:true}, {time:0}, {frames:0}, {muted:false}, {breakMode:'sound'}]) {
    const sound = {programmeTone:{viewers:{}}};
    const probe = observeViewerSound(sound, () => assert.fail('unexpected click'));
    probe.sample(1, {a:{}}, {a:{samples:[moving(0), {...moving(1), ...defect}]}});
    await assert.rejects(probe.finish(['a']), /a.*moving/);
    assert.deepEqual(sound.programmeTone.viewers, {});
  }
});

test('the sound button must unmute, verify the tone and new bytes, then mute even after failure', async () => {
  for (const defect of ['none','silent','no bytes','cannot mute','paused','unmuted']) {
    let clicks = 0;
    const v = {muted:defect !== 'unmuted', paused:defect === 'paused', volume:1, webkitAudioDecodedByteCount:45};
    const scope = {document:{getElementById: () => v},
      window:{__labProgrammeTone:{windows:defect === 'silent' ? [] : evidence.windows}}};
    const page = {
      locator: key => key === '#room-live-video' ? {evaluate: fn => fn(v)} : {
        click() { if (++clicks === 1 || defect !== 'cannot mute') v.muted = !v.muted },
      },
      waitForFunction(fn, n) {
        v.webkitAudioDecodedByteCount += defect === 'no bytes' ? 1000 : 4200;
        if (!runInNewContext('(' + fn + ')(' + n + ')', scope)) throw Error('timeout');
      },
      evaluate: fn => runInNewContext('(' + fn + ')()', scope),
    };
    const proof = checkViewerSound(page, 'viewer');
    if (defect === 'none') assert.deepEqual(await proof, evidence);
    else await assert.rejects(proof, /viewer/);
    assert.equal(clicks, ['paused','unmuted'].includes(defect) ? 0 : 2);
    if (!['cannot mute','unmuted'].includes(defect)) assert.equal(v.muted, true);
  }
});

test('a viewer joining at second 60 needs its own motion and sound proof', async () => {
  const sound = {programmeTone:{viewers:{}}}, pages = {sharer:{}, a:{}};
  const people = {a:{samples:[]}, b:{samples:[]}};
  const calls = [];
  const probe = observeViewerSound(sound, async (_, id) => {calls.push(id); return evidence});
  for (let second = 0; second < 120; second++) {
    people.a.samples.push(moving(second));
    if (second === 60) pages.b = {};
    if (second >= 60) people.b.samples.push({...moving(second), paused:second < 81});
    probe.sample(second, pages, people);
  }
  await probe.finish(['a', 'b']);
  assert.deepEqual(calls, ['a','b']);
  assert.equal(sound.checks.b.second, 82);
});
