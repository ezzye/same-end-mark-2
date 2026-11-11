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
  entryPoints: ["src/audio-archive-contract.ts"],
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
const c = await import(
  "data:text/javascript;base64," +
    Buffer.from(built.outputFiles[0].contents).toString("base64")
);
const key = await crypto.subtle.generateKey("Ed25519", true, [
  "sign",
  "verify",
]);
const sourceKey = Buffer.from(
  await crypto.subtle.exportKey("raw", key.publicKey),
).toString("base64url");
const group = {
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
const body = {
  type: "same-end-audio-archive",
  version: 1,
  roomId: "room",
  sourceKey,
  group,
  policy: { roomExpiresAtMs: 123456, forward: "members-until-expiry" },
  map,
  init: [100, "a".repeat(40), "a".repeat(64)],
  media: [[1, 0, 48000, 100, "b".repeat(40), "b".repeat(64)]],
};
const scope = { roomId: "room", sourceKey };
test("signed records are durable, scoped, exact and tamper evident", async () => {
  const r = await c.signArchiveRecord(body, key.privateKey);
  assert.deepEqual(c.verifyArchiveRecord(r, scope), r);
  assert.equal((await c.archiveRecordDigest(r)).length, 64);
  assert.throws(() =>
    c.verifyArchiveRecord(
      { ...r, media: [[1, 0, 48000, 99, "b".repeat(40), "b".repeat(64)]] },
      scope,
    ),
  );
  assert.throws(() =>
    c.verifyArchiveRecord(r, { ...scope, roomId: "elsewhere" }),
  );
  assert.throws(() => c.validateArchiveRecord({ ...r, extra: true }, scope));
  assert.throws(() =>
    c.validateArchiveRecord(
      { ...r, media: [[1, 0, 48000, 500000, "b".repeat(40), "b".repeat(64)]] },
      scope,
    ),
  );
});
test("terminal shape is exact, including null final and state", async () => {
  const { media, ...base } = body;
  const t = await c.signArchiveRecord(
    {
      ...base,
      type: "same-end-audio-archive-terminal",
      final: null,
      state: "ended",
    },
    key.privateKey,
  );
  assert.equal(c.verifyArchiveRecord(t, scope).final, null);
  assert.throws(() =>
    c.validateArchiveRecord({ ...t, final: undefined }, scope),
  );
  assert.throws(() =>
    c.validateArchiveRecord({ ...t, state: "running" }, scope),
  );
});
test("bounded owned data rejects accessors, sparse arrays and oversized actual wrappers", async () => {
  const r = await c.signArchiveRecord(body, key.privateKey);
  const x = { ...r };
  Object.defineProperty(x, "group", {
    get() {
      throw Error("getter invoked");
    },
    enumerable: true,
  });
  assert.throws(() => c.validateArchiveRecord(x, scope), /accessors/i);
  const sparse = [...r.media];
  delete sparse[0];
  assert.throws(() => c.validateArchiveRecord({ ...r, media: sparse }, scope));
  c.validateArchiveProofWrapper(r, "N".repeat(43), "viewer", "source");
  assert.throws(
    () =>
      c.validateArchiveProofWrapper(
        { ...r, roomId: "\u0001".repeat(256) },
        "N".repeat(43),
        "\u0001".repeat(256),
        "\u0001".repeat(256),
      ),
    /wrapper/i,
  );
});
test("signing snapshots without invoking caller getters", async () => {
  const value = { ...body };
  let calls = 0;
  Object.defineProperty(value, "group", {
    enumerable: true,
    get() {
      calls++;
      return group;
    },
  });
  await assert.rejects(
    c.signArchiveRecord(value, key.privateKey),
    /accessors/i,
  );
  assert.equal(calls, 0);
});
test("profile capture identity is enforced for media and terminal records", async () => {
  for (const profile of ["legacy", "aac96", "aac48mono"]) {
    const sameId = profile !== "aac48mono";
    const g = {
      recordingId: "R".repeat(43),
      epochId: (sameId ? "R" : "M").repeat(43),
      profile,
    };
    for (const terminal of [false, true]) {
      const value = terminal
        ? {
            ...body,
            group: g,
            type: "same-end-audio-archive-terminal",
            final: null,
            state: "ended",
          }
        : { ...body, group: g };
      if (terminal) delete value.media;
      const signed = await c.signArchiveRecord(value, key.privateKey);
      assert.deepEqual(c.verifyArchiveRecord(signed, scope), signed);
      const wrong = {
        ...value,
        group: { ...g, epochId: (sameId ? "M" : "R").repeat(43) },
      };
      await assert.rejects(
        c.signArchiveRecord(wrong, key.privateKey),
        /identity/i,
      );
    }
  }
});
