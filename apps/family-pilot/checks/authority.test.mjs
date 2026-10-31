import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { build } from "esbuild";
import { ed25519 } from "@noble/curves/ed25519.js";

// Bundle the actual browser module so tests exercise the same implementation.
const built = await build({
  entryPoints: ["src/authority.ts"],
  bundle: true,
  platform: "browser",
  format: "esm",
  write: false,
});
const authority = await import(
  `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString("base64")}`
);
const {
  b64,
  verifySourceSignature,
  createSourceIdentity,
  signHead,
  verifyHead,
} = authority;
const hex = (s) => Uint8Array.from(Buffer.from(s, "hex"));
const b64hex = (s) => b64(hex(s));
const L = (1n << 252n) + 27742317777372353535851937790883648493n;
const little = (n) =>
  Uint8Array.from({ length: 32 }, (_, i) =>
    Number((n >> BigInt(8 * i)) & 255n),
  );
const concat = (...parts) =>
  Uint8Array.from(Buffer.concat(parts.map((p) => Buffer.from(p))));
const challenge = (r, a, m) => {
  const h = createHash("sha512")
    .update(concat(r, a, m))
    .digest();
  return BigInt("0x" + Buffer.from(h).reverse().toString("hex")) % L;
};
function head(objects = []) {
  const now = Date.now();
  return {
    version: "semk2-pilot/1",
    roomId: "room",
    epochId: "A".repeat(43),
    sequence: 1,
    issuedAtMs: now,
    expiresAtMs: now + 60000,
    ended: false,
    objects,
  };
}
function descriptor(i) {
  return {
    kind: "media",
    track: "muxed",
    sequence: i,
    mediaStartMs: i * 1000,
    durationMs: 1000,
    mime: 'video/mp4; codecs="avc1.42E01E"',
    codecConfigId: "codec",
    lengthBytes: 1000,
    infoHash: "a".repeat(40),
    sha256: "b".repeat(64),
  };
}

test("RFC 8032 section 7.1 test vectors 1 and 2", () => {
  // https://www.rfc-editor.org/rfc/rfc8032#section-7.1
  for (const [pk, msg, sig] of [
    [
      "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a",
      "",
      "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e06522490155" +
        "5fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b",
    ],
    [
      "3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c",
      "72",
      "92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da" +
        "085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00",
    ],
  ])
    assert.equal(
      verifySourceSignature(b64hex(sig), hex(msg), b64hex(pk)),
      true,
    );
});

test("strict verification policy: canonical points, scalar bounds and cofactored equation", () => {
  const m = hex("42"),
    identity = concat(Uint8Array.of(1), new Uint8Array(31));
  const base = ed25519.Point.BASE.toBytes();
  const noncanonical = hex("ed" + "ff".repeat(30) + "7f"); // y = p, outside canonical field range
  const valid = concat(identity, little(challenge(identity, base, m)));
  // The identity R is accepted when the cofactored equation holds: there is no blanket low-order R ban.
  assert.equal(verifySourceSignature(b64(valid), m, b64(base)), true);
  assert.equal(
    verifySourceSignature(b64(concat(identity, little(L))), m, b64(base)),
    false,
  );
  assert.equal(verifySourceSignature(b64(valid), m, b64(noncanonical)), false);
  assert.equal(
    verifySourceSignature(
      b64(concat(noncanonical, valid.slice(32))),
      m,
      b64(base),
    ),
    false,
  );
  assert.equal(verifySourceSignature(b64(valid), m, b64(identity)), false);
  // Add the order-two point (0,-1) to A. Its torsion is removed by the cofactor.
  const orderTwo = ed25519.Point.fromBytes(hex("ec" + "ff".repeat(30) + "7f"));
  const mixed = ed25519.Point.BASE.add(orderTwo).toBytes();
  const mixedSig = concat(identity, little(challenge(identity, mixed, m)));
  assert.equal(verifySourceSignature(b64(mixedSig), m, b64(mixed)), true);
  assert.equal(
    verifySourceSignature(b64(concat(identity, little(0n))), m, b64(base)),
    false,
  );
});

test("native signed heads, tampering, and malformed encodings", async () => {
  const id = await createSourceIdentity(),
    other = await createSourceIdentity();
  for (let i = 0; i < 40; i++) {
    const signed = await signHead({ ...head(), sequence: i }, id.privateKey);
    assert.deepEqual(await verifyHead(signed, "room", id.publicKey), signed);
  }
  const signed = await signHead(head([descriptor(1)]), id.privateKey);
  for (const changed of [
    { ...signed, sequence: 2 },
    { ...signed, ended: true },
    { ...signed, objects: [{ ...signed.objects[0], lengthBytes: 1001 }] },
    { ...signed, signature: b64(Uint8Array.from(Buffer.alloc(64, 1))) },
  ])
    await assert.rejects(
      verifyHead(changed, "room", id.publicKey),
      /Source signature rejected/,
    );
  await assert.rejects(
    verifyHead(signed, "room", other.publicKey),
    /Source signature rejected/,
  );
  for (const key of [
    "",
    id.publicKey + "A",
    id.publicKey.slice(0, -1) + "!",
    id.publicKey.slice(0, -1) + "B",
    null,
  ])
    await assert.rejects(
      verifyHead(signed, "room", key),
      /Source signature rejected/,
    );
  for (const signature of [
    "",
    signed.signature + "A",
    signed.signature.slice(0, -1) + "!",
    signed.signature.slice(0, -1) + "B",
    null,
  ])
    await assert.rejects(
      verifyHead({ ...signed, signature }, "room", id.publicKey),
      /Source signature rejected/,
    );
});

test("receiver works with native Ed25519 operations unavailable; host still uses native signing", async () => {
  const id = await createSourceIdentity(),
    signed = await signHead(head(), id.privateKey);
  const original = globalThis.crypto;
  Object.defineProperty(globalThis, "crypto", {
    configurable: true,
    value: {
      subtle: {
        generateKey() {
          throw Error("native Ed25519 unavailable");
        },
        sign() {
          throw Error("native Ed25519 unavailable");
        },
        importKey() {
          throw Error("native Ed25519 unavailable");
        },
        verify() {
          throw Error("native Ed25519 unavailable");
        },
      },
    },
  });
  try {
    await verifyHead(signed, "room", id.publicKey);
    await assert.rejects(createSourceIdentity(), /native Ed25519 unavailable/);
    await assert.rejects(
      signHead(head(), id.privateKey),
      /native Ed25519 unavailable/,
    );
  } finally {
    Object.defineProperty(globalThis, "crypto", {
      configurable: true,
      value: original,
    });
  }
});

test("bounded 128-object head verification timing", async (t) => {
  const id = await createSourceIdentity(),
    signed = await signHead(
      head(Array.from({ length: 128 }, (_, i) => descriptor(i))),
      id.privateKey,
    );
  const start = performance.now();
  for (let i = 0; i < 20; i++) await verifyHead(signed, "room", id.publicKey);
  t.diagnostic(
    `20 verifications: ${(performance.now() - start).toFixed(1)} ms on this machine`,
  );
});
