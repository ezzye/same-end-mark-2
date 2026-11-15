// Two contexts: generated signed host fixture, then a fresh viewer's first navigation.
// No live provider, physical devices, or public service. Browser resource guard remains active.
import assert from "node:assert/strict";
import { writeFile, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createControlServer } from "../server.mjs";
import { launchResourceBrowser } from "./owned-resource-browser.mjs";
import {
  installCorrectionHostRoute,
  prepareCorrectionFixture,
  publishCorrectionFixtureClip,
} from "./correction-fixture.mjs";
import { allowDirectNetwork } from "./direct-network-policy.mjs";
import { prepareCapturedPost } from "./prepare-captured-post.mjs";
import {
  instrumentDirectViewer,
  assertPausedViewer,
} from "./direct-room-native-case.mjs";
const reportPath = process.env.PILOT_REPORT,
  executablePath = process.env.PILOT_BROWSER,
  version = process.env.PILOT_VERSION;
assert(
  reportPath?.startsWith("/") && executablePath?.startsWith("/") && version,
);
const buildHash = async () =>
  createHash("sha256")
    .update(await readFile("dist/app.js"))
    .digest("hex");
const buildBefore = await buildHash();
const { fixture, parts } = await prepareCorrectionFixture(reportPath);
const control = createControlServer({
    testMode: true,
    maxPeers: 3,
    iceServers: [],
  }),
  contexts = [];
let owned,
  failure,
  stage = "server",
  audit;
const checks = {};
const clean = (e) =>
  String(e?.message || e)
    .split("\n")[0]
    .replace(/(?:https?|wss?):\/\/\S+/g, "[URL]")
    .replace(/[A-Za-z0-9_-]{32,}/g, "[redacted]")
    .slice(0, 180);
try {
  await new Promise((r, j) => {
    control.server.once("error", j);
    control.server.listen(0, "127.0.0.1", r);
  });
  const base = `http://127.0.0.1:${control.server.address().port}/`;
  owned = await launchResourceBrowser({
    executablePath,
    version,
    label: "correction-newcomer",
    autoplayPolicy: "document-user-activation-required",
    args: [
      "--allow-loopback-in-peer-connection",
      "--disable-features=WebRtcHideLocalIpsWithMdns",
    ],
  });
  async function app(viewer = false) {
    const c = await owned.browser.newContext({
      viewport: { width: 1200, height: 900 },
    });
    contexts.push(c);
    await c.route("**/*", (r) =>
      allowDirectNetwork(r.request().url(), base) ? r.continue() : r.abort(),
    );
    await c.routeWebSocket("**/*", (s) =>
      allowDirectNetwork(s.url(), base)
        ? s.connectToServer()
        : s.close({ code: 1008, reason: "Local only" }),
    );
    if (viewer) await instrumentDirectViewer(c, { captureBlobs: true });
    return { c, p: await c.newPage() };
  }
  const host = await app(),
    viewer = await app(true);
  await installCorrectionHostRoute(host.c);
  stage = "host";
  await host.p.goto(base);
  await host.p.waitForFunction(
    () => !document.querySelector("#start-chat").disabled,
  );
  await host.p.click("#start-chat");
  await host.p.waitForFunction(
    () => document.querySelector("#invite-output").value,
  );
  const invite = new URL(await host.p.locator("#invite-output").inputValue()),
    ip = new URLSearchParams(invite.hash.slice(1));
  await host.p.check("#clip-export-opt-in");
  const card = await publishCorrectionFixtureClip(host.p, parts);
  const words = "Correction, the goal was ruled out for offside.";
  const proof = await host.p.evaluate(
    ({ id, text }) => sameEndPilotTest.publishClipReading(id, text),
    { id: card.clipId, text: words },
  );
  assert(proof.signature);
  const row = host.p.locator(
    `li[data-entry-type="clip"][data-clip-id="${card.clipId}"]`,
  );
  await row.waitFor();
  await row.locator('[data-action="share-clip"]').click();
  const dialog = host.p.locator("dialog.selected-share[open]");
  if (!(await dialog.locator("textarea").inputValue()))
    await dialog
      .getByRole("button", { name: "Use full original caption", exact: true })
      .click();
  assert.equal(await dialog.locator("textarea").inputValue(), words);
  await dialog
    .getByRole("button", { name: "Prepare selected media", exact: true })
    .click();
  await dialog
    .locator("[data-share-caption]")
    .waitFor({ state: "visible", timeout: 45000 });
  const caption = await dialog.locator("[data-share-caption]").innerText();
  assert(
    caption.includes(words) && /Speech recognition.*uncertain/i.test(caption),
  );
  const links = caption.match(/https?:\/\/\S+/g) || [];
  assert.equal(links.length, 1);
  const url = new URL(links[0]),
    params = new URLSearchParams(url.hash.slice(1));
  assert.equal(url.origin, new URL(base).origin);
  assert.equal(params.get("room"), ip.get("room"));
  assert.match(params.get("share") || "", /^[A-Za-z0-9_-]{43}$/);
  assert.equal(
    params.get("post"),
    `clip2:${card.clipId}:${card.sourceKey}:${card.manifest.sha256}`,
  );
  checks.correctedLinkBound = true;
  stage = "fresh-navigation";
  await viewer.p.goto(links[0]);
  await viewer.p.waitForFunction(
    () =>
      document
        .querySelector("#chat-status")
        ?.textContent.startsWith("1 chat connection") &&
      !document.querySelector("#chat-send")?.disabled,
    null,
    { timeout: 30000 },
  );
  await viewer.p.waitForFunction(
    (ref) =>
      [...document.querySelectorAll("#room-timeline li")].some(
        (e) =>
          e.getAttribute("data-shared-post") === ref &&
          e.getAttribute("aria-current") === "true",
      ),
    params.get("post"),
    { timeout: 30000 },
  );
  await assertPausedViewer(viewer.p);
  const target = viewer.p.locator(
      `li[data-entry-type="clip"][data-clip-id="${card.clipId}"]`,
    ),
    get = target.locator('[data-action="get"]'),
    play = target.locator('[data-action="play"]');
  await prepareCapturedPost({
    deadlineMs: 45000,
    wait: (ms) => new Promise((r) => setTimeout(r, ms)),
    read: async () => ({
      getVisible: await get.isVisible(),
      getEnabled: (await get.getAttribute("aria-disabled")) === "false",
      playVisible: await play.isVisible(),
      playEnabled: (await play.getAttribute("aria-disabled")) === "false",
    }),
    clickGet: () => get.click(),
  });
  await assertPausedViewer(viewer.p);
  checks.freshNoAutoplay = true;
  stage = "fresh-play";
  await play.click();
  await viewer.p.waitForFunction(
    () => {
      const v = document.querySelector("#clip-player");
      return (
        v &&
        !v.paused &&
        v.currentTime > 0.2 &&
        v.videoWidth > 0 &&
        v.getVideoPlaybackQuality().totalVideoFrames > 0
      );
    },
    null,
    { timeout: 45000 },
  );
  assert((await viewer.p.evaluate(() => __directProbe.trustedPlay)) > 0);
  const sha = await viewer.p.locator("#clip-player").evaluate(async (el) => {
    const b = window.__directBlobRefs.get(el.src);
    const h = await crypto.subtle.digest("SHA-256", await b.arrayBuffer());
    return Array.from(new Uint8Array(h), (x) =>
      x.toString(16).padStart(2, "0"),
    ).join("");
  });
  assert.equal(sha, createHash("sha256").update(fixture.bytes).digest("hex"));
  checks.freshExplicitPlaySameBytes = true;
} catch (e) {
  failure = { stage, reason: clean(e) };
} finally {
  for (const c of contexts) await c.close().catch(() => {});
  if (owned) audit = await owned.close().catch(() => undefined);
  await control.close().catch(() => {});
}
const buildAfter = await buildHash();
const report = {
  buildBefore,
  buildAfter,
  resourceStop: audit?.resources?.stop ?? null,
  resourceFailure: audit?.resources?.samples?.at(-1)?.combinedFailure ?? null,
  remainingOwnedProcesses: audit?.remaining?.length ?? null,
  passed:
    !failure &&
    Object.values(checks).length === 3 &&
    Object.values(checks).every(Boolean) &&
    !!audit?.passed &&
    buildBefore === buildAfter,
  checks,
  failure,
  cleanup: audit?.passed,
  scope:
    "Two local browser contexts. Synthetic signed host clip and correction; fresh viewer first navigation; no real ASR or external provider.",
};
await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n", {
  flag: "wx",
  mode: 0o600,
});
console.log(JSON.stringify(report));
if (!report.passed) process.exitCode = 1;
