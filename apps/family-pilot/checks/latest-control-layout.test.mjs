import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const bundle = await build({
  stdin: {
    contents: "export {latestObstacles,latestPlacement} from './src/latest-control-layout'",
    resolveDir: process.cwd(),
    sourcefile: 'latest-control-layout-test.ts',
    loader: 'ts',
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const {latestObstacles, latestPlacement} = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
);

const box = (left, top, right, bottom) => ({left, top, right, bottom});
const viewport = {
  innerWidth: 390,
  innerHeight: 844,
  getComputedStyle: element => element.style,
};
function element(rect, {text = '', tag = 'div', children = [], style = {}} = {}) {
  return {
    rect,
    children,
    childNodes: text ? [{nodeType: 3, textContent: text}] : [],
    textContent: text,
    style: {display: 'block', visibility: 'visible', opacity: '1', ...style},
    reads: 0,
    getBoundingClientRect() { this.reads++; return this.rect; },
    matches() { return ['button', 'input', 'textarea', 'select', 'a', 'summary', 'img', 'video', 'audio'].includes(tag); },
  };
}
const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const buttonRect = (placement, width, height) => ({
  left: placement.left,
  right: placement.left + width,
  top: viewport.innerHeight - placement.bottom - height,
  bottom: viewport.innerHeight - placement.bottom,
});

test('measures visible text, labels, timestamps, media and focused controls once, with duplicate boxes removed', () => {
  const span = element(box(40, 100, 150, 120), {text: 'A passage', tag: 'span'});
  const time = element(box(40, 130, 100, 145), {text: '03:21', tag: 'time'});
  const label = element(box(40, 150, 170, 170), {text: 'Audio excerpt timing', tag: 'label'});
  const chat = element(box(40, 180, 180, 210), {text: 'Message body', tag: 'span'});
  const caption = element(box(40, 220, 180, 250), {text: 'Caption', tag: 'p'});
  const image = element(box(40, 260, 200, 350), {tag: 'img'});
  const video = element(box(40, 360, 200, 450), {tag: 'video'});
  const input = element(box(40, 460, 200, 500), {tag: 'input'});
  const duplicate = element(box(40, 100, 150, 120), {text: 'same geometry'});
  const row = element(box(10, 50, 380, 700), {
    children: [span, time, label, chat, caption, image, video, input, duplicate],
  });
  const result = latestObstacles([row], [input], viewport, 0);
  assert.equal(result.complete, true);
  assert.equal(result.rects.length, 8);
  for (const child of row.children) assert.equal(child.reads, 1);
  assert.equal(row.reads, 1);
  assert(result.rects.some(rect => rect.top === 130 && rect.bottom === 145));
  assert(result.rects.some(rect => rect.top === 460 && rect.bottom === 500));
});

test('only visible top-level rows are traversed; hidden and empty geometry add no obstacle', () => {
  const offscreenChild = element(box(40, 100, 150, 120), {text: 'not in visible row'});
  const offscreen = element(box(0, 900, 390, 1000), {children: [offscreenChild]});
  const hidden = element(box(40, 100, 150, 120), {text: 'hidden', style: {display: 'none'}});
  const invisible = element(box(40, 130, 150, 150), {text: 'invisible', style: {visibility: 'hidden'}});
  const transparent = element(box(40, 160, 150, 180), {text: 'transparent', style: {opacity: '0'}});
  const zero = element(box(40, 190, 40, 210), {tag: 'img'});
  const row = element(box(0, 50, 390, 300), {children: [hidden, invisible, transparent, zero]});
  const result = latestObstacles([offscreen, row], [], viewport, 0);
  assert.equal(result.complete, true);
  assert.deepEqual(result.rects, []);
  assert.equal(offscreenChild.reads, 0);
});

test('visible row and element ceilings fail closed', () => {
  const rows = Array.from({length: 65}, () => element(box(0, 50, 390, 100)));
  assert.deepEqual(latestObstacles(rows.slice(0, 64), [], viewport, 0), {complete: true, rects: []});
  assert.deepEqual(latestObstacles(rows, [], viewport, 0), {complete: false, rects: []});
  const children = Array.from({length: 512}, () => element(box(10, 50, 20, 60)));
  const row = element(box(0, 50, 390, 100), {children});
  const atLimit = element(box(0, 50, 390, 100), {children: children.slice(0, 511)});
  assert.deepEqual(latestObstacles([atLimit], [], viewport, 0), {complete: true, rects: []});
  assert.deepEqual(latestObstacles([row], [], viewport, 0), {complete: false, rects: []});
});

test('unknown visible obstacle and row geometry fail closed', () => {
  const badText = element(box(10, 100, NaN, 130), {text: 'unknown'});
  const row = element(box(0, 50, 390, 200), {children: [badText]});
  assert.deepEqual(latestObstacles([row], [], viewport, 0), {complete: false, rects: []});
  const badRow = element(box(0, NaN, 390, 200));
  assert.deepEqual(latestObstacles([badRow], [], viewport, 0), {complete: false, rects: []});
  const badExtra = element(box(0, 20, Infinity, 40), {tag: 'button'});
  assert.deepEqual(latestObstacles([], [badExtra], viewport, 0), {complete: false, rects: []});
  const throws = element(box(0, 20, 100, 40), {tag: 'button'});
  throws.getBoundingClientRect = () => { throw Error('layout unavailable'); };
  assert.deepEqual(latestObstacles([], [throws], viewport, 0), {complete: false, rects: []});
});

test('placement uses a clear bottom position and does not inspect DOM elements', () => {
  const rect = Object.freeze({
    ...box(0, 0, 20, 20),
    getBoundingClientRect() { throw Error('unexpected DOM read'); },
  });
  const result = latestPlacement(120, 50, 390, 844, 0, [rect]);
  assert.deepEqual(result, {left: 135, bottom: 12});
});

test('placement avoids the captured 200-percent transcript lines', () => {
  const paragraph = box(84, 597, 364, 809);
  const result = latestPlacement(250, 100, 390, 844, 0, [paragraph]);
  assert(result);
  assert.equal(overlaps(buttonRect(result, 250, 100), paragraph), false);
  assert(buttonRect(result, 250, 100).bottom <= paragraph.top);
});

test('placement falls back when no safe position or trustworthy geometry exists', () => {
  assert.equal(latestPlacement(250, 100, 390, 844, 0, [box(0, 0, 390, 844)]), undefined);
  assert.equal(latestPlacement(250, 100, 390, 844, 0, [box(0, 0, Infinity, 100)]), undefined);
  assert.equal(latestPlacement(NaN, 100, 390, 844, 0, []), undefined);
  assert.equal(latestPlacement(390, 100, 390, 844, 0, []), undefined);
});
