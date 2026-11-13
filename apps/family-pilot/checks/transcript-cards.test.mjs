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

test('four complete signed excerpts per card, with all 200 authoritative entries retained and bounded eviction', () => {
  const timeline = createRoomTimeline();
  const all = Array.from({length: 201}, (_, i) => transcript(`t${i}`, i * 1000));
  assert.equal(PASSAGE_MAX_MEMBERS, 4);
  for (const entry of all.slice(0, 200)) assert(timeline.addTranscript(entry));

  let rows = timeline.reconcile([], [], all.slice(0, 200));
  assert.equal(rows.length, 50);
  assert(rows.every(row => row.type === 'transcript' && row.value.members.length === 4));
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
  assert.equal(rows.length, 51);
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
    transcript('span', 1000, {endMs: 90001}),
    transcript('invalid', 1000, {endMs: 1000}),
  ];
  for (const entry of rejected) assert.equal(canAppendTranscript(passage, entry), false);
});

test('a short correction heading waits with its nearby statement, even across another feed item',()=>{
 for(const beforeCount of [1,3,4]){
  const timeline=createRoomTimeline();const earlier=Array.from({length:beforeCount},(_,i)=>transcript('old'+i,i*1000));for(const entry of earlier)timeline.addTranscript(entry);
  const preface=transcript('preface',beforeCount*1000,{text:'Correction to the earlier description.'});timeline.addTranscript(preface);
  const message={id:'member',text:'A separate message.'};timeline.addText(message);
  const corrected=transcript('corrected',(beforeCount+1)*1000,{text:'It was a pass, not a shot.'});timeline.addTranscript(corrected);
  const rows=timeline.reconcile([message],[],[...earlier,preface,corrected]);const group=rows.find(r=>r.type==='transcript'&&r.value.members.some(t=>t.id==='preface'));
  assert.deepEqual(group.value.members,[preface,corrected]);assert(rows.some(r=>r.type==='text'&&r.value===message));
  assert.deepEqual(rows.filter(r=>r.type==='transcript').flatMap(r=>r.value.members).map(t=>t.id),[...earlier,preface,corrected].map(t=>t.id));
 }
});

test('a disconnected or different-source heading cannot absorb or hide later source text',()=>{
 for(const later of [transcript('later',25000,{text:'A new passage begins.'}),transcript('later',1000,{sourceKey:'other',text:'A new passage begins.'})]){
  const t=createRoomTimeline(),heading=transcript('heading',0,{text:'Clarification.'});t.addTranscript(heading);t.addTranscript(later);const rows=t.reconcile([],[],[heading,later]);
  assert.equal(rows.length,2);assert.deepEqual(rows[1].value.members,[later]);assert.equal(rows[1].value.uncertainStart,undefined);
 }
});

test('a new editorial heading after an unfinished fragment starts its own visible correction',()=>{
 const t=createRoomTimeline(),fragment=transcript('fragment',0,{text:'An unfinished earlier phrase'}),heading=transcript('head',1000,{text:'Clarification.'}),statement=transcript('body',2000,{text:'The ball went wide.'});
 for(const e of [fragment,heading,statement])t.addTranscript(e);const rows=t.reconcile([],[],[fragment,heading,statement]);
 assert.equal(rows.length,2);assert.deepEqual(rows[1].value.members,[heading,statement]);assert.equal(rows[1].value.uncertainStart,undefined);
});

test('revision to an editorial heading splits the earlier group and joins the next excerpt across chat',()=>{
 const timeline=createRoomTimeline(),first=transcript('prior',0,{text:'Earlier action was described.'}),second=transcript('revised',1000,{text:'Another complete sentence.'});
 timeline.addTranscript(first);timeline.addTranscript(second);let rows=timeline.reconcile([],[],[first,second]);const originalKey=rows[0].key;
 const heading={...second,revision:1,signature:'signed-revised',text:'Correction.'};rows=timeline.reconcile([],[],[first,heading]);
 assert.equal(rows.length,2);assert.equal(rows[0].key,originalKey);assert.deepEqual(rows[0].value.members,[first]);assert.deepEqual(rows[1].value.members,[heading]);const headingKey=rows[1].key;
 const chat={id:'chat',text:'A member replies.'};timeline.addText(chat);const statement=transcript('next',2000,{text:'It was a pass, not a shot.'});timeline.addTranscript(statement);
 rows=timeline.reconcile([chat],[],[first,heading,statement]);const group=rows.find(r=>r.type==='transcript'&&r.value.members.some(m=>m.id==='revised'));
 assert.equal(group.key,headingKey);assert.deepEqual(group.value.members,[heading,statement]);assert.deepEqual(group.value.members.map(e=>e.signature),['signed-revised','signed-next']);assert(rows.some(r=>r.type==='text'&&r.value===chat));
});
