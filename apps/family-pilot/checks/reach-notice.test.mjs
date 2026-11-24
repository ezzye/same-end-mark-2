import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const out = await build({
  stdin: {contents: "export * from './src/room-message-budget'; export * from './src/reach-notice';", resolveDir: process.cwd()},
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const {createRoomMessageBudget, createReachNotice, reachCopy} = await import(
  'data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64')
);

function noticeClock() {
  let time = 0;
  const shown = [];
  const notice = createReachNotice({now: () => time, show: words => shown.push(words)});
  return {notice, shown, now: () => time, set: value => {time = value;}};
}

/** The actual room queue, with both retry timers and notice expiry on a controlled clock. */
function room(engineSend) {
  const clock = noticeClock();
  let nextId = 0;
  const jobs = new Map();
  const legacyWarnings = [];
  const budget = createRoomMessageBudget(engineSend, clock.now, {
    setTimeout(fn, ms) {
      const id = ++nextId;
      jobs.set(id, {at: clock.now() + ms, fn});
      return id;
    },
    clearTimeout(id) {jobs.delete(id);},
    onFailure(reason) {
      if (reason !== 'invalidated') legacyWarnings.push(reason);
    },
    onAttempt: (peer, accepted) => clock.notice.attempt(peer, accepted),
  });
  function advance(ms) {
    const until = clock.now() + ms;
    while (jobs.size) {
      const [id, job] = [...jobs].sort(([, a], [, b]) => a.at - b.at)[0];
      if (job.at > until) break;
      jobs.delete(id);
      clock.set(job.at);
      job.fn();
      clock.notice.refresh();
    }
    clock.set(until);
    clock.notice.refresh();
  }
  return {...clock, budget, legacyWarnings, advance};
}

const update = id => JSON.stringify({type: 'programme-position', id});

test('an ordinary catch-up burst reproduces the old warning without a slow-send notice', () => {
  const r = room(() => true);
  for (let id = 0; id < 80; id++) r.budget.send('newcomer', update(id));
  assert.ok(r.legacyWarnings.includes('queue-full'));
  r.advance(30_000);
  assert.equal(r.budget.inspect().frames, 0);
  assert.deepEqual(r.shown, []);
});

test('an intermittent queue stall expires frames but successful sends break the run', () => {
  let busy = true;
  const r = room(() => !busy);
  for (let second = 0; second < 60; second++) {
    busy = second % 12 < 11;
    r.budget.send('reader', update(second));
    r.advance(1000);
  }
  assert.ok(r.legacyWarnings.includes('expired'));
  assert.deepEqual(r.shown, []);
});

test('the queue reports sustained refusal and clears on the first accepted retry', () => {
  let blocked = true;
  const r = room(() => !blocked);
  for (let second = 0; second < 20; second++) {
    r.budget.send('reader', update(second));
    r.advance(995);
  }
  assert.equal(r.now(), 19_900);
  assert.deepEqual(r.shown, []);
  r.advance(300);
  assert.deepEqual(r.shown, [reachCopy.trouble(1)]);
  assert.match(r.shown[0], /Updates are slow to send to 1 person/);
  assert.ok(r.budget.inspect().frames > 0);

  blocked = false;
  r.advance(200);
  assert.deepEqual(r.shown, [reachCopy.trouble(1), '']);
  r.advance(1000);
  assert.equal(r.budget.inspect().frames, 0);
});

test('twenty seconds of refused attempts is required, then two seconds idle clears it', () => {
  const {notice, shown, set} = noticeClock();
  for (let second = 0; second < 20; second++) {
    set(second * 1000);
    notice.attempt('reader', false);
  }
  set(19_999);
  notice.attempt('reader', false);
  assert.deepEqual(shown, []);
  set(20_000);
  notice.attempt('reader', false);
  assert.deepEqual(shown, [reachCopy.trouble(1)]);
  set(21_999);
  notice.refresh();
  assert.equal(shown.at(-1), reachCopy.trouble(1));
  set(22_000);
  notice.refresh();
  assert.deepEqual(shown, [reachCopy.trouble(1), '']);
  notice.attempt('reader', false);
  assert.equal(shown.length, 2);
});

test('an idle interval breaks a run and unrelated peers cannot surface stale refusals', () => {
  const {notice, shown, set} = noticeClock();
  for (let second = 0; second < 20; second++) {
    set(second * 1000);
    notice.attempt('first', false);
  }
  set(21_000);
  notice.attempt('first', false);
  assert.deepEqual(shown, [], 'an attempt exactly two seconds later starts a new run');
  set(44_000);
  notice.attempt('second', false);
  assert.deepEqual(shown, [], 'activity from another peer cannot mature an old refusal');
  for (let second = 45; second <= 64; second++) {
    set(second * 1000);
    notice.attempt('second', false);
  }
  assert.deepEqual(shown, [reachCopy.trouble(1)]);
});

test('the count follows independent attempts, peer removal, and room reset', () => {
  const {notice, shown, set} = noticeClock();
  for (let second = 0; second <= 25; second++) {
    set(second * 1000);
    notice.attempt('first', false);
    if (second >= 5) notice.attempt('second', false);
    if (second >= 10) notice.attempt('third', false);
  }
  assert.deepEqual(shown, [reachCopy.trouble(1), reachCopy.trouble(2)]);
  notice.forget('first');
  assert.equal(shown.at(-1), reachCopy.trouble(1));
  notice.reset();
  assert.equal(shown.at(-1), '');
  set(30_000);
  notice.attempt('third', false);
  notice.refresh();
  assert.deepEqual(shown, [reachCopy.trouble(1), reachCopy.trouble(2), reachCopy.trouble(1), '']);
});
