import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('automatic screen evidence remains connected to Editor posts and highlight selection, with no manual room score publisher',async()=>{
 const [app,html]=await Promise.all([readFile('src/app.ts','utf8'),readFile('index.html','utf8')]);
 assert.match(app,/scoreLine:scoreForEditorPost/);
 assert.match(app,/scoreSampleForEvent\(state\.history/);
 assert.match(app,/onScoreChange:selectScoreHighlight/);
 assert.match(app,/moments\.observeScoreChange\(/);
 assert.doesNotMatch(app,/matchRoom\.publishScore\(/);
 assert.doesNotMatch(html,/id="scoreboard"/);
});
