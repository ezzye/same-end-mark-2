// A real Firefox tab loses its connections before a signed Editor post is published.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { chromium, firefox } from "playwright";
import { createControlServer } from "../server.mjs";

const reportPath = process.env.EDITOR_REPORT;
assert(
  reportPath?.startsWith("/"),
  "Set EDITOR_REPORT to a private absolute path",
);
const text =
  "A pass goes into the box and the goalkeeper makes a save down to his left. The speakers say it was a fine stop and that the home side should have scored.";
const next =
  "The referee blows the final whistle and the players shake hands in the centre circle. The speakers say it was a fair result on the balance of the evening.";
let calls = 0;
const control = createControlServer({
  testMode: true,
  iceServers: [],
  commentaryEditor: true,
  commentaryGenerate: async ({ transcripts }) => {
    calls++;
    const t = transcripts.at(-1);
    return {
      kind: "update",
      headline:
        t.text === text ? "The goalkeeper makes a save" : "The final whistle",
      significance: 2,
      text: t.text,
      model: "deepseek-flash",
      usage: {},
      notes: [],
      evidence: [{ id: t.id, revision: t.revision, quote: t.text.split('. ')[0] + '.' }],
    };
  },
});
let chrome, fox, host, viewer, late;
const log = { steps: [], checks: {}, passed: false };
async function step(name) {
  log.steps.push(name);
  await writeFile(reportPath, JSON.stringify(log, null, 2), { mode: 0o600 });
}
const rows = (p) =>
  p.locator(
    '#room-timeline > li[data-entry-type="commentary"]:visible .card-body',
  );
async function connected(p, n = 1) {
  await p.waitForFunction(
    (n) =>
      parseInt(document.querySelector("#chat-status").textContent, 10) >= n,
    n,
    { timeout: 60000 },
  );
}
async function join(page, base, invite) {
  await page.goto(base);
  await page.locator("#invite-input").fill(invite);
  await page.click("#join");
  await connected(page);
}
async function viewerHarness(page) {
  await page.addInitScript(() => {
    const sockets = [],
      pcs = [];
    window.connectionWitness = {
      sockets,
      pcs,
      roomReceipts: [],
      wsCloses: [],
      epoch: crypto.randomUUID(),
    };
    window.WebSocket = new Proxy(WebSocket, {
      construct(Target, args) {
        const ws = Reflect.construct(Target, args);
        sockets.push(ws);
        ws.addEventListener("close", (e) =>
          window.connectionWitness.wsCloses.push(e.code),
        );
        return ws;
      },
    });
    window.RTCPeerConnection = new Proxy(RTCPeerConnection, {
      construct(Target, args) {
        const pc = Reflect.construct(Target, args);
        pcs.push(pc);
        const observe = (c) =>
          c.addEventListener("message", (e) => {
            if (typeof e.data !== "string") return;
            try {
              const m = JSON.parse(e.data);
              if (m.type === "ai-commentary")
                window.connectionWitness.roomReceipts.push(m);
            } catch {}
          });
        const create = pc.createDataChannel.bind(pc);
        pc.createDataChannel = (...a) => {
          const c = create(...a);
          observe(c);
          return c;
        };
        pc.addEventListener("datachannel", (e) => observe(e.channel));
        return pc;
      },
    });
  });
}
try {
  await new Promise((r) => control.server.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + control.server.address().port + "/";
  delete process.env.DEEPSEEK_API_KEY;
  chrome = await chromium.launch({
    ...(process.env.PILOT_BROWSER
      ? { executablePath: process.env.PILOT_BROWSER }
      : {}),
  });
  fox = await firefox.launch();
  log.browsers = { host: chrome.version(), viewer: fox.version() };
  host = await chrome.newPage();
  const ctx = await fox.newContext();
  viewer = await ctx.newPage();
  await viewerHarness(viewer);
  await step("open room");
  await host.goto(base);
  await host.click("#start-chat");
  await host.waitForFunction(
    () => document.querySelector("#invite-output").value,
  );
  const invite = await host.locator("#invite-output").inputValue();
  await join(viewer, base, invite);
  await connected(host);
  const witness = await chrome.newPage();
  await join(witness, base, invite);
  await connected(host, 2);
  const realm = await viewer.evaluate(() => window.connectionWitness.epoch);
  await step("interrupt established Firefox connection");
  await ctx.setOffline(true);
  await viewer.evaluate(() => {
    for (const ws of window.connectionWitness.sockets)
      if (ws.readyState === WebSocket.OPEN)
        ws.close(4000, "Test network interruption");
    for (const pc of window.connectionWitness.pcs) pc.close();
  });
  await host.waitForFunction(
    () =>
      parseInt(document.querySelector("#chat-status").textContent, 10) === 1,
    null,
    { timeout: 20000 },
  );
  await step("publish while Firefox is disconnected");
  await host.evaluate(async (words) => {
    await sameEndPilotTest.enableFixtureEditor();
    await sameEndPilotTest.publishFixtureTranscript(words, 0, 9000);
  }, text);
  await host.waitForFunction(
    (expected) =>
      [
        ...document.querySelectorAll(
          '#room-timeline li[data-entry-type="commentary"] .card-body',
        ),
      ].some((b) => b.textContent === expected),
    text,
    { timeout: 65000 },
  );
  assert.equal(await rows(viewer).count(), 0);
  assert.equal(
    await viewer.evaluate(() => window.connectionWitness.roomReceipts.length),
    0,
  );
  log.checks.offlinePost = true;
  await step("restore network in same Firefox tab");
  await ctx.setOffline(false);
  await connected(viewer);
  await viewer.waitForFunction(
    (expected) =>
      [
        ...document.querySelectorAll(
          '#room-timeline li[data-entry-type="commentary"] .card-body',
        ),
      ].some((b) => b.textContent === expected),
    text,
    { timeout: 35000 },
  );
  assert.equal(
    await viewer.evaluate(() => window.connectionWitness.epoch),
    realm,
  );
  assert.deepEqual(await rows(viewer).allTextContents(), [text]);
  const received = await viewer.evaluate(() =>
    window.connectionWitness.roomReceipts.find(
      (m) => m.version === "semk2-commentary/2",
    ),
  );
  assert(
    received?.signature &&
      received.evidence.every((e) => e.transcript.signature),
  );
  log.checks.sameTabRecoveredMissedSignedPost = true;
  await step("join another Firefox viewer after publication");
  late = await fox.newPage();
  await viewerHarness(late);
  await late.goto(invite);
  // Direct invitation may show a join button, depending on the entry flow.
  if (await late.locator("#join").isVisible()) await late.click("#join");
  await late.waitForFunction(
    (expected) =>
      [
        ...document.querySelectorAll(
          '#room-timeline li[data-entry-type="commentary"] .card-body',
        ),
      ].some((b) => b.textContent === expected),
    text,
    { timeout: 45000 },
  );
  const matched = await late.evaluate(
    (s) => window.connectionWitness.roomReceipts.some((m) => m.signature === s),
    received.signature,
  );
  assert(matched);
  log.checks.lateJoinSameSignedPost = true;
  await viewer.waitForTimeout(4500);
  assert.deepEqual(await rows(viewer).allTextContents(), [text]);
  assert.deepEqual(await rows(late).allTextContents(), [text]);
  log.checks.onceInEachFeed = true;
  log.checks.noCoordinatorRejection = await viewer.evaluate(
    () => !window.connectionWitness.wsCloses.includes(1008),
  );
  assert(log.checks.noCoordinatorRejection);
  assert.equal(calls, 1);
  await step("fresh Editor post after reconnection");
  await host.evaluate(async (words) => {
    await sameEndPilotTest.publishFixtureTranscript(words, 45000, 52000);
  }, next);
  await viewer.waitForFunction(
    (expected) =>
      [
        ...document.querySelectorAll(
          '#room-timeline li[data-entry-type="commentary"] .card-body',
        ),
      ].some((b) => b.textContent === expected),
    next,
    { timeout: 75000 },
  );
  assert.equal(
    (await rows(viewer).allTextContents()).filter((x) => x === text).length,
    1,
  );
  log.checks.followingPostDelivered = true;
  assert.equal(calls, 2);
  log.providerCalls = calls;
  log.passed = true;
} catch (e) {
  log.error = e.message.split("\n")[0].slice(0, 220);
  for (const [n, p] of Object.entries({ host, viewer, late }))
    if (p)
      log[n] = await p
        .evaluate(() => ({
          status: document.querySelector("#chat-status")?.textContent,
          editor: document.querySelector("#commentary-status")?.textContent,
          received: window.connectionWitness?.roomReceipts.length,
          closes: window.connectionWitness?.wsCloses,
        }))
        .catch(() => null);
} finally {
  await fox?.close();
  await chrome?.close();
  await control.close();
  await writeFile(reportPath, JSON.stringify(log, null, 2), { mode: 0o600 });
}
console.log(JSON.stringify(log));
process.exitCode = log.passed ? 0 : 1;
