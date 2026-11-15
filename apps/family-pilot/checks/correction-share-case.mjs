import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { assertLocalSharedLink } from "./direct-network-policy.mjs";
import { inspectActiveMedia } from "./peer-selected-export-case.mjs";

// Controlled synthetic signed utterances are signed by the host's ordinary key,
// sent through the normal room channel and checked by the unmodified viewer.
export async function checkCorrectionShare({
  host,
  viewer,
  row,
  base,
  room,
  capability,
  clipId,
  sourceKey,
  bound,
  output,
}) {
  const initial = "The ball went into the net for a goal.";
  const correction = "Correction, the goal was ruled out for offside.";
  const publish = async (text) =>
    bound(
      host.evaluate(
        async ({ id, text }) =>
          window.sameEndPilotTest.publishClipReading(id, text),
        { id: clipId, text },
      ),
    );
  const first = await publish(initial);
  assert(first?.signature);
  await bound(
    viewer.waitForFunction(
      ({ id, text }) =>
        [...document.querySelectorAll('li[data-entry-type="clip"]')].some(
          (x) => x.dataset.clipId === id && x.textContent.includes(text),
        ),
      { id: clipId, text: initial },
      { timeout: 30000 },
    ),
  );
  const played = await bound(
    inspectActiveMedia(viewer.locator("#clip-player")),
  );
  await bound(row.locator('[data-action="share-clip"]').click());
  const dialog = viewer.locator("dialog.selected-share[open]");
  if (!(await dialog.locator("textarea").inputValue()))
    await bound(
      dialog
        .getByRole("button", { name: "Use full original caption", exact: true })
        .click(),
    );
  assert.equal(await dialog.locator("textarea").inputValue(), initial);
  await bound(
    dialog
      .getByRole("button", { name: "Prepare selected media", exact: true })
      .click(),
  );
  await bound(
    dialog
      .locator("[data-share-caption]")
      .waitFor({ state: "visible", timeout: 60000 }),
  );
  const initialCaption = await dialog
    .locator("[data-share-caption]")
    .innerText();
  assert(initialCaption.includes(initial));
  await bound(
    dialog.getByRole("button", { name: "Copy caption", exact: true }).click(),
  );
  await bound(
    viewer.waitForFunction(
      (t) => window.__correctionCopies.includes(t),
      initialCaption,
    ),
  );
  const copiesBefore = await viewer.evaluate(
    () => window.__correctionCopies.length,
  );
  const second = await publish(correction);
  assert(second?.signature);
  assert.equal(first.clipId, second.clipId);
  assert.equal(first.manifestSha256, second.manifestSha256);
  await bound(
    viewer.waitForFunction(
      ({ id, text }) =>
        [...document.querySelectorAll('li[data-entry-type="clip"]')].some(
          (x) => x.dataset.clipId === id && x.textContent.includes(text),
        ),
      { id: clipId, text: correction },
      { timeout: 30000 },
    ),
  );
  // A trusted copy click must not deliver the old source, even before review.
  const copy = dialog.getByRole("button", {
    name: "Copy caption",
    exact: true,
  });
  if (await copy.isVisible()) await bound(copy.click());
  const captured = await viewer.evaluate(() => window.__correctionCopies);
  assert(
    !captured.slice(copiesBefore).some((x) => x.includes(initial)),
    "obsolete caption was handed to clipboard",
  );
  assert(
    !(await dialog.locator("[data-share-caption]").isVisible()),
    "obsolete prepared caption remains visible after source correction",
  );
  assert(
    await dialog
      .getByRole("button", { name: "Download media", exact: true })
      .isVisible(),
    "verified file should remain downloadable",
  );
  const button = dialog.getByRole("button", {
    name: "Use updated source caption",
    exact: true,
  });
  if (await button.isVisible()) await bound(button.click());
  assert.equal(await dialog.locator("textarea").inputValue(), correction);
  if (
    await dialog
      .getByRole("button", { name: "Prepare selected media", exact: true })
      .isVisible()
  )
    await bound(
      dialog
        .getByRole("button", { name: "Prepare selected media", exact: true })
        .click(),
    );
  await bound(
    dialog
      .locator("[data-share-caption]")
      .waitFor({ state: "visible", timeout: 60000 }),
  );
  const caption = await dialog.locator("[data-share-caption]").innerText();
  assert(caption.includes(correction));
  assert(!caption.includes(initial));
  assert.match(caption, /Speech recognition.*uncertain/i);
  const links = caption.match(/https?:\/\/\S+/g) || [];
  assert.equal(links.length, 1);
  const url = assertLocalSharedLink(links[0], base, room, capability);
  assert.match(
    new URLSearchParams(url.hash.slice(1)).get("post") || "",
    new RegExp("^clip2:" + clipId + ":" + sourceKey + ":[a-f0-9]{64}$"),
  );
  await bound(
    dialog.getByRole("button", { name: "Copy caption", exact: true }).click(),
  );
  await bound(
    viewer.waitForFunction(
      (t) => window.__correctionCopies.includes(t),
      caption,
    ),
  );
  const preview = await bound(inspectActiveMedia(dialog.locator("video")));
  assert(preview.paused);
  assert.equal(preview.sha, played.sha);
  const event = viewer.waitForEvent("download", { timeout: 30000 });
  await bound(
    dialog.getByRole("button", { name: "Download media", exact: true }).click(),
  );
  const download = await bound(event);
  const bytes = await bound(readFile(await download.path()));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), played.sha);
  await writeFile(output + ".mp4", bytes, { flag: "wx", mode: 0o600 });
  // Screenshot masks the capability-bearing caption; sanitized copy retains provenance.
  await dialog.screenshot({
    path: output + ".png",
    mask: [dialog.locator("[data-share-caption]")],
  });
  const ui = (await dialog.innerText()).replace(
    /https?:\/\/\S+/g,
    "[private room link]",
  );
  await writeFile(
    output + ".ui.txt",
    ui +
      "\nPrepared caption: " +
      caption.replace(links[0], "[private room link]") +
      "\n",
    { flag: "wx", mode: 0o600 },
  );
  // A deliberate user edit must remain intact when a further signed sample arrives.
  await bound(dialog.locator("textarea").fill("My own match note."));
  await bound(
    dialog
      .getByRole("button", { name: "Prepare selected media", exact: true })
      .click(),
  );
  await bound(
    dialog
      .locator("[data-share-caption]")
      .waitFor({ state: "visible", timeout: 60000 }),
  );
  const third = await publish(
    "Correction, the goal was ruled out after the replay.",
  );
  assert(third?.signature);
  await bound(
    viewer.waitForFunction(
      ({ id, text }) =>
        [...document.querySelectorAll('li[data-entry-type="clip"]')].some(
          (x) => x.dataset.clipId === id && x.textContent.includes(text),
        ),
      { id: clipId, text: third.text },
      { timeout: 30000 },
    ),
  );
  assert.equal(
    await dialog.locator("textarea").inputValue(),
    "My own match note.",
  );
  assert(
    !(await dialog.locator("[data-share-caption]").isVisible()),
    "prepared caption remains visible after source correction",
  );
  await bound(
    dialog
      .getByRole("button", { name: "Prepare selected media", exact: true })
      .click(),
  );
  await bound(
    dialog
      .locator("[data-share-caption]")
      .waitFor({ state: "visible", timeout: 60000 }),
  );
  const edited = await dialog.locator("[data-share-caption]").innerText();
  assert(edited.includes("My own match note."));
  assert(!edited.includes(initial));
  return {
    href: links[0],
    postRef: new URLSearchParams(url.hash.slice(1)).get("post"),
    evidence: {
      controlledSignedInputs: true,
      normalPeerAcceptance: true,
      staleCopyBlocked: true,
      correctedCopy: true,
      provenance: true,
      userDraftPreserved: true,
      directLinkBound: true,
      playedBytes: played.size,
      downloadBytes: bytes.length,
      sha256: played.sha,
      previewPaused: true,
    },
  };
}
