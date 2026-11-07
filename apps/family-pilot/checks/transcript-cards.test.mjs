import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const bundle = await build({
  stdin: {
    contents: "export {createRoomTimeline} from './src/room-timeline';export {canAppendTranscript,PASSAGE_MAX_MEMBERS} from './src/transcript-passage'",
    resolveDir: process.cwd(),
    sourcefile: 'transcript-cards-test.ts',
    loader: 'ts',
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const {createRoomTimeline, canAppendTranscript, PASSAGE_MAX_MEMBERS} = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
);

const transcript = (id, start, overrides = {}) => ({
  type: 'automatic-transcript',
  version: 'semk2-transcript/1',
  roomId: 'room',
  sourceKey: 'source',
  id,
  revision: 0,
  text: `Complete excerpt ${id}: every word remains present.`,
  startMs: start,
  endMs: start + 1000,
  signature: `signed-${id}`,
  ...overrides,
});
const now = Date.now();
const clip = {clipId: 'clip', expiresAtMs: now + 120000, manifest: {sha256: 'hash'}};

test('two complete signed excerpts per card, with all 200 authoritative entries retained and bounded eviction', () => {
  const timeline = createRoomTimeline();
  const all = Array.from({length: 201}, (_, i) => transcript(`t${i}`, i * 1000));
  assert.equal(PASSAGE_MAX_MEMBERS, 2);
  for (const entry of all.slice(0, 200)) assert(timeline.addTranscript(entry));

  let rows = timeline.reconcile([], [], all.slice(0, 200));
  assert.equal(rows.length, 100);
  assert(rows.every(row => row.type === 'transcript' && row.value.members.length === 2));
  assert.deepEqual(rows.flatMap(row => row.value.members), all.slice(0, 200));
  assert.deepEqual(
    rows.flatMap(row => row.value.members).map(entry => entry.signature),
    all.slice(0, 200).map(entry => entry.signature),
  );

  const firstKey = rows[0].key;
  timeline.addTranscript(all[200]);
  rows = timeline.reconcile([], [], all.slice(1));
  assert.deepEqual(rows.flatMap(row => row.value.members), all.slice(1));
  assert.equal(rows[0].key, firstKey);
  assert.equal(rows[0].value.members[0], all[1]);
  assert.equal(rows.length, 101);
});

test('each actual intervening stream item starts a new later transcript passage', () => {
  const chat = {id: 'chat', text: 'hello'};
  const score = {id: 'score'};
  const commentary = {id: 'ai'};
  const replay = {id: 'replay', clipId: 'clip', manifestSha256: 'hash'};
  const image = {
    version: 'semk2-clip-still/1', clipId: 'clip', manifestSha256: 'hash',
    expiresAtMs: now + 120000,
  };
  const audio = {clipId: 'clip', manifestSha256: 'hash', expiresAtMs: now + 120000};
  const cases = [
    ['text', m => m.addText(chat), {text: [chat]}],
    ['clip', m => m.addClip(clip), {clips: [clip]}],
    ['match', m => m.addMatch(score), {match: [score]}],
    ['commentary', m => m.addCommentary(commentary), {commentary: [commentary]}],
    ['replay', m => m.addReplay(replay), {clips: [clip], replays: [replay]}],
    ['image', m => m.addImage(image), {clips: [clip], images: [image]}],
    ['audio', m => m.addAudio(audio), {clips: [clip], audio: [audio]}],
  ];

  for (const [type, add, live] of cases) {
    const timeline = createRoomTimeline();
    const first = transcript('a', 0);
    const second = transcript('b', 1000);
    timeline.addTranscript(first);
    const firstKey = timeline.reconcile([], [], [first])[0].key;
    add(timeline);
    timeline.addTranscript(second);
    const args = {text: [], clips: [], commentary: [], match: [], replays: [], images: [], audio: [], ...live};
    const rows = timeline.reconcile(
      args.text, args.clips, [first, second], args.commentary,
      args.match, args.replays, args.images, args.audio,
    );
    assert.deepEqual(rows.map(row => row.type), ['transcript', type, 'transcript'], type);
    assert.equal(rows[0].key, firstKey);
    assert.deepEqual(
      rows.filter(row => row.type === 'transcript').flatMap(row => row.value.members),
      [first, second],
    );
  }
});

test('correction preserves card keys and order; older later-discovered text starts a new card', () => {
  const timeline = createRoomTimeline();
  const first = transcript('a', 0);
  const second = transcript('b', 1000);
  const score = {id: 'score'};
  const third = transcript('c', 2000);
  timeline.addTranscript(first);
  timeline.addTranscript(second);
  timeline.addMatch(score);
  timeline.addTranscript(third);

  let rows = timeline.reconcile([], [], [first, second, third], [], [score]);
  const keys = rows.map(row => row.key);
  const corrected = {...first, revision: 1, text: 'A corrected complete excerpt.', signature: 'revised-signature'};
  assert.equal(timeline.addTranscript(corrected), false);
  rows = timeline.reconcile([], [], [corrected, second, third], [], [score]);
  assert.deepEqual(rows.map(row => row.key), keys);
  assert.equal(rows[0].value.members[0], corrected);
  assert.equal(rows[0].value.members[1], second);

  const older = transcript('older', 0);
  timeline.addTranscript(older);
  rows = timeline.reconcile([], [], [corrected, second, third, older], [], [score]);
  assert.deepEqual(rows.map(row => row.type), ['transcript', 'match', 'transcript', 'transcript']);
  assert.deepEqual(rows.at(-1).value.members, [older]);
});

test('gap, span, source and timing conditions continue to govern pairing', () => {
  const first = transcript('a', 0);
  const passage = {members: [first]};
  assert(canAppendTranscript(passage, transcript('ok', 11000)));
  const rejected = [
    transcript('gap', 11001),
    transcript('other', 1000, {sourceKey: 'other'}),
    transcript('room', 1000, {roomId: 'other'}),
    transcript('back', 0),
    transcript('span', 1000, {endMs: 60001}),
    transcript('invalid', 1000, {endMs: 1000}),
  ];
  for (const entry of rejected) assert.equal(canAppendTranscript(passage, entry), false);
});
