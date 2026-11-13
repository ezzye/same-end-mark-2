import { safeOutboundCaption } from "./outbound-safe";
import twitterText from "twitter-text";
import type { FeedEntry } from "./room-feed";
import { publicRoomLink } from "./public-room-link";

// The directory check and local authorship are rechecked on every handoff.
// No received chat, source text, media or private reply context is included.
export function createSelectedChatShare(options: {
  current: (entry: FeedEntry) => boolean;
  listed: (roomId: string) => Promise<boolean>;
  roomId: () => string;
}) {
  const dialog = document.createElement("dialog");
  dialog.className = "selected-share";
  const title = document.createElement("h2");
  title.textContent = "Share your post";
  const note = document.createElement("p");
  note.textContent =
    "Only your own post text is included. Add context so it makes sense outside this room; a public room link is added when available.";
  const label = document.createElement("label");
  label.textContent = "Caption";
  const input = document.createElement("textarea");
  input.rows = 6;
  label.append(input);
  const fullCaption = document.createElement("p");
  fullCaption.dataset.shareCaption = "";
  fullCaption.style.whiteSpace = "pre-wrap";
  fullCaption.style.userSelect = "text";
  fullCaption.hidden = true;
  fullCaption.setAttribute("aria-label", "Full prepared caption");
  const fit = document.createElement("p"),
    status = document.createElement("p");
  status.setAttribute("role", "status");
  const copy = document.createElement("button"),
    native = document.createElement("button"),
    close = document.createElement("button");
  copy.type = native.type = close.type = "button";
  copy.textContent = "Copy caption";
  native.textContent = "Share text";
  close.textContent = "Close";
  dialog.append(title, note, label, fullCaption, fit, status, copy, native, close);
  document.body.append(dialog);
  let selected: FeedEntry | undefined,
    generation = 0,
    draftRoom = "";
  const drafts = new Map<string, string>();

  const update = () => {
    const result = twitterText.parseTweet(input.value);
    fit.textContent = `X: ${result.weightedLength}/280 weighted characters before any public link${result.valid ? "" : " — edit to fit"}`;
    if (selected) drafts.set(selected.id, input.value);
  };
  input.addEventListener("input", update);
  close.onclick = () => dialog.close();
  dialog.addEventListener("close", () => {
    generation++;
    selected = undefined;
    fullCaption.textContent = "";
    fullCaption.hidden = true;
  });
  async function payload(): Promise<string | undefined> {
    const e = selected,
      run = generation,
      id = options.roomId(),
      text = input.value.trim();
    if (!e || !options.current(e) || !text) {
      status.textContent = "This post is no longer available.";
      return;
    }
    if (!safeOutboundCaption(text)) {
      status.textContent =
        "Remove private links, invitation details or credentials before sharing.";
      return;
    }
    let listed = false;
    try {
      listed = await options.listed(id);
    } catch {
      /* Unconfirmed is not public. */
    }
    if (
      run !== generation ||
      selected !== e ||
      !options.current(e) ||
      id !== options.roomId() ||
      text !== input.value.trim()
    )
      return;
    return listed
      ? `${text}\n\nJoin our private watchalong: ${publicRoomLink(id)}`
      : text;
  }
  copy.onclick = () => {
    void (async () => {
      const text = await payload();
      if (!text) return;
      fullCaption.textContent = text;
      fullCaption.hidden = false;
      const parsed = twitterText.parseTweet(text);
      fit.textContent = `X: ${parsed.weightedLength}/280 weighted characters${parsed.valid ? "" : " — edit to fit"}`;
      try {
        await navigator.clipboard.writeText(text);
        if (selected) status.textContent = "Caption copied.";
      } catch {
        status.textContent = "Could not copy. Select and copy the full prepared caption.";
      }
    })();
  };
  // Native share must retain a user activation: prepare the confirmed payload first,
  // then expose a separate button for the user gesture.
  let prepared = "",
    preparedRoom = "",
    preparedAt = 0;
  const prepare = document.createElement("button");
  prepare.type = "button";
  prepare.textContent = "Prepare share text";
  dialog.insertBefore(prepare, native);
  native.hidden = true;
  prepare.onclick = () => {
    void (async () => {
      prepared = (await payload()) || "";
      native.hidden = !prepared || typeof navigator.share !== "function";
      if (prepared) {
        fullCaption.textContent = prepared;
        fullCaption.hidden = false;
        preparedRoom = options.roomId();
        preparedAt = Date.now();
        const parsed = twitterText.parseTweet(prepared);
        fit.textContent = `X: ${parsed.weightedLength}/280 weighted characters${parsed.valid ? "" : " — edit to fit"}`;
        status.textContent =
          prepared === input.value.trim()
            ? "Text prepared. This room has no confirmed public link."
            : "Text prepared; public listing confirmed just now.";
      }
    })();
  };
  input.addEventListener("input", () => {
    fullCaption.textContent = "";
    fullCaption.hidden = true;
    prepared = "";
    native.hidden = true;
  });
  native.onclick = () => {
    const e = selected;
    if (
      !e ||
      !options.current(e) ||
      !prepared ||
      options.roomId() !== preparedRoom ||
      Date.now() - preparedAt > 30000
    ) {
      status.textContent = "Prepare the share again.";
      return;
    }
    const text = prepared;
    prepared = "";
    native.hidden = true;
    try {
      void navigator
        .share({ text })
        .then(() => {
          if (selected === e) status.textContent = "Handed to share app.";
        })
        .catch((err) => {
          if (selected === e)
            status.textContent =
              err?.name === "AbortError"
                ? "Share cancelled. Your draft is kept."
                : "Could not open the share app.";
        });
    } catch {
      status.textContent = "Sharing is unavailable on this device.";
    }
  };
  return {
    open(entry: FeedEntry) {
      if (!entry.own || !options.current(entry)) return;
      const room = options.roomId();
      if (room !== draftRoom) {
        drafts.clear();
        draftRoom = room;
      }
      if (drafts.size >= 200 && !drafts.has(entry.id))
        drafts.delete(drafts.keys().next().value!);
      generation++;
      selected = entry;
      prepared = "";
      native.hidden = true;
      fullCaption.textContent = "";
      fullCaption.hidden = true;
      input.value = drafts.get(entry.id) ?? entry.text;
      status.textContent = entry.parent
        ? "This is a reply. Add your own context; the other post is not included."
        : "";
      update();
      if (!dialog.open) dialog.showModal();
      input.focus();
    },
    close() {
      if (dialog.open) dialog.close();
    },
  };
}
