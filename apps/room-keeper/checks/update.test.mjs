import test from "node:test";
import assert from "node:assert/strict";
import { newestKeeper, downloads, checkForUpdate } from "../src/update-check.mjs";

const sha256 = "a".repeat(64);
const mac = version => ({ version, file: `Same-End-Room-Keeper-${version}-mac-arm64.dmg`, sha256 });
const windows = version => ({ version, file: `Same-End-Room-Keeper-${version}-win-x64.exe`, sha256 });
const forMac = (entry, installed = "0.1.1") =>
  newestKeeper({ installers: { "darwin-arm64": entry } }, installed, "darwin", "arm64");

test("the same note can offer different qualified versions for each platform", () => {
  const latest = { installers: { "darwin-arm64": mac("0.12.0"), "win32-x64": windows("0.1.3") } };
  assert.equal(downloads, "https://same-end-keeper-dist-20261124.s3.eu-west-2.amazonaws.com/keeper/");
  assert.deepEqual(newestKeeper(latest, "0.2.0", "darwin", "arm64"), {
    version: "0.12.0", url: downloads + "Same-End-Room-Keeper-0.12.0-mac-arm64.dmg", sha256,
  });
  assert.deepEqual(newestKeeper(latest, "0.1.2", "win32", "x64"), {
    version: "0.1.3", url: downloads + "Same-End-Room-Keeper-0.1.3-win-x64.exe", sha256,
  });
  assert.equal(newestKeeper(latest, "0.1.3", "win32", "x64"), null);
  assert.equal(newestKeeper(latest, "0.2.0", "win32", "x64"), null);
  assert.equal(newestKeeper(latest, "0.1.0", "darwin", "x64"), null);
});

test("a platform can remain on hold without affecting the qualified platform", () => {
  const latest = { installers: { "darwin-arm64": mac("0.1.2") } };
  assert.equal(newestKeeper(latest, "0.1.1", "win32", "x64"), null);
  assert.equal(newestKeeper(latest, "0.1.1", "darwin", "arm64").version, "0.1.2");
  assert.equal(newestKeeper({ installers: {} }, "0.1.1", "darwin", "arm64"), null);
  assert.equal(newestKeeper({ installers: { ...latest.installers, "win32-x64": null } },
    "0.1.1", "darwin", "arm64").version, "0.1.2");
});

test("bad release data for this platform fails the check", () => {
  const valid = mac("0.1.2");
  for (const entry of [
    null, { ...valid, file: "https://unrelated.invalid/keeper/" + valid.file },
    { ...valid, file: "../" + valid.file }, { ...valid, file: valid.file + "?query=1" },
    { ...valid, file: windows(valid.version).file }, { ...valid, file: mac("0.1.3").file },
    { ...valid, sha256: "" }, { ...valid, sha256: [sha256] }, { ...valid, sha256: sha256.toUpperCase() },
    mac("1.0.0-rc.1"), mac("01.1.2"), mac("0.1.2\n"),
  ]) {
    assert.throws(() => forMac(entry), /Invalid installer information/);
  }
  assert.throws(() => forMac(valid, "invalid"), /Invalid release information/);
  for (const latest of [null, {}, { installers: [] }, { installers: "" }]) {
    assert.throws(() => newestKeeper(latest, "0.1.1", "darwin", "arm64"), /Invalid release information/);
  }
});

test("fetch uses only the pinned manifest URL and sends no credentials or redirects", async () => {
  const result = await checkForUpdate("0.1.1", async (url, options) => {
    assert.equal(url, downloads + "latest.json");
    const { credentials, redirect, cache, signal } = options;
    assert.deepEqual({ credentials, redirect, cache }, { credentials: "omit", redirect: "error", cache: "no-store" });
    assert.ok(signal instanceof AbortSignal);
    return Response.json({ installers: {} });
  });
  assert.equal(result, null);
});

test("missing, redirected and malformed notes report a failed check", async () => {
  await assert.rejects(checkForUpdate("0.1.1", async () => new Response(null, { status: 404 })), /unavailable/);
  await assert.rejects(checkForUpdate("0.1.1", async () => Response.redirect("https://unrelated.invalid/")), /unavailable/);
  await assert.rejects(checkForUpdate("0.1.1", async () => new Response(null, { status: 204 })), /unavailable/);
  await assert.rejects(checkForUpdate("0.1.1", async () => new Response("{broken")), SyntaxError);
  await assert.rejects(checkForUpdate("0.1.1", async () => new Response(Uint8Array.of(0xff))), TypeError);
  await assert.rejects(checkForUpdate("0.1.1", async () => new Response(" ".repeat(64 * 1024 + 1))), /too large/);
});
