import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/measure-clip-silence.mjs', import.meta.url));
test('measures all channels without downmixing and rejects undecodable or empty input', () => {
  const dir = mkdtempSync(join(tmpdir(), 'clip-silence-'));
  try {
    const anti = join(dir, 'anti phase.wav'), silent = join(dir, 'silent.wav'), empty = join(dir, 'empty.wav');
    // Opposite channels would cancel if downmixed; neither channel is silent.
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'aevalsrc=0.5*sin(2*PI*440*t)|-0.5*sin(2*PI*440*t):s=48000:d=1', '-c:a', 'pcm_s16le', anti]);
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '1', '-c:a', 'pcm_s16le', silent]);
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '0', '-c:a', 'pcm_s16le', empty]);
    const result = spawnSync(process.execPath, [script, 'anti phase.wav', 'silent.wav', 'empty.wav'], { cwd: dir, encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /\s0\.0\s+0\s+0\s+1\.0/);
    assert.match(result.stdout, /100\.0\s+1\s+1000\s+1\.0/);
    assert.match(result.stderr, /empty\.wav/);
    assert.equal(spawnSync(process.execPath, [script, 'missing.wav'], { cwd: dir, encoding: 'utf8' }).status, 1);
    assert.equal(spawnSync(process.execPath, [script], { encoding: 'utf8' }).status, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
