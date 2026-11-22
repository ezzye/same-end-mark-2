import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const module = await build({
  entryPoints: ['src/room-writing-history.ts'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
});
const { createRoomWritingHistory } = await import(
  'data:text/javascript;base64,' + Buffer.from(module.outputFiles[0].contents).toString('base64')
);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sig = (n) => String.fromCharCode(65 + n).repeat(86);
const entry = (n, text) => ({
  type: 'automatic-transcript',
  id: String(n),
  signature: sig(n),
  text,
});
const options = {
  current: () => true,
  canRead: () => true,
  canServe: () => true,
  records: () => [],
  send: () => false,
  position: () => {},
  accept: () => {},
};

test('a retained guest transfers missing writing without a host, handles multipart Unicode, and skips an already held record', async (t) => {
  const held = entry(0, 'Before the interval.');
  const long = entry(1, 'Words from the dressing room. ⚽ '.repeat(160));
  const available = [
    { entry: held, position: 2000 },
    { entry: long, position: 4000 },
  ];
  const local = [{ entry: held }],
    positions = [],
    sent = [];
  let writer, reader;
  writer = createRoomWritingHistory({
    ...options,
    canRead: () => false,
    records: () => available,
    send: (_, raw) => {
      assert.ok(Buffer.byteLength(raw) <= 4096);
      sent.push(JSON.parse(raw));
      reader.receive('retained', raw);
      return true;
    },
  });
  reader = createRoomWritingHistory({
    ...options,
    records: () => local,
    send: (_, raw) => {
      writer.receive('new', raw);
      return true;
    },
    position: (id, time) => positions.push([id, time]),
    accept: (received, position) => local.push({ entry: received, position }),
  });
  t.after(() => {
    reader.close();
    writer.close();
  });
  reader.ready('retained');
  for (let i = 0; i < 50 && local.length < 2; i++) await sleep(25);
  assert.deepEqual(local[1], available[1]);
  assert.deepEqual(positions, [[held.signature, 2000]]);
  assert.ok(sent.filter((frame) => frame.data).length > 1);
  assert.ok(!sent.some((frame) => frame.data && frame.sig === held.signature));
});
test('leaving cancels a pending read, unsolicited bodies do not publish and forwarding off withholds the inventory', async () => {
  let sent = 0,
    added = 0;
  const h = createRoomWritingHistory({
    ...options,
    canServe: () => false,
    send: () => {
      sent++;
      return true;
    },
    accept: () => added++,
  });
  const frame = (fields) => JSON.stringify({ type: 'room-writing-history/1', ...fields });
  h.receive('guest', frame({ ask: { page: 0 } }));
  h.receive('guest', frame({ sig: sig(0), part: 0, data: 'YXNk', more: false }));
  h.ready('guest');
  h.forget('guest');
  await sleep(110);
  assert.equal(added, 0);
  assert.equal(sent, 0);
  h.close();
});
test('a missing earlier body does not delay positioning an existing report or a later-arriving revision', (t) => {
  const known = entry(1, 'A revised report.');
  const applied = [];
  const history = createRoomWritingHistory({
    ...options,
    host: (peer) => peer === 'host',
    records: () => [{ entry: known }],
    position: (id, time) => applied.push([id, time]),
  });
  t.after(() => history.close());
  history.ready('host');
  history.receive(
    'host',
    JSON.stringify({
      type: 'room-writing-history/1',
      page: 0,
      refs: [
        [sig(0), 100],
        [known.signature, 200],
        [sig(2), 300],
      ],
      more: false,
    }),
  );
  assert.deepEqual(applied, [[known.signature, 200]]);
  assert.deepEqual(history.hint(sig(2)), { time: 300, host: true });
});
test('a disconnected supplier yields to the next available peer and queued bodies respect forwarding consent', async (t) => {
  const sent = [];
  let forward = true;
  const h = createRoomWritingHistory({
    ...options,
    canServe: () => forward,
    send: (peer, raw) => {
      sent.push([peer, raw]);
      return true;
    },
  });
  t.after(() => h.close());
  h.ready('first');
  h.ready('second');
  await sleep(205);
  assert.deepEqual(
    sent.map((x) => x[0]),
    ['first'],
  );
  h.forget('first');
  await sleep(205);
  assert.deepEqual(
    sent.map((x) => x[0]),
    ['first', 'second'],
  );
  forward = false;
  assert.equal(h.canSend('second', { sig: sig(0), part: 0 }), false);
});
test('in a long room the first page identifies the newest writing before older excerpts are transferred', (t) => {
  const frames = [];
  const records = Array.from({length:26}, (_,i) => ({entry:entry(i,'A complete sentence.'),position:i+1}));
  const holder = createRoomWritingHistory({...options,records:()=>records,send:(_,raw)=>{frames.push(JSON.parse(raw));return true;}});
  t.after(()=>holder.close());
  holder.receive('guest', JSON.stringify({type:'room-writing-history/1',ask:{page:0}}));
  assert.equal(frames.length,1);
  assert.deepEqual(frames[0].refs, records.slice(-20).reverse().map(({entry,position})=>[entry.signature,position]));
  assert.equal(frames[0].more,true);
});
test('a signed revision keeps its original position and a second viewer cannot move an already recovered report', async () => {
  const mod = await build({
    entryPoints: ['src/writing-position.ts'],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
  });
  const { createWritingPositions } = await import(
    'data:text/javascript;base64,' + Buffer.from(mod.outputFiles[0].contents).toString('base64')
  );
  const pos = createWritingPositions(),
    first = { ...entry(0, 'Report'), roomId: 'match', sourceKey: 'england', type: 'ai-commentary' };
  const revision = { ...first, revision: 1, signature: sig(1), text: 'Updated report' };
  assert.equal(pos.observe(first, 100, 'host'), true);
  pos.observe(revision, 400, 'host');
  assert.equal(pos.get(revision), 100);
  const guest = createWritingPositions();
  guest.observe(first, 500, 'device');
  guest.observe(first, 110, 'peer');
  guest.observe(revision, 90, 'peer');
  assert.equal(guest.get(revision), 110);
  guest.observe(revision, 100, 'host');
  assert.equal(guest.get(first), 100);
  assert.equal(guest.get({ ...first, roomId: 'other' }), undefined);
  guest.clear();
  assert.equal(guest.get(first), undefined);
});
