import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";

// Only the viewer's known local metadata request is added to the existing
// recognition policy. Never retain request bodies or capability values.
export function allowSpeechExportRequest(request, origin) {
  let u, body;
  try {
    u = new URL(request.url());
    body = request.postData();
  } catch {
    return false;
  }
  if (
    u.origin !== origin ||
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    u.pathname !== "/api/directory" ||
    request.method() !== "POST" ||
    typeof body !== "string" ||
    body.length > 512
  )
    return false;
  try {
    const v = JSON.parse(body),
      keys = Object.keys(v).sort().join(",");
    if (
      !["action,roomId,token", "action,roomId,token,viewerSessionKey"].includes(
        keys,
      )
    )
      return false;
    const valid = (value, length) =>
      typeof value === "string" &&
      new RegExp(`^[A-Za-z0-9_-]{${length}}$`).test(value);
    return (
      v.action === "direct-create" &&
      valid(v.roomId, 22) &&
      valid(v.token, 43) &&
      (v.viewerSessionKey === undefined || valid(v.viewerSessionKey, 43))
    );
  } catch {
    return false;
  }
}

export async function runSelectedSpeechExport({
  viewer,
  row,
  dialog,
  recognition,
  parent,
  author,
  bytes,
  base,
  reportPath,
  remaining,
  hash,
  evidence,
  checks,
  setStage,
}) {
  // User journey: pause the selected peer audio before outward preparation.
  // Clipboard permissions are denied; exercise the selectable fallback without accessing the system pasteboard.
  setStage("pause-for-export");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await viewer.p.locator("#audio-pause-current").click();
  await viewer.p.waitForFunction(
    () => document.querySelector("#clip-audio-player")?.paused === true,
    null,
    { timeout: Math.min(10000, remaining()) },
  );
  const paused = await viewer.p.evaluate(() => ({
    time: document.querySelector("#clip-audio-player").currentTime,
    plays: twoPublisherProbe.plays.length,
    clicks: twoPublisherProbe.clicks.length,
  }));
  assert.equal(paused.plays, 1);
  assert(paused.time > 0);
  await viewer.c.grantPermissions([], { origin: new URL(base).origin });
  await viewer.p.bringToFront();
  await row.locator('[data-action="share-clip"]').click();
  await dialog.waitFor({ state: "visible" });
  if (!(await dialog.locator("textarea").inputValue()))
    await dialog.getByRole("button", { name: "Use full original caption", exact: true }).click();
  setStage("prepare-selected-audio");
  await dialog
    .getByRole("button", { name: "Prepare selected media", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "Download media", exact: true })
    .waitFor({ state: "visible", timeout: Math.min(45000, remaining()) });
  const preparedCaption = await dialog
    .locator("[data-share-caption]")
    .textContent();
  assert(preparedCaption?.startsWith(recognition.payload.text + "\n\n"));
  assert(
    preparedCaption.includes(
      "Audio from " +
        (author === "the room sharer" ? "the sharer" : author) +
        " · Speech recognition (uncertain)",
    ),
  );
  const preparedAt = Date.now();
  const links = preparedCaption.match(/https?:\/\/\S+/gu) || [];
  assert.equal(links.length, 1);
  const link = new URL(links[0]),
    params = new URLSearchParams(link.hash.slice(1));
  assert.equal(link.origin, new URL(base).origin);
  assert.equal(link.pathname, "/");
  assert.equal(link.search, "");
  assert.deepEqual([...params.keys()].sort(), ["post", "room", "share"]);
  assert.equal(params.get("room"), parent.payload.roomId);
  assert.equal(params.get("post"), `clip2:${parent.payload.clipId}:${parent.payload.sourceKey}:${parent.payload.manifest.sha256}`);
  assert.match(params.get("share"), /^[A-Za-z0-9_-]{43}$/);
  assert(preparedCaption.includes("Join our room: " + links[0]));
  setStage("download-audio");
  const downloadPromise = viewer.p.waitForEvent("download", {
    timeout: Math.min(15000, remaining()),
  });
  await dialog
    .getByRole("button", { name: "Download media", exact: true })
    .click();
  const download = await downloadPromise;
  const stream = await download.createReadStream();
  assert(stream);
  const parts = [];
  for await (const chunk of stream) parts.push(chunk);
  const downloaded = Buffer.concat(parts);
  assert.equal(hash(downloaded), hash(bytes));
  assert.deepEqual(downloaded, bytes);
  const downloadPath = reportPath + ".downloaded.mp4";
  await writeFile(downloadPath, downloaded, { flag: "wx", mode: 0o600 });
  setStage("clipboard-denied-fallback");
  await viewer.p.bringToFront();
  await dialog
    .getByRole("button", { name: "Copy caption", exact: true })
    .click();
  await viewer.p.waitForFunction(
    () =>
      document
        .querySelector('dialog.selected-share[open] [role="status"]')
        ?.textContent.includes("Select and copy the full prepared caption"),
    null,
    { timeout: Math.min(10000, remaining()) },
  );
  const fallback = dialog.locator("[data-share-caption]");
  assert(await fallback.isVisible());
  assert.equal(await fallback.textContent(), preparedCaption);
  const selected = await fallback.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    return selection.toString();
  });
  assert.equal(selected, preparedCaption);
  const after = await viewer.p.evaluate(() => ({
    paused: document.querySelector("#clip-audio-player")?.paused,
    time: document.querySelector("#clip-audio-player")?.currentTime,
    plays: twoPublisherProbe.plays.length,
    clicks: twoPublisherProbe.clicks,
  }));
  assert(after.paused);
  assert.equal(after.time, paused.time);
  assert.equal(after.plays, paused.plays);
  assert(
    after.clicks.slice(paused.clicks).filter((x) => x.trusted).length >= 4,
    "share, prepare, download and copy require trusted clicks",
  );
  evidence.outwardPreparation = {
    download: {
      path: downloadPath,
      bytes: downloaded.length,
      sha256: hash(downloaded),
      matchesSignedPlayedAudio: true,
    },
    clipboard: {
      writePermissionDenied: true,
      pasteboardRead: false,
      exactVisibleSelectableFallback: true,
      sha256: hash(preparedCaption),
      recognitionAndWarning: true,
      sourceAuthor: true,
      oneLocalDirectLink: true,
      correctPost: true,
    },
    pausedBeforeAndAfter: true,
    trustedClicks: true,
    shareAppInvoked: false,
    externalPost: false,
  };
  checks.realDownloadAndDeniedClipboardFallback = true;
  return { link: links[0], preparedAt };
}
