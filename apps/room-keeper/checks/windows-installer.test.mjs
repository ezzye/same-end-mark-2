import test from "node:test";
import assert from "node:assert/strict";
import { crc32 } from "node:zlib";
import { verifyNsisBytes } from "../scripts/verify-nsis.mjs";

function nsisFixture(uninstaller) {
  const bytes = Buffer.alloc(2560);
  bytes.write("MZ");
  const header = 2048;
  bytes.writeUInt32LE(uninstaller ? 1 : 0, header);
  Buffer.from("efbeadde4e756c6c736f6674496e7374", "hex").copy(bytes, header + 4);
  bytes.writeUInt32LE(bytes.length - header, header + 24);
  bytes.writeUInt32LE(crc32(bytes.subarray(512, -4)), bytes.length - 4);
  return bytes;
}

test("checks the embedded uninstaller including its PE resources", () => {
  const outer = nsisFixture(false), inner = nsisFixture(true);
  verifyNsisBytes(outer, false);
  verifyNsisBytes(inner, true);
  inner[1536] ^= 1;
  assert.throws(() => verifyNsisBytes(inner, true), /uninstaller CRC mismatch/);
});

test("allows trailing signature data and rejects wrong file type, missing CRC or truncation", () => {
  const inner = nsisFixture(true);
  verifyNsisBytes(Buffer.concat([inner, Buffer.alloc(512)]), true);
  assert.throws(() => verifyNsisBytes(inner, false), /header/);
  assert.throws(() => verifyNsisBytes(inner.subarray(0, -4), true), /header/);
  const unchecked = nsisFixture(true);
  unchecked.writeUInt32LE(5, 2048);
  assert.throws(() => verifyNsisBytes(unchecked, true), /checksum/);
});
