import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const built = await build({
  stdin: {contents: `export {avcCodecForFrameRate} from './src/avc-level';
    export {programmeEncoderConfig} from './src/encoder-profile';
    export {validAvcDescription} from './src/encoder-preparation';`, resolveDir: process.cwd(), loader: 'ts'},
  bundle: true, platform: 'node', format: 'esm', write: false
});
const {avcCodecForFrameRate, programmeEncoderConfig, validAvcDescription} =
  await import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].contents).toString('base64'));

test('presets retain the builder floor and raise the 360p processing rate', () => {
  assert.equal(programmeEncoderConfig({width:1280,height:720,frameRate:30,bitrate:1800000}).codec, 'avc1.64001f');
  assert.equal(programmeEncoderConfig({width:640,height:360,frameRate:30,bitrate:700000}).codec, 'avc1.64001e');
});

test('macroblock limits use ceil dimensions and the full fractional frame rate', () => {
  // 40 × 23 macroblocks; 22.010869565... fps exactly reaches level 2.2.
  const boundary = 20250 / 920;
  assert.equal(avcCodecForFrameRate('avc1.640016',640,360,boundary), 'avc1.640016');
  assert.equal(avcCodecForFrameRate('avc1.640016',640,360,boundary + 0.00001), 'avc1.64001e');
  assert.equal(avcCodecForFrameRate('avc1.640016',639,359,30), 'avc1.64001e');
  assert.equal(avcCodecForFrameRate('avc1.64001f',640,360,1), 'avc1.64001f');
});

test('level 1.3 accepts its exact MaxMBPS and skips level 2.0 above it', () => {
  // 396 macroblocks × 30 fps is exactly 11880 macroblocks per second.
  assert.equal(avcCodecForFrameRate('avc1.64000d', 352, 288, 30), 'avc1.64000d');
  assert.equal(avcCodecForFrameRate('avc1.64000d', 352, 288, 30.00001), 'avc1.640015');
});

test('unknown levels, ambiguous profiles and invalid or excessive inputs fail closed', () => {
  for (const codec of ['avc1.640009','avc1.64000e','avc1.42500b','avc1.640c1e','avc1.4d001e','garbage'])
    assert.throws(() => avcCodecForFrameRate(codec,640,360,30));
  for (const [w,h,fps] of [[0,360,30],[640,0,30],[640,360,0],[640,360,Infinity],[640,360,NaN],[1.5,360,30],[3840,2160,10000]])
    assert.throws(() => avcCodecForFrameRate('avc1.640016',w,h,fps));
  assert.equal(avcCodecForFrameRate('avc1.424016',640,360,30), 'avc1.42401e');
});

test('higher actual AVC level remains rejected', () => {
  const header = new Uint8Array([1,100,0,31,255,225,0]);
  assert.equal(validAvcDescription(header,'avc1.64001e'), false);
  header[3] = 30;
  assert.equal(validAvcDescription(header,'avc1.64001e'), true);
});

test('Safari constrained Baseline output preserves the requested profile and level', () => {
  const header = new Uint8Array([1, 66, 0xe0, 30, 255, 225, 0]);
  for (const flags of [0x40, 0x60, 0xc0, 0xe0]) {
    header[2] = flags;
    assert.equal(validAvcDescription(header, 'avc1.42401e'), true);
  }
  for (const flags of [0, 0xa0, 0xe1, 0xf0]) {
    header[2] = flags;
    assert.equal(validAvcDescription(header, 'avc1.42401e'), false);
  }
  header[2] = 0xe0;
  header[3] = 31;
  assert.equal(validAvcDescription(header, 'avc1.42401e'), false);
});
