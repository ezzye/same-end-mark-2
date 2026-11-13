import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { build } from "esbuild";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
globalThis.crypto ??= webcrypto;
const local = resolve("source-signature.mjs");
const source = existsSync(local)
  ? local
  : "/Users/errolelliott/IdeaProjects/same-end-mark-2/.local/worktrees/same-end-adaptive-audio-20261109/apps/family-pilot/source-signature.mjs";
const built = await build({
  stdin: {
    contents:
      "export * from './src/audio-archive-contract';export * from './src/audio-archive-store';export * from './src/object-integrity';export * from './src/archive-range-qualification';export * from './src/archive-terminal-qualification';export * from './src/app-audio-archive-local-read';export * from './src/room-audio-archive';export * from './src/retained-audio-receiver';export * from './src/live-audio-rendition-contract'",
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
  plugins: [
    {
      name: "original-signature",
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
// Serial, rollback-capable transaction fake. This verifies store decisions, not browser IDB behaviour.
function fakeIDB() {
  let exists = false,
    tail = Promise.resolve();
  const data = new Map();
  return {
    data,
    open() {
      const request = {};
      queueMicrotask(() => {
        let tx;
        const db = {
          objectStoreNames: { contains: (n) => data.has(n) },
          createObjectStore: (n) => data.set(n, new Map()),
          close() {},
          transaction(names, mode) {
            let local;
            let pending = 0,
              started = false,
              aborted = false,
              completed = false,
              release;
            const previous = tail;
            tail = new Promise((r) => (release = r));
            previous.then(() => {
              local = new Map(
                [...data].map(([k, v]) => [
                  k,
                  new Map([...v].map(([a, b]) => [a, structuredClone(b)])),
                ]),
              );
            });
            const t = {
              error: null,
              abort() {
                if (completed) return;
                aborted = true;
                queueMicrotask(() => {
                  t.onabort?.();
                  completed = true;
                  release();
                });
              },
              objectStore(n) {
                return {
                  get(k) {
                    return req(() => structuredClone(local.get(n).get(k)));
                  },
                  put(v, k) {
                    return req(() => {
                      local.get(n).set(k, structuredClone(v));
                      return k;
                    });
                  },
                  delete(k) {
                    return req(() => local.get(n).delete(k));
                  },
                };
              },
            };
            function finish() {
              if (!started || pending || aborted || completed) return;
              setTimeout(() => {
                if (pending || aborted || completed) return;
                completed = true;
                if (mode === "readwrite")
                  for (const [name, map] of local) data.set(name, map);
                t.oncomplete?.();
                release();
              }, 0);
            }
            function req(fn) {
              const r = {};
              pending++;
              previous.then(() => {
                if (aborted) return;
                started = true;
                queueMicrotask(() => {
                  if (aborted) return;
                  try {
                    r.result = fn();
                    r.onsuccess?.();
                  } catch (e) {
                    t.error = e;
                    t.abort();
                  }
                  pending--;
                  finish();
                });
              });
              return r;
            }
            previous.then(() => {
              started = true;
              finish();
            });
            return t;
          },
        };
        request.result = db;
        if (!exists) {
          exists = true;
          request.transaction = { abort() {} };
          request.onupgradeneeded?.({ oldVersion: 0 });
        }
        request.onsuccess?.();
      });
      return request;
    },
  };
}
const key = await crypto.subtle.generateKey("Ed25519", true, [
  "sign",
  "verify",
]);
const sourceKey = Buffer.from(
  await crypto.subtle.exportKey("raw", key.publicKey),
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
  };
const hex = (x) => Buffer.from(x).toString("hex");
async function hashes(bytes) {
  const { info } = await a.buildObjectInfo(bytes);
  return [
    hex(await crypto.subtle.digest("SHA-1", info)),
    hex(await crypto.subtle.digest("SHA-256", bytes)),
  ];
}
async function fixture(sequence = 1, duration = 48000) {
  const initBytes = new Uint8Array(200).fill(239),
    mediaBytes = new Uint8Array(200).fill(sequence);
  const init = [200, ...(await hashes(initBytes))],
    media = [
      sequence,
      (sequence - 1) * 48000,
      duration,
      200,
      ...(await hashes(mediaBytes)),
    ];
  const base = {
    version: 1,
    roomId: scope.roomId,
    sourceKey,
    group,
    policy: { roomExpiresAtMs: 123456, forward: "members-until-expiry" },
    map,
    init,
  };
  const record = await a.signArchiveRecord(
      { ...base, type: "same-end-audio-archive", media: [media] },
      key.privateKey,
    ),
    d = a.archiveRecordDescriptors(record);
  return {
    base,
    record,
    objects: [
      { descriptor: d.init, bytes: initBytes },
      { descriptor: d.media, bytes: mediaBytes },
    ],
    media,
  };
}
async function open(options) {
  globalThis.indexedDB = fakeIDB();
  return a.openAudioArchiveStore(options);
}
test("durable sparse media, owner fences and deletion tombstone", async () => {
  const store = await open(),
    f = await fixture();
  assert.equal(
    await store.commitVerifiedRecordAndRefs(scope, f.record, f.objects, 0),
    "committed",
  );
  assert.equal(
    await store.commitVerifiedRecordAndRefs(scope, f.record, f.objects, 0),
    "idempotent",
  );
  assert.deepEqual(
    (await store.coverage(scope, group, 1, 8)).items.map((x) => x.sequence),
    [1],
  );
  assert.deepEqual(
    (await store.loadVerified(scope, group, 1, 0, new AbortController().signal))
      .object.bytes,
    f.objects[1].bytes,
  );
  const one = await store.acquireCursorOwner(scope, group.recordingId, 0),
    two = await store.acquireCursorOwner(scope, group.recordingId, 0);
  const cursor = {
    group,
    sourceSeconds: 0.25,
    revision: 0,
    commitOrder: 0,
    ...one,
  };
  assert.equal(
    await store.saveAudibleCursor(scope, cursor, 0, () => true),
    "stale",
  );
  assert.equal(
    await store.saveAudibleCursor(scope, { ...cursor, ...two }, 0, () => true),
    "saved",
  );
  assert.equal((await store.readCursor(scope, group.recordingId)).revision, 1);
  assert.equal(await store.deleteRoomAndAdvanceTombstone(scope), 1);
  assert.equal(
    await store.commitVerifiedRecordAndRefs(scope, f.record, f.objects, 0),
    "stale",
  );
  assert.equal(await store.readCursor(scope, group.recordingId), undefined);
  await store.close();
});
test("short media stays invisible until matching terminal, and null terminal conflicts in either order", async () => {
  const store = await open(),
    f = await fixture(1, 12000);
  assert.equal(
    await store.commitVerifiedRecordAndRefs(scope, f.record, f.objects, 0),
    "committed",
  );
  assert.deepEqual((await store.coverage(scope, group, 1, 8)).items, []);
  assert.equal(
    await store.loadVerified(scope, group, 1, 0, new AbortController().signal),
    undefined,
  );
  const terminal = await a.signArchiveRecord(
    {
      ...f.base,
      type: "same-end-audio-archive-terminal",
      final: f.media,
      state: "ended",
    },
    key.privateKey,
  );
  assert.equal(
    await store.commitVerifiedRecordAndRefs(scope, terminal, [], 0),
    "committed",
  );
  assert.equal((await store.coverage(scope, group, 1, 8)).items.length, 2);
  await store.close();
  for (const firstNull of [false, true]) {
    const s = await open(),
      empty = await a.signArchiveRecord(
        {
          ...f.base,
          type: "same-end-audio-archive-terminal",
          final: null,
          state: "ended",
        },
        key.privateKey,
      );
    if (firstNull) {
      assert.equal(
        await s.commitVerifiedRecordAndRefs(scope, empty, [], 0),
        "committed",
      );
      assert.equal(
        await s.commitVerifiedRecordAndRefs(scope, f.record, f.objects, 0),
        "conflict",
      );
    } else {
      assert.equal(
        await s.commitVerifiedRecordAndRefs(scope, f.record, f.objects, 0),
        "committed",
      );
      assert.equal(
        await s.commitVerifiedRecordAndRefs(scope, empty, [], 0),
        "conflict",
      );
    }
    assert.deepEqual((await s.coverage(scope, group, 1, 8)).items, []);
    await s.close();
  }
});
test("quota refusal and invalid bytes preserve earlier objects", async () => {
  const s = await open({ roomBytes: 7000, globalBytes: 7000 }),
    f = await fixture(),
    other = await fixture(2);
  assert.equal(
    await s.commitVerifiedRecordAndRefs(scope, f.record, f.objects, 0),
    "committed",
  );
  const corrupt = other.objects.map((x) => ({
    ...x,
    bytes: new Uint8Array(x.bytes.length),
  }));
  await assert.rejects(
    s.commitVerifiedRecordAndRefs(scope, other.record, corrupt, 0),
    /integrity/,
  );
  const before = await s.loadVerified(
    scope,
    group,
    1,
    0,
    new AbortController().signal,
  );
  assert.deepEqual(before.object.bytes, f.objects[1].bytes);
  let result = "committed";
  for (let n = 2; n < 20 && result !== "quota"; n++) {
    const v = await fixture(n);
    result = await s.commitVerifiedRecordAndRefs(scope, v.record, v.objects, 0);
  }
  assert.equal(result, "quota");
  assert.deepEqual(
    (await s.loadVerified(scope, group, 1, 0, new AbortController().signal))
      .object.bytes,
    f.objects[1].bytes,
  );
  await s.close();
});
test("deletion wins while object hashing is in flight", async () => {
  const s = await open(),
    f = await fixture();
  const original = globalThis.crypto,
    subtle = original.subtle;
  let release, begun;
  const gate = new Promise((r) => (release = r)),
    started = new Promise((r) => (begun = r));
  let once = true;
  const wrapped = new Proxy(subtle, {
    get(target, key) {
      if (key === "digest")
        return async (...args) => {
          if (once) {
            once = false;
            begun();
            await gate;
          }
          return target.digest(...args);
        };
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  Object.defineProperty(globalThis, "crypto", {
    value: { subtle: wrapped },
    configurable: true,
  });
  try {
    const committing = s.commitVerifiedRecordAndRefs(
      scope,
      f.record,
      f.objects,
      0,
    );
    await started;
    assert.equal(await s.deleteRoomAndAdvanceTombstone(scope), 1);
    release();
    assert.equal(await committing, "stale");
    assert.equal(
      await s.loadVerified(scope, group, 1, 1, new AbortController().signal),
      undefined,
    );
  } finally {
    release();
    Object.defineProperty(globalThis, "crypto", {
      value: original,
      configurable: true,
    });
    await s.close();
  }
});
test("sparse records remain gaps, and conflicting final extensions quarantine the group", async () => {
  const s = await open(),
    one = await fixture(1),
    three = await fixture(3);
  assert.equal(
    await s.commitVerifiedRecordAndRefs(scope, three.record, three.objects, 0),
    "committed",
  );
  assert.equal(
    await s.commitVerifiedRecordAndRefs(scope, one.record, one.objects, 0),
    "committed",
  );
  assert.deepEqual(
    (await s.coverage(scope, group, 1, 8)).items.map((x) => x.sequence),
    [1, 3],
  );
  const terminal = await a.signArchiveRecord(
    {
      ...one.base,
      type: "same-end-audio-archive-terminal",
      final: one.media,
      state: "ended",
    },
    key.privateKey,
  );
  assert.equal(
    await s.commitVerifiedRecordAndRefs(scope, terminal, [], 0),
    "conflict",
  );
  assert.deepEqual((await s.coverage(scope, group, 1, 8)).items, []);
  await s.close();
});
test("record-only terminal proof lookup is checked and deletion fences a delayed digest", async () => {
  const s = await open(),
    f = await fixture();
  const terminal = await a.signArchiveRecord(
    {
      ...f.base,
      type: "same-end-audio-archive-terminal",
      final: null,
      state: "ended",
    },
    key.privateKey,
  );
  const digest = await a.archiveRecordDigest(terminal);
  assert.equal(
    await s.commitVerifiedRecordAndRefs(scope, terminal, [], 0),
    "committed",
  );
  assert.deepEqual(
    await s.getVerifiedRecord(scope, digest, 0, new AbortController().signal),
    terminal,
  );
  await assert.rejects(
    s.getVerifiedRecord(scope, "bad", 0, new AbortController().signal),
    /lookup/,
  );
  const original = globalThis.crypto,
    subtle = original.subtle;
  let release, begun;
  const gate = new Promise((r) => (release = r)),
    started = new Promise((r) => (begun = r));
  let once = true;
  const wrapped = new Proxy(subtle, {
    get(target, key) {
      if (key === "digest")
        return async (...args) => {
          if (once) {
            once = false;
            begun();
            await gate;
          }
          return target.digest(...args);
        };
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  Object.defineProperty(globalThis, "crypto", {
    value: { subtle: wrapped },
    configurable: true,
  });
  try {
    const lookup = s.getVerifiedRecord(
      scope,
      digest,
      0,
      new AbortController().signal,
    );
    await started;
    await s.deleteRoomAndAdvanceTombstone(scope);
    release();
    await assert.rejects(lookup, /stale/i);
  } finally {
    release();
    Object.defineProperty(globalThis, "crypto", {
      value: original,
      configurable: true,
    });
    await s.close();
  }
});
test("corrupt stored proof is rejected without erasing archive", async () => {
  const s = await open(),
    f = await fixture();
  const terminal = await a.signArchiveRecord(
      {
        ...f.base,
        type: "same-end-audio-archive-terminal",
        final: null,
        state: "ended",
      },
      key.privateKey,
    ),
    digest = await a.archiveRecordDigest(terminal);
  await s.commitVerifiedRecordAndRefs(scope, terminal, [], 0);
  assert.deepEqual(
    await s.getVerifiedRecord(scope, digest, 0, new AbortController().signal),
    terminal,
  );
  const rooms = globalThis.indexedDB.data.get("rooms"),
    roomKey = JSON.stringify([scope.roomId, scope.sourceKey]),
    row = rooms.get(roomKey);
  row.groups[0].proofs[0].record.signature = "A".repeat(86);
  rooms.set(roomKey, row);
  await assert.rejects(
    s.getVerifiedRecord(scope, digest, 0, new AbortController().signal),
  );
  assert.equal(rooms.has(roomKey), true);
  await s.close();
});
test("object snapshots reject getters without invoking them", async () => {
  const s = await open(),
    f = await fixture();
  let calls = 0;
  const descriptor = { ...f.objects[0].descriptor };
  Object.defineProperty(descriptor, "sha256", {
    enumerable: true,
    get() {
      calls++;
      return "a".repeat(64);
    },
  });
  await assert.rejects(
    s.commitVerifiedRecordAndRefs(
      scope,
      f.record,
      [{ descriptor, bytes: f.objects[0].bytes }],
      0,
    ),
    /descriptor/i,
  );
  assert.equal(calls, 0);
  await s.close();
});
function gateNextDigest() {
  const original = globalThis.crypto,
    subtle = original.subtle;
  let release, begun;
  const gate = new Promise((r) => (release = r)),
    started = new Promise((r) => (begun = r));
  let once = true;
  const wrapped = new Proxy(subtle, {
    get(target, key) {
      if (key === "digest")
        return async (...args) => {
          if (once) {
            once = false;
            begun();
            await gate;
          }
          return target.digest(...args);
        };
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  Object.defineProperty(globalThis, "crypto", {
    value: { subtle: wrapped },
    configurable: true,
  });
  return {
    started,
    release,
    restore() {
      release();
      Object.defineProperty(globalThis, "crypto", {
        value: original,
        configurable: true,
      });
    },
  };
}
test("owned scope and cursor survive caller mutation and reentrant callbacks", async () => {
  const s = await open(),
    f = await fixture(),
    inputScope = { ...scope };
  const gate = gateNextDigest();
  try {
    const pending = s.commitVerifiedRecordAndRefs(
      inputScope,
      f.record,
      f.objects,
      0,
    );
    await gate.started;
    inputScope.roomId = "other";
    f.objects[0].bytes.fill(0);
    gate.release();
    assert.equal(await pending, "committed");
    assert.equal(await s.currentGeneration({ ...scope, roomId: "other" }), 0);
    assert.equal(
      globalThis.indexedDB.data
        .get("rooms")
        .has(JSON.stringify(["other", sourceKey])),
      false,
    );
    const fence = await s.acquireCursorOwner(scope, group.recordingId, 0);
    const mutableGroup = { ...group },
      cursor = {
        group: mutableGroup,
        sourceSeconds: 1,
        revision: 0,
        commitOrder: 0,
        ...fence,
      };
    assert.equal(
      await s.saveAudibleCursor(scope, cursor, 0, () => {
        cursor.sourceSeconds = 99;
        mutableGroup.recordingId = "X".repeat(43);
        return true;
      }),
      "saved",
    );
    assert.equal(
      (await s.readCursor(scope, group.recordingId)).sourceSeconds,
      1,
    );
    let calls = 0;
    const unsafe = { sourceKey };
    Object.defineProperty(unsafe, "roomId", {
      enumerable: true,
      get() {
        calls++;
        return "room";
      },
    });
    await assert.rejects(s.currentGeneration(unsafe), /accessor/);
    assert.equal(calls, 0);
  } finally {
    gate.restore();
    await s.close();
  }
});
test("quarantine revokes inflight load, proof lookup and coverage", async () => {
  for (const operation of ["load", "proof", "coverage"]) {
    const s = await open(),
      f = await fixture();
    assert.equal(
      await s.commitVerifiedRecordAndRefs(scope, f.record, f.objects, 0),
      "committed",
    );
    const digest = await a.archiveRecordDigest(f.record);
    const terminal = await a.signArchiveRecord(
      {
        ...f.base,
        type: "same-end-audio-archive-terminal",
        final: f.media,
        state: "ended",
      },
      key.privateKey,
    );
    if (operation === "coverage")
      assert.equal(
        await s.commitVerifiedRecordAndRefs(scope, terminal, [], 0),
        "committed",
      );
    const bad = await a.signArchiveRecord(
      {
        ...f.base,
        type: "same-end-audio-archive-terminal",
        final: null,
        state: "ended",
      },
      key.privateKey,
    );
    const gate = gateNextDigest();
    try {
      const pending =
        operation === "load"
          ? s.loadVerified(scope, group, 1, 0, new AbortController().signal)
          : operation === "proof"
            ? s.getVerifiedRecord(
                scope,
                digest,
                0,
                new AbortController().signal,
              )
            : s.coverage(scope, group, 2, 8);
      await gate.started;
      assert.equal(
        await s.commitVerifiedRecordAndRefs(scope, bad, [], 0),
        "conflict",
      );
      gate.release();
      await assert.rejects(pending, /stale/i);
    } finally {
      gate.restore();
      await s.close();
    }
  }
});
test("verified recommit repairs missing or corrupt init and media without double charge", async () => {
  for (const mode of ["missing", "corrupt"]) {
    const s = await open(),
      f = await fixture();
    await s.commitVerifiedRecordAndRefs(scope, f.record, f.objects, 0);
    const objects = globalThis.indexedDB.data.get("objects"),
      rooms = globalThis.indexedDB.data.get("rooms");
    const roomKey = JSON.stringify([scope.roomId, scope.sourceKey]),
      before = rooms.get(roomKey).charge;
    for (const item of f.objects) {
      const k = JSON.stringify([
        scope.roomId,
        scope.sourceKey,
        item.descriptor.sha256,
        item.descriptor.lengthBytes,
      ]);
      if (mode === "missing") objects.delete(k);
      else objects.set(k, new Uint8Array(item.bytes.length));
    }
    assert.equal(
      await s.commitVerifiedRecordAndRefs(scope, f.record, f.objects, 0),
      "idempotent",
    );
    assert.equal(rooms.get(roomKey).charge, before);
    for (const item of f.objects)
      assert.deepEqual(
        (
          await s.loadVerified(
            scope,
            group,
            item.descriptor.sequence,
            0,
            new AbortController().signal,
          )
        ).object.bytes,
        item.bytes,
      );
    await s.close();
  }
});
test("group pages use one deterministic order for mixed base64url identifiers", async () => {
  const s = await open(),
    f = await fixture(),
    ids = ["A", "a", "_", "-", "Z", "z"];
  for (const id of ids) {
    const capture = id.repeat(43),
      g = { ...group, recordingId: capture, epochId: capture };
    const record = await a.signArchiveRecord(
      { ...f.base, group: g, type: "same-end-audio-archive", media: [f.media] },
      key.privateKey,
    );
    assert.equal(
      await s.commitVerifiedRecordAndRefs(scope, record, f.objects, 0),
      "committed",
    );
  }
  const seen = [];
  let after = null;
  do {
    const page = await s.discoverPage(scope, after, 1);
    seen.push(...page.groups.map((x) => x.group.recordingId[0]));
    after = page.next;
  } while (after);
  assert.deepEqual(seen, [...ids].sort());
  await s.close();
});
test("degraded discovery is explicit and coverage continues past eight missing payloads", async () => {
  const s = await open(),
    values = [];
  for (let n = 1; n <= 9; n++) {
    const f = await fixture(n);
    values.push(f);
    assert.equal(
      await s.commitVerifiedRecordAndRefs(scope, f.record, f.objects, 0),
      "committed",
    );
  }
  const objects = globalThis.indexedDB.data.get("objects");
  for (const f of values.slice(0, 8)) {
    const d = f.objects[1].descriptor;
    objects.delete(
      JSON.stringify([scope.roomId, scope.sourceKey, d.sha256, d.lengthBytes]),
    );
  }
  await assert.rejects(s.discoverPage(scope, null, 1), /degraded/i);
  const first = await s.coverage(scope, group, 1, 8);
  assert.deepEqual(first.items, []);
  assert.equal(first.nextSequence, 9);
  const second = await s.coverage(scope, group, first.nextSequence, 8);
  assert.deepEqual(
    second.items.map((x) => x.sequence),
    [9],
  );
  await s.close();
});
test(
  "near-cap proof validation yields to the event loop",
  { timeout: 120000 },
  async (t) => {
    const s = await open(),
      f = await fixture();
    await s.commitVerifiedRecordAndRefs(scope, f.record, f.objects, 0);
    const proofs = [];
    for (let start = 1; start <= 8191; start += 64) {
      const batch = Array.from(
        { length: Math.min(64, 8192 - start) },
        (_, i) => start + i,
      );
      const records = await Promise.all(
        batch.map(async (seq) => {
          const media = [seq, (seq - 1) * 48000, 48000, ...f.media.slice(3)];
          const record = await a.signArchiveRecord(
            { ...f.base, type: "same-end-audio-archive", media: [media] },
            key.privateKey,
          );
          return { record, digest: await a.archiveRecordDigest(record) };
        }),
      );
      proofs.push(...records);
    }
    const rooms = globalThis.indexedDB.data.get("rooms"),
      roomKey = JSON.stringify([scope.roomId, scope.sourceKey]);
    const room = rooms.get(roomKey);
    room.groups[0].proofs = proofs;
    room.inventoryRevision++;
    const chargeCopy = {
      ...room,
      charge: 0,
      inventoryRevision: 0,
      groups: room.groups.map((g) => ({ ...g, quarantined: false })),
    };
    room.charge =
      new TextEncoder().encode(JSON.stringify(chargeCopy)).length +
      1024 +
      Object.keys(room.objects).length * 128 +
      room.groups.length * 512 +
      Object.values(room.objects).reduce((x, y) => x + y, 0);
    rooms.set(roomKey, room);
    globalThis.indexedDB.data
      .get("global")
      .set("total", { version: 1, charge: room.charge });
    let last = performance.now(),
      maximum = 0,
      ticks = 0;
    const timer = setInterval(() => {
      const now = performance.now();
      maximum = Math.max(maximum, now - last);
      last = now;
      ticks++;
    }, 5);
    const started = performance.now();
    let postAppendMs = 0;
    try {
      const loaded = await s.loadVerified(
        scope,
        group,
        8191,
        0,
        new AbortController().signal,
      );
      assert.equal(loaded.object.descriptor.sequence, 8191);
      const page = await s.coverage(scope, group, 1, 8);
      assert.equal(page.items.length, 8);
      const media = [8192, 8191 * 48000, 48000, ...f.media.slice(3)];
      const added = await a.signArchiveRecord(
        { ...f.base, type: "same-end-audio-archive", media: [media] },
        key.privateKey,
      );
      assert.equal(
        await s.commitVerifiedRecordAndRefs(scope, added, [], 0),
        "committed",
      );
      const afterAppend = performance.now();
      const old = await s.getVerifiedRecord(
        scope,
        proofs[0].digest,
        0,
        new AbortController().signal,
      );
      postAppendMs = performance.now() - afterAppend;
      assert.equal(old.media[0][0], 1);
      assert.ok(
        postAppendMs < 4000,
        `validated prefix was not reused: ${postAppendMs.toFixed(0)} ms`,
      );
    } finally {
      clearInterval(timer);
      await s.close();
    }
    t.diagnostic(
      `8191 proofs, load and coverage plus append; elapsed ${(performance.now() - started).toFixed(0)} ms; post-append old-proof lookup ${postAppendMs.toFixed(0)} ms; max 5 ms timer gap ${maximum.toFixed(1)} ms; ${ticks} timer ticks; serial IDB fake, no browser audio`,
    );
    assert.ok(ticks > 50, "validation should yield repeatedly");
    assert.ok(
      maximum < 500,
      `unexpected event-loop stall: ${maximum.toFixed(1)} ms`,
    );
  },
);
test("inflight load keeps its owned group and rejects a wrong scope", async () => {
  const s = await open(),
    f = await fixture();
  await s.commitVerifiedRecordAndRefs(scope, f.record, f.objects, 0);
  await assert.rejects(
    s.commitVerifiedRecordAndRefs(
      { ...scope, roomId: "wrong" },
      f.record,
      f.objects,
      0,
    ),
  );
  const mutableGroup = { ...group },
    inputScope = { ...scope },
    gate = gateNextDigest();
  try {
    const pending = s.loadVerified(
      inputScope,
      mutableGroup,
      1,
      0,
      new AbortController().signal,
    );
    await gate.started;
    mutableGroup.recordingId = "X".repeat(43);
    inputScope.roomId = "other";
    gate.release();
    const result = await pending;
    assert.deepEqual(result.record.group, group);
  } finally {
    gate.restore();
    await s.close();
  }
});
test("append-only commits do not starve older loads, proof lookup or coverage", async () => {
  const s = await open(),
    first = await fixture(1),
    records = [];
  await s.commitVerifiedRecordAndRefs(scope, first.record, first.objects, 0);
  const digest = await a.archiveRecordDigest(first.record);
  for (let i = 2; i <= 10; i++) records.push(await fixture(i));
  const gate = gateNextDigest();
  try {
    const pending = s.loadVerified(
      scope,
      group,
      1,
      0,
      new AbortController().signal,
    );
    await gate.started;
    for (const value of records.slice(0, 3))
      assert.equal(
        await s.commitVerifiedRecordAndRefs(
          scope,
          value.record,
          value.objects,
          0,
        ),
        "committed",
      );
    gate.release();
    assert.equal((await pending).object.descriptor.sequence, 1);
    for (const value of records.slice(3)) {
      const [result, proof, page] = await Promise.all([
        s.commitVerifiedRecordAndRefs(scope, value.record, value.objects, 0),
        s.getVerifiedRecord(scope, digest, 0, new AbortController().signal),
        s.coverage(scope, group, 1, 1),
      ]);
      assert.equal(result, "committed");
      assert.deepEqual(proof, first.record);
      assert.equal(page.items[0].sequence, 1);
    }
  } finally {
    gate.restore();
    await s.close();
  }
});
async function savedCursor(store, position) {
  const owner = await store.acquireCursorOwner(scope, group.recordingId, 0);
  const candidate = {
    group,
    sourceSeconds: position,
    revision: 0,
    commitOrder: 0,
    ...owner,
  };
  assert.equal(
    await store.saveAudibleCursor(scope, candidate, 0, () => true),
    "saved",
  );
  return store.readCursor(scope, group.recordingId);
}
test("restore locates containing segment and preroll from saved source time", async () => {
  const s = await open();
  for (let n = 1; n <= 4; n++) {
    const f = await fixture(n);
    await s.commitVerifiedRecordAndRefs(scope, f.record, f.objects, 0);
  }
  const cursor = await savedCursor(s, 2.0);
  const result = await s.restoreWindow(
    scope,
    cursor,
    0,
    new AbortController().signal,
  );
  assert.equal(result.ended, false);
  assert.deepEqual(
    result.objects.map((x) => x.descriptor.sequence),
    [0, 2, 3, 4],
  );
  assert.equal(result.cursor.sourceSeconds, 2);
  assert.ok(result.records.every((r) => r.roomId === scope.roomId));
  await s.close();
});
test("restore reports gaps, terminal end and deletion without reviving a head", async () => {
  const s = await open(),
    one = await fixture(1),
    three = await fixture(3);
  await s.commitVerifiedRecordAndRefs(scope, one.record, one.objects, 0);
  await s.commitVerifiedRecordAndRefs(scope, three.record, three.objects, 0);
  let cursor = await savedCursor(s, 2.1);
  assert.equal(
    await s.restoreWindow(scope, cursor, 0, new AbortController().signal),
    undefined,
  );
  await s.close();
  const t = await open(),
    f = await fixture(1);
  await t.commitVerifiedRecordAndRefs(scope, f.record, f.objects, 0);
  const terminal = await a.signArchiveRecord(
    {
      ...f.base,
      type: "same-end-audio-archive-terminal",
      final: f.media,
      state: "ended",
    },
    key.privateKey,
  );
  await t.commitVerifiedRecordAndRefs(scope, terminal, [], 0);
  cursor = await savedCursor(t, 1);
  const end = await t.restoreWindow(
    scope,
    cursor,
    0,
    new AbortController().signal,
  );
  assert.equal(end.ended, true);
  assert.deepEqual(
    end.objects.map((x) => x.descriptor.sequence),
    [0, 1],
  );
  assert.ok(
    end.records.some((x) => x.type === "same-end-audio-archive-terminal"),
  );
  await t.deleteRoomAndAdvanceTombstone(scope);
  assert.equal(
    await t.restoreWindow(scope, cursor, 0, new AbortController().signal),
    undefined,
  );
  await t.close();
});
test("restore is fenced against concurrent quarantine and deletion", async () => {
  for (const action of ["conflict", "delete"]) {
    const s = await open(),
      f = await fixture();
    await s.commitVerifiedRecordAndRefs(scope, f.record, f.objects, 0);
    const cursor = await savedCursor(s, 0.25);
    const terminal = await a.signArchiveRecord(
      {
        ...f.base,
        type: "same-end-audio-archive-terminal",
        final: null,
        state: "ended",
      },
      key.privateKey,
    );
    const gate = gateNextDigest();
    try {
      const pending = s.restoreWindow(
        scope,
        cursor,
        0,
        new AbortController().signal,
      );
      await gate.started;
      if (action === "conflict")
        assert.equal(
          await s.commitVerifiedRecordAndRefs(scope, terminal, [], 0),
          "conflict",
        );
      else assert.equal(await s.deleteRoomAndAdvanceTombstone(scope), 1);
      gate.release();
      const result = await pending.catch((e) => {
        assert.match(e.message, /stale/i);
        return undefined;
      });
      assert.equal(result, undefined);
    } finally {
      gate.restore();
      await s.close();
    }
  }
});
test("restore requires a terminal proof for a short final fragment", async () => {
  const s = await open(),
    f = await fixture(1, 12000);
  await s.commitVerifiedRecordAndRefs(scope, f.record, f.objects, 0);
  const cursor = await savedCursor(s, 0.1);
  assert.equal(
    await s.restoreWindow(scope, cursor, 0, new AbortController().signal),
    undefined,
  );
  const terminal = await a.signArchiveRecord(
    {
      ...f.base,
      type: "same-end-audio-archive-terminal",
      final: f.media,
      state: "ended",
    },
    key.privateKey,
  );
  await s.commitVerifiedRecordAndRefs(scope, terminal, [], 0);
  const restored = await s.restoreWindow(
    scope,
    cursor,
    0,
    new AbortController().signal,
  );
  assert.equal(restored.ended, false);
  assert.ok(
    restored.records.some((r) => r.type === "same-end-audio-archive-terminal"),
  );
  assert.deepEqual(
    restored.objects.map((o) => o.descriptor.sequence),
    [0, 1],
  );
  await s.close();
});
test("restore limits the window to eight media and nine importer proofs", async () => {
  const s = await open();
  let last;
  for (let n = 1; n <= 9; n++) {
    last = await fixture(n);
    assert.equal(
      await s.commitVerifiedRecordAndRefs(scope, last.record, last.objects, 0),
      "committed",
    );
  }
  const terminal = await a.signArchiveRecord(
    {
      ...last.base,
      type: "same-end-audio-archive-terminal",
      final: last.media,
      state: "ended",
    },
    key.privateKey,
  );
  await s.commitVerifiedRecordAndRefs(scope, terminal, [], 0);
  const cursor = await savedCursor(s, 2.0);
  const result = await s.restoreWindow(
    scope,
    cursor,
    0,
    new AbortController().signal,
  );
  assert.deepEqual(
    result.objects.map((x) => x.descriptor.sequence),
    [0, 2, 3, 4, 5, 6, 7, 8, 9],
  );
  assert.equal(result.records.length, 9);
  assert.ok(
    result.records.some((r) => r.type === "same-end-audio-archive-terminal"),
  );
  await s.close();
});
test("restore final fence checks persisted cursor and owner together", async () => {
  for (const action of ["advance", "takeover"]) {
    const s = await open(),
      f = await fixture();
    await s.commitVerifiedRecordAndRefs(scope, f.record, f.objects, 0);
    const cursor = await savedCursor(s, 0.25),
      gate = gateNextDigest();
    try {
      const pending = s.restoreWindow(
        scope,
        cursor,
        0,
        new AbortController().signal,
      );
      await gate.started;
      if (action === "advance") {
        assert.equal(
          await s.saveAudibleCursor(
            scope,
            { ...cursor, sourceSeconds: 0.5 },
            cursor.revision,
            () => true,
          ),
          "saved",
        );
      } else {
        await s.acquireCursorOwner(scope, group.recordingId, 0);
      }
      gate.release();
      await assert.rejects(pending, /stale/i);
    } finally {
      gate.restore();
      await s.close();
    }
  }
});
test("saved cursor inventory survives missing media and is bounded", async () => {
  const s = await open(),
    f = await fixture();
  await s.commitVerifiedRecordAndRefs(scope, f.record, f.objects, 0);
  const cursor = await savedCursor(s, 0.25),
    objects = globalThis.indexedDB.data.get("objects");
  const d = f.objects[1].descriptor;
  objects.delete(
    JSON.stringify([scope.roomId, scope.sourceKey, d.sha256, d.lengthBytes]),
  );
  assert.deepEqual(await s.listCursors(scope), [cursor]);
  assert.equal(
    await s.restoreWindow(scope, cursor, 0, new AbortController().signal),
    undefined,
  );
  await s.close();
});
test("room cursor commit order follows successful audible writes across owners and deletion", async () => {
  const store = await open(),
    other = { ...group, recordingId: "X".repeat(43), epochId: "X".repeat(43) };
  const aOwner = await store.acquireCursorOwner(scope, group.recordingId, 0),
    bOwner = await store.acquireCursorOwner(scope, other.recordingId, 0);
  const a = { group, sourceSeconds: 1, revision: 0, commitOrder: 0, ...aOwner },
    b = {
      group: other,
      sourceSeconds: 1,
      revision: 0,
      commitOrder: 0,
      ...bOwner,
    };
  assert.equal(await store.saveAudibleCursor(scope, a, 0, () => true), "saved");
  assert.equal(await store.saveAudibleCursor(scope, b, 0, () => true), "saved");
  const previous = await store.readCursor(scope, group.recordingId);
  assert.equal(
    await store.saveAudibleCursor(
      scope,
      { ...previous, sourceSeconds: 2 },
      previous.revision,
      () => true,
    ),
    "saved",
  );
  const saved = await store.listCursors(scope),
    latest = saved.reduce((x, y) => (x.commitOrder > y.commitOrder ? x : y));
  assert.equal(latest.group.recordingId, group.recordingId);
  assert.equal(latest.commitOrder, 3);
  assert.ok(aOwner.ownerFence < bOwner.ownerFence);
  await store.deleteRoomAndAdvanceTombstone(scope);
  const fresh = await store.acquireCursorOwner(scope, group.recordingId, 1);
  assert.equal(
    await store.saveAudibleCursor(
      scope,
      { group, sourceSeconds: 0, revision: 0, commitOrder: 0, ...fresh },
      0,
      () => true,
    ),
    "saved",
  );
  assert.equal(
    (await store.readCursor(scope, group.recordingId)).commitOrder,
    4,
  );
  await store.close();
});
test("restore rejects an older recording when a newer room cursor commits during hashing", async () => {
  const s = await open(),
    f = await fixture(),
    other = { ...group, recordingId: "X".repeat(43), epochId: "X".repeat(43) };
  await s.commitVerifiedRecordAndRefs(scope, f.record, f.objects, 0);
  const cursor = await savedCursor(s, 0.25),
    otherOwner = await s.acquireCursorOwner(scope, other.recordingId, 0),
    gate = gateNextDigest();
  try {
    const pending = s.restoreWindow(
      scope,
      cursor,
      0,
      new AbortController().signal,
    );
    await gate.started;
    assert.equal(
      await s.saveAudibleCursor(
        scope,
        {
          group: other,
          sourceSeconds: 2,
          revision: 0,
          commitOrder: 0,
          ...otherOwner,
        },
        0,
        () => true,
      ),
      "saved",
    );
    gate.release();
    await assert.rejects(
      pending,
      (error) => error.name === "ArchiveSelectionChanged",
    );
  } finally {
    gate.restore();
    await s.close();
  }
});


test('range qualification verifies real persisted contiguous bytes and rejects missing or foreign media', async()=>{
 const s=await open();try{
  const f1=await fixture(1),f2=await fixture(2),f3=await fixture(3);
  for(const f of [f1,f3])assert.equal(await s.commitVerifiedRecordAndRefs(scope,f.record,f.objects,0),'committed');
  let result=await a.archiveRangeQualification(s,scope,group.recordingId,0,3,()=>true);
  assert.equal(result.status,'complete');assert.equal(result.covered,false);assert.equal(result.contiguousThrough,1);
  assert.equal((await a.archiveRangeQualification(s,scope,'X'.repeat(43),0,3,()=>true)).covered,false);
  assert.equal(await s.commitVerifiedRecordAndRefs(scope,f2.record,f2.objects,0),'committed');
  result=await a.archiveRangeQualification(s,scope,group.recordingId,0,3,()=>true);
  assert.equal(result.status,'complete');assert.equal(result.covered,true);assert.equal(result.verifiedMedia,3);assert.equal(result.verifiedBytes,600);
  const limited={...s,discoverPage:async(...args)=>{const page=await s.discoverPage(...args);return {...page,groups:Array(7).fill(page.groups[0])}}};
  assert.equal((await a.archiveRangeQualification(limited,scope,group.recordingId,0,3,()=>true)).status,'limit');
  const objects=globalThis.indexedDB.data.get('objects');const d=f2.objects[1].descriptor;
  const objectKey=JSON.stringify([scope.roomId,scope.sourceKey,d.sha256,d.lengthBytes]);
  objects.set(objectKey,new Uint8Array(d.lengthBytes));
  result=await a.archiveRangeQualification(s,scope,group.recordingId,0,3,()=>true);
  assert.notEqual(result.covered,true);
  assert.equal((await a.archiveRangeQualification(s,scope,group.recordingId,0,181,()=>true)).status,'invalid');
 }finally{await s.close()}
});

test('range failure reports a safe fixed stage and code without exception contents',async()=>{
 const s=await open();try{
  const failing={...s,discoverPage:async()=>{throw Error('private-identifier-and-stack')}};
  const result=await a.archiveRangeQualification(failing,scope,group.recordingId,0,1,()=>true);
  assert.equal(result.status,'unavailable');assert.equal(result.stage,'discover');assert.equal(result.code,'exception');
  assert(!JSON.stringify(result).includes('private-identifier'));
 }finally{await s.close()}
});


test('actual app range snapshot projects its lifetime scope for strict persisted-store reads', async()=>{
 const source=readFileSync(new URL('../src/app.ts',import.meta.url),'utf8');
 const start=source.indexOf('async function archiveRangeSnapshot('),end=source.indexOf('function archiveStorageText()',start);
 assert(start>=0&&end>start);
 const code=await build({stdin:{contents:`import {archiveRangeQualification} from './src/archive-range-qualification';
 export function harness(store:any,scope:any,recordingId:string){
 let archiveController={},archiveScope=scope,archiveStore=store,retainedAudio={status:()=>({identity:{recordingId}})};
 ${source.slice(start,end)}
 return {run:archiveRangeSnapshot,replace:()=>{archiveController={}}};
 }`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
 const {harness}=await import('data:text/javascript;base64,'+Buffer.from(code.outputFiles[0].contents).toString('base64'));
 const s=await open();try{
  for(const n of [1,2]){const f=await fixture(n);assert.equal(await s.commitVerifiedRecordAndRefs(scope,f.record,f.objects,0),'committed')}
  let active=true;const extended={...scope,expiresAtMs:123456,current:()=>active};
  assert.throws(()=>structuredClone(extended));
  await assert.rejects(s.currentGeneration(extended),/Invalid archive fields/,'store retains its exact scope boundary');
  const result=await harness(s,extended,group.recordingId).run(0,2);
  assert.equal(result.status,'complete');assert.equal(result.covered,true);assert.equal(result.verifiedMedia,2);
  active=false;assert.equal((await harness(s,extended,group.recordingId).run(0,2)).status,'unavailable');
  active=true;let release;const delayed=new Promise(r=>release=r),pending=harness(delayed,extended,group.recordingId);
  const check=pending.run(0,2);pending.replace();release(s);assert.equal((await check).status,'unavailable');
 }finally{await s.close()}
});


test('restored window reads a later verified tail without P2P or duplicate archive admission',async()=>{
 const s=await open(),all=[];try{
  for(let n=126;n<=137;n++){const f=await fixture(n);all.push(f);assert.equal(await s.commitVerifiedRecordAndRefs(scope,f.record,f.objects,0),'committed')}
  const cursor=await savedCursor(s,126),window=await s.restoreWindow(scope,cursor,0,new AbortController().signal);
  assert.deepEqual(window.objects.filter(o=>o.descriptor.kind==='media').map(o=>o.descriptor.sequence),[126,127,128,129,130,131,132,133]);
  const statuses=[],controller=a.createRoomAudioArchive({scope,expiresAtMs:123456,current:()=>true,onStatus:s=>statuses.push(s),onProof:()=>{},storeFactory:async()=>s});
  let network=0,admissions=0;const receiver=a.createRetainedAudioReceiver({ledger:{...scope,maxBytes:1048576,maxEntries:128,maxDurationSeconds:600,now:()=>100000},
   fetch:async()=>{network++;throw Error('unexpected P2P')},
   loadVerifiedArchive:(g,m,d,signal)=>a.readOwnVerifiedArchiveObject(s,scope,123456,g,m,d,signal,()=>true),
   onVerifiedObject:object=>{admissions++;controller.acceptVerifiedObject(object)}});
  try{
   await controller.ready();await receiver.importArchiveWindow({...window,cursor:cursor.sourceSeconds,localOwnerCurrent:()=>true});
   const head=await a.signAudioRenditionHead({type:'live-audio-rendition-head',version:2,roomId:scope.roomId,sourceKey,recordingId:group.recordingId,epochId:group.epochId,profile:group.profile,sequence:1,issuedAtMs:100000,expiresAtMs:115000,state:'running',map,init:all[0].base.init,media:all.slice(8).map(f=>f.media)},key.privateKey);
   receiver.updateHead(head);for(let n=0;n<4;n++){receiver.tick();await receiver.whenSettled()}
   assert.equal(network,0);assert.equal(admissions,0);for(let n=134;n<=137;n++)assert.equal(receiver.read(n).bytes[0],n);
   assert.equal(statuses.some(s=>s.gap),false);
  }finally{receiver.close();await receiver.whenSettled();await controller.close()}
 }finally{await s.close()}
});

test('local archive lookup rejects missing, corrupt, quarantined, mismatched and stale objects',async()=>{
 for(const mode of ['missing','corrupt','quarantined','group','map','descriptor','policy','stale','deleted','aborted']){
  const s=await open(),f=await fixture(),signal=new AbortController();let current=true;
  try{
   assert.equal(await s.commitVerifiedRecordAndRefs(scope,f.record,f.objects,0),'committed');
   const object=f.objects[1],objectKey=JSON.stringify([scope.roomId,scope.sourceKey,object.descriptor.sha256,object.descriptor.lengthBytes]);
   const objects=globalThis.indexedDB.data.get('objects');
   if(mode==='missing')objects.delete(objectKey);
   if(mode==='corrupt')objects.set(objectKey,new Uint8Array(object.bytes.length));
   if(mode==='quarantined'){
    const terminal=await a.signArchiveRecord({...f.base,type:'same-end-audio-archive-terminal',final:f.media,state:'ended'},key.privateKey);
    const bad=await a.signArchiveRecord({...f.base,type:'same-end-audio-archive-terminal',final:null,state:'ended'},key.privateKey);
    assert.equal(await s.commitVerifiedRecordAndRefs(scope,terminal,[],0),'committed');
    assert.equal(await s.commitVerifiedRecordAndRefs(scope,bad,[],0),'conflict');
   }
   if(mode==='stale')current=false;
   if(mode==='deleted')await s.deleteRoomAndAdvanceTombstone(scope);
   if(mode==='aborted')signal.abort();
   const g=mode==='group'?{...group,recordingId:'S'.repeat(43),epochId:'S'.repeat(43)}:group;
   const m=mode==='map'?{...map,firstCommonTicks:1}:map;
   const d=mode==='descriptor'?{...object.descriptor,durationTicks:object.descriptor.durationTicks+1}:object.descriptor;
   const result=await a.readOwnVerifiedArchiveObject(s,scope,mode==='policy'?123457:123456,g,m,d,signal.signal,()=>current);
   assert.equal(result,undefined,mode);
  }finally{await s.close()}
 }
});


test('local archive capability is revoked by later deletion before confirmation',async()=>{
 const s=await open(),f=await fixture();try{
  await s.commitVerifiedRecordAndRefs(scope,f.record,f.objects,0);const local=await a.readOwnVerifiedArchiveObject(s,scope,123456,group,map,f.objects[1].descriptor,new AbortController().signal,()=>true);
  assert(local);assert.equal(await local.confirm(),true);await s.deleteRoomAndAdvanceTombstone(scope);assert.equal(await local.confirm(),false);
 }finally{await s.close()}
});


test('local archive capability is revoked by quarantine after its initial read',async()=>{
 const s=await open(),f=await fixture();try{
  await s.commitVerifiedRecordAndRefs(scope,f.record,f.objects,0);const local=await a.readOwnVerifiedArchiveObject(s,scope,123456,group,map,f.objects[1].descriptor,new AbortController().signal,()=>true);assert(local);
  const terminal=await a.signArchiveRecord({...f.base,type:'same-end-audio-archive-terminal',final:f.media,state:'ended'},key.privateKey),bad=await a.signArchiveRecord({...f.base,type:'same-end-audio-archive-terminal',final:null,state:'ended'},key.privateKey);
  assert.equal(await s.commitVerifiedRecordAndRefs(scope,terminal,[],0),'committed');assert.equal(await s.commitVerifiedRecordAndRefs(scope,bad,[],0),'conflict');assert.equal(await local.confirm(),false);
 }finally{await s.close()}
});


test('terminal qualification verifies final bytes independently of an earlier saved cursor',async()=>{
 const s=await open();try{
  const items=[];for(let n=1;n<=4;n++){const f=await fixture(n);items.push(f);assert.equal(await s.commitVerifiedRecordAndRefs(scope,f.record,f.objects,0),'committed')}
  const last=items.at(-1),terminal=await a.signArchiveRecord({...last.base,type:'same-end-audio-archive-terminal',final:last.media,state:'ended'},key.privateKey);
  assert.equal(await s.commitVerifiedRecordAndRefs(scope,terminal,[],0),'committed');
  const cursor=await savedCursor(s,1.5),window=await s.restoreWindow(scope,cursor,0,new AbortController().signal);assert.equal(window.ended,false);
  const result=await a.archiveTerminalQualification(s,scope,123456,group,0,()=>true);
  assert.deepEqual(result,{status:'ready',profile:'aac96',finalSequence:4,sourceEndSeconds:4,verifiedFinalBytes:200});
  assert(!JSON.stringify(result).includes(group.recordingId));
 }finally{await s.close()}
});

test('terminal qualification never passes missing, corrupt, quarantined, mismatched, deleted or stale evidence',async()=>{
 for(const mode of ['missing-terminal','missing-media','corrupt-media','quarantined','group','policy','deleted','stale','error-terminal']){
  const s=await open(),f=await fixture();try{
   await s.commitVerifiedRecordAndRefs(scope,f.record,f.objects,0);
   const terminal=await a.signArchiveRecord({...f.base,type:'same-end-audio-archive-terminal',final:f.media,state:mode==='error-terminal'?'error':'ended'},key.privateKey);
   if(mode!=='missing-terminal')assert.equal(await s.commitVerifiedRecordAndRefs(scope,terminal,[],0),'committed');
   if(mode==='quarantined'){
    const bad=await a.signArchiveRecord({...f.base,type:'same-end-audio-archive-terminal',final:null,state:'ended'},key.privateKey);
    assert.equal(await s.commitVerifiedRecordAndRefs(scope,bad,[],0),'conflict');
   }
   if(mode==='missing-media'||mode==='corrupt-media'){
    const d=f.objects[1].descriptor,k=JSON.stringify([scope.roomId,scope.sourceKey,d.sha256,d.lengthBytes]),objects=globalThis.indexedDB.data.get('objects');
    if(mode==='missing-media')objects.delete(k);else objects.set(k,new Uint8Array(d.lengthBytes));
   }
   if(mode==='deleted')await s.deleteRoomAndAdvanceTombstone(scope);
   const g=mode==='group'?{...group,recordingId:'S'.repeat(43),epochId:'S'.repeat(43)}:group;
   const result=await a.archiveTerminalQualification(s,scope,mode==='policy'?123457:123456,g,0,()=>mode!=='stale');
   assert.notEqual(result.status,'ready',mode);assert.equal(result.finalSequence,null,mode);assert.equal(result.verifiedFinalBytes,0,mode);
  }finally{await s.close()}
 }
});


test('terminal qualification rejects owner retirement during a real store read',async()=>{
 const s=await open(),f=await fixture();let alive=true;try{
  await s.commitVerifiedRecordAndRefs(scope,f.record,f.objects,0);const terminal=await a.signArchiveRecord({...f.base,type:'same-end-audio-archive-terminal',final:f.media,state:'ended'},key.privateKey);await s.commitVerifiedRecordAndRefs(scope,terminal,[],0);
  const wrapped={...s,getVerifiedRecord:async(...args)=>{const record=await s.getVerifiedRecord(...args);alive=false;return record}};
  const result=await a.archiveTerminalQualification(wrapped,scope,123456,group,0,()=>alive);assert.notEqual(result.status,'ready');assert.equal(result.verifiedFinalBytes,0);
 }finally{await s.close()}
});


test('terminal qualification rejects a different controller deletion generation',async()=>{
 const s=await open(),f=await fixture();try{await s.commitVerifiedRecordAndRefs(scope,f.record,f.objects,0);const terminal=await a.signArchiveRecord({...f.base,type:'same-end-audio-archive-terminal',final:f.media,state:'ended'},key.privateKey);await s.commitVerifiedRecordAndRefs(scope,terminal,[],0);assert.equal((await a.archiveTerminalQualification(s,scope,123456,group,1,()=>true)).status,'changed')}finally{await s.close()}
});
