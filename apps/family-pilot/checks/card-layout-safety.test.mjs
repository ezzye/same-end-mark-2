import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const rule=selector=>{
 const start=html.indexOf(selector+'{');assert.notEqual(start,-1,`Missing ${selector}`);
 return html.slice(start+selector.length+1,html.indexOf('}',start));
};

test('social feed hides the floating stream controls and retains each selected post sound control',()=>{
 assert.match(html,/body\.room-story #stream-primary-controls[^{}]*\{display:none!important\}/);
 for(const id of ['video-sound','audio-sound','audio-resume','audio-pause-current'])assert.match(html,new RegExp(`id="${id}"`));
 const app=readFileSync(new URL('../src/app.ts',import.meta.url),'utf8');
 assert(app.includes("for(const id of ['video-sound','audio-sound'])$(id).onclick=toggleStreamSound"));
});

test('native hidden state wins over presentation layout and real video reserves its own space',()=>{
 assert.match(rule('[hidden]'),/display\s*:\s*none\s*!important/);
 const video=rule('.card-media-active #clip-player');
 assert.match(video,/position\s*:\s*relative/);
 assert.doesNotMatch(video,/position\s*:\s*absolute/);
 assert.match(rule('.card-media-active>.video-placeholder'),/display\s*:\s*none/);
});

test('the persistent composer reserves its space and the rail has no separate scrolling panel',()=>{
 const composer=rule('#room-feed .composer');
 assert.match(composer,/position\s*:\s*sticky/);
 assert.doesNotMatch(composer,/position\s*:\s*fixed|overflow(?:-y)?\s*:\s*(?:auto|scroll)/);
 assert.match(composer,/--composer-sticky-top/);
 assert.equal((html.match(/id="room-composer"/g)||[]).length,1);
 assert(html.indexOf('id="room-composer"')<html.indexOf('id="room-stream"'));
 assert.match(html, /<div id="room-stream">[^]*?<h2 id="se-feed-title">Room feed<\/h2>/);
 for(const selector of ['body.room-story .room-rail']){
  const css=rule(selector);
  assert.doesNotMatch(css,/position\s*:\s*(?:sticky|fixed)/);
  assert.doesNotMatch(css,/overflow(?:-y)?\s*:\s*(?:auto|scroll)/);
 }
});

test('scoreboard sticks only on wide, sufficiently tall screens',()=>{
 assert.doesNotMatch(rule('.scoreboard'),/position\s*:\s*(?:sticky|fixed)/);
 assert.match(html,/@media\(min-width:1100px\) and \(min-height:700px\)\{\.scoreboard\{position:sticky;top:0;/);
});

test('moment headers are visually hidden without removing them from the accessibility tree',()=>{
 const css=rule('.story-card[data-moment="part"] .card-header');
 assert.doesNotMatch(css,/display\s*:\s*none|visibility\s*:\s*hidden/);
 assert.match(css,/clip-path\s*:\s*inset\(50%\)/);
});

test('score timestamps use their own in-flow line while ordinary timestamps use the spine',()=>{
 const score=rule('#room-timeline li.story-card[data-match-kind="score"]>.stream-time'),spine=rule('#room-timeline .stream-time');
 assert.match(score,/position\s*:\s*static/);assert.match(score,/display\s*:\s*block/);assert.match(score,/color\s*:\s*#fff/);assert.match(spine,/position\s*:\s*absolute/);
});


test('mobile composer focus changes do not remove its name row from document flow',()=>{
 assert.match(html,/body\.room-story #room-feed \.composer \.composer-name\{order:3;grid-column:1\/-1\}/);
 assert.doesNotMatch(html,/\.composer:not\(:focus-within\)\s+\.composer-name\s*\{[^}]*display\s*:\s*none/);
 assert.equal((html.match(/id="chat-name"/g)||[]).length,1);
});
