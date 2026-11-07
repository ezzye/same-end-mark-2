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
function element(rect, {text = '', tag = 'div', children = [], style = {}, open = false} = {}) {
  return {
    tagName: tag.toUpperCase(),
    open,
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

test('surrounding help and playback controls are protected alongside visible cards', () => {
  const help = element(box(12, 303, 378, 385), {text: 'Shared times and transcript uncertainty.', tag: 'p'});
  const control = element(box(20, 410, 180, 450), {text: 'Back to live', tag: 'button'});
  const card = element(box(60, 500, 378, 844), {text: 'Transcript words'});
  const timeline = element(box(10, 480, 378, 2000), {children: [card]});
  const latest = element(box(12, 352, 378, 450), {text: 'Go to latest', tag: 'button'});
  const body = element(box(0, -1000, 390, 2000), {children: [help, control, timeline, latest]});
  const result = latestObstacles([card], [control], viewport, 0, {root: body, exclude: [timeline, latest]});
  assert.equal(result.complete, true);
  assert.equal(result.rects.length, 3);
  for (const node of [help, control, card]) assert.equal(node.reads, 1);
  assert.equal(timeline.reads, 0);
  assert.equal(latest.reads, 0);
  const placement = latestPlacement(366, 98, 390, 844, 0, result.rects);
  assert(placement);
  for (const obstacle of result.rects) assert.equal(overlaps(buttonRect(placement, 366, 98), obstacle), false);
});

test('surrounding traversal retains visible positioned descendants of offscreen parents', () => {
  const positioned = element(box(20, 720, 250, 750), {text: 'Visible positioned words'});
  const offscreenParent = element(box(0, 1000, 390, 1100), {children: [positioned]});
  const hiddenChild = element(box(20, 750, 250, 780), {text: 'Hidden branch'});
  const hidden = element(box(0, 700, 390, 800), {children: [hiddenChild], style: {display: 'none'}});
  const body = element(box(0, 0, 390, 2000), {children: [offscreenParent, hidden]});
  const result = latestObstacles([], [], viewport, 0, {root: body, exclude: []});
  assert.equal(result.complete, true);
  assert.deepEqual(result.rects, [positioned.rect]);
  assert.equal(hiddenChild.reads, 0);
});

test('surrounding scan excludes the button and timeline subtrees and shares the element bound', () => {
  const many = Array.from({length: 512}, () => element(box(0, 900, 10, 910)));
  const timeline = element(box(0, 0, 390, 2000), {children: many});
  const latest = element(box(10, 500, 380, 600), {text: 'Go to latest'});
  const help = element(box(10, 100, 380, 140), {text: 'Help'});
  const body = element(box(0, 0, 390, 2000), {children: [timeline, latest, help]});
  const result = latestObstacles([], [], viewport, 0, {root: body, exclude: [timeline, latest]});
  assert.equal(result.complete, true);
  assert.deepEqual(result.rects, [help.rect]);
  assert(many.every(node => node.reads === 0));
  const boundedBody = element(box(0, 0, 390, 2000), {children: many.slice(0, 511)});
  assert.equal(latestObstacles([], [], viewport, 0, {root: boundedBody, exclude: []}).complete, true);
  assert.deepEqual(latestObstacles([help], [], viewport, 0, {root: boundedBody, exclude: []}), {complete: false, rects: []});
});

test('unknown surrounding text geometry cannot produce a floating placement', () => {
  const bad = element(box(10, 100, NaN, 200), {text: 'Unknown help'});
  const body = element(box(0, 0, 390, 844), {children: [bad]});
  assert.deepEqual(latestObstacles([], [], viewport, 0, {root: body, exclude: []}), {complete: false, rects: []});
});

test('closed disclosures protect their visible summary without hidden phantom obstacles', () => {
  const summary = element(box(12, 200, 378, 240), {text: 'How the stream works', tag: 'summary'});
  const hidden = element(box(12, 240, 378, 400), {text: 'Not painted despite retaining layout boxes'});
  const otherSummary = element(box(12, 240, 378, 280), {text: 'A second summary is content', tag: 'summary'});
  const details = element(box(12, 200, 378, 240), {tag: 'details', children: [summary, hidden, otherSummary]});
  const body = element(box(0, 0, 390, 2000), {children: [details]});
  const closed = latestObstacles([], [], viewport, 0, {root: body, exclude: []});
  assert.equal(closed.complete, true);
  assert.deepEqual(closed.rects, [details.rect]);
  assert.equal(summary.reads, 1);
  assert.equal(hidden.reads, 0);
  assert.equal(otherSummary.reads, 0);
  details.open = true;
  const opened = latestObstacles([], [], viewport, 0, {root: body, exclude: []});
  assert.equal(opened.complete, true);
  assert(opened.rects.some(rect => rect.bottom === 400));
  assert(opened.rects.some(rect => rect.top === 240 && rect.bottom === 280));
});

test('nested closed disclosures stay bounded even with a large hidden subtree', () => {
  const words = element(box(20, 300, 370, 320), {text: 'Closed nested words'});
  const nested = element(box(20, 260, 370, 300), {tag: 'details', children: [words]});
  const summary = element(box(12, 200, 378, 240), {tag: 'summary', text: 'Summary'});
  const details = element(box(12, 200, 378, 240), {tag: 'details', children: [summary, nested, ...Array.from({length: 512}, () => words)]});
  const result = latestObstacles([], [], viewport, 0, {root: details, exclude: []});
  assert.equal(result.complete, true);
  assert.deepEqual(result.rects, [details.rect]);
  assert.equal(words.reads, 0);
  assert.equal(nested.reads, 0);
});
