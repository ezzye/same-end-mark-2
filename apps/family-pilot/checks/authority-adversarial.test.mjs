import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { build } from "esbuild";
import { ed25519 } from "@noble/curves/ed25519.js";

const out = await build({
  entryPoints: ["src/authority.ts"],
  bundle: true,
  platform: "browser",
  format: "esm",
  write: false,
});
const a = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].contents).toString("base64")}`
);
const L = (1n << 252n) + 27742317777372353535851937790883648493n;
const little = (n) =>
  Uint8Array.from({ length: 32 }, (_, i) =>
    Number((n >> BigInt(i * 8)) & 255n),
  );
const join = (...v) =>
  new Uint8Array(Buffer.concat(v.map((x) => Buffer.from(x))));
const challenge = (r, key, m) =>
  BigInt(
    "0x" +
      Buffer.from(
        createHash("sha512")
          .update(join(r, key, m))
          .digest(),
      )
        .reverse()
        .toString("hex"),
  ) % L;
test("cofactored strict policy handles mixed-torsion signature point R", () => {
  const m = Uint8Array.of(42),
    key = ed25519.Point.BASE.toBytes();
  const orderTwo = ed25519.Point.fromBytes(
    Uint8Array.from(Buffer.from("ec" + "ff".repeat(30) + "7f", "hex")),
  );
  const r = ed25519.Point.BASE.add(orderTwo).toBytes();
  const s = little((1n + challenge(r, key, m)) % L),
    signature = join(r, s);
  assert.equal(a.verifySourceSignature(a.b64(signature), m, a.b64(key)), true);
  assert.equal(
    a.verifySourceSignature(a.b64(signature), Uint8Array.of(43), a.b64(key)),
    false,
  );
});
test("signed metadata rejects wrong room, expired/future heads and duplicate objects", async () => {
  const id = await a.createSourceIdentity(),
    now = Date.now();
  const obj = {
    kind: "media",
    track: "muxed",
    sequence: 1,
    mediaStartMs: 0,
    durationMs: 1000,
    mime: 'video/mp4; codecs="avc1.42E01E"',
    codecConfigId: "c",
    lengthBytes: 1,
    infoHash: "a".repeat(40),
    sha256: "b".repeat(64),
  };
  const base = {
    version: "semk2-pilot/1",
    roomId: "room",
    epochId: "A".repeat(43),
    sequence: 1,
    issuedAtMs: now,
    expiresAtMs: now + 30000,
    ended: false,
    objects: [obj],
  };
  const sign = (x) => a.signHead(x, id.privateKey);
  await assert.rejects(
    a.verifyHead(await sign(base), "other", id.publicKey),
    /Untrusted live metadata/,
  );
  await assert.rejects(
    a.verifyHead(
      await sign({
        ...base,
        issuedAtMs: now - 70000,
        expiresAtMs: now - 10000,
      }),
      "room",
      id.publicKey,
    ),
    /Untrusted live metadata/,
  );
  await assert.rejects(
    a.verifyHead(
      await sign({
        ...base,
        issuedAtMs: now + 70000,
        expiresAtMs: now + 80000,
      }),
      "room",
      id.publicKey,
    ),
    /Untrusted live metadata/,
  );
  await assert.rejects(
    a.verifyHead(
      await sign({ ...base, objects: [obj, obj] }),
      "room",
      id.publicKey,
    ),
    /Duplicate media sequence/,
  );
});
