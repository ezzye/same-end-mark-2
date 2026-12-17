// The score watch (src/score-watch.ts, ADR-131): a score change settled by vote across samples of the located
// ribbon, and the reading of a ribbon whose totals have no punctuation between them. Fixtures are invented.
import {build} from 'esbuild';
import assert from 'node:assert/strict';
import test from 'node:test';

const {outputFiles} = await build({
  stdin: {contents: `export * from './src/score-watch'; export * from './src/score-strip'; export * from './src/streaming-config';`, resolveDir: process.cwd()},
  bundle: true, format: 'esm', platform: 'node', write: false, loader: {'.json': 'json'},
});
const {createScoreWatch, scoreWatchCall, scoreWatchProgress, sameFixture, parseScoreStrip, parseSpacedScoreStrip, readStreamingConfig} = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));

const board = (homeGoals, awayGoals, home = 'HAL', away = 'MAR') => ({home, away, homeGoals, awayGoals});
/** Feeds one sample every `step` seconds. A string is shorthand: '1-0', '' for no ribbon, '?' for a ribbon misread. */
function watch(samples, step = 5) {
  const changes = [], withdrawn = [], w = createScoreWatch({onChange: c => changes.push(c), onWithdrawn: c => withdrawn.push(c)});
  samples.forEach((sample, i) => {
    const ribbons = typeof sample !== 'string' ? sample : sample === '' ? [] : sample === '?' ? [board(7, 7, 'QQ', 'ZZ')] : [board(...sample.split('-').map(Number))];
    w.observe((i + 1) * step * 1000, ribbons);
  });
  return {changes, withdrawn, w};
}
const scores = changes => changes.map(c => `${c.fromHome}-${c.fromAway}>${c.toHome}-${c.toAway}`);

test('a score that goes up by one is reported once, with the samples either side of the change', () => {
  const {changes} = watch(['0-0', '0-0', '0-0', '0-0', '1-0', '1-0', '1-0', '1-0', '1-0']);
  assert.deepEqual(scores(changes), ['0-0>1-0']);
  assert.deepEqual({...changes[0]}, {home: 'HAL', away: 'MAR', fromHome: 0, fromAway: 0, toHome: 1, toAway: 0, lastOldMs: 20_000, firstNewMs: 25_000, settledMs: 35_000});
});

test('unread samples, an empty picture and one stray misreading do not stop the vote', () => {
  const {changes} = watch(['0-0', '', '0-0', '?', '0-0', '', '', '0-1', '', '?', '0-1', '0-1']);
  assert.deepEqual(scores(changes), ['0-0>0-1']);
  assert.equal(changes[0].lastOldMs, 25_000);
  assert.equal(changes[0].firstNewMs, 40_000);
});

test('each goal of a match is reported, whichever side scores', () => {
  const run = (score, n = 4) => Array(n).fill(score);
  const {changes} = watch([...run('0-0'), ...run('0-1'), ...run('0-2'), ...run('1-2'), ...run('2-2')]);
  assert.deepEqual(scores(changes), ['0-0>0-1', '0-1>0-2', '0-2>1-2', '1-2>2-2']);
});

test('one or two readings of a new score are not enough', () => {
  assert.deepEqual(watch(['0-0', '0-0', '0-0', '1-0', '0-0', '0-0', '1-0', '0-0', '0-0', '0-0']).changes, []);
  const {w} = watch(['0-0', '0-0', '0-0', '1-0']);
  assert.equal(w.pending(), true, 'a new score read once asks for the next samples soon');
  assert.equal(watch(['0-0', '0-0', '0-0', '0-0']).w.pending(), false);
});

test('a stray old score between three new votes still gives the recorder a real interval',()=>{
 for(const [samples,lastOldMs,firstNewMs] of [
  [['1-0','0-0','1-0','1-0'],25_000,30_000],
  [['1-0','1-0','0-0','1-0'],30_000,35_000],
  [['1-0','0-0','1-0','0-0','1-0'],35_000,40_000],
 ]){
  const {changes}=watch(['0-0','0-0','0-0',...samples,'1-0','1-0','1-0']);
  assert.deepEqual(scores(changes),['0-0>1-0']);
  assert.equal(changes[0].lastOldMs,lastOldMs);
  assert.equal(changes[0].firstNewMs,firstNewMs);
  const call=scoreWatchCall(changes[0]);
  assert.ok(call&&call.startMs<=16_000&&call.endMs>=16_000,'retain the finish before the first change');
 }
});

test('a brief return to the baseline asks for a quick follow-up without holding the reader open',()=>{
 const {w}=watch(['0-0','0-0','0-0','1-0','0-0']);
 assert.equal(w.pending(),true);
 w.observe(28_000,[board(0,0)]);
 assert.equal(w.pending(),false);
 const expired=watch(['0-0','0-0','0-0','1-0','0-0'],15).w;
 assert.equal(expired.pending(),false);
 assert.equal(watch(['0-0','0-0','0-0','3-0','0-0']).w.pending(),false);
 assert.equal(watch(['0-0','0-0','0-0','1-0','1-0','1-0']).w.pending(),false);
});

test('one early misread cannot disguise a later replay seek as a goal',()=>{
 const changes=[],w=createScoreWatch({onChange:c=>changes.push(c)});
 for(const [i,clock] of ['23:00','23:05','23:10','23:15','23:20','23:25','62:30','62:35','62:40'].entries()){
  const score=board(i===3||i>=6?1:0,0);
  w.observe(i*5_000,[score],{clock,score,layout:'top/clock-right'});
 }
 assert.deepEqual(changes,[]);
 assert.deepEqual(w.state().score,{homeGoals:1,awayGoals:0});
});

test('a jump of two, a lower score and a different fixture are never a goal', () => {
  assert.deepEqual(watch(['0-0', '0-0', '0-0', '2-0', '2-0', '2-0', '2-0']).changes, [], 'two at once');
  assert.deepEqual(watch(['1-0', '1-0', '1-0', '0-0', '0-0', '0-0', '0-0']).changes, [], 'a lower score');
  assert.deepEqual(watch(['1-1', '1-1', '1-1', '2-0', '2-0', '2-0']).changes, [], 'one up and one down');
  const other = board(1, 0, 'BAY', 'ROM');
  assert.deepEqual(watch(['0-0', '0-0', '0-0', [other], [other], [other], [other], '0-0']).changes, [], 'another fixture on the ribbon');
});

test('a later replay of an earlier passage cannot report the same goal again', () => {
  const run = (score, n) => Array(n).fill(score);
  // 1-0 has stood for over three minutes. Half-time pictures then show 0-0 for over two minutes, and the goal again.
  const {changes, withdrawn} = watch([...run('0-0', 4), ...run('1-0', 40), ...run('0-0', 30), ...run('1-0', 6), ...run('2-0', 4)]);
  assert.deepEqual(scores(changes), ['0-0>1-0', '1-0>2-0'], 'only a score above the most settled so far is reported');
  assert.deepEqual(withdrawn, []);
});

test('a short return of the old score is ignored; a change never seen again is withdrawn and the real goal still reported', () => {
  const run = (score, n) => Array(n).fill(score);
  const replay = watch([...run('0-0', 4), ...run('1-0', 4), ...run('0-0', 8), ...run('1-0', 4)]);
  assert.deepEqual(scores(replay.changes), ['0-0>1-0'], 'forty seconds of the old score after a goal is a replay');
  assert.deepEqual(replay.withdrawn, []);
  const misread = watch([...run('0-0', 4), ...run('1-0', 3), ...run('0-0', 30), ...run('1-0', 4)]);
  assert.deepEqual(scores(misread.withdrawn), ['0-0>1-0']);
  assert.deepEqual(scores(misread.changes), ['0-0>1-0', '0-0>1-0']);
});

test('team labels are settled by what most samples read, and near misses count for the fixture', () => {
  const misread = (h, a) => board(h, a, 'HAL', 'MR');
  const {changes, w} = watch([[misread(0, 0)], '0-0', '0-0', [misread(0, 0)], '0-0', [misread(1, 0)], '1-0', [misread(1, 0)], '1-0']);
  assert.deepEqual(scores(changes), ['0-0>1-0']);
  assert.deepEqual([changes[0].home, changes[0].away], ['HAL', 'MAR']);
  assert.deepEqual(w.state().fixture, {home: 'HAL', away: 'MAR'});
  assert.equal(sameFixture({home: 'CHE', away: 'LIV'}, {home: 'CHE', away: 'LW'}), true);
  assert.equal(sameFixture({home: 'CHE', away: 'LIV'}, {home: 'CHE', away: 'LV'}), true);
  assert.equal(sameFixture({home: 'CHE', away: 'LIV'}, {home: 'CHE', away: 'ARS'}), false);
  assert.equal(sameFixture({home: 'CHE', away: 'LIV'}, {home: 'BAY', away: 'ROM'}), false);
});

test('two ribbons of one fixture that disagree in a sample are no vote', () => {
  const both = [board(0, 0), board(1, 0)];
  assert.deepEqual(watch(['0-0', '0-0', '0-0', both, both, both, both]).changes, []);
});

test('old readings fall out of the vote, bad input is ignored and a listener cannot break the watch', () => {
  // Three readings of the new score, each more than ninety seconds after the last, never stand together.
  assert.deepEqual(watch(['0-0', '0-0', '0-0', '1-0', '1-0', '1-0'], 100).changes, []);
  const w = createScoreWatch({onChange() { throw Error('listener'); }});
  assert.doesNotThrow(() => {
    w.observe(NaN, [board(0, 0)]); w.observe(1_000, undefined); w.observe(2_000, [null, {home: 'hal', away: 'MAR', homeGoals: 0, awayGoals: 0}, board(0, 30)]);
    for (const [i, s] of ['0-0', '0-0', '0-0', '1-0', '1-0', '1-0'].entries()) w.observe(10_000 + i * 5_000, [board(...s.split('-').map(Number))]);
    w.observe(5_000, [board(9, 0)]);
  });
  assert.deepEqual(w.state().score, {homeGoals: 1, awayGoals: 0});
  w.reset();
  assert.equal(w.state().score, undefined);
});

test('a ribbon with nothing between its totals is read, single digits only, and a letter O there is a zero', () => {
  const read = text => parseSpacedScoreStrip(text)?.score;
  assert.deepEqual(read('HAL 1 0 MAR'), board(1, 0));
  assert.deepEqual(read(' HAL 1 O MAR '), board(1, 0));
  assert.deepEqual(read('HAL O O MAR'), board(0, 0));
  assert.deepEqual(read('HAL1 0 MAR'), board(1, 0), 'a label run into its total');
  for (const text of ['HAL 10 MAR', 'HAL 1 0', 'HAL 1 0 HAL', 'HAL 12 3 MAR', 'HAL 1 0 MAR CORNERS', 'LATEST HAL 1 0 MAR', 'HAL 1 0 MAR\nREPLAY', '1 0', 'HAL A 0 MAR'])
    assert.equal(parseSpacedScoreStrip(text), undefined, text);
  // The punctuated reading is unchanged: it still refuses a ribbon without punctuation.
  assert.equal(parseScoreStrip('HAL 1 0 MAR'), undefined);
  assert.deepEqual(parseScoreStrip('HAL 1-0 MAR')?.score, board(1, 0));
});

test('the watch is on unless the config says false', async () => {
  const {readFile} = await import('node:fs/promises'), config = JSON.parse(await readFile('streaming-config.json', 'utf8'));
  const edited = change => { const c = structuredClone(config); change(c); return c; };
  assert.equal(readStreamingConfig(config).highlights.scoreWatch, true);
  assert.equal(readStreamingConfig(edited(c => { delete c.highlights.scoreWatch; })).highlights.scoreWatch, true);
  assert.equal(readStreamingConfig(edited(c => { c.highlights.scoreWatch = false; })).highlights.scoreWatch, false);
  assert.throws(() => readStreamingConfig(edited(c => { c.highlights.scoreWatch = 'no'; })), /highlights\.scoreWatch/);
});

test('a continuous score display reaches back before the first changed reading, a long gap stays near the old score', () => {
  const change = {home: 'HAL', away: 'MAR', fromHome: 0, fromAway: 0, toHome: 1, toAway: 0, lastOldMs: 100_000, firstNewMs: 110_000, settledMs: 120_000};
  assert.deepEqual(scoreWatchCall(change), {callMs: 94_000, startMs: 82_000, endMs: 106_000});
  assert.deepEqual(scoreWatchCall({...change, firstNewMs: 170_000, settledMs: 180_000}), {callMs: 102_000, startMs: 90_000, endMs: 114_000});
  assert.deepEqual(scoreWatchCall({...change, firstNewMs: 104_000, settledMs: 108_000}), {callMs: 91_000, startMs: 79_000, endMs: 103_000});
  assert.deepEqual(scoreWatchCall({...change,playMs:66_000}),{callMs:66_000,startMs:54_000,endMs:78_000});
  for(const playMs of [NaN,Infinity,0,57_999,114_000,122_000])assert.deepEqual(scoreWatchCall({...change,playMs}),scoreWatchCall(change));
  for(const firstNewMs of [NaN,100_000,99_000,121_000])assert.equal(scoreWatchCall({...change,firstNewMs}),undefined);
  assert.equal(scoreWatchCall({...change, settledMs: 101_000}), undefined);
  assert.equal(scoreWatchCall({...change, lastOldMs: NaN}), undefined);
});

test('host feedback needs a recently confirmed board and clears on a capture reset', () => {
  const {w} = watch(['0-0','0-0','0-0']);
  assert.equal(w.tracking(15_000), true);
  w.observe(50_000, []);
  assert.equal(w.tracking(50_000), false);
  w.observe(55_000, [board(0,0)]);
  assert.equal(w.tracking(55_000), true);
  w.reset();
  assert.equal(w.tracking(55_000), false);
});

test('the host can distinguish the vote from a request to check a video without a success claim',()=>{
 assert.equal(scoreWatchProgress(0,0),'');
 assert.equal(scoreWatchProgress(1,0),'The scoreboard suggested a possible goal. No new clip was queued from those readings.');
 assert.equal(scoreWatchProgress(1,1),'The scoreboard suggested a possible goal. The recorder accepted it for checking.');
 assert.equal(scoreWatchProgress(3,2),'The scoreboard suggested 3 possible goals. The recorder accepted 2 for checking.');
});

test('only a recent flicker moves the cut, and a located shot still takes priority',()=>{
 const stable={lastOldMs:135_000,firstNewMs:140_000,settledMs:145_000};
 const mixed={...stable,firstVoteMs:124_000};
 assert.equal(scoreWatchCall(mixed).callMs,114_000);
 assert.equal(scoreWatchCall({...mixed,playMs:129_000}).callMs,129_000);
 for(const firstVoteMs of [-1,0,100_000,135_000,Infinity,NaN]){
  assert.deepEqual(scoreWatchCall({...stable,firstVoteMs}),scoreWatchCall(stable));
 }
});

test('skipping several minutes of a recording settles the new score without clipping a substitution',()=>{
  const changes=[],w=createScoreWatch({onChange:c=>changes.push(c)});
  const times=['23:00','23:05','23:10','62:15','62:20','62:25','62:30','62:35','62:40'];
  times.forEach((clock,i)=>{
    const score=board(i<3?0:1,i>=6?1:0);
    w.observe(i*5000,[score],{clock,score,layout:'top/clock-right'});
    if(i===5){
      assert.deepEqual(w.state().score,{homeGoals:1,awayGoals:0});
      assert.deepEqual(changes,[]);
    }
  });
  assert.deepEqual(scores(changes),['1-0>1-1']);
});

test('one misread, other graphics, missing or frozen clocks do not invalidate score votes',()=>{
  for(const [clockA,clockB,wrong] of [
    ['23:15','23:20'],['99:15','23:20'],['72:15','72:15'],['72:15','72:20','layout'],
    ['72:15','72:20','score'],['72:15','72:20','fixture'],['','72:20'],['72:85','72:90'],
    ['72:15','72:20','prior'],['72:15','72:20'],['23:40','23:45']
  ]){
    const changes=[],w=createScoreWatch({onChange:c=>changes.push(c)});
    ['23:00','23:05','23:10',clockA,clockB,'23:25'].forEach((clock,i)=>{
      const score=board(i<3?0:1,0);
      const timing={clock,score,layout:'top/clock-right'};
      if(i===3){
        if(wrong==='layout')timing.layout='bottom/clock-right';
        if(wrong==='score')timing.score=board(2,0);
        if(wrong==='fixture')timing.score=board(1,0,'XX','YY');
      }
      w.observe(i*5000,[score],i===2&&wrong==='prior'?undefined:timing);
    });
    assert.deepEqual(scores(changes),['0-0>1-0'],[clockA,clockB,wrong].join(' '));
  }
});
