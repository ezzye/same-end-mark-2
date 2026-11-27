import {clickChatPost} from './test-nickname.mjs';
import assert from "node:assert/strict";
import {
  verifyCardCaption,
  ensureClipPreparationControls,
} from "./additional-ai-retained-case.mjs";
import { waitForCommittedDiskEvidence } from "./additional-holder-snapshot.mjs";
import { assertPausedViewer } from "./direct-room-native-case.mjs";
import { prepareCapturedPost } from "./prepare-captured-post.mjs";
import { writeFile } from "node:fs/promises";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function runLastHolderReturnCase({
  invite,
  room,
  source,
  card,
  caption,
  expectedVideoSha256,
  reportPath,
  sharer,
  holder,
  holderContext,
  makeNewcomer,
  checkpoint,
  deadline,
  progress = {},
}) {
  Object.assign(progress, {
    status: "running",
    phase: "preconditions",
    checks: {},
    evidence: {},
    cleanup: [],
  });
  const checks = progress.checks,
    e = progress.evidence;
  const end = Math.min(deadline, Date.now() + 15e4);
  const remaining = () => Math.max(1, end - Date.now());
  async function until(fn, ms = 3e4) {
    const stop = Math.min(end, Date.now() + ms);
    while (Date.now() < stop) {
      const x = await fn();
      if (x) return x;
      await sleep(100);
    }
    throw Error("Timed out at " + progress.phase);
  }
  const indexed = await until(() => {
    const p2 = room.publisherPostIndex;
    const entry = p2?.entries?.find((x) => x.clipId === card.clipId),
      captionEntry = p2?.captions?.find((x) => x.clipId === card.clipId);
    return entry && captionEntry ? { entry, captionEntry } : null;
  });
  e.signed = verifyCardCaption({
    card,
    caption,
    indexEntry: indexed.entry,
    indexCaption: indexed.captionEntry,
    source,
  });
  e.disk = await waitForCommittedDiskEvidence(
    holder,
    card.clipId,
    Math.min(3e4, remaining()),
  );
  checks.signedAndDisk = true;
  const first = await makeNewcomer("waiting-viewer"),
    p = first.page;
  let reopened;
  try {
    progress.phase = "viewer-joins-before-departures";
    await p.goto(new URL(holder.url()).origin + "/");
    await p.waitForFunction(
      () => !document.querySelector("#start-chat")?.disabled,
    );
    await p.fill("#invite-input", invite);
    await p.getByText("Data preferences", { exact: true }).first().click();
    await p.uncheck("#join-video-auto");
    await p.click("#join");
    await until(() => room.members.size === 3);
    const viewerId = await until(() =>
      p.evaluate(() => window.__directProbe?.welcome?.selfId),
    );
    assert(viewerId && room.members.has(viewerId));
    const row = p.locator(
      `li[data-entry-type="clip"][data-clip-id="${card.clipId}"]`,
    );
    await row.waitFor({ timeout: Math.min(3e4, remaining()) });
    await until(async () => (await row.innerText()).includes(caption.text));
    const observed = await p.evaluate(
      (id) =>
        window.__r110.received
          .filter((x) => x.message.payload?.clipId === id)
          .map((x) => x.message),
      card.clipId,
    );
    assert(
      observed.some(
        (m) =>
          m.type === "source-clip/1" &&
          JSON.stringify(m.payload) === JSON.stringify(card),
      ) ||
        observed.some(
          (m) =>
            m.type === "source-retained/1" &&
            JSON.stringify(m.payload) === JSON.stringify(card),
        ),
    );
    assert(
      observed.some(
        (m) =>
          ["source-caption/1", "source-retained-caption/1"].includes(m.type) &&
          JSON.stringify(m.payload) === JSON.stringify(caption),
      ),
    );
    checks.viewerKnowsSignedPost = true;
    const storage = () =>
      p.evaluate(
        (id) =>
          window.sameEndPilotTest?.additionalClipStorage(id)?.copy ?? null,
        card.clipId,
      );
    let st = await storage();
    assert(
      st && !st.memory?.complete && !st.disk?.indexed && !st.disk?.complete,
    );
    await assertPausedViewer(p);
    checks.viewerWithoutCopy = true;
    const message = "Generated trial: the commentary remains here.",
      draft = "Generated trial: unfinished viewer draft";
    await holder.fill("#chat-text", message);
    await clickChatPost(holder);
    await until(async () =>
      (await p.locator("#room-timeline").innerText()).includes(message),
    );
    await p.fill("#chat-text", draft);
    checks.chatAndDraftEstablished = true;
    progress.phase = "publisher-departs";
    await checkpoint("last-holder-before-source-departure");
    await sharer.locator("#publisher-stop").click();
    await sharer.locator("#leave").click();
    for (const page of sharer.context().pages()) await page.close();
    assert(sharer.isClosed() && sharer.context().pages().length === 0);
    await until(() => room.members.size === 2 && room.members.has(viewerId));
    checks.publisherDeparted = true;
    progress.phase = "last-holder-closes";
    await holder.close();
    const closedAt = Date.now();
    assert(holder.isClosed());
    await until(
      () => room.members.size === 1 && room.members.has(viewerId),
      15e3,
    );
    const gapStart = Date.now();
    await until(async () => {
      st = await storage();
      return st && st.freshAvailabilityClaims === 0;
    }, 2e4);
    await ensureClipPreparationControls(row);
    const get = row.locator('[data-action="get"]'),
      play = row.locator('[data-action="play"]');
    const unavailable = async () => {
      const text = await row.innerText();
      return {
        text,
        getVisible: await get.isVisible(),
        getDisabled: await get.getAttribute("aria-disabled"),
        playVisible: await play.isVisible(),
        playDisabled: await play.getAttribute("aria-disabled"),
        draft: await p.locator("#chat-text").inputValue(),
        chat: await p.locator("#room-timeline").innerText(),
        storage: await storage(),
      };
    };
    const absent = await until(async () => {
      const s = await unavailable();
      return (s.text.includes("No video copy is available here yet.") ||
        s.text.includes("Video · not here yet")) &&
        (!s.getVisible || s.getDisabled === "true") &&
        (!s.playVisible || s.playDisabled === "true")
        ? s
        : null;
    }, 2e4);
    assert(
      absent.text.includes(caption.text) &&
        absent.chat.includes(message) &&
        absent.draft === draft,
    );
    assert(
      !absent.storage.memory?.complete &&
        !absent.storage.disk?.indexed &&
        !absent.storage.disk?.complete,
    );
    await assertPausedViewer(p);
    e.missing = {
      sinceCloseMs: Date.now() - closedAt,
      waitingText: absent.text.includes(
        "No video copy is available here yet.",
      )
        ? "No video copy is available here yet."
        : "Video · not here yet",
      freshAvailabilityClaims: absent.storage.freshAvailabilityClaims,
      videoControlsUnavailable: true,
      captionPreserved: true,
      chatPreserved: true,
      draftPreserved: true,
    };
    checks.honestMissingAndContinuity = true;
    await writeFile(
      reportPath + ".viewer-waiting.png",
      await row.screenshot(),
      { flag: "wx", mode: 0o600 },
    );
    await sleep(5e3);
    const stable = await unavailable();
    assert(
      (stable.text.includes("No video copy is available here yet.") ||
        stable.text.includes("Video · not here yet")) &&
        (!stable.getVisible || stable.getDisabled === "true") &&
        (!stable.playVisible || stable.playDisabled === "true") &&
        stable.draft === draft &&
        stable.chat.includes(message) &&
        stable.storage.freshAvailabilityClaims === 0 &&
        !stable.storage.memory?.complete &&
        !stable.storage.disk?.indexed &&
        !stable.storage.disk?.complete,
    );
    progress.phase = "same-holder-returns";
    reopened = await holderContext.newPage();
    await reopened.goto(new URL(p.url()).origin + "/");
    await reopened.waitForFunction(
      () => !document.querySelector("#start-chat")?.disabled,
    );
    await reopened.fill("#invite-input", invite);
    await reopened.getByText("Sharing preferences", { exact: true }).click();
    await reopened.check("#forwarding");
    const returnAt = Date.now();
    await reopened.click("#join");
    await until(async () => {
      const id = await reopened.evaluate(
        () => window.__directProbe?.welcome?.selfId,
      );
      return (
        id &&
        id !== viewerId &&
        room.members.size === 2 &&
        room.members.has(viewerId) &&
        room.members.has(id)
      );
    }, 2e4);
    const restored = await waitForCommittedDiskEvidence(
      reopened,
      card.clipId,
      Math.min(3e4, remaining()),
    );
    assert.deepEqual(restored, e.disk);
    const restoredState = await reopened.evaluate(
      (id) => window.sameEndPilotTest?.additionalClipStorage(id)?.copy,
      card.clipId,
    );
    assert(
      restoredState?.disk?.indexed && !restoredState.memory?.complete,
      "Return must restore disk, not surviving memory",
    );
    await reopened.evaluate(() => __holderWire.setPhase("newcomer"));
    await until(async () => {
      const s = await storage();
      return s?.freshAvailabilityClaims > 0;
    }, 3e4);
    checks.diskRehydratedAndAdvertised = true;
    e.timing = {
      offlineGapMs: returnAt - closedAt,
      missingObservedMs: gapStart - closedAt,
      returnToClaimMs: Date.now() - returnAt,
    };
    progress.phase = "viewer-gets-original";
    // Observe the same row from before the trusted click so a fast render is
    // recorded even if it completes between Playwright polling intervals.
    await p.evaluate((id) => {
      const state = (window.__getTransition = { clicks: [], pending: [] });
      const find = () =>
        [...document.querySelectorAll('li[data-entry-type="clip"]')].find(
          (item) => item.dataset.clipId === id,
        );
      document.addEventListener(
        "click",
        (event) => {
          const button = event.target.closest?.('[data-action="get"]');
          if (button && find()?.contains(button))
            state.clicks.push({ trusted: event.isTrusted, at: Date.now() });
        },
        true,
      );
      const observe = () => {
        const button = find()?.querySelector('[data-action="get"]');
        if (!button) return;
        const rect = button.getBoundingClientRect();
        const style = getComputedStyle(button);
        const visible =
          rect.width > 0 &&
          rect.height > 0 &&
          style.visibility === "visible" &&
          style.display !== "none";
        const text = button.textContent.trim();
        if (
          visible &&
          button.getAttribute("aria-disabled") === "true" &&
          ["Video queued…", "Preparing video…"].includes(text) &&
          state.pending.length < 30
        )
          state.pending.push({ text, at: Date.now() });
      };
      new MutationObserver(observe).observe(document.body, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true,
      });
    }, card.clipId);
    const prepared = await prepareCapturedPost({
      deadlineMs: Math.min(3e4, remaining()),
      wait: sleep,
      read: async () => ({
        getVisible: await get.isVisible(),
        getEnabled: (await get.getAttribute("aria-disabled")) === "false",
        playVisible: await play.isVisible(),
        playEnabled: (await play.getAttribute("aria-disabled")) === "false",
      }),
      clickGet: async () => {
        await get.click();
        await p.waitForFunction(
          () => window.__getTransition.pending.length > 0,
          null,
          { timeout: Math.min(10000, remaining()) },
        );
        // The screenshot must show the real, visible pending control, not just
        // the observer's historical state.
        await get.waitFor({
          state: "visible",
          timeout: Math.min(5000, remaining()),
        });
        assert.equal(await get.getAttribute("aria-disabled"), "true");
        assert.match(
          await get.innerText(),
          /^(Video queued…|Preparing video…)$/,
        );
        await writeFile(
          reportPath + ".viewer-pending.png",
          await row.screenshot(),
          { flag: "wx", mode: 0o600 },
        );
        assert.equal(await get.isVisible(), true);
        assert.equal(await get.getAttribute("aria-disabled"), "true");
        assert.match(
          await get.innerText(),
          /^(Video queued…|Preparing video…)$/,
        );
      },
    });
    assert.equal(
      prepared.requested,
      true,
      "Get must be requested exactly once",
    );
    const transition = await p.evaluate(() => window.__getTransition);
    assert.equal(transition.clicks.length, 1);
    assert.equal(transition.clicks[0].trusted, true);
    assert(transition.pending.length > 0);
    e.getTransition = transition;
    checks.singleTrustedGetAndVisiblePending = true;
    await assertPausedViewer(p);
    assert.equal(await play.isVisible(), true);
    assert.equal(await play.getAttribute("aria-disabled"), "false");
    await writeFile(reportPath + ".viewer-ready.png", await row.screenshot(), {
      flag: "wx",
      mode: 0o600,
    });
    checks.readyWithoutAutoplay = true;
    assert.equal(await p.locator("#chat-text").inputValue(), draft);
    assert((await row.innerText()).includes(caption.text));
    assert.equal(await row.count(), 1);
    await play.click();
    await p.waitForFunction(
      (id) => {
        const v = document.querySelector("#clip-player");
        return (
          v?.closest("li")?.dataset.clipId === id &&
          !v.paused &&
          v.currentTime > 0.2 &&
          v.getVideoPlaybackQuality().totalVideoFrames > 10
        );
      },
      card.clipId,
      { timeout: Math.min(3e4, remaining()) },
    );
    const wire = await reopened.evaluate(() => __holderWire.snapshot());
    assert.deepEqual(wire.errors, []);
    const mediaHashes = new Set(
      e.disk.descriptors
        .filter((d) => d.kind === "media")
        .map((d) => d.infoHash),
    );
    const pieces = wire.events.filter(
      (x) =>
        x.phase === "newcomer" && x.type === "piece" && mediaHashes.has(x.hash),
    );
    assert(
      pieces.some((x) => x.length > 0),
      "Returning holder did not send matching media pieces",
    );
    e.holderMediaPieces = {
      count: pieces.length,
      bytes: pieces.reduce((n, x) => n + x.length, 0),
    };
    const rendered = await p.evaluate(async () => {
      const v = document.querySelector("#clip-player"),
        x = window.__r110.blobs.find((y) => y.url === v.src);
      if (!x) throw Error("Played blob missing");
      const b = await x.blob.arrayBuffer(),
        h = await crypto.subtle.digest("SHA-256", b);
      return {
        bytes: b.byteLength,
        sha256: [...new Uint8Array(h)]
          .map((x2) => x2.toString(16).padStart(2, "0"))
          .join(""),
        trustedPlay: window.__directProbe.trustedPlay,
        plays: window.__directProbe.plays,
        time: v.currentTime,
        frames: v.getVideoPlaybackQuality().totalVideoFrames,
      };
    });
    assert.equal(rendered.sha256, expectedVideoSha256);
    assert.equal(rendered.bytes, card.totalBytes);
    assert.equal(rendered.trustedPlay, 1);
    assert.equal(rendered.plays, 1);
    e.playback = rendered;
    e.timing.returnToPlaybackMs = Date.now() - returnAt;
    assert(e.timing.returnToPlaybackMs <= 6e4);
    checks.explicitMatchingPlayback = true;
    await reopened.fill("#chat-text", "Generated trial: holder has returned.");
    await clickChatPost(reopened);
    await until(async () =>
      (await p.locator("#room-timeline").innerText()).includes(
        "Generated trial: holder has returned.",
      ),
    );
    assert.equal(await p.locator("#chat-text").inputValue(), draft);
    checks.chatAfterReturn = true;
    await writeFile(reportPath + ".viewer.png", await row.screenshot(), {
      flag: "wx",
      mode: 384,
    });
    progress.status = "passed";
    return { passed: true, checks, evidence: e };
  } catch (error) {
    progress.status = "failed";
    throw error;
  } finally {
    if (reopened && !reopened.isClosed())
      await reopened
        .locator("#leave")
        .click({ timeout: 3e3 })
        .catch(() => {});
    if (!p.isClosed())
      await p
        .locator("#leave")
        .click({ timeout: 3e3 })
        .catch(() => {});
    await first.context.close();
  }
}
export { runLastHolderReturnCase };
