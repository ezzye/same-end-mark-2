// Exercise real HTMLMediaElement.buffered ranges and decoded frames across a gap.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build} from 'esbuild';
import {chromium} from 'playwright';

async function makeFragments(dir) {
  const file = join(dir, 'picture.mp4');
  execFileSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=25',
    '-t', '9', '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '25', '-keyint_min', '25',
    '-sc_threshold', '0', '-movflags', 'empty_moov+frag_keyframe+default_base_moof', file,
  ]);
  const bytes = await readFile(file);
  const initBoxes = [], fragments = [];
  let header;
  for (let offset = 0; offset < bytes.length;) {
    const size = bytes.readUInt32BE(offset);
    assert(size >= 8 && offset + size <= bytes.length);
    const type = bytes.toString('ascii', offset + 4, offset + 8);
    const box = bytes.subarray(offset, offset + size);
    if (type === 'ftyp' || type === 'moov') initBoxes.push(box);
    if (type === 'moof') header = box;
    if (type === 'mdat') {
      assert(header, 'media payload follows its fragment header');
      fragments.push(Buffer.concat([header, box]).toString('base64'));
      header = undefined;
    }
    offset += size;
  }
  const init = Buffer.concat(initBoxes);
  const avcc = init.indexOf('avcC');
  assert(avcc >= 0 && fragments.length >= 8);
  const codec = init.subarray(avcc + 5, avcc + 8).toString('hex');
  return {mime: `video/mp4; codecs="avc1.${codec}"`, init: init.toString('base64'), fragments};
}

async function runViewer({mime, init, fragments, userPause}) {
  const video = document.querySelector('video');
  const config = GapProbe.readStreamingConfig();
  config.delayLadderSeconds = [4, 5, 10, 20, 40, 80];
  config.ready.bufferFraction = 0.1;
  const viewer = GapProbe.createStreamViewer({element: video, config, device: 'laptop', bitsPerSecond: 300000});
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const snapshot = () => ({
    time: video.currentTime, paused: video.paused, frames: video.getVideoPlaybackQuality().totalVideoFrames,
    ranges: Array.from({length: video.buffered.length}, (_, i) => [video.buffered.start(i), video.buffered.end(i)]),
  });
  const append = (kind, sequence, encoded) => {
    const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    return viewer.append({
      kind, track: 'muxed', sequence, mediaStartMs: sequence < 2 ? 0 : (sequence + 3) * 1000,
      durationMs: kind === 'media' ? 1000 : 0, mime, codecConfigId: 'fixture', lengthBytes: bytes.length,
    }, bytes);
  };
  let sourceBuffer;
  const add = MediaSource.prototype.addSourceBuffer;
  MediaSource.prototype.addSourceBuffer = function(type) {
    sourceBuffer = add.call(this, type);
    return sourceBuffer;
  };
  try {
    viewer.setStreamAvailable(true);
    viewer.setCaughtUp(true);
    await append('init', 0, init);
    await append('media', 1, fragments[0]);
    for (let i = 0; i < 60 && (video.currentTime < 0.7 || !video.paused); i++) await wait(100);
    const island = snapshot();
    if (userPause) viewer.pause();
    // Shift the later fragments in native MSE. The application still receives ordered objects.
    sourceBuffer.timestampOffset = 4;
    for (let i = 1; i < fragments.length; i++) await append('media', i + 1, fragments[i]);
    const appended = snapshot();
    await wait(2500);
    return {island, appended, end: snapshot()};
  } finally {
    MediaSource.prototype.addSourceBuffer = add;
    await viewer.close();
  }
}

const dir = await mkdtemp(join(tmpdir(), 'stream-gap-'));
let browser;
try {
  const media = await makeFragments(dir);
  const bundle = await build({
    stdin: {contents: "export {createStreamViewer} from './src/stream-viewer'; export {readStreamingConfig} from './src/streaming-config'", resolveDir: process.cwd()},
    bundle: true, format: 'iife', platform: 'browser', globalName: 'GapProbe', write: false,
  });
  browser = await chromium.launch({channel: 'chrome', headless: true});
  for (const userPause of [false, true]) {
    const page = await browser.newPage();
    await page.setContent('<video muted playsinline></video><div id="room-live-player"></div>' +
      ['play', 'pause', 'sound', 'go-live'].map(id => `<button id="room-live-${id}"></button>`).join('') +
      '<div id="room-live-overlay"></div><div id="room-live-status"></div>');
    await page.addScriptTag({content: bundle.outputFiles[0].text});
    const {island, appended, end} = await page.evaluate(runViewer, {...media, userPause});
    assert(island.paused && island.time > 0.5 && island.frames > 0, 'first range played and stalled');
    assert(appended.ranges.length === 2 && appended.ranges[1][0] > island.time, 'two native buffered ranges');
    if (userPause) {
      assert(end.paused && Math.abs(end.time - island.time) < 0.1, 'explicit pause preserves position across the gap');
    } else {
      assert(end.time > appended.ranges[1][0] + 1 && end.frames > appended.frames, 'automatic playback advances into the later range');
    }
    console.log(JSON.stringify({userPause, island, appended, end}));
    await page.close();
  }
} finally {
  await browser?.close();
  await rm(dir, {recursive: true, force: true});
}
