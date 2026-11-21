import { roomLinkPreparationMessage } from "./public-room-link";
import { safeOutboundCaption } from "./outbound-safe";
import { attachSocialShare } from "./social-share";
import { selectedShareReturn } from "./selected-share-return";
import twitterText from "twitter-text";
import type { FeedEntry } from "./room-feed";

// The directory check and local authorship are rechecked on every handoff.
// No received chat, source text, media or private reply context is included.
export function createSelectedChatShare(options: {
  current: (entry: FeedEntry) => boolean;
  link: (roomId: string, entry: FeedEntry) => Promise<string>;
  roomId: () => string;
  availability?: (entry: FeedEntry) => string;
}) {
  const dialog = document.createElement("dialog");
  dialog.className = "selected-share";
  const title = document.createElement("h2");
  title.textContent = "Share your post";
  title.tabIndex = -1;
  title.autofocus = true;
  title.id = "selected-chat-share-title";
  dialog.setAttribute("aria-labelledby", title.id);
  const note = document.createElement("p");
  note.textContent =
    "Only your own post text is included. Add context so it makes sense outside this room; a shareable room link lets anyone who has it join.";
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
  let linkResource: {entry: FeedEntry; room: string; availability: string | undefined; at: number; result: Promise<string>} | undefined;
  const drafts = new Map<string, string>();
  const freshnessMs = 30000;

  const update = () => {
    const result = twitterText.parseTweet(input.value);
    fit.textContent = `X: ${result.weightedLength}/280 weighted characters before any public link${result.valid ? "" : " — edit to fit"}`;
    if (selected) drafts.set(selected.id, input.value);
  };
  input.addEventListener("input", update);
  let returnFocus: HTMLElement | null = null;
  close.onclick = () => dialog.close();
  dialog.addEventListener("close", () => {
    const previous = returnFocus;
    returnFocus = null;
    if (previous?.isConnected && document.activeElement !== previous) previous.focus();
    generation++;
    clearTimeout(idle);
    shareReturn.clear();
    selected = undefined;
    linkResource = undefined;
    fullCaption.textContent = "";
    fullCaption.hidden = true;
    social.reset();
  });
  function linkFor(entry: FeedEntry, room: string, availability: string | undefined) {
    if (linkResource?.entry === entry && linkResource.room === room &&
        linkResource.availability === availability && Date.now() - linkResource.at <= freshnessMs)
      return linkResource;
    const next = {entry, room, availability, at: Date.now(), result: options.link(room, entry)};
    linkResource = next;
    void next.result.catch(() => { if (linkResource === next) linkResource = undefined; });
    return next;
  }
  async function payload(run: number): Promise<{text: string; at: number} | undefined> {
    const e = selected,
      id = options.roomId(),
      text = input.value.trim(),
      availability = e && options.availability?.(e);
    if (!e || !options.current(e) || !text) {
      status.textContent = "This post is no longer available.";
      return;
    }
    note.textContent = availability === 'identity' || availability === 'older' || availability === 'exhausted'
      ? 'The link opens the room; this post cannot be offered to additional participants. Copy its text and post again if you want to offer it.'
      : 'Only your own post text is included. Add context so it makes sense outside this room; a shareable room link lets anyone who has it join.';
    if (!safeOutboundCaption(text)) {
      status.textContent =
        "Remove private links, invitation details or credentials before sharing.";
      return;
    }
    const current = () => run === generation && selected === e &&
      options.current(e) && availability === options.availability?.(e) &&
      id === options.roomId() && text === input.value.trim();
    try {
      const resource = linkFor(e, id, availability);
      const link = await resource.result;
      if (!current() || Date.now() - resource.at > freshnessMs) return;
      return {text: `${text}\n\nJoin our private watchalong: ${link}`, at: resource.at};
    } catch (error) {
      if (current()) status.textContent = roomLinkPreparationMessage(error);
    }
  }
  function begin(focusFallback?: HTMLElement): number {
    shareReturn.clear();
    prepared = "";
    copy.hidden = native.hidden = true;
    fullCaption.textContent = "";
    fullCaption.hidden = true;
    social.clear(focusFallback);
    status.textContent = "";
    return ++generation;
  }
  copy.onclick = async () => {
    if (!validPrepared()) {
      begin();
      status.textContent = "Prepare the share again.";
      return;
    }
    const text = prepared;
    const run = generation;
    const current = () => run === generation && text === prepared && validPrepared();
    try {
      await navigator.clipboard.writeText(text);
      if (current()) status.textContent = "Caption copied.";
    } catch {
      if (current()) status.textContent = "Could not copy. Select and copy the full prepared caption.";
    }
  };
  // Native share must retain a user activation: prepare the confirmed payload first,
  // then expose a separate button for the user gesture.
  let prepared = "",
    preparedRoom = "",
    preparedAt = 0,
    preparedAvailability: string | undefined;
  const prepare = document.createElement("button");
  prepare.type = "button";
  prepare.textContent = "Prepare share text";
  dialog.insertBefore(prepare, native);
  const validPrepared = () => !!prepared && !!selected && options.current(selected) &&
    dialog.open && options.roomId() === preparedRoom && options.availability?.(selected) === preparedAvailability &&
    Date.now() - preparedAt <= freshnessMs;
  const shareReturn = selectedShareReturn(({entry, room, availability}: {
    entry: FeedEntry; room: string; availability: string | undefined;
  }) => {
    if (!dialog.open || selected !== entry || document.activeElement === input) return;
    if (!options.current(entry) || options.roomId() !== room || options.availability?.(entry) !== availability) {
      begin();
      status.textContent = "Prepare the share again.";
      return;
    }
    prepareText(true);
  });
  const social = attachSocialShare({
    dialog, full: fullCaption, status, valid: validPrepared, manualOpen: false,
    onHandoff: () => {
      if (selected) shareReturn.track({entry: selected, room: preparedRoom, availability: preparedAvailability},
        preparedAt + freshnessMs);
    },
  });
  let idle: ReturnType<typeof setTimeout> | undefined;
  let sharing = false;
  copy.hidden = native.hidden = true;
  function prepareText(resuming = false) {
    clearTimeout(idle);
    const focusRound = resuming && !!document.activeElement?.closest?.(".social-share");
    void (async () => {
      const run = begin(focusRound ? prepare : undefined);
      const expectedFocus = document.activeElement;
      const result = await payload(run);
      if (run !== generation) return;
      prepared = result?.text || "";
      native.hidden = !prepared || typeof navigator.share !== "function";
      native.disabled = sharing;
      if (result) {
        fullCaption.textContent = prepared;
        fullCaption.hidden = copy.hidden = false;
        preparedRoom = options.roomId();
        preparedAvailability = selected && options.availability?.(selected);
        preparedAt = result.at;
        social.show(focusRound && document.activeElement === expectedFocus);
        const parsed = twitterText.parseTweet(prepared);
        fit.textContent = `X: ${parsed.weightedLength}/280 weighted characters${parsed.valid ? "" : " — edit to fit"}`;
        status.textContent =
          "Text prepared with a shareable room link.";
      }
    })();
  }
  prepare.onclick = () => {
    linkResource = undefined;
    prepareText();
  };
  input.addEventListener("input", () => {
    shareReturn.clear();
    generation++;
    status.textContent = "";
    fullCaption.textContent = "";
    fullCaption.hidden = true;
    prepared = "";
    copy.hidden = native.hidden = true;
    social.clear();
    clearTimeout(idle);
    idle = setTimeout(prepareText, 700);
  });
  input.addEventListener("compositionstart", shareReturn.clear);
  native.onclick = async () => {
    if (sharing) return;
    const entry = selected;
    if (!entry || !validPrepared()) {
      status.textContent = "Prepare the share again.";
      return;
    }
    const text = prepared, run = generation, room = preparedRoom, availability = preparedAvailability;
    const current = () => run === generation && selected === entry && options.current(entry) &&
      options.roomId() === room && options.availability?.(entry) === availability;
    sharing = native.disabled = true;
    try {
      await navigator.share({ text });
      if (current()) status.textContent = "Handed to share app.";
    } catch (error) {
      if (current()) status.textContent = (error as Error | null)?.name === "AbortError"
        ? "Share cancelled. Your draft is kept."
        : "Could not open the share app.";
    } finally {
      sharing = native.disabled = false;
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
      social.reset();
      selected = entry;
      linkResource = undefined;
      prepared = "";
      copy.hidden = native.hidden = true;
      fullCaption.textContent = "";
      fullCaption.hidden = true;
      input.value = drafts.get(entry.id) ?? entry.text;
      const availability = options.availability?.(entry);
      note.textContent = availability === 'identity' || availability === 'older' || availability === 'exhausted'
        ? 'The link opens the room; this post cannot be offered to additional participants. Copy its text and post again if you want to offer it.'
        : 'Only your own post text is included. Add context so it makes sense outside this room; a shareable room link lets anyone who has it join.';
      status.textContent = entry.parent
        ? "This is a reply. Add your own context; the other post is not included."
        : "";
      update();
      if (!dialog.open) {
        returnFocus = document.activeElement as HTMLElement | null;
        dialog.showModal();
      }
      title.focus();
      clearTimeout(idle);
      prepareText();
    },
    close() {
      if (dialog.open) dialog.close();
    },
  };
}
