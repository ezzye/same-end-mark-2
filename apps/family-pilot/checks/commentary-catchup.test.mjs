import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import canonicalize from "canonicalize";
const mod = await build({
  stdin: {
    contents:
      "export * from './src/transcript-room.ts';export * from './src/authority.ts';export * from './src/commentary-room.ts'",
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
});
const {
  createTranscriptRoom,
  createSourceIdentity,
  createCommentaryRoom,
  b64,
} = await import(
  "data:text/javascript;base64," +
    Buffer.from(mod.outputFiles[0].contents).toString("base64")
);

test("reconnect retries loss, advances current snapshots, and preserves stale proof for retained and new viewers", async () => {
  const source = await createSourceIdentity(),
    sent = [];
  let connected = false,
    drop = 0,
    viewer,
    adds = 0;
  const common = {
    roomId: "room",
    sourceKey: source.publicKey,
    current: () => true,
    peers: () => (connected ? ["peer"] : []),
    changed: () => {},
  };
  const tr = createTranscriptRoom(() => {});
  tr.attach({ ...common, privateKey: source.privateKey, send: () => true });
  await tr.publish("A goal was scored.", 0, 1000);
  const first = tr.list()[0];
  const host = createCommentaryRoom(() => {});
  host.attach({
    ...common,
    privateKey: source.privateKey,
    transcripts: () => tr.list(),
    send: (_id, raw) => {
      sent.push(JSON.parse(raw).type);
      if (connected) {
        if (drop > 0) {
          drop--;
          return true;
        }
        viewer.receive("peer", raw);
      }
      return true;
    },
  });
  const makeViewer = () => {
    const v = createCommentaryRoom(() => adds++);
    v.attach({
      ...common,
      transcripts: () => [],
      send: (_id, raw) => {
        if (connected) host.receive("peer", raw);
        return true;
      },
    });
    return v;
  };
  viewer = makeViewer();
  const original = {
    kind: "key-moment",
    headline: "Goal",
    significance: 3,
    text: "A goal.",
    model: "deepseek-flash",
    evidence: [{ id: first.id, revision: 0, quote: "goal" }],
  };
  await host.publish(original, [first], () => true);
  const id = host.list()[0].id;
  connected = true;
  viewer.receive("peer", JSON.stringify(host.list()[0]));
  connected = false;
  await tr.publish("The referee disallows it.", 1001, 2000);
  const second = tr.list()[1];
  await host.revise(
    id,
    {
      kind: "key-moment",
      headline: "Goal disallowed",
      significance: 3,
      text: "The goal is disallowed.",
      model: "deepseek-flash",
      evidence: [{ id: second.id, revision: 0, quote: "disallows" }],
    },
    [first, second],
    () => true,
  );
  await host.edit(id, "The goal is ruled out.");
  await host.remove(id);
  await tr.correct(first.id, "No goal was scored.");
  host.observe(tr.list());
  const oldSet = globalThis.setTimeout,
    oldClear = globalThis.clearTimeout;
  let n = 0,
    timers = new Map();
  globalThis.setTimeout = (fn) => {
    const x = ++n;
    timers.set(x, fn);
    return x;
  };
  globalThis.clearTimeout = (x) => timers.delete(x);
  const tick = () => {
    const batch = [...timers.values()];
    timers.clear();
    for (const fn of batch) fn();
  };
  try {
    connected = true;
    drop = 1;
    host.ready("peer");
    viewer.ready("peer");
    for (let i = 0; i < 20 && timers.size; i++) tick();
    assert.equal(viewer.list()[0].withdrawn, true);
    assert.equal(viewer.list()[0].revision, 3);
    assert.equal(viewer.proofState(viewer.list()[0]), "stale");
    assert.equal(adds, 1);
    assert.ok(sent.filter((t) => t === "commentary-proof/1").length >= 2);
    connected = false;
    host.forgetPeer("peer");
    viewer.forgetPeer("peer");
    viewer = makeViewer();
    connected = true;
    host.ready("peer");
    viewer.ready("peer");
    for (let i = 0; i < 20 && timers.size; i++) tick();
    assert.equal(viewer.list()[0].withdrawn, true);
    assert.equal(viewer.proofState(viewer.list()[0]), "stale");
    assert.equal(adds, 2);
    host.ready("peer");
    connected = false;
    host.forgetPeer("peer");
    assert.equal(timers.size, 0);
  } finally {
    host.clear();
    viewer.clear();
    globalThis.setTimeout = oldSet;
    globalThis.clearTimeout = oldClear;
  }
});

test("large catch-up sends only current text, paces over receiver limits and ignores duplicate hello", async () => {
  const source = await createSourceIdentity();
  let connected = false,
    viewer,
    now = 100000,
    notifications = [],
    wire = [];
  const base = {
    roomId: "room",
    sourceKey: source.publicKey,
    current: () => true,
    peers: () => (connected ? ["peer"] : []),
    changed: () => {},
  };
  const tr = createTranscriptRoom(() => {});
  tr.attach({ ...base, privateKey: source.privateKey, send: () => true });
  await tr.publish("A goal was scored.", 0, 1000);
  const t = tr.list()[0];
  const host = createCommentaryRoom(() => {});
  host.attach({
    ...base,
    privateKey: source.privateKey,
    transcripts: () => tr.list(),
    send: (_p, raw) => {
      wire.push(JSON.parse(raw));
      if (connected) viewer.receive("peer", raw);
      return true;
    },
  });
  const result = {
    text: "Original goal",
    model: "deepseek-flash",
    evidence: [{ id: t.id, revision: 0, quote: "goal" }],
  };
  for (let i = 0; i < 45; i++) await host.publish(result, [t], () => true);
  const [removed, edited] = host.list();
  await host.remove(removed.id);
  await host.edit(edited.id, "Updated account");
  viewer = createCommentaryRoom((e) =>
    notifications.push({ id: e.id, text: e.text, withdrawn: e.withdrawn }),
  );
  viewer.attach({
    ...base,
    transcripts: () => [],
    send: (_p, raw) => {
      host.receive("peer", raw);
      return true;
    },
  });
  const oldSet = globalThis.setTimeout,
    oldClear = globalThis.clearTimeout,
    oldNow = Date.now;
  let next = 0,
    timers = new Map();
  globalThis.setTimeout = (fn, ms) => {
    const id = ++next;
    timers.set(id, { fn, at: now + ms });
    return id;
  };
  globalThis.clearTimeout = (id) => timers.delete(id);
  Date.now = () => now;
  try {
    connected = true;
    host.ready("peer");
    viewer.ready("peer");
    for (let i = 0; i < 200 && timers.size; i++) {
      const [id, job] = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
      timers.delete(id);
      now = job.at;
      job.fn();
    }
    assert.equal(viewer.list().length, 45);
    assert.equal(
      viewer.list().find((e) => e.id === removed.id).withdrawn,
      true,
    );
    assert.equal(
      viewer.list().find((e) => e.id === edited.id).text,
      "Updated account",
    );
    assert.deepEqual(
      notifications.filter((e) => e.id === removed.id),
      [{ id: removed.id, text: "", withdrawn: true }],
    );
    assert.deepEqual(
      notifications.filter((e) => e.id === edited.id),
      [{ id: edited.id, text: "Updated account", withdrawn: false }],
    );
    assert.equal(
      wire.some(
        (m) =>
          m.type === "ai-commentary" && m.id === removed.id && !m.withdrawn,
      ),
      false,
    );
    assert.equal(
      wire.some(
        (m) =>
          m.type === "ai-commentary" &&
          m.id === edited.id &&
          m.text === "Original goal",
      ),
      false,
    );
    const count = wire.length;
    host.receive("peer", JSON.stringify({ type: "commentary-hello/1" }));
    assert.equal(timers.size, 0);
    assert.equal(wire.length, count);
  } finally {
    host.clear();
    viewer.clear();
    globalThis.setTimeout = oldSet;
    globalThis.clearTimeout = oldClear;
    Date.now = oldNow;
  }
});

test("a signed snapshot cannot reverse an edit or replace previous evidence", async () => {
  const source = await createSourceIdentity(),
    wire = [];
  const base = {
    roomId: "room",
    sourceKey: source.publicKey,
    current: () => true,
    peers: () => ["peer"],
    changed: () => {},
    send: (_p, raw) => {
      wire.push(raw);
      return true;
    },
  };
  const tr = createTranscriptRoom(() => {});
  tr.attach({ ...base, privateKey: source.privateKey });
  await tr.publish("A goal was scored.", 0, 1000);
  const t = tr.list()[0];
  const host = createCommentaryRoom(() => {}),
    viewer = createCommentaryRoom(() => {});
  host.attach({
    ...base,
    privateKey: source.privateKey,
    transcripts: () => tr.list(),
  });
  viewer.attach({ ...base, transcripts: () => tr.list() });
  await host.publish(
    {
      text: "A goal.",
      model: "deepseek-flash",
      evidence: [{ id: t.id, revision: 0, quote: "goal" }],
    },
    [t],
    () => true,
  );
  await host.edit(host.list()[0].id, "A sharer edit.");
  const edited = host.list()[0];
  viewer.receive("peer", JSON.stringify(edited));
  viewer.ready("peer");
  const { signature, ...unsigned } = edited;
  unsigned.revision++;
  unsigned.edited = false;
  unsigned.text = "Original goal.";
  const payload = new TextEncoder().encode(
    canonicalize({ domain: "same-end.ai-commentary.v1", entry: unsigned }),
  );
  const forged = {
    ...unsigned,
    signature: b64(
      new Uint8Array(
        await crypto.subtle.sign("Ed25519", source.privateKey, payload),
      ),
    ),
  };
  viewer.receive(
    "peer",
    JSON.stringify({
      type: "commentary-snapshot/1",
      id: forged.id,
      revision: forged.revision,
      signature: forged.signature,
    }),
  );
  viewer.receive("peer", JSON.stringify(forged));
  assert.equal(viewer.list()[0].text, "A sharer edit.");
  assert.equal(viewer.list()[0].revision, edited.revision);
  await tr.publish("The crowd cheers.", 1001, 2000);
  const other = tr.list()[1];
  const replacement = {
    ...unsigned,
    edited: true,
    text: "Changed proof.",
    evidence: [{ transcript: other, quote: "crowd" }],
  };
  const replacementPayload = new TextEncoder().encode(
    canonicalize({ domain: "same-end.ai-commentary.v1", entry: replacement }),
  );
  const changed = {
    ...replacement,
    signature: b64(
      new Uint8Array(
        await crypto.subtle.sign(
          "Ed25519",
          source.privateKey,
          replacementPayload,
        ),
      ),
    ),
  };
  viewer.receive(
    "peer",
    JSON.stringify({
      type: "commentary-snapshot/1",
      id: changed.id,
      revision: changed.revision,
      signature: changed.signature,
    }),
  );
  viewer.receive("peer", JSON.stringify(changed));
  assert.equal(viewer.list()[0].text, "A sharer edit.");
  assert.equal(viewer.list()[0].revision, edited.revision);
  host.clear();
  viewer.clear();
});
