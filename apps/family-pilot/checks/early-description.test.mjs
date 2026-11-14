import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { build } from "esbuild";
Object.defineProperty(globalThis, "crypto", {
  configurable: true,
  value: webcrypto,
});
const built = await build({
  stdin: {
    contents:
      "export {createEarlyDescription} from './src/early-description'; export {createSourceIdentity} from './src/authority'; export {signClipCard} from './src/clip-contract'; export {createClipRoom} from './src/clip-room';",
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
});
const {
  createEarlyDescription,
  createSourceIdentity,
  signClipCard,
  createClipRoom,
} = await import(
  "data:text/javascript;base64," +
    Buffer.from(built.outputFiles[0].contents).toString("base64")
);
async function fixture() {
  const identity = await createSourceIdentity(),
    now = Date.now(),
    expiry = now + 120000;
  const unsigned = {
    type: "clip-card",
    version: "semk2-clip/1",
    roomId: "room",
    sourceKey: identity.publicKey,
    clipId: identity.publicKey,
    caption: "A moment",
    issuedAtMs: now,
    expiresAtMs: expiry - 1000,
    durationMs: 1000,
    totalBytes: 100,
    objectCount: 2,
    manifest: {
      kind: "init",
      track: "muxed",
      sequence: 0,
      mediaStartMs: 0,
      durationMs: 0,
      mime: "application/vnd.same-end.clip+json",
      codecConfigId: "clip-manifest/1",
      lengthBytes: 100,
      infoHash: "a".repeat(40),
      sha256: "b".repeat(64),
    },
  };
  return {
    identity,
    now,
    expiry,
    unsigned,
    card: await signClipCard(unsigned, identity.privateKey),
  };
}
function make(f, overrides = {}) {
  const sent = [],
    events = [],
    accepted = [];
  let alive = true;
  const relay = createEarlyDescription({
    roomId: "room",
    sourceKey: f.identity.publicKey,
    expiresAtMs: f.expiry,
    role: "viewer",
    enabled: true,
    lookup: true,
    current: () => alive,
    send: (x) => sent.push(x),
    ingest: (x) => (accepted.push(x), true),
    observe: (phase, id) => events.push({ phase, id }),
    ...overrides,
  });
  return { relay, sent, events, accepted, stop: () => (alive = false) };
}
test("valid signed card waits for room readiness; nonce, duplicate and miss are bounded", async () => {
  const f = await fixture(),
    x = make(f);
  x.relay.start();
  assert.match(x.sent[0].nonce, /^[A-Za-z0-9_-]{22}$/);
  x.relay.receive({ type: "description-result", nonce: "other", card: f.card });
  assert.equal(x.accepted.length, 0);
  x.relay.receive({
    type: "description-result",
    nonce: x.sent[0].nonce,
    card: f.card,
  });
  assert.equal(x.accepted.length, 0);
  x.relay.ready();
  assert.deepEqual(x.accepted, [f.card]);
  x.relay.receive({
    type: "description-result",
    nonce: x.sent[0].nonce,
    card: f.card,
  });
  assert.equal(x.accepted.length, 1);
  assert.equal(x.events.at(-1).phase, "verified");
});
test("rejects tamper, wrong source or room, expired card and ended session", async () => {
  const f = await fixture();
  const other = await createSourceIdentity();
  const cases = [
    { ...f.card, caption: "changed" },
    await signClipCard(
      { ...f.unsigned, roomId: "wrong" },
      f.identity.privateKey,
    ),
    await signClipCard(
      { ...f.unsigned, sourceKey: other.publicKey },
      other.privateKey,
    ),
    await signClipCard(
      { ...f.unsigned, issuedAtMs: f.now - 5000, expiresAtMs: f.now - 1 },
      f.identity.privateKey,
    ),
  ];
  for (const card of cases) {
    const x = make(f);
    x.relay.ready();
    x.relay.start();
    x.relay.receive({
      type: "description-result",
      nonce: x.sent[0].nonce,
      card,
    });
    assert.equal(x.accepted.length, 0);
    assert.equal(x.events.at(-1).phase, "rejected");
  }
  const x = make(f);
  x.relay.start();
  x.relay.receive({
    type: "description-result",
    nonce: x.sent[0].nonce,
    card: f.card,
  });
  x.stop();
  x.relay.ready();
  assert.equal(x.accepted.length, 0);
});
test("disabled, off and host modes do not send viewer requests; only enabled host can publish valid cards", async () => {
  const f = await fixture();
  for (const opts of [
    { enabled: false },
    { lookup: false },
    { role: "host" },
  ]) {
    const x = make(f, opts);
    x.relay.start();
    assert.equal(x.sent.length, 0);
  }
  const h = make(f, { role: "host" });
  h.relay.put({ ...f.card, caption: "tamper" });
  assert.equal(h.sent.length, 0);
  h.relay.put(f.card);
  assert.deepEqual(h.sent, [{ type: "description-put", card: f.card }]);
  h.stop();
  h.relay.put(f.card);
  assert.equal(h.sent.length, 1);
});
test("normal room ingest validates signed card, deduplicates, never claims a media holder", async () => {
  const f = await fixture(),
    room = createClipRoom();
  let emitted = 0;
  room.attach({
    roomId: "room",
    sourceKey: f.identity.publicKey,
    engine: {},
    current: () => true,
    peers: () => [],
    send: () => true,
    canForward: () => false,
    changed: () => emitted++,
  });
  assert.equal(
    room.ingestDescription({ ...f.card, caption: "changed" }),
    false,
  );
  assert.equal(room.ingestDescription(f.card), true);
  assert.equal(room.ingestDescription(f.card), true);
  assert.equal(room.list().length, 1);
  assert.equal(room.available(f.card.clipId), 0);
  assert.equal(room.has(f.card.clipId), false);
  assert.ok(emitted >= 1);
  room.detach();
  assert.equal(room.ingestDescription(f.card), false);
});

test("signed expiry can outlast the room, but buffered results cannot cross room expiry", async () => {
  const f = await fixture();
  const card = await signClipCard(
    { ...f.unsigned, expiresAtMs: f.expiry + 1000 },
    f.identity.privateKey,
  );
  const active = make(f);
  active.relay.start();
  active.relay.ready();
  active.relay.receive({
    type: "description-result",
    nonce: active.sent[0].nonce,
    card,
  });
  assert.equal(active.accepted.length, 1);
  const pending = make(f);
  pending.relay.start();
  pending.relay.receive({
    type: "description-result",
    nonce: pending.sent[0].nonce,
    card,
  });
  const originalNow = Date.now;
  try {
    Date.now = () => f.expiry;
    pending.relay.ready();
    assert.equal(pending.accepted.length, 0);
  } finally {
    Date.now = originalNow;
  }
});
