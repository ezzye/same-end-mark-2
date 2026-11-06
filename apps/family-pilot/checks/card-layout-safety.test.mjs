import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const rule=selector=>{
 const start=html.indexOf(selector+'{');assert.notEqual(start,-1,`Missing ${selector}`);
 return html.slice(start+selector.length+1,html.indexOf('}',start));
};

test('score, composer and controls rail do not create viewport overlays or independent scrolling',()=>{
 for(const selector of ['#room-feed .composer','body.room-story .room-rail']){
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
