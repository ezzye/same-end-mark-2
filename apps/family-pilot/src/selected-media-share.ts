import { safeOutboundCaption } from "./outbound-safe";
import twitterText from "twitter-text";
import { publicRoomLink } from "./public-room-link";
import type { ClipCard } from "./clip-contract";

/** Exports only the exact signed clip selected by the user. Authority and byte
 * verification are supplied by the source-grant manager and clip room. */
export function createSelectedMediaShare(options: {
  current: (card: ClipCard) => boolean;
  authorized: (card: ClipCard) => boolean;
  request: (card: ClipCard) => boolean;
  read: (card: ClipCard, signal: AbortSignal) => Promise<Uint8Array[]>;
  listed: (roomId: string) => Promise<boolean>;
}) {
  const dialog = document.createElement("dialog");
  dialog.className = "selected-share";
  const title = document.createElement("h2");
  title.textContent = "Share video excerpt";
  const note = document.createElement("p");
  note.textContent =
    "This shares the original video excerpt for this post. The source author controls outward sharing. A handoff does not mean it was posted.";
  const label = document.createElement("label");
  label.textContent = "Caption";
  const input = document.createElement("textarea");
  input.rows = 5;
  label.append(input);
  const attribution = document.createElement("p");
  attribution.textContent = "Source: clip supplied by the room sharer.";
  const preview = document.createElement("video");
  preview.muted = true;
  preview.playsInline = true;
  preview.preload = "metadata";
  preview.hidden = true;
  preview.setAttribute("aria-label", "Selected clip preview");
  preview.style.maxWidth = "100%";
  preview.style.maxHeight = "240px";
  preview.addEventListener("volumechange", () => {
    if (!preview.muted) preview.muted = true;
  });
  const view = document.createElement("button");
  view.type = "button";
  view.textContent = "Play muted preview";
  view.hidden = true;
  preview.addEventListener("ended", () => {
    view.textContent = "Play muted preview";
  });
  view.onclick = () => {
    if (preview.paused) {
      void preview
        .play()
        .then(() => {
          view.textContent = "Pause preview";
        })
        .catch(() => {
          status.textContent = "Preview could not play on this device.";
        });
    } else {
      preview.pause();
      view.textContent = "Play muted preview";
    }
  };
  const details = document.createElement("p");
  const fullCaption = document.createElement("p");
  fullCaption.dataset.shareCaption = "";
  fullCaption.style.whiteSpace = "pre-wrap";
  fullCaption.style.userSelect = "text";
  fullCaption.hidden = true;
  fullCaption.setAttribute("aria-label", "Full prepared caption");
  const fit = document.createElement("p"),
    status = document.createElement("p");
  status.setAttribute("role", "status");
  const prepare = document.createElement("button"),
    download = document.createElement("button"),
    copy = document.createElement("button"),
    native = document.createElement("button"),
    close = document.createElement("button");
  for (const b of [prepare, download, copy, native, close]) b.type = "button";
  prepare.textContent = "Prepare selected clip";
  download.textContent = "Download media";
  copy.textContent = "Copy caption";
  native.textContent = "Share file";
  close.textContent = "Close";
  dialog.append(
    title,
    note,
    label,
    attribution,
    preview,
    view,
    details,
    fullCaption,
    fit,
    status,
    prepare,
    download,
    copy,
    native,
    close,
  );
  document.body.append(dialog);
  let previewUrl = "",
    draftRoom = "";
  let selected: ClipCard | undefined,
    run = 0,
    abort: AbortController | undefined,
    prepared:
      | { card: ClipCard; file: File; text: string; at: number }
      | undefined;
  const drafts = new Map<string, string>();

  const valid = (card: ClipCard) =>
    options.current(card) &&
    options.authorized(card) &&
    card.expiresAtMs > Date.now();
  const clear = () => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      previewUrl = "";
    }
    preview.pause();
    preview.removeAttribute("src");
    preview.hidden = true;
    view.hidden = true;
    view.textContent = "Play muted preview";
    details.textContent = "";
    fullCaption.textContent = "";
    fullCaption.hidden = true;
    prepared = undefined;
    download.hidden = copy.hidden = native.hidden = true;
  };
  const update = () => {
    if (selected) drafts.set(selected.clipId, input.value);
    const result = twitterText.parseTweet(
      input.value + "\n\n" + attribution.textContent,
    );
    fit.textContent = `X: ${result.weightedLength}/280 weighted characters before any public link${result.valid ? "" : " — edit to fit"}`;
    clear();
  };
  input.addEventListener("input", update);
  close.onclick = () => dialog.close();
  dialog.addEventListener("close", () => {
    run++;
    abort?.abort();
    abort = undefined;
    selected = undefined;
    clear();
  });
  const ready = () => {
    const p = prepared;
    if (
      !p ||
      !selected ||
      p.card !== selected ||
      !valid(p.card) ||
      Date.now() - p.at > 30000
    ) {
      clear();
      status.textContent = "Permission or preparation expired. Prepare again.";
      return;
    }
    return p;
  };

  prepare.onclick = () => {
    const card = selected;
    if (!card || !options.current(card)) {
      status.textContent = "This clip is no longer available.";
      return;
    }
    const text = input.value.trim();
    if (!text || !safeOutboundCaption(text)) {
      status.textContent =
        "Add a caption without private links, invitation details or credentials.";
      return;
    }
    const generation = ++run;
    abort?.abort();
    abort = new AbortController();
    clear();
    status.textContent = "Preparing verified clip…";
    void (async () => {
      try {
        if (!options.authorized(card)) {
          if (!options.request(card)) {
            status.textContent =
              "Permission could not be requested. Check the source author’s sharing setting and connection.";
            return;
          }
          status.textContent = "Requesting the source author’s permission…";
          const until = Date.now() + 5000;
          while (
            generation === run &&
            options.current(card) &&
            !options.authorized(card) &&
            Date.now() < until
          )
            await new Promise((resolve) => setTimeout(resolve, 100));
          if (generation !== run) return;
          if (!valid(card)) {
            status.textContent =
              "Permission was not received. The source author may need to enable outside sharing.";
            return;
          }
        }
        status.textContent = "Preparing verified clip…";
        const parts = await options.read(card, abort!.signal);
        if (generation !== run || !valid(card) || input.value.trim() !== text)
          return;
        let listed = false;
        try {
          listed = await options.listed(card.roomId);
        } catch {}
        if (generation !== run || !valid(card) || input.value.trim() !== text)
          return;
        const caption = `${text}\n\n${attribution.textContent}${listed ? "\n\nJoin our private watchalong: " + publicRoomLink(card.roomId) : ""}`;
        const result = twitterText.parseTweet(caption);
        fit.textContent = `X: ${result.weightedLength}/280 weighted characters${result.valid ? "" : " — edit to fit"}`;
        const file = new File(parts as BlobPart[], "same-end-clip.mp4", {
          type: "video/mp4",
        });
        prepared = { card, file, text: caption, at: Date.now() };
        fullCaption.textContent = caption;
        fullCaption.hidden = false;
        previewUrl = URL.createObjectURL(file);
        preview.src = previewUrl;
        preview.hidden = false;
        view.hidden = false;
        details.textContent = `Video excerpt · ${(card.durationMs / 1000).toFixed(1)} seconds · ${(file.size / 1048576).toFixed(1)} MB`;
        download.hidden = copy.hidden = false;
        try {
          native.hidden = !(
            typeof navigator.share === "function" &&
            typeof navigator.canShare === "function" &&
            navigator.canShare({ files: [file] })
          );
        } catch {
          native.hidden = true;
        }
        status.textContent = listed
          ? "Clip and public request link prepared."
          : "Clip prepared. No confirmed public room link is available.";
      } catch {
        if (generation === run)
          status.textContent =
            "Could not prepare this verified clip. Try again when it is available.";
      }
    })();
  };
  download.onclick = () => {
    const p = ready();
    if (!p) return;
    const url = URL.createObjectURL(p.file),
      a = document.createElement("a");
    a.href = url;
    a.download = p.file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    status.textContent = "File download started.";
  };
  copy.onclick = () => {
    const p = ready();
    if (!p) return;
    void (async () => {
      try {
        await navigator.clipboard.writeText(p.text);
        if (prepared === p) status.textContent = "Caption copied.";
      } catch {
        if (prepared === p)
          status.textContent = "Could not copy. Select and copy the full prepared caption.";
      }
    })();
  };
  native.onclick = () => {
    const p = ready();
    if (!p) return;
    try {
      void navigator
        .share({ files: [p.file], text: p.text })
        .then(() => {
          if (prepared === p) status.textContent = "Handed to share app.";
        })
        .catch((err) => {
          if (prepared === p)
            status.textContent =
              err?.name === "AbortError"
                ? "Share cancelled. Your draft is kept."
                : "Could not open the share app.";
        });
    } catch {
      status.textContent = "Sharing is unavailable on this device.";
    }
  };
  clear();
  return {
    open(card: ClipCard) {
      if (draftRoom !== card.roomId) {
        drafts.clear();
        draftRoom = card.roomId;
      }
      if (drafts.size >= 200 && !drafts.has(card.clipId))
        drafts.delete(drafts.keys().next().value!);
      run++;
      abort?.abort();
      selected = card;
      input.value = drafts.get(card.clipId) ?? card.caption;
      status.textContent = "";
      update();
      if (!dialog.open) dialog.showModal();
      input.focus();
    },
    close() {
      if (dialog.open) dialog.close();
    },
  };
}
