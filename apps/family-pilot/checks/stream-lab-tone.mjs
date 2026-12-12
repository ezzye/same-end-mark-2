// Only the synthetic programme lab supplies the module below, at the disposable loopback origin.
// Measure programme PCM, not the browser's volume control or its decoded-byte counter.
export const programmeToneWorkletPath = '/__sameend_lab_tone__.js';
export const programmeToneWorklet = `
class SameEndProgrammeTone extends AudioWorkletProcessor {
  constructor() {
    super();
    this.length = Math.round(sampleRate / 10);
    this.count = this.square = this.cosine = this.sine = 0;
    this.cos = Float32Array.from({length: this.length}, (_, n) => Math.cos(n * 2 * Math.PI * 440 / sampleRate));
    this.sin = Float32Array.from({length: this.length}, (_, n) => Math.sin(n * 2 * Math.PI * 440 / sampleRate));
  }
  process(inputs, outputs) {
    const output = outputs[0];
    const input = inputs[0];
    if (!output?.[0]) return true;
    for (let ch = 0; ch < output.length; ch++) {
      if (input?.[ch]) output[ch].set(input[ch]);
    }
    for (let n = 0; n < output[0].length; n++) {
      const value = input?.[0]?.[n] ?? 0;
      this.square += value * value;
      this.cosine += value * this.cos[this.count];
      this.sine += value * this.sin[this.count];
      if (++this.count === this.length) {
        const rms = Math.sqrt(this.square / this.length);
        const toneAmplitude = 2 * Math.hypot(this.cosine, this.sine) / this.length;
        this.port.postMessage({endSeconds: (currentFrame + n + 1) / sampleRate, rms, toneAmplitude});
        this.count = this.square = this.cosine = this.sine = 0;
      }
    }
    return true;
  }
}
registerProcessor('sameend-programme-tone', SameEndProgrammeTone);
`;

// Chromium fetches AudioWorklet modules outside the page request interception.
// Serve this diagnostic-only script at the same origin as the isolated room.
export function serveProgrammeToneWorklet(server) {
  const [serveRoom, ...others] = server.listeners('request');
  if (!serveRoom || others.length) throw new Error('Expected one loopback room HTTP handler');
  server.removeListener('request', serveRoom);
  server.on('request', function (request, response) {
    if (request.method === 'GET' && request.url === programmeToneWorkletPath &&
        request.socket.localAddress === '127.0.0.1' && request.socket.remoteAddress === '127.0.0.1') {
      response.writeHead(200, {
        'Content-Type': 'text/javascript; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      });
      response.end(programmeToneWorklet);
      return;
    }
    return serveRoom.call(this, request, response);
  });
}

// Playwright serialises this function into the participant tab. The host probe
// listens to the actual display stream. Each viewer probe follows its normal
// sound button click during moving playback. No PCM is saved.
export function installToneProbe({capture, path}) {
  const state = window.__labProgrammeTone = {windows: [], error: null};
  let started = false;
  async function observe(input) {
    if (started) return;
    started = true;
    let context;
    const fail = error => {
      state.error = String(error);
      if (context && context.state !== 'closed') void context.close().catch(() => {});
    };
    try {
      context = new AudioContext();
      const [media] = await Promise.all([input, context.resume(), context.audioWorklet.addModule(path)]);
      if (capture && !media.getAudioTracks().length) throw Error('No shared tab audio track');
      const source = capture ? context.createMediaStreamSource(media) : context.createMediaElementSource(media);
      const meter = new AudioWorkletNode(context, 'sameend-programme-tone');
      meter.onprocessorerror = () => fail('Programme tone processor failed');
      const gain = context.createGain();
      // Do not play an extra copy of the captured tab back to the host.
      gain.gain.value = capture ? 0 : 1;
      source.connect(meter).connect(gain).connect(context.destination);
      meter.port.onmessage = ({data}) => {
        const {endSeconds, rms, toneAmplitude} = data;
        if (rms >= 0.00025 && toneAmplitude >= Math.max(0.0003, rms * 0.65)) {
          const last = state.windows.at(-1);
          if (last && Math.abs(endSeconds - last.endSeconds - 0.1) > 1e-5) state.windows = [];
          state.windows.push({endSeconds, rms, toneAmplitude});
          if (state.windows.length === 4) {
            meter.port.onmessage = null;
            if (capture) void context.close().catch(() => {});
          }
        } else state.windows = [];
      };
    } catch (error) { fail(error); }
  }
  if (capture) {
    const devices = navigator.mediaDevices;
    const native = devices.getDisplayMedia;
    devices.getDisplayMedia = function (...args) {
      const pending = Reflect.apply(native, this, args);
      void observe(pending);
      return pending;
    };
  } else {
    document.addEventListener('click', event => {
      if (event.isTrusted && event.target.closest?.('#room-live-sound')) {
        void observe(document.getElementById('room-live-video'));
      }
    }, true);
  }
}

export async function checkViewerSound(page, role) {
  const player = page.locator('#room-live-video');
  const soundButton = page.locator('#room-live-sound');
  const before = await player.evaluate(v => v.muted && !v.paused ? v.webkitAudioDecodedByteCount : null);
  if (!Number.isFinite(before)) throw Error(role + ' must be playing and muted before the sound check');
  await soundButton.click();
  try {
    await page.waitForFunction(n => {
      const v = document.getElementById('room-live-video');
      const proof = window.__labProgrammeTone;
      if (proof?.error) throw Error(proof.error);
      return v && !v.muted && v.volume > 0 && !v.paused &&
        v.webkitAudioDecodedByteCount > n + 1000 && proof?.windows.length === 4;
    }, before, {timeout: 15000});
    const after = await player.evaluate(v => v.webkitAudioDecodedByteCount);
    return {additionalDecodedAudioBytes: after - before,
      windows: await page.evaluate(() => window.__labProgrammeTone.windows)};
  } catch (error) {
    throw Error(role + ' did not verify the playing 440 Hz programme tone. ' + error.message, {cause: error});
  } finally {
    if (!await player.evaluate(v => v.muted)) await soundButton.click();
    if (!await player.evaluate(v => v.muted)) throw Error(role + ' could not be muted again');
  }
}

// Wait for the joined viewers' initial pictures before clicking any sound buttons.
// Once started, each viewer gets its own window. Sampling, network cuts and the
// other viewers' checks must continue while a tab is verifying its signal.
export function observeViewerSound(sound, verify = checkViewerSound) {
  const started = new Set(), tasks = [];
  const checks = sound.checks = {};
  return {
    sample(second, pages, people) {
      const roles = Object.keys(pages).filter(role => role !== 'sharer');
      const ready = [];
      for (const role of roles) {
        const samples = people[role].samples;
        const now = samples.at(-1), prior = samples.at(-2);
        if (now?.second !== second || prior?.second !== second - 1 || now.paused !== false ||
            !(now.time > prior.time && now.frames > prior.frames) || now.breakMode !== 'picture') continue;
        started.add(role);
        if (!checks[role] && prior.paused === false && now.muted === true) ready.push(role);
      }
      if (!roles.every(role => started.has(role))) return;
      for (const role of ready) {
        const record = checks[role] = {second};
        tasks.push((async () => {
          try {
            const proof = await verify(pages[role], role);
            record.additionalDecodedAudioBytes = proof.additionalDecodedAudioBytes;
            sound.programmeTone.viewers[role] = proof.windows;
          } catch (error) {
            record.error = String(error.message ?? error).split('\n')[0].slice(0, 180);
          }
        })());
      }
    },
    async finish(roles) {
      await Promise.all(tasks);
      const failures = [];
      for (const role of roles) {
        const record = checks[role] ??= {error:'no muted, moving picture window for the sound check'};
        if (record.error) failures.push(role + ': ' + record.error);
      }
      if (failures.length) throw Error(failures.join(' | '));
      sound.additionalDecodedAudioBytes = Math.min(...roles.map(role => checks[role].additionalDecodedAudioBytes));
    },
  };
}
