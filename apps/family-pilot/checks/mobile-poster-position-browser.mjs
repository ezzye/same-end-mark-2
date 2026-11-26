// Run from apps/family-pilot. Uses Playwright's installed Chromium unless
// PILOT_BROWSER names an executable. Historical comparison replaces only the
// renderer with the requested git revision; the remaining code and CSS are current.
// Candidate: node checks/mobile-poster-position-browser.mjs
// Historical: node checks/mobile-poster-position-browser.mjs --baseline <git-ref>
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
assert(
  args.length === 0 || (args.length === 2 && args[0] === '--baseline' && args[1]),
  'Usage: node checks/mobile-poster-position-browser.mjs [--baseline <git-ref>]',
);
const baselineRef = args[1];
const baselineSource = baselineRef
  ? execFileSync('git', ['show', `${baselineRef}:apps/family-pilot/src/timeline-view.ts`], { encoding: 'utf8' })
  : undefined;

// Exercise the actual keyed renderer with a verified local video and audio copy.
// The image is added only after both actions are visible.
const fixtureSource = `
import { createTimelineView } from './timeline-view';
import { createGridView } from './grid-view';
import { TEMPLATES } from './grid-page';

const card = {
  clipId: 'poster', roomId: 'room', sourceKey: 'source',
  caption: 'Training session', durationMs: 2000, totalBytes: 1024,
  manifest: { sha256: 'hash' }, issuedAtMs: 1000, expiresAtMs: Date.now() + 60000,
};
const state = { card, available: 1, local: true, busy: false };
const sound = { parent: card, available: 1, local: true, selected: false };
const list = document.querySelector('#room-timeline');
const grid = createGridView({ list, template: TEMPLATES.lean });
const view = createTimelineView(
  list,
  document.querySelector('#timeline-announcement'),
  grid.focusTarget,
  () => state, () => {},
  undefined, undefined, undefined, undefined, undefined, undefined, undefined,
  { audioState: () => sound, playAudio: () => {} },
);
view.setPlaceRows?.(grid);
view.setSocialFeed(true);
const items = [{ key: 'clip:poster', type: 'clip', value: card }];
view.render(items);
const target = view.mediaTarget({ clipId: 'poster' });
const audio = document.createElement('audio');
target.append(audio);
window.fixture = { state, view, items, target, audio, render: () => view.render(items) };
`;
const baselinePlugin = baselineSource && {
  name: 'historical-renderer',
  setup(builder) {
    builder.onLoad({ filter: /timeline-view\.ts$/ }, () => ({ contents: baselineSource, loader: 'ts' }));
  },
};
const bundle = await build({
  stdin: { contents: fixtureSource, resolveDir: resolve('src'), sourcefile: 'fixture.ts', loader: 'ts' },
  bundle: true,
  platform: 'browser',
  format: 'iife',
  write: false,
  plugins: baselinePlugin ? [baselinePlugin] : [],
});
const html = await readFile('index.html', 'utf8');
const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map(match => match[1]).join('\n');
const browser = await chromium.launch({
  headless: true,
  ...(process.env.PILOT_BROWSER ? { executablePath: process.env.PILOT_BROWSER } : {}),
});

try {
  const page = await browser.newPage({ viewport: { width: 320, height: 568 }, deviceScaleFactor: 1 });
  await page.setContent(`
    <style>${css}</style>
    <main id="room-feed"><div id="room-stream">
      <ol id="room-timeline"></ol>
      
      <p id="timeline-announcement"></p>
    </div></main>
  `);
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const before = await page.evaluate(() => {
    const row = document.querySelector('[data-clip-id="poster"]');
    const play = row.querySelector('[data-action="play"]');
    const audio = row.querySelector('[data-action="listen"]');
    const figure = row.querySelector('figure');
    audio.focus();
    window.fixture.focused = audio;
    return {
      play: play.getBoundingClientRect().y,
      audio: audio.getBoundingClientRect().y,
      figureHeight: figure.getBoundingClientRect().height,
      figureHidden: figure.hidden,
      playHidden: play.hidden,
      audioHidden: audio.hidden,
    };
  });
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'green';
    ctx.fillRect(0, 0, 640, 360);
    ctx.fillStyle = 'white';
    ctx.fillRect(300, 0, 4, 360);
    window.fixture.state.poster = { url: canvas.toDataURL('image/png'), width: 640, height: 360 };
    window.fixture.render();
    await window.fixture.target.querySelector('img').decode();
    window.fixture.render();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const after = await page.evaluate(() => {
    const row = document.querySelector('[data-clip-id="poster"]');
    const play = row.querySelector('[data-action="play"]');
    const audio = row.querySelector('[data-action="listen"]');
    const figure = row.querySelector('figure');
    return {
      play: play.getBoundingClientRect().y,
      audio: audio.getBoundingClientRect().y,
      figureHeight: figure.getBoundingClientRect().height,
      figureHidden: figure.hidden,
      imageWidth: figure.querySelector('img').naturalWidth,
      focus: document.activeElement === window.fixture.focused,
      playerRetained: window.fixture.audio.parentElement === window.fixture.target,
    };
  });
  const result = {
    mode: baselineRef ? 'historical renderer' : 'candidate',
    baselineRef: baselineRef || null,
    invocation: baselineRef
      ? `node checks/mobile-poster-position-browser.mjs --baseline ${baselineRef}`
      : 'node checks/mobile-poster-position-browser.mjs',
    viewport: '320x568 CSS pixels',
    before,
    after,
    delta: { play: after.play - before.play, audio: after.audio - before.audio },
  };
  console.log(JSON.stringify(result, null, 2));
  assert(!before.playHidden && !before.audioHidden && before.figureHidden && before.figureHeight === 0);
  assert(!after.figureHidden && after.imageWidth === 640 && after.figureHeight > 0);
  assert(after.focus && after.playerRetained);
  if (!baselineRef) {
    assert(Math.abs(result.delta.play) <= 2, 'Play video moved more than 2 CSS pixels');
    assert(Math.abs(result.delta.audio) <= 2, 'Play audio moved more than 2 CSS pixels');
  }
} finally {
  await browser.close();
}
