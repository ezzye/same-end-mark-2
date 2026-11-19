// Measure near-silence in decoded audio, not its cause. Requires ffprobe and ffmpeg.
// Usage: node scripts/measure-clip-silence.mjs clip1.mp4 [clip2.mp4 ...]
import { execFileSync, spawn } from 'node:child_process';
import { statSync } from 'node:fs';
import { resolve } from 'node:path';

// A frame qualifies only when every channel is within this signed 16-bit amplitude.
const NEAR_SILENCE_AMPLITUDE = 2;
const MIN_NEAR_SILENCE_SECONDS = 0.005;

async function measure(file) {
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0',
    '-show_entries', 'stream=sample_rate,channels', '-of', 'json', file], { encoding: 'utf8' }));
  const { sample_rate: rateText, channels } = probe.streams?.[0] ?? {};
  const rate = Number(rateText);
  if (!Number.isInteger(rate) || rate <= 0 || !Number.isInteger(channels) || channels <= 0) {
    throw new Error('No audio stream with a valid sample rate and channel count');
  }
  const child = spawn('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:a:0', '-f', 's16le', '-acodec', 'pcm_s16le', 'pipe:1']);
  let errorText = '', launchError;
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', data => { errorText = (errorText + data).slice(-2048); });
  const exit = new Promise(done => {
    child.once('error', error => { launchError = error; });
    child.once('close', code => done(code));
  });
  const frameBytes = channels * 2, minimum = Math.ceil(rate * MIN_NEAR_SILENCE_SECONDS);
  let remainder = Buffer.alloc(0), frames = 0, run = 0, near = 0, holes = 0, longest = 0;
  const closeRun = () => {
    if (run >= minimum) { near += run; holes++; longest = Math.max(longest, run); }
    run = 0;
  };
  for await (const chunk of child.stdout) {
    const data = remainder.length ? Buffer.concat([remainder, chunk]) : chunk;
    const end = data.length - data.length % frameBytes;
    for (let offset = 0; offset < end; offset += frameBytes) {
      let quiet = true;
      for (let channel = 0; channel < channels; channel++) {
        if (Math.abs(data.readInt16LE(offset + channel * 2)) > NEAR_SILENCE_AMPLITUDE) { quiet = false; break; }
      }
      if (quiet) run++; else closeRun();
      frames++;
    }
    remainder = data.subarray(end);
  }
  const code = await exit;
  if (launchError) throw launchError;
  if (code !== 0) throw new Error(`ffmpeg failed (${code}): ${errorText.trim()}`);
  if (remainder.length || !frames) throw new Error('Decoded audio is empty or ends in an incomplete frame');
  closeRun();
  return { percent: 100 * near / frames, holes, longestMs: 1000 * longest / rate, seconds: frames / rate };
}

const files = process.argv.slice(2);
if (!files.length) {
  console.error('Give one or more clip files.');
  process.exitCode = 2;
} else {
  console.log(`Near-silence: all channels |s16| <= ${NEAR_SILENCE_AMPLITUDE} for >= ${MIN_NEAR_SILENCE_SECONDS * 1000} ms; not proof of lost sound.`);
  console.log('near%  spans  longest_ms  seconds  file_mtime_utc    file');
  for (const name of files) {
    try {
      const file = resolve(name);
      const saved = statSync(file).mtime.toISOString().slice(0, 16);
      const result = await measure(file);
      console.log(`${result.percent.toFixed(1).padStart(5)}  ${String(result.holes).padStart(5)}  ${String(Math.round(result.longestMs)).padStart(10)}  ${result.seconds.toFixed(1).padStart(7)}  ${saved}  ${name}`);
    } catch (error) {
      console.error(`${name}: ${error.message}`);
      process.exitCode = 1;
    }
  }
}
