import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { build } from "esbuild";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
globalThis.crypto ??= webcrypto;
const local = resolve("source-signature.mjs");
const source = existsSync(local)
  ? local
  : "/Users/errolelliott/IdeaProjects/same-end-mark-2/.local/worktrees/same-end-adaptive-audio-20261109/apps/family-pilot/source-signature.mjs";
const built = await build({
  stdin: {
    contents:
      "export * from './src/room-audio-archive';export * from './src/audio-archive-contract';export * from './src/object-integrity';export {ArchiveSelectionChanged} from './src/audio-archive-store'",
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
  plugins: [
    {
      name: "source",
      setup(b) {
        b.onResolve({ filter: /source-signature\.mjs$/ }, () => ({
          path: source,
        }));
      },
    },
  ],
});
const a = await import(
  "data:text/javascript;base64," +
    Buffer.from(built.outputFiles[0].contents).toString("base64")
);
const pair = await crypto.subtle.generateKey("Ed25519", true, [
    "sign",
    "verify",
  ]),
  sourceKey = Buffer.from(
    await crypto.subtle.exportKey("raw", pair.publicKey),
  ).toString("base64url");
const scope = { roomId: "room", sourceKey },
  group = {
    recordingId: "R".repeat(43),
    profile: "aac96",
    epochId: "R".repeat(43),
  },
  map = {
    timescale: 48000,
    movieTimescale: 1000,
    editMediaTimeTicks: 0,
    firstPtsTicks: 0,
    firstCommonTicks: 0,
    commonTimescale: 48000,
  },
  expiresAtMs = 123456;
const hex = (x) => Buffer.from(x).toString("hex");
async function info(bytes) {
  const { info } = await a.buildObjectInfo(bytes);
  return [
    hex(await crypto.subtle.digest("SHA-1", info)),
    hex(await crypto.subtle.digest("SHA-256", bytes)),
  ];
}
async function fixture() {
  const initBytes = new Uint8Array(200).fill(71),
    mediaBytes = new Uint8Array(200).fill(12);
  const init = [200, ...(await info(initBytes))],
    media = [1, 0, 48000, 200, ...(await info(mediaBytes))];
  const record = await a.signArchiveRecord(
    {
      type: "same-end-audio-archive",
      version: 1,
      roomId: "room",
      sourceKey,
      group,
      policy: { roomExpiresAtMs: expiresAtMs, forward: "members-until-expiry" },
      map,
      init,
      media: [media],
    },
    pair.privateKey,
  );
  const d = a.archiveRecordDescriptors(record);
  return {
    record,
    init: { group, map, descriptor: d.init, bytes: initBytes },
    media: { group, map, descriptor: d.media, bytes: mediaBytes },
  };
}
function fakeStore() {
  let generation = 0,
    ownerFence = 0,
    commitOrder = 0;
  const commits = [],
    cursors = new Map();
  let closed = false,
    gate;
  return {
    commits,
    cursors,
    setGate(value) {
      gate = value;
    },
    async currentGeneration() {
      return generation;
    },
    async commitVerifiedRecordAndRefs(s, record, objects, expected) {
      const owned = objects.map((o) => ({
        descriptor: structuredClone(o.descriptor),
        bytes: new Uint8Array(o.bytes),
      }));
      if (gate) await gate;
      const proof = a.verifyArchiveRecord(record, s);
      for (const item of owned)
        if (!(await a.verifyObjectBytes(item.bytes, item.descriptor)))
          throw Error("bad bytes");
      if (expected !== generation) return "stale";
      commits.push({ proof, objects: owned });
      return "committed";
    },
    async listCursors() {
      return [...cursors.values()].map((x) => structuredClone(x));
    },
    async acquireCursorOwner(s, id, expected) {
      if (expected !== generation) throw Error("stale");
      return { deletionGeneration: generation, ownerFence: ++ownerFence };
    },
    async readCursor(s, id) {
      return cursors.get(id);
    },
    async saveAudibleCursor(s, cursor, revision, current) {
      if (
        !current() ||
        cursor.deletionGeneration !== generation ||
        cursor.ownerFence !== ownerFence ||
        (cursors.get(cursor.group.recordingId)?.revision ?? 0) !== revision
      )
        return "stale";
      cursors.set(cursor.group.recordingId, {
        ...structuredClone(cursor),
        revision: revision + 1,
        commitOrder: ++commitOrder,
      });
      return "saved";
    },
    async restoreWindow(s, cursor, expected) {
      if (expected !== generation) return undefined;
      return undefined;
    },
    async deleteRoomAndAdvanceTombstone() {
      generation++;
      cursors.clear();
      commits.length = 0;
      return generation;
    },
    async close() {
      closed = true;
    },
    get closed() {
      return closed;
    },
  };
}
function fakeLocks() {
  let held = false;
  return {
    request(name, options, callback) {
      if (held) return Promise.resolve(callback(null));
      held = true;
      return Promise.resolve()
        .then(() => callback({ name }))
        .finally(() => {
          held = false;
        });
    },
    get held() {
      return held;
    },
  };
}
function setup(store, extra = {}) {
  const status = [],
    proofs = [];
  const controller = a.createRoomAudioArchive({
    scope,
    expiresAtMs,
    current: () => true,
    onStatus: (x) => status.push(x),
    onProof: (r, d) => proofs.push({ r, d }),
    storeFactory: () => Promise.resolve(store),
    ...extra,
  });
  return { controller, status, proofs };
}
const tick = () => new Promise((r) => setTimeout(r, 20));
function receiver(value) {
  let used = false;
  return {
    group: value.group,
    map: value.map,
    descriptor: value.descriptor,
    copyBytes() {
      if (used) throw Error("copy called twice");
      used = true;
      return new Uint8Array(value.bytes);
    },
  };
}

test("startup retains owned init and first media until storage is ready", async () => {
  const f = await fixture(),
    store = fakeStore();
  let release;
  const gate = new Promise((r) => (release = r));
  const { controller, proofs } = setup(store, {
    privateKey: pair.privateKey,
    storeFactory: async () => {
      await gate;
      return store;
    },
  });
  assert.equal(
    controller.captureObject(
      group,
      map,
      f.init.descriptor,
      f.init.bytes,
      () => true,
    ),
    "queued",
  );
  assert.equal(
    controller.captureObject(
      group,
      map,
      f.media.descriptor,
      f.media.bytes,
      () => true,
    ),
    "queued",
  );
  f.init.bytes.fill(0);
  f.media.bytes.fill(0);
  release();
  assert.equal(await controller.ready(), "ready");
  await controller.flush();
  assert.equal(store.commits.length, 1);
  assert.equal(store.commits[0].objects.length, 2);
  assert.equal(proofs.length, 1);
  assert.equal(store.commits[0].objects[0].bytes[0], 71);
  assert.equal(store.commits[0].objects[1].bytes[0], 12);
  await controller.close();
});
test("borrowed receiver bytes wait for matching source proof and are copied synchronously", async () => {
  const f = await fixture(),
    store = fakeStore(),
    { controller } = setup(store);
  await controller.ready();
  assert.equal(controller.acceptVerifiedObject(receiver(f.media)), "queued");
  f.media.bytes.fill(0);
  await tick();
  assert.equal(store.commits.length, 0);
  assert.equal(
    controller.acceptProof({ ...f.record, signature: "A".repeat(86) }),
    "rejected",
  );
  assert.equal(controller.acceptProof(f.record), "accepted");
  await controller.flush();
  assert.equal(store.commits.length, 1);
  assert.equal(store.commits[0].objects[0].bytes[0], 12);
  await controller.close();
});
test("receiver pressure is bounded and mismatched map does not pair", async () => {
  const f = await fixture(),
    store = fakeStore(),
    { controller, status } = setup(store);
  await controller.ready();
  assert.equal(
    controller.acceptVerifiedObject(
      receiver({
        ...f.media,
        map: { ...map, firstCommonTicks: 1 },
      }),
    ),
    "queued",
  );
  assert.equal(controller.acceptVerifiedObject(receiver(f.init)), "queued");
  assert.equal(controller.acceptVerifiedObject(receiver(f.media)), "hole");
  assert.equal(controller.acceptProof(f.record), "accepted");
  await tick();
  assert.equal(store.commits.length, 1);
  assert.equal(store.commits[0].objects[0].descriptor.kind, "init");
  assert.ok(status.some((x) => x.state === "gap"));
  await controller.close();
});
test("paced rejoin burst commits three distinct verified objects after delayed proofs", async () => {
  const f = await fixture(), store = fakeStore(), { controller, status } = setup(store);
  await controller.ready();
  const records = [], objects = [];
  for (let sequence = 1; sequence <= 3; sequence++) {
    const bytes = new Uint8Array(200).fill(sequence + 20);
    const media = [sequence, (sequence - 1) * 48000, 48000, bytes.length, ...(await info(bytes))];
    const { signature, ...body } = f.record;
    const record = await a.signArchiveRecord({ ...body, media: [media] }, pair.privateKey);
    records.push(record);
    objects.push({ group, map, descriptor: a.archiveRecordDescriptors(record).media, bytes });
  }
  const abort = new AbortController();
  for (let i = 0; i < objects.length; i++) {
    const event = receiver(objects[i]);
    assert.equal(controller.acceptVerifiedObject(event), "queued");
    let settled = false;
    const waiting = controller.waitForReceiverSettlement(event, abort.signal).then(() => { settled = true; });
    await tick(); assert.equal(settled, false);
    assert.equal(controller.acceptProof(records[i]), "accepted");
    await waiting;
  }
  await controller.flush();
  assert.deepEqual(store.commits.map(item => item.objects[0].descriptor.sequence).sort(), [1, 2, 3]);
  assert.equal(status.some(item => item.gap), false);
  await controller.close();
});
test("receiver capacity wait is released on cancellation and archive close", async () => {
  for (const mode of ["abort", "close"]) {
    const f = await fixture(), { controller } = setup(fakeStore());
    await controller.ready();
    controller.acceptVerifiedObject(receiver(f.init));
    controller.acceptVerifiedObject(receiver(f.media));
    const abort = new AbortController();
    const waiting = controller.waitForReceiverSettlement(receiver(f.media), abort.signal);
    if (mode === "abort") abort.abort(); else await controller.close();
    await waiting;
    await controller.close();
  }
});
test("expired unpaired admission releases its wait and reservation with an honest gap", async () => {
  const f = await fixture(), store = fakeStore(), { controller, status } = setup(store);
  const realNow = Date.now; let now = realNow();
  try {
    Date.now = () => now;
    await controller.ready();
    const event = receiver(f.media), abort = new AbortController();
    assert.equal(controller.acceptVerifiedObject(event), "queued");
    const waiting = controller.waitForReceiverSettlement(event, abort.signal);
    now += 5001;
    // Processing another proof invokes the ordinary expiry cleanup.
    assert.equal(controller.acceptProof(f.record), "accepted");
    await waiting;
    assert.equal(status.find(item => item.firstGap)?.firstGap?.cause, "receiver-expired");
    assert.equal(controller.acceptVerifiedObject(receiver(f.media)), "queued");
    await controller.flush();
    assert.equal(store.commits.length, 1);
  } finally { Date.now = realNow; await controller.close(); }
});
test("lock absence prevents persistent cursor claims and lock ownership holds through close", async () => {
  const store = fakeStore(),
    first = setup(store, { lockManager: null });
  await first.controller.ready();
  const position = { ...group, sourceSeconds: 1 };
  assert.equal(
    first.controller.commitPosition(position, () => true),
    "queued",
  );
  await first.controller.flush();
  assert.equal(store.cursors.size, 0);
  assert.ok(first.status.some((x) => x.state === "position-unavailable"));
  await first.controller.close();
  const secondStore = fakeStore(),
    locks = fakeLocks(),
    second = setup(secondStore, { lockManager: locks });
  await second.controller.ready();
  const mutable = { ...group, sourceSeconds: 2 };
  assert.equal(
    second.controller.commitPosition(mutable, () => {
      mutable.sourceSeconds = 99;
      return true;
    }),
    "queued",
  );
  await second.controller.flush();
  assert.equal(secondStore.cursors.get(group.recordingId).sourceSeconds, 2);
  assert.equal(locks.held, true);
  await second.controller.close();
  await tick();
  assert.equal(locks.held, false);
});
test("deletion during a pending store commit fences stale bytes", async () => {
  const f = await fixture(),
    store = fakeStore();
  let release;
  store.setGate(new Promise((r) => (release = r)));
  const { controller } = setup(store);
  await controller.ready();
  controller.acceptProof(f.record);
  controller.acceptVerifiedObject(receiver(f.media));
  await tick();
  assert.equal(await controller.delete(), "deleted");
  release();
  await tick();
  assert.equal(store.commits.length, 0);
  assert.equal(controller.acceptVerifiedObject(receiver(f.media)), "hole");
});
test("latest saved cursor missing bytes is not replaced by an older recording", async () => {
  const store = fakeStore(),
    other = { ...group, recordingId: "X".repeat(43), epochId: "X".repeat(43) };
  store.cursors.set(group.recordingId, {
    group,
    sourceSeconds: 10,
    revision: 1,
    ownerFence: 8,
    deletionGeneration: 0,
    commitOrder: 2,
  });
  store.cursors.set(other.recordingId, {
    group: other,
    sourceSeconds: 3,
    revision: 2,
    ownerFence: 4,
    deletionGeneration: 0,
    commitOrder: 1,
  });
  const { controller } = setup(store);
  await controller.ready();
  const result = await controller.restoreSaved();
  assert.equal(result.status, "missing");
  assert.equal(result.cursor.group.recordingId, group.recordingId);
  await controller.close();
});
test(
  "source init can be retried after transient buffer pressure clears",
  { timeout: 8000 },
  async () => {
    const f = await fixture(),
      store = fakeStore(),
      { controller, status, proofs } = setup(store, {
        privateKey: pair.privateKey,
      });
    await controller.ready();
    const large = {
      ...f.media,
      descriptor: { ...f.media.descriptor, lengthBytes: 512 * 1024 },
      bytes: new Uint8Array(512 * 1024),
    };
    assert.equal(controller.acceptVerifiedObject(receiver(large)), "queued");
    assert.equal(
      controller.captureObject(
        group,
        map,
        f.init.descriptor,
        f.init.bytes,
        () => true,
      ),
      "hole",
    );
    await new Promise((resolve) => setTimeout(resolve, 5100));
    assert.equal(
      controller.captureObject(
        group,
        map,
        f.init.descriptor,
        f.init.bytes,
        () => true,
      ),
      "queued",
    );
    assert.equal(
      controller.captureObject(
        group,
        map,
        f.media.descriptor,
        f.media.bytes,
        () => true,
      ),
      "queued",
    );
    await controller.flush();
    assert.equal(proofs.length, 1);
    assert.equal(store.commits.length, 1);
    assert.ok(status.some((x) => x.state === "gap"));
    await controller.close();
  },
);
test("a temporarily held cursor lock can be retried on a later audible position", async () => {
  const store = fakeStore();
  let occupied = true,
    held = false;
  const locks = {
    request(_name, _opts, callback) {
      if (occupied || held) return Promise.resolve(callback(null));
      held = true;
      return Promise.resolve()
        .then(() => callback({}))
        .finally(() => {
          held = false;
        });
    },
  };
  const { controller, status } = setup(store, { lockManager: locks });
  await controller.ready();
  assert.equal(
    controller.commitPosition({ ...group, sourceSeconds: 1 }, () => true),
    "queued",
  );
  await controller.flush();
  assert.equal(store.cursors.size, 0);
  assert.ok(status.some((x) => x.state === "position-unavailable"));
  occupied = false;
  assert.equal(
    controller.commitPosition({ ...group, sourceSeconds: 2 }, () => true),
    "queued",
  );
  await controller.flush();
  assert.equal(store.cursors.get(group.recordingId).sourceSeconds, 2);
  await controller.close();
});
test("an owner revoked before persistence never commits a position", async () => {
  const store = fakeStore(),
    locks = fakeLocks();
  let allowed = true;
  const { controller } = setup(store, { lockManager: locks });
  await controller.ready();
  assert.equal(
    controller.commitPosition({ ...group, sourceSeconds: 4 }, () => allowed),
    "queued",
  );
  allowed = false;
  await controller.flush();
  assert.equal(store.cursors.size, 0);
  await controller.close();
});
test("delete during slow open prevents late startup and archive resurrection", async () => {
  const f = await fixture(),
    store = fakeStore();
  let release;
  const gate = new Promise((r) => (release = r));
  const { controller, status, proofs } = setup(store, {
    privateKey: pair.privateKey,
    storeFactory: async () => {
      await gate;
      return store;
    },
  });
  assert.equal(
    controller.captureObject(
      group,
      map,
      f.init.descriptor,
      f.init.bytes,
      () => true,
    ),
    "queued",
  );
  assert.equal(
    controller.captureObject(
      group,
      map,
      f.media.descriptor,
      f.media.bytes,
      () => true,
    ),
    "queued",
  );
  const deleting = controller.delete();
  release();
  assert.equal(await deleting, "deleted");
  await tick();
  assert.equal(store.commits.length, 0);
  assert.equal(proofs.length, 0);
  assert.equal(
    status.some((x) => x.state === "ready"),
    false,
  );
  assert.equal(await controller.ready(), "closed");
});
test("receiver reserves before one-use synchronous copy and rejects oversized work without copying", async () => {
  const f = await fixture(),
    store = fakeStore(),
    { controller } = setup(store);
  await controller.ready();
  let calls = 0;
  const make = (value) => ({
    group: value.group,
    map: value.map,
    descriptor: value.descriptor,
    copyBytes() {
      calls++;
      return new Uint8Array(value.bytes);
    },
  });
  assert.equal(controller.acceptVerifiedObject(make(f.media)), "queued");
  assert.equal(calls, 1);
  assert.equal(controller.acceptVerifiedObject(make(f.init)), "queued");
  assert.equal(calls, 2);
  assert.equal(controller.acceptVerifiedObject(make(f.media)), "hole");
  assert.equal(calls, 2);
  await controller.close();
  const second = setup(fakeStore());
  await second.controller.ready();
  let oversizedCalls = 0;
  const tooLarge = {
    ...make(f.media),
    descriptor: { ...f.media.descriptor, lengthBytes: 512 * 1024 + 1 },
    copyBytes() {
      oversizedCalls++;
      return new Uint8Array(1);
    },
  };
  assert.equal(second.controller.acceptVerifiedObject(tooLarge), "hole");
  assert.equal(oversizedCalls, 0);
  let wrongCalls = 0;
  const wrong = {
    ...make(f.media),
    copyBytes() {
      wrongCalls++;
      return new Uint8Array(1);
    },
  };
  assert.equal(second.controller.acceptVerifiedObject(wrong), "hole");
  assert.equal(wrongCalls, 1);
  await second.controller.close();
});
test("verified terminal proof is committed independently before or after media", async () => {
  for (const order of ["terminal-first", "media-first"]) {
    const f = await fixture(),
      store = fakeStore(),
      { controller } = setup(store);
    await controller.ready();
    const { media, signature, ...body } = f.record;
    const terminal = await a.signArchiveRecord(
      {
        ...body,
        type: "same-end-audio-archive-terminal",
        final: media[0],
        state: "ended",
      },
      pair.privateKey,
    );
    if (order === "terminal-first") {
      assert.equal(controller.acceptProof(terminal), "accepted");
      await controller.flush();
    }
    controller.acceptProof(f.record);
    controller.acceptVerifiedObject(receiver(f.media));
    await controller.flush();
    if (order === "media-first") {
      assert.equal(controller.acceptProof(terminal), "accepted");
      await controller.flush();
    }
    assert.ok(
      store.commits.some(
        (x) =>
          x.proof.type === "same-end-audio-archive-terminal" &&
          x.objects.length === 0,
      ),
    );
    assert.ok(
      store.commits.some(
        (x) =>
          x.proof.type === "same-end-audio-archive" && x.objects.length === 1,
      ),
    );
    await controller.close();
  }
});
test("terminal quota or conflict creates a sticky gap", async () => {
  for (const result of ["quota", "conflict"]) {
    const f = await fixture(),
      store = fakeStore(),
      { media, signature, ...body } = f.record;
    const terminal = await a.signArchiveRecord(
      {
        ...body,
        type: "same-end-audio-archive-terminal",
        final: media[0],
        state: "ended",
      },
      pair.privateKey,
    );
    const original = store.commitVerifiedRecordAndRefs;
    store.commitVerifiedRecordAndRefs = async (...args) =>
      args[1].type === "same-end-audio-archive-terminal"
        ? result
        : original(...args);
    const { controller, status } = setup(store);
    await controller.ready();
    assert.equal(controller.acceptProof(terminal), "accepted");
    await controller.flush();
    assert.ok(status.some((x) => x.state === "gap" && x.gap === true));
    await controller.close();
  }
});
test("latest saved recording follows write order, including a missing newer A after B", async () => {
  const store = fakeStore(),
    other = { ...group, recordingId: "X".repeat(43), epochId: "X".repeat(43) };
  store.cursors.set(group.recordingId, {
    group,
    sourceSeconds: 20,
    revision: 2,
    ownerFence: 1,
    deletionGeneration: 0,
    commitOrder: 3,
  });
  store.cursors.set(other.recordingId, {
    group: other,
    sourceSeconds: 9,
    revision: 1,
    ownerFence: 2,
    deletionGeneration: 0,
    commitOrder: 2,
  });
  const { controller } = setup(store);
  await controller.ready();
  const result = await controller.restoreSaved();
  assert.equal(result.status, "missing");
  assert.equal(result.cursor.group.recordingId, group.recordingId);
  await controller.close();
});
test("reentrant binding, producer, owner and copy callbacks cannot enqueue after deletion", async () => {
  for (const mode of ["current", "producer", "owner", "copy"]) {
    const f = await fixture(),
      store = fakeStore();
    let controller,
      armed = false,
      deleteTask;
    const options = {
      scope,
      expiresAtMs,
      privateKey: pair.privateKey,
      storeFactory: async () => store,
      lockManager: fakeLocks(),
      current: () => {
        if (mode === "current" && armed) {
          armed = false;
          deleteTask = controller.delete();
        }
        return true;
      },
      onStatus: () => {},
      onProof: () => {},
    };
    controller = a.createRoomAudioArchive(options);
    assert.equal(await controller.ready(), "ready");
    armed = true;
    if (mode === "current")
      assert.equal(
        controller.captureObject(
          group,
          map,
          f.init.descriptor,
          f.init.bytes,
          () => true,
        ),
        "hole",
      );
    if (mode === "producer")
      assert.equal(
        controller.captureObject(
          group,
          map,
          f.init.descriptor,
          f.init.bytes,
          () => {
            deleteTask = controller.delete();
            return true;
          },
        ),
        "hole",
      );
    if (mode === "owner")
      assert.equal(
        controller.commitPosition({ ...group, sourceSeconds: 1 }, () => {
          deleteTask = controller.delete();
          return true;
        }),
        "unavailable",
      );
    if (mode === "copy")
      assert.equal(
        controller.acceptVerifiedObject({
          group,
          map,
          descriptor: f.media.descriptor,
          copyBytes() {
            deleteTask = controller.delete();
            return new Uint8Array(f.media.bytes);
          },
        }),
        "hole",
      );
    assert.equal(await deleteTask, "deleted");
    await tick();
    assert.equal(store.commits.length, 0);
    assert.equal(store.cursors.size, 0);
  }
});
test("reentrant ready status closes without reporting a usable binding", async () => {
  const store = fakeStore();
  let controller, closing;
  controller = a.createRoomAudioArchive({
    scope,
    expiresAtMs,
    current: () => true,
    onProof: () => {},
    storeFactory: () => Promise.resolve(store),
    onStatus: (status) => {
      if (status.state === "ready") closing = controller.close();
    },
  });
  assert.equal(await controller.ready(), "closed");
  await closing;
  assert.equal(store.closed, true);
});
test("gap is sticky across readiness and position writes, and close reports unmatched drops", async () => {
  const store = fakeStore(),
    locks = fakeLocks(),
    { controller, status } = setup(store, { lockManager: locks });
  const f = await fixture();
  assert.equal(
    controller.acceptProof({ ...f.record, signature: "A".repeat(86) }),
    "rejected",
  );
  await controller.ready();
  assert.equal(
    controller.commitPosition({ ...group, sourceSeconds: 1 }, () => true),
    "queued",
  );
  await controller.flush();
  const saved = status.findLast((x) => x.state === "position-saved");
  assert.equal(saved.gap, true);
  assert.equal(saved.readiness, "ready");
  assert.equal(saved.position, "saved");
  const before = status.filter((x) => x.state === "gap").length;
  assert.equal(controller.acceptVerifiedObject(receiver(f.media)), "queued");
  await controller.close();
  assert.ok(status.filter((x) => x.state === "gap").length > before);
  const last = status.at(-1);
  assert.equal(last.readiness, "closed");
  assert.equal(last.gap, true);
});
test("terminal proof cannot resurrect a room after deletion", async () => {
  const f = await fixture(),
    store = fakeStore(),
    { media, signature, ...body } = f.record;
  const terminal = await a.signArchiveRecord(
    {
      ...body,
      type: "same-end-audio-archive-terminal",
      final: media[0],
      state: "ended",
    },
    pair.privateKey,
  );
  let release;
  store.setGate(new Promise((r) => (release = r)));
  const { controller } = setup(store);
  await controller.ready();
  assert.equal(controller.acceptProof(terminal), "accepted");
  await tick();
  assert.equal(await controller.delete(), "deleted");
  release();
  await tick();
  assert.equal(store.commits.length, 0);
});
test(
  "shutdown stays bounded during stalled storage and reports dropped startup",
  { timeout: 8000 },
  async () => {
    const f = await fixture(),
      store = fakeStore();
    let release;
    const waiting = new Promise((r) => (release = r));
    const { controller, status } = setup(store, {
      privateKey: pair.privateKey,
      storeFactory: async () => {
        await waiting;
        return store;
      },
    });
    assert.equal(
      controller.captureObject(
        group,
        map,
        f.init.descriptor,
        f.init.bytes,
        () => true,
      ),
      "queued",
    );
    const start = Date.now();
    await controller.close();
    const elapsed = Date.now() - start;
    assert.ok(elapsed < 6500, `shutdown took ${elapsed}ms`);
    assert.ok(status.some((x) => x.state === "gap"));
    release();
    await tick();
    assert.equal(store.closed, true);
    assert.equal(store.commits.length, 0);
  },
);
test("short final media and standalone terminal proof survive either arrival order", async () => {
  const f = await fixture(),
    { media, signature, ...body } = f.record,
    short = [...media[0]];
  short[2] = 12000;
  const mediaRecord = await a.signArchiveRecord(
    { ...body, type: "same-end-audio-archive", media: [short] },
    pair.privateKey,
  );
  const terminal = await a.signArchiveRecord(
    {
      ...body,
      type: "same-end-audio-archive-terminal",
      final: short,
      state: "ended",
    },
    pair.privateKey,
  );
  const descriptor = a.archiveRecordDescriptors(mediaRecord).media;
  for (const first of ["media", "terminal"]) {
    const store = fakeStore(),
      { controller } = setup(store);
    await controller.ready();
    if (first === "terminal") {
      controller.acceptProof(terminal);
      await controller.flush();
    }
    controller.acceptProof(mediaRecord);
    controller.acceptVerifiedObject(receiver({ ...f.media, descriptor }));
    await controller.flush();
    if (first === "media") {
      controller.acceptProof(terminal);
      await controller.flush();
    }
    assert.equal(
      store.commits.some(
        (x) =>
          x.proof.type === "same-end-audio-archive-terminal" &&
          x.objects.length === 0,
      ),
      true,
    );
    assert.equal(
      store.commits.some(
        (x) =>
          x.proof.type === "same-end-audio-archive" &&
          x.objects[0].descriptor.durationTicks === 12000,
      ),
      true,
    );
    await controller.close();
  }
});
test("restore retries when a newer missing recording commits during selection", async () => {
  for (const mode of ["changed", "missing"]) {
    const store = fakeStore(),
      other = {
        ...group,
        recordingId: "X".repeat(43),
        epochId: "X".repeat(43),
      };
    const older = {
      group,
      sourceSeconds: 1,
      revision: 1,
      ownerFence: 1,
      deletionGeneration: 0,
      commitOrder: 1,
    };
    const newer = {
      group: other,
      sourceSeconds: 2,
      revision: 1,
      ownerFence: 2,
      deletionGeneration: 0,
      commitOrder: 2,
    };
    store.cursors.set(group.recordingId, older);
    let entered, release;
    const started = new Promise((r) => (entered = r)),
      gate = new Promise((r) => (release = r));
    let calls = 0;
    store.restoreWindow = async (_scope, cursor) => {
      calls++;
      if (cursor.group.recordingId === group.recordingId) {
        entered();
        await gate;
        if (mode === "changed") throw new a.ArchiveSelectionChanged();
        return undefined;
      }
      return undefined;
    };
    const { controller } = setup(store);
    await controller.ready();
    const pending = controller.restoreSaved();
    await started;
    store.cursors.set(other.recordingId, newer);
    release();
    const result = await pending;
    assert.equal(result.status, "missing");
    assert.equal(result.cursor.group.recordingId, other.recordingId);
    assert.equal(calls, 2);
    await controller.close();
  }
});
test("restore stops after two retries if the latest cursor keeps changing", async () => {
  const store = fakeStore();
  store.cursors.set(group.recordingId, {
    group,
    sourceSeconds: 1,
    revision: 1,
    ownerFence: 1,
    deletionGeneration: 0,
    commitOrder: 1,
  });
  let calls = 0;
  store.restoreWindow = async () => {
    calls++;
    throw new a.ArchiveSelectionChanged();
  };
  const { controller } = setup(store);
  await controller.ready();
  assert.deepEqual(await controller.restoreSaved(), { status: "unavailable" });
  assert.equal(calls, 3);
  await controller.close();
});
test("position status announces pending and rejection without clearing gap or readiness", async () => {
  const store = fakeStore(),
    locks = fakeLocks(),
    { controller, status } = setup(store, { lockManager: locks });
  await controller.ready();
  controller.acceptProof({});
  assert.equal(
    controller.commitPosition({ ...group, sourceSeconds: 1 }, () => true),
    "queued",
  );
  await controller.flush();
  assert.equal(status.at(-1).position, "saved");
  let entered, release;
  const started = new Promise((r) => (entered = r)),
    gate = new Promise((r) => (release = r)),
    save = store.saveAudibleCursor;
  store.saveAudibleCursor = async (...args) => {
    entered();
    await gate;
    return save(...args);
  };
  assert.equal(
    controller.commitPosition({ ...group, sourceSeconds: 2 }, () => true),
    "queued",
  );
  assert.equal(status.at(-1).state, "position-pending");
  assert.equal(status.at(-1).position, "pending");
  assert.equal(status.at(-1).gap, true);
  assert.equal(status.at(-1).readiness, "ready");
  await started;
  assert.equal(status.at(-1).position, "pending");
  release();
  await controller.flush();
  assert.equal(status.at(-1).position, "saved");
  assert.equal(
    controller.commitPosition({ ...group, sourceSeconds: 3 }, () => false),
    "unavailable",
  );
  assert.equal(status.at(-1).position, "unavailable");
  assert.equal(status.at(-1).gap, true);
  assert.equal(status.at(-1).readiness, "ready");
  await controller.close();
});

test('primary legacy and aac96 aliases survive slow archive initialization in either order', async () => {
 for(const reverse of [false,true]){
  const f=await fixture(),store=fakeStore();let release;const gate=new Promise(r=>{release=r});
  const {controller,status}=setup(store,{privateKey:pair.privateKey,storeFactory:async()=>{await gate;return store}});
  const legacy={...group,profile:'legacy'},groups=reverse?[group,legacy]:[legacy,group];
  try{
   for(const item of [f.init,f.media])for(const g of groups)assert.equal(controller.captureObject(g,map,item.descriptor,item.bytes,()=>true),'queued',`${g.profile} ${item.descriptor.kind}`);
   f.init.bytes.fill(0);f.media.bytes.fill(0);
   release();assert.equal(await controller.ready(),'ready');await controller.flush();
   assert.deepEqual(store.commits.map(x=>x.proof.group.profile).sort(),['aac96','legacy']);assert.equal(status.some(x=>x.gap),false);
  }finally{release();await controller.close()}
 }
});

test('startup alias requires exact bytes, map, capture and complementary profiles',async()=>{
 for(const variant of ['different-bytes','different-map','different-capture','same-profile']){
  const f=await fixture(),store=fakeStore();let release;const gate=new Promise(r=>{release=r});const {controller,status}=setup(store,{privateKey:pair.privateKey,storeFactory:async()=>{await gate;return store}});
  const legacy={...group,profile:'legacy'},candidate=variant==='same-profile'?legacy:variant==='different-capture'?{...group,recordingId:'S'.repeat(43),epochId:'S'.repeat(43)}:group;
  const bytes=variant==='different-bytes'?new Uint8Array(f.init.bytes.length).fill(99):f.init.bytes;const mapping=variant==='different-map'?{...map,firstCommonTicks:1}:map;
  try{
   assert.equal(controller.captureObject(legacy,map,f.init.descriptor,f.init.bytes,()=>true),'queued');
   if(variant==='same-profile'){
    assert.equal(controller.captureObject(candidate,mapping,f.init.descriptor,bytes,()=>true),'hole',variant);
   }else{
    assert.equal(controller.captureObject(candidate,mapping,f.init.descriptor,bytes,()=>true),'queued',variant);
    // A mismatch occupies the second physical slot; it was not coalesced.
    assert.equal(controller.captureObject(legacy,map,f.media.descriptor,f.media.bytes,()=>true),'hole',variant);
   }
   assert.equal(status.at(-1).firstGap.cause,'source-startup-limit');
  }finally{release();await controller.close()}
 }
});
test('stale startup alias never gains publication authority',async()=>{
 const f=await fixture(),store=fakeStore();let release,alive=true;const gate=new Promise(r=>{release=r});const {controller,status}=setup(store,{privateKey:pair.privateKey,storeFactory:async()=>{await gate;return store}}),legacy={...group,profile:'legacy'};
 try{for(const x of [f.init,f.media]){assert.equal(controller.captureObject(legacy,map,x.descriptor,x.bytes,()=>true),'queued');assert.equal(controller.captureObject(group,map,x.descriptor,x.bytes,()=>alive),'queued')}alive=false;release();assert.equal(await controller.ready(),'ready');await controller.flush();assert.deepEqual(store.commits.map(x=>x.proof.group.profile),['legacy']);assert.equal(status.some(x=>x.gap),true)}finally{release();await controller.close()}
});
test('current startup alias survives stale original for init and media',async()=>{
 for(const originalProfile of ['legacy','aac96']){
  const f=await fixture(),store=fakeStore();let release,alive=true;const gate=new Promise(r=>{release=r});
  const {controller,status}=setup(store,{privateKey:pair.privateKey,storeFactory:async()=>{await gate;return store}}),legacy={...group,profile:'legacy'};
  const original=originalProfile==='legacy'?legacy:group,alias=originalProfile==='legacy'?group:legacy;
  try{
   for(const x of [f.init,f.media]){assert.equal(controller.captureObject(original,map,x.descriptor,x.bytes,()=>alive),'queued');assert.equal(controller.captureObject(alias,map,x.descriptor,x.bytes,()=>true),'queued')}
   alive=false;release();assert.equal(await controller.ready(),'ready');await controller.flush();
   assert.deepEqual(store.commits.map(x=>x.proof.group.profile),[alias.profile]);
   assert.equal(status.some(x=>x.gap),true);
  }finally{release();await controller.close()}
 }
});
test('receiver first gap is bounded, typed, sticky and contains no identifiers',async()=>{
 const f=await fixture(),store=fakeStore(),{controller,status}=setup(store);try{await controller.ready();assert.equal(controller.acceptVerifiedObject(receiver(f.init)),'queued');assert.equal(controller.acceptVerifiedObject(receiver(f.media)),'queued');assert.equal(controller.acceptVerifiedObject(receiver(f.media)),'hole');const first=status.at(-1).firstGap;assert.deepEqual(first,{cause:'receiver-capacity',profile:'aac96',kind:'media',sequence:1});assert(!JSON.stringify(first).includes(sourceKey));controller.acceptProof({...f.record,signature:'A'.repeat(86)});assert.deepEqual(status.at(-1).firstGap,first)}finally{await controller.close()}
});

test('locally captured objects are not queued again by retained host playback',async()=>{
 const f=await fixture(),store=fakeStore(),{controller,status}=setup(store,{privateKey:pair.privateKey});
 try{
  assert.equal(await controller.ready(),'ready');
  for(const item of [f.init,f.media])assert.equal(controller.captureObject(group,map,item.descriptor,item.bytes,()=>true),'queued');
  for(const item of [f.init,f.media,f.media])assert.equal(controller.acceptVerifiedObject(receiver(item)),'queued');
  await controller.flush();assert.equal(status.some(x=>x.gap),false);assert.equal(store.commits.length,1);
 }finally{await controller.close()}
});

test('publisher dedup never grants stale, foreign, or failed source admissions',async()=>{
 for(const variant of ['stale','foreign','different-descriptor','failed']){
  const f=await fixture(),store=fakeStore();let current=true;const {controller,status}=setup(store,{privateKey:pair.privateKey});
  try{
   await controller.ready();
   const bytes=variant==='failed'?new Uint8Array(1):f.init.bytes;
   assert.equal(controller.captureObject(group,map,f.init.descriptor,bytes,()=>current),variant==='failed'?'hole':'queued');
   if(variant==='stale')current=false;
   const event=receiver(f.init);
   if(variant==='foreign')event.group={...group,recordingId:'S'.repeat(43),epochId:'S'.repeat(43)};
   if(variant==='different-descriptor')event.descriptor={...event.descriptor,sequence:42};
   assert.equal(controller.acceptVerifiedObject(event),'queued',variant);
   assert.equal(controller.acceptVerifiedObject(receiver(f.media)),'queued');
   assert.equal(controller.acceptVerifiedObject(receiver(f.media)),'hole',variant);
   assert.equal(status.at(-1).gap,true);
  }finally{await controller.close()}
 }
});

test('default primary aliases and distinct mono init can occupy both startup object slots',async()=>{
 const f=await fixture(),store=fakeStore();let release;const gate=new Promise(r=>{release=r});
 const {controller,status}=setup(store,{privateKey:pair.privateKey,storeFactory:async()=>{await gate;return store}});
 const legacy={...group,profile:'legacy'},mono={...group,profile:'aac48mono',epochId:'S'.repeat(43)};
 const monoBytes=new Uint8Array(200).fill(55),monoInit=[200,...await info(monoBytes)];
 const monoRecord=await a.signArchiveRecord({...f.record,group:mono,init:monoInit},pair.privateKey);
 const monoDescriptor=a.archiveRecordDescriptors(monoRecord).init;
 try{
  assert.equal(controller.captureObject(legacy,map,f.init.descriptor,f.init.bytes,()=>true),'queued');
  assert.equal(controller.captureObject(group,map,f.init.descriptor,f.init.bytes,()=>true),'queued');
  assert.equal(controller.captureObject(mono,map,monoDescriptor,monoBytes,()=>true),'queued');
  assert.equal(status.some(x=>x.gap),false);
  assert.equal(controller.captureObject(mono,map,monoDescriptor,monoBytes,()=>true),'hole');
  assert.equal(status.at(-1).firstGap.cause,'source-startup-limit');
  release();assert.equal(await controller.ready(),'ready');
 }finally{release();await controller.close()}
});

test('retained ingress before publisher admission does not occupy receiver slots',async()=>{
 const f=await fixture(),store=fakeStore(),{controller,status}=setup(store,{privateKey:pair.privateKey});
 try{
  assert.equal(await controller.ready(),'ready');
  for(const item of [f.init,f.media]){
   assert.equal(controller.acceptVerifiedObject(receiver(item)),'queued');
   assert.equal(controller.captureObject(group,map,item.descriptor,item.bytes,()=>true),'queued');
  }
  const next={...f.media,descriptor:{...f.media.descriptor,sequence:2}};
  assert.equal(controller.acceptVerifiedObject(receiver(next)),'queued');
  assert.equal(status.some(x=>x.gap),false);
 }finally{await controller.close()}
});


test('publisher reconciliation retains busy, stale-fence and mismatched incoming objects',async()=>{
 for(const variant of ['busy','stale','mismatch']){
  const f=await fixture(),store=fakeStore(),{controller}=setup(store,{privateKey:pair.privateKey});let release;
  try{
   await controller.ready();
   if(variant==='busy'){
    const gate=new Promise(r=>{release=r});store.setGate(gate);
    assert.equal(controller.acceptProof(f.record),'accepted');
   }
   const event=receiver(f.init);
   if(variant==='mismatch')event.map={...map,firstCommonTicks:1};
   assert.equal(controller.acceptVerifiedObject(event),'queued');
   assert.equal(controller.captureObject(group,map,f.init.descriptor,f.init.bytes,()=>variant!=='stale'),variant==='stale'?'hole':'queued');
   assert.equal(controller.acceptVerifiedObject(receiver(f.media)),'queued');
   assert.equal(controller.acceptVerifiedObject(receiver(f.media)),'hole',variant);
  }finally{release?.();await controller.close()}
 }
});

test('first receiver capacity snapshot preserves busy and unmatched pending evidence without IDs',async()=>{
 const f=await fixture(),store=fakeStore();let release;store.setGate(new Promise(r=>{release=r}));
 const {controller}=setup(store,{qualificationDiagnostics:true});
 try{
  await controller.ready();assert.equal(controller.acceptProof(f.record),'accepted');
  assert.equal(controller.acceptVerifiedObject(receiver(f.init)),'queued');
  const other=receiver(f.media);other.group={...group,recordingId:'S'.repeat(43),epochId:'S'.repeat(43)};
  assert.equal(controller.acceptVerifiedObject(other),'queued');
  assert.equal(controller.acceptVerifiedObject(receiver(f.media)),'hole');
  const snap=controller.qualificationDiagnostics();assert.equal(snap.proofCount,1);
  assert.deepEqual(snap.pending.map(({profile,kind,sequence,busy,hasMatchingProof})=>({profile,kind,sequence,busy,hasMatchingProof})),[
   {profile:'aac96',kind:'init',sequence:0,busy:true,hasMatchingProof:true},
   {profile:'aac96',kind:'media',sequence:1,busy:false,hasMatchingProof:false}]);
  assert(snap.pending.every(x=>Number.isFinite(x.ageMs)&&x.ageMs>=0));assert(!JSON.stringify(snap).includes(group.recordingId));
  snap.pending.length=0;assert.equal(controller.qualificationDiagnostics().pending.length,2);
 }finally{release();await controller.close()}
});

test('first receiver expiry snapshot includes object before it is released',async()=>{
 const f=await fixture(),store=fakeStore(),{controller,status}=setup(store,{qualificationDiagnostics:true});const clock=Date.now;let now=clock();
 try{
  Date.now=()=>now;await controller.ready();assert.equal(controller.acceptVerifiedObject(receiver(f.init)),'queued');
  now+=5001;controller.acceptProof(f.record);
  assert.equal(status.find(x=>x.firstGap)?.firstGap.cause,'receiver-expired');
  const snap=controller.qualificationDiagnostics();assert.equal(snap.pending.length,1);assert.equal(snap.pending[0].kind,'init');assert.equal(snap.pending[0].ageMs,5001);assert.equal(snap.pending[0].hasMatchingProof,true);
 }finally{Date.now=clock;await controller.close()}
});

test('qualification generation is test-only and retires with the controller',async()=>{
 const first=setup(fakeStore()),second=setup(fakeStore(),{qualificationDiagnostics:true});
 try{
  await first.controller.ready();await second.controller.ready();
  assert.equal(first.controller.qualificationGeneration(),null);assert.equal(second.controller.qualificationGeneration(),0);
  await second.controller.close();assert.equal(second.controller.qualificationGeneration(),null);
 }finally{await first.controller.close();await second.controller.close()}
});
