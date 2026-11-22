import { privateVideoCopy, privateVideoHandoff } from "./private-video-share";
import { roomLinkPreparationMessage } from "./public-room-link";
import { safeOutboundCaption } from "./outbound-safe";
import { attachSocialShare } from "./social-share";
import { selectedShareReturn } from "./selected-share-return";
import { openingThatFits } from "./editor-share-caption";
import twitterText from "twitter-text";
import { clipContextNote, clipSourceNote, suggestedShareCaption } from "./clip-presentation";
import type { ClipCard } from "./clip-contract";
import type { ExportBinding } from "./export-permission-room";
import type { ProgrammeStillCard } from "./programme-still-contract";
import type {
  ExportKind,
  ExportRepresentation,
} from "./selected-representations";

type SourceCaption = { text: string; ai: boolean; recognition?: boolean; /** An Editor post: when too long to post whole, offer its opening. */ shorten?: boolean };

function formatFileSize(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  const size = bytes < 1_000_000
    ? `${(bytes / 1000).toFixed(1)} KB`
    : `${(bytes / 1_000_000).toFixed(1)} MB`;
  return `${size} (${bytes.toLocaleString()} bytes)`;
}

export { openingThatFits };

/** Export the exact signed clip selected by the user. */
export function createSelectedMediaShare<
  Card extends ClipCard | ProgrammeStillCard = ClipCard,
  Representation extends ExportRepresentation<Card> = ExportRepresentation<Card>,
>(options: {
  list: (card: Card) => Representation[];
  current: (rep: Representation) => boolean;
  authorized: (rep: Representation) => boolean;
  request: (rep: Representation) => boolean;
  read: (
    rep: Representation,
    signal: AbortSignal,
  ) => Promise<Uint8Array[]>;
  author?: (card: Card) => string;
  caption?: (card: Card) => SourceCaption | undefined;
  link: (roomId: string, signal: AbortSignal, parent: Card) => Promise<string>;
  /** Prepare the chosen media and link as soon as the dialog opens, when sharing is already permitted. */
  autoPrepare?: boolean;
  /** True or false for the source's own media. Other members use the signed grant. */
  localConsent?: (rep: Representation) => boolean | undefined;
  linksDisabled?: () => boolean;
}) {
  const dialog = document.createElement("dialog");
  dialog.className = "selected-share";
  const title = document.createElement("h2");
  title.textContent = "Share selected media";
  title.tabIndex = -1;
  title.autofocus = true;
  title.id = "selected-media-share-title";
  dialog.setAttribute("aria-labelledby", title.id);
  const note = document.createElement("p");
  note.textContent =
    "Choose what to share from this post. The source author controls media sharing. Anyone with the included room link can join while it is valid.";
  const selectionLabel = document.createElement("label");
  selectionLabel.textContent = "Media";
  const selection = document.createElement("select");
  selection.dataset.shareRepresentation = "";
  selectionLabel.append(selection);
  const formatNote = document.createElement("p");
  const sourceNote = document.createElement("p");
  sourceNote.dataset.shareSourceNote = "";
  const label = document.createElement("label");
  label.textContent = "Caption";
  const input = document.createElement("textarea");
  input.rows = 5;
  input.placeholder = "Describe this moment in your own words.";
  label.append(input);
  const useFull = document.createElement("button");
  useFull.type = "button";
  useFull.textContent = "Use full original caption";
  useFull.hidden = true;
  const updatedSource = document.createElement("p");
  updatedSource.style.whiteSpace = "pre-wrap";
  const suggestionNote = document.createElement("p");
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
  const image = document.createElement("img");
  image.hidden = true;
  image.alt = "Selected image preview";
  image.style.maxWidth = "100%";
  image.style.maxHeight = "240px";
  const view = document.createElement("button");
  view.type = "button";
  view.textContent = "Play muted preview";
  view.hidden = true;
  preview.addEventListener("ended", () => {
    view.textContent = "Play muted preview";
  });
  view.onclick = () => {
    const p = ready(false);
    if (!p?.file) return;
    if (preview.paused) {
      void preview
        .play()
        .then(() => {
          if (prepared === p) view.textContent = "Pause preview";
        })
        .catch(() => {
          if (prepared === p) status.textContent = "Preview could not play on this device.";
        });
    } else {
      preview.pause();
      view.textContent = "Play muted preview";
    }
  };
  const details = document.createElement("p");
  details.id = "selected-media-share-file-details";
  details.dataset.shareFileDetails = "";
  selection.setAttribute("aria-describedby", details.id);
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
    prepareCaption = document.createElement("button"),
    download = document.createElement("button"),
    copy = document.createElement("button"),
    native = document.createElement("button"),
    close = document.createElement("button");
  for (const b of [prepare, prepareCaption, download, copy, native, close]) b.type = "button";
  prepare.textContent = "Prepare selected media";
  prepareCaption.textContent = "Prepare caption and room link";
  download.textContent = "Download media";
  copy.textContent = "Copy caption";
  native.textContent = "Share file";
  native.dataset.action = "share-native";
  close.textContent = "Close";
  dialog.append(
    title,
    note,
    status,
    native,
    selectionLabel,
    formatNote,
    details,
    sourceNote,
    label,
    updatedSource,
    useFull,
    suggestionNote,
    attribution,
    fit,
    prepareCaption,
    prepare,
    copy,
    download,
    close,
    preview,
    image,
    view,
    fullCaption,
  );
  const social = attachSocialShare({
    dialog, full: fullCaption, status,
    manualOpen: false,
    mediaKind: () => prepared?.rep.kind,
    file: () => prepared?.file,
    fileKey: () => prepared?.file ? prepared.rep.binding?.sha256 : undefined,
    fileReady: () => !!prepared?.file,
    durationMs: () => prepared?.rep.durationMs,
    valid: () => !!ready(),
    onHandoff: () => {
      const p = prepared;
      if (p) shareReturn.track({rep: p.rep, includeFile: !!p.file}, p.at + freshnessMs);
    },
    before: selectionLabel,
  });
  document.body.append(dialog);
  let previewUrl = "",
    draftRoom = "";
  let expiryTimer: ReturnType<typeof setTimeout> | undefined;
  let captionOnly = false;
  let videoDialog = false;
  let selected: Representation | undefined,
    choices: Representation[] = [],
    run = 0,
    abort: AbortController | undefined,
    pendingAuthority:
      | { rep: Representation; operation: AbortController }
      | undefined,
    prepared:
      | { rep: Representation; file?: File; text: string; captionReady: boolean; at: number }
      | undefined;
  const freshnessMs = 30000;
  let verifiedFile: {rep: Representation; file: File; at: number} | undefined;
  let linkResource: {rep: Representation; operation: AbortController; at: number; result: Promise<string>} | undefined;
  const drafts = new Map<string, {text:string; ai:boolean;recognition?:boolean;edited?:boolean;original:string}>();
  let draftKey = "", draftAI = false, draftRecognition = false, draftEdited = false, draftOriginal = "", sourceAuthor = "the room sharer";

  const privateVideo = (rep = selected) => rep?.kind === "video" && !captionOnly;
  const linksUnavailable = (rep = selected) => !privateVideo(rep) && options.linksDisabled?.();
  const available = (rep: Representation) => options.current(rep) && rep.expiresAtMs > Date.now();
  const fresh = (at: number) => Date.now() - at <= freshnessMs;
  const canPrepare = (rep: Representation) => available(rep) &&
    !linksUnavailable(rep) && options.localConsent?.(rep) !== false;
  const valid = (rep: Representation) => canPrepare(rep) && options.authorized(rep);
  const shareReturn = selectedShareReturn(({rep, includeFile}: {rep: Representation; includeFile: boolean}) => {
    if (!dialog.open || selected !== rep || document.activeElement === input) return;
    if (!canPrepare(rep)) {
      resetResources();
      clear();
      status.textContent = expiredNotice();
      return;
    }
    // A lease can naturally run out while the visitor is in the other app.
    // prepareSelection requests a new exact grant if needed. The source must
    // still consent; an already reported revocation cancels the return below.
    prepareSelection(includeFile, true);
  }, ({rep}) => !valid(rep));
  const resetResources = () => {
    linkResource?.operation.abort();
    linkResource = undefined;
    verifiedFile = undefined;
  };
  function shareLink(rep: Representation, signal: AbortSignal) {
    if (!options.autoPrepare) return options.link(rep.parent.roomId, signal, rep.parent);
    if (linkResource?.rep === rep && fresh(linkResource.at) && !linkResource.operation.signal.aborted)
      return linkResource.result;
    linkResource?.operation.abort();
    const operation = new AbortController();
    const at = Date.now();
    const result = options.link(rep.parent.roomId, operation.signal, rep.parent);
    const resource = linkResource = {rep, operation, at, result};
    // Caption edits may replace the display operation while its room link
    // is still in flight. Keep the same request under the same grant.
    const guard = setInterval(() => {
      if (!valid(rep) || !fresh(at)) operation.abort();
    }, 250);
    const stop = () => clearInterval(guard);
    operation.signal.addEventListener("abort", stop, {once: true});
    void result.then(stop, () => {
      stop();
      if (linkResource === resource) linkResource = undefined;
    });
    return result;
  }
  let handoffOutcome = "";
  const expiredNotice = () => {
    const message = selected && options.localConsent?.(selected) === false
      ? "Enable outside sharing in Room controls to share this media."
      : linksUnavailable()
        ? roomLinkPreparationMessage(Error("Shared room links are disabled by the host"))
        : "Permission or preparation expired. Prepare again.";
    return [handoffOutcome, message].filter(Boolean).join(" ");
  };
  const resetHandoff = () => {
    handoffOutcome = "";
    native.disabled = false;
  };
  const clear = () => {
    const fallback = captionOnly || (prepared && !prepared.file) ? prepareCaption : prepare;
    const focusOnAction = [download, copy, native, view].some(button => button === document.activeElement);
    prepare.hidden = captionOnly;
    prepareCaption.hidden = videoDialog || privateVideo();
    const focusFallback = dialog.open && !fallback.disabled ? fallback : undefined;
    social.clear(focusFallback);
    if (focusOnAction) focusFallback?.focus({preventScroll: true});
    if (expiryTimer !== undefined) clearTimeout(expiryTimer);
    expiryTimer = undefined;
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      previewUrl = "";
    }
    preview.pause();
    preview.removeAttribute("src");
    preview.hidden = true;
    image.removeAttribute("src");
    image.hidden = true;
    view.hidden = true;
    view.textContent = "Play muted preview";
    details.hidden = !selected;
    details.textContent = selected ? `File size ${formatFileSize(selected.byteLength)}` : "";
    fullCaption.textContent = "";
    fullCaption.hidden = true;
    prepared = undefined;
    download.hidden = copy.hidden = native.hidden = true;
  };
  const mediaLabels: Record<ExportKind, string> = {video: "Video", audio: "Audio", image: "Image"};
  const defaultCaption: Record<ExportKind, string> = {
    video: "Watch this moment from our room.",
    audio: "Listen to this moment from our room.",
    image: "See this moment from our room.",
  };
  let usingDefaultCaption = false;
  const inviteLine = "Join our room:";
  let shareableNote = "", partialContext = false;
  let currentCard: Card | undefined;
  let currentSource: SourceCaption = { text: "", ai: false };
  const readSource = (card: Card): SourceCaption =>
    options.caption?.(card) ?? { text: "stillId" in card ? card.caption : suggestedShareCaption(card.caption), ai: false };
  const matchesDraftSource = () => currentSource.text === draftOriginal &&
    currentSource.ai === draftAI && !!currentSource.recognition === draftRecognition;
  const showSource = () => {
    const changed = !matchesDraftSource();
    useFull.hidden = videoDialog || privateVideo() || !currentSource.text;
    useFull.textContent = changed ? "Use updated source caption" : "Use full original caption";
    updatedSource.hidden = videoDialog || privateVideo() || !changed;
    if (!changed) {
      updatedSource.textContent = "";
      return;
    }
    const origin = currentSource.ai ? "caption" :
      currentSource.recognition ? "transcript" : "source";
    updatedSource.textContent = currentSource.text
      ? `Updated caption from ${origin}:\n${currentSource.text}`
      : "The source caption is no longer available.";
  };
  const reviewNotice = () => {
    if (draftEdited) return "The source caption changed. Your edits are kept. Review them before preparing again.";
    if (!currentSource.text) return "The source caption changed and is now unavailable. Review your words before preparing again.";
    if (matchesDraftSource()) return "The source caption changed back. Review it before preparing again.";
    return "The source caption changed. Use the updated caption or edit your words before preparing again.";
  };
  const sourceChanged = () => {
    if (!dialog.open || !currentCard || privateVideo()) return false;
    const next = readSource(currentCard);
    if (next.text === currentSource.text && next.ai === currentSource.ai &&
        !!next.recognition === !!currentSource.recognition &&
        !!next.shorten === !!currentSource.shorten) return false;
    currentSource = next;
    shareReturn.clear();
    showSource();
    run++;
    abort?.abort();
    if (prepared?.file) {
      // The file still has its own grant and deadline. Only the caption handoff is obsolete.
      prepared.captionReady = false;
      prepared.text = "";
      prepare.hidden = prepareCaption.hidden = false;
      if (document.activeElement === copy || document.activeElement === native)
        prepare.focus({preventScroll: true});
      fullCaption.hidden = true;
      fullCaption.textContent = "";
      social.clear(prepare);
      copy.hidden = native.hidden = true;
    } else if (prepared) {
      clear();
    }
    status.textContent = reviewNotice();
    return true;
  };
  const requireCurrentSource = () => {
    if (sourceChanged()) return false;
    if (matchesDraftSource() || draftEdited || !input.value.trim()) return true;
    status.textContent = reviewNotice();
    return false;
  };
  // twitter-text counts valid URLs at X’s transformed URL length.
  const linkAllowance = "https://example.com/room";
  const captionWithSource = (text: string) =>
    [shareableNote, text.trim(), attribution.textContent].filter(Boolean).join("\n\n");
  const attributionFor = (kind: ExportKind, author: string) => {
    const media = mediaLabels[kind];
    const sharer = author === "the room sharer";
    const origin = partialContext && sharer
      ? `Sharer’s ${media.toLowerCase()}`
      : `${media} from ${sharer ? "the sharer" : author}`;
    const context = partialContext ? ", limited context" : "";
    return `${origin}${context}.`;
  };
  const update = () => {
    resetHandoff();
    const video = videoDialog || privateVideo();
    title.textContent = video ? "Send video" : "Share selected media";
    note.textContent = video
      ? "The source author controls who can share this video outside the room."
      : "Choose what to share from this post. The source author controls media sharing. Anyone with the included room link can join while it is valid.";
    label.hidden = suggestionNote.hidden = attribution.hidden = fit.hidden = video;
    sourceNote.hidden = video || !sourceNote.textContent;
    showSource();
    attribution.textContent = selected
      ? attributionFor(selected.kind, sourceAuthor)
      : "";
    const result = twitterText.parseTweet(`${captionWithSource(input.value)}\n${inviteLine} ${linkAllowance}`);
    fit.textContent = `X: ${result.weightedLength}/280 weighted characters including room link allowance${result.valid ? "" : " — edit to fit"}`;
    clear();
  };
  // Start on Share, and reuse the verified file and link when the draft settles.
  let settle: ReturnType<typeof setTimeout> | undefined;
  const prepareWhenReady = () => {
    clearTimeout(settle);
    if (!options.autoPrepare || !dialog.open || !selected || !options.current(selected)) return;
    if (linksUnavailable()) {
      status.textContent = roomLinkPreparationMessage(Error("Shared room links are disabled by the host"));
      return;
    }
    const consent = options.localConsent?.(selected);
    if (consent === false) {
      status.textContent = "Enable outside sharing in Room controls to share this media.";
      return;
    }
    if (!options.authorized(selected) && !consent && !privateVideo() && selected.kind !== "image" && !captionOnly) {
      status.textContent = "Prepare selected media to request the source author’s permission.";
      return;
    }
    if (!privateVideo() && ((!input.value.trim() && !shareableNote) || !safeOutboundCaption(input.value.trim()))) return;
    prepareSelection(!captionOnly);
  };
  input.addEventListener("input", () => {
    shareReturn.clear();
    clearTimeout(settle);
    settle = setTimeout(prepareWhenReady, 700);
    usingDefaultCaption = false;
    draftEdited = input.value.trim() !== draftOriginal.trim();
    if (selected) drafts.set(draftKey, {text:input.value, ai:draftAI,recognition:draftRecognition,edited:draftEdited,original:draftOriginal});
    run++;
    abort?.abort();
    status.textContent = "";
    update();
  });
  input.addEventListener("compositionstart", shareReturn.clear);
  useFull.onclick = () => {
    sourceChanged();
    draftOriginal = currentSource.text;
    draftAI = currentSource.ai;
    draftRecognition = !!currentSource.recognition;
    input.value = currentSource.text;
    input.dispatchEvent(new Event("input"));
    showSource();
  };
  let returnFocus: HTMLElement | null = null;
  const finishClose = () => {
    if (dialog.open || !currentCard) return;
    const previous = returnFocus;
    returnFocus = null;
    run++;
    abort?.abort();
    abort = undefined;
    clearTimeout(settle);
    shareReturn.clear();
    social.reset();
    resetResources();
    selected = undefined;
    currentCard = undefined;
    clear();
    if (previous?.isConnected && document.activeElement !== previous) previous.focus();
  };
  const closeDialog = () => {
    if (!dialog.open) return;
    dialog.close();
    finishClose();
  };
  close.onclick = closeDialog;
  dialog.addEventListener("cancel", event => {
    event.preventDefault();
    closeDialog();
  });
  dialog.addEventListener("close", finishClose);
  const ready = (withCaption = true) => {
    if (!dialog.open) return;
    const needsCaption = withCaption && !privateVideo();
    if (needsCaption && !requireCurrentSource()) return;
    const p = prepared;
    const authorized = p && valid(p.rep);
    if (
      !p ||
      !selected ||
      p.rep !== selected ||
      !authorized ||
      !fresh(p.at)
    ) {
      if (p && !canPrepare(p.rep)) shareReturn.clear();
      resetResources();
      clear();
      status.textContent = expiredNotice();
      return;
    }
    if (needsCaption && !p.captionReady) {
      status.textContent = reviewNotice();
      return;
    }
    return p;
  };

  const watchAuthority = () => {
    if (!prepared) return;
    const authorized = valid(prepared.rep);
    if (!authorized || !fresh(prepared.at)) {
      if (!canPrepare(prepared.rep)) shareReturn.clear();
      resetResources();
      clear();
      status.textContent = expiredNotice();
      return;
    }
    expiryTimer = setTimeout(watchAuthority, 1000);
  };

  const prepareSelection = (includeFile: boolean, resuming = false) => {
    if (!dialog.open) return;
    const rep = selected;
    if (!rep || !available(rep)) {
      status.textContent = "This media is no longer available.";
      return;
    }
    const videoOnly = privateVideo(rep);
    if ((videoOnly && !includeFile) || (captionOnly && includeFile)) return;
    if (!videoOnly && !requireCurrentSource()) return;
    if (linksUnavailable(rep)) {
      status.textContent = roomLinkPreparationMessage(Error("Shared room links are disabled by the host"));
      return;
    }
    if (options.localConsent?.(rep) === false) {
      status.textContent = "Enable outside sharing in Room controls to share this media.";
      return;
    }
    const text = videoOnly ? "" : input.value.trim();
    if (!videoOnly && !text && !shareableNote) {
      status.textContent = "Add a caption about this moment before sharing.";
      input.focus();
      return;
    }
    if (!safeOutboundCaption(text)) {
      status.textContent =
        "Add a caption without private links, invitation details or credentials.";
      return;
    }
    clearTimeout(settle);
    shareReturn.clear();
    const generation = ++run;
    resetHandoff();
    abort?.abort();
    abort = new AbortController();
    const operation = abort;
    const preparingNotice = includeFile ? "Preparing verified media…" : "Preparing caption and room link…";
    const stillPreparing = () =>
      dialog.open && generation === run && selected === rep && (videoOnly || input.value.trim() === text);
    const active = document.activeElement;
    const focusRound = resuming && (active === prepare || active === prepareCaption || !!active?.closest?.(".social-share"));
    clear();
    const expectedFocus = document.activeElement;
    status.textContent = preparingNotice;
    void (async () => {
      try {
        if (!options.authorized(rep)) {
          if (!options.request(rep)) {
            status.textContent =
              "Permission could not be requested. Check the source author’s sharing setting and connection.";
            return;
          }
          status.textContent = "Requesting the source author’s permission…";
          const until = Date.now() + ("stillId" in rep.parent ? 7000 : 5000);
          while (
            stillPreparing() &&
            canPrepare(rep) &&
            !options.authorized(rep) &&
            Date.now() < until
          )
            await new Promise((resolve) => setTimeout(resolve, 100));
          if (!stillPreparing()) return;
          if (!valid(rep)) {
            status.textContent =
              "Permission was not received. The source author may need to enable outside sharing.";
            return;
          }
        }
        status.textContent = preparingNotice;
        pendingAuthority = { rep, operation };
        // The source grant can expire or be withdrawn during a peer fetch or
        // directory request. Fence both even when a dependency never settles.
        const deadline = Date.now() + freshnessMs;
        let guard: ReturnType<typeof setTimeout> | undefined;
        const checkAuthority = () => {
          if (operation.signal.aborted) return;
          if (!valid(rep) || Date.now() >= deadline) {
            operation.abort();
            return;
          }
          guard = setTimeout(checkAuthority, 250);
        };
        const bounded = <T>(promise: Promise<T>): Promise<T> =>
          new Promise((resolve, reject) => {
            const cancelled = () =>
              reject(new DOMException("Preparation cancelled", "AbortError"));
            if (operation.signal.aborted) {
              cancelled();
              return;
            }
            operation.signal.addEventListener("abort", cancelled, {
              once: true,
            });
            promise.then(
              (value) => {
                operation.signal.removeEventListener("abort", cancelled);
                resolve(value);
              },
              (error) => {
                operation.signal.removeEventListener("abort", cancelled);
                reject(error);
              },
            );
          });
        const requireAuthority = () => {
          if (!valid(rep) || Date.now() >= deadline) operation.abort();
          if (operation.signal.aborted)
            throw new DOMException("Preparation cancelled", "AbortError");
        };
        checkAuthority();
        try {
          requireAuthority();
          if (!stillPreparing() || (!videoOnly && !requireCurrentSource())) return;
          let file: File | undefined;
          let at = Date.now();
          if (includeFile) {
            if (verifiedFile?.rep === rep && fresh(verifiedFile.at)) {
              file = verifiedFile.file;
              at = verifiedFile.at;
            } else {
              const parts = await bounded(options.read(rep, operation.signal));
              if (!stillPreparing() || (!videoOnly && !requireCurrentSource())) return;
              requireAuthority();
              file = new File(parts as BlobPart[], rep.filename, { type: rep.mime });
              if (file.size !== rep.byteLength) throw Error("Selected file size mismatch");
              if (options.autoPrepare) verifiedFile = {rep, file, at};
            }
          }
          let caption = "";
          if (!videoOnly) {
            let link: string;
            try {
              link = await bounded(shareLink(rep, operation.signal));
              if (linkResource?.rep === rep) at = Math.min(at, linkResource.at);
            } catch (error) {
              requireAuthority();
              if (stillPreparing() && requireCurrentSource()) {
                clear();
                status.textContent = roomLinkPreparationMessage(error);
              }
              return;
            }
            if (!stillPreparing() || !requireCurrentSource()) return;
            caption = `${captionWithSource(text)}\n${inviteLine} ${link}`;
            const result = twitterText.parseTweet(caption);
            fit.textContent = `X: ${result.weightedLength}/280 weighted characters${result.valid ? "" : " — edit to fit"}`;
          }
          requireAuthority();
          prepared = { rep, file, text: caption, captionReady: !videoOnly, at };
          fullCaption.textContent = caption;
          fullCaption.hidden = copy.hidden = videoOnly;
          if (file) {
            previewUrl = URL.createObjectURL(file);
            if (rep.kind === "video") {
              preview.src = previewUrl;
              preview.hidden = false;
              view.hidden = false;
            } else if (rep.kind === "image") {
              image.src = previewUrl;
              image.hidden = false;
            }
            const duration = rep.durationMs ? ` · ${(rep.durationMs / 1000).toFixed(1)} seconds` : "";
            details.textContent = `Verified file size ${formatFileSize(file.size)}${duration}`;
            download.hidden = false;
            try {
              native.hidden = !(
                typeof navigator.share === "function" &&
                typeof navigator.canShare === "function" &&
                navigator.canShare(privateVideoHandoff(rep.kind, file, caption))
              );
            } catch {
              native.hidden = true;
            }
          }
          status.textContent = !file
            ? "Caption and room link ready."
            : rep.kind === "video"
              ? privateVideoCopy.ready
              : native.hidden
              ? "Choose a site, or download the file and copy the caption."
              : "Share file sends the file and caption with its room link to your device. Use Copy caption if the chosen app leaves it out.";
          const focusOnPrepare = document.activeElement === prepareCaption ||
            (file && document.activeElement === prepare);
          const focusNext = focusRound && document.activeElement === expectedFocus;
          prepare.hidden = !!file || captionOnly;
          prepareCaption.hidden = true;
          if (focusOnPrepare && !focusNext)
            (native.hidden ? (videoOnly ? download : copy) : native).focus({preventScroll: true});
          social.show(focusNext);
          watchAuthority();
        } finally {
          if (guard !== undefined) clearTimeout(guard);
          if (pendingAuthority?.operation === operation)
            pendingAuthority = undefined;
        }
      } catch {
        if (stillPreparing()) {
          clear();
          status.textContent = operation.signal.aborted
            ? "Permission expired or preparation timed out. Prepare again."
            : includeFile
              ? "Could not prepare this verified media. Try again when it is available."
              : "Could not prepare the room link. Try again when it is available.";
        }
      }
    })();
  };
  prepare.onclick = () => prepareSelection(true);
  prepareCaption.onclick = () => prepareSelection(false);
  download.onclick = () => {
    const p = ready(false);
    if (!p?.file) return;
    if (!social.downloadOriginal(p.file)) {
      status.textContent = "Could not start the download. Try Download media again.";
      return;
    }
    sourceChanged();
    status.textContent = privateVideo(p.rep) ? privateVideoCopy.downloaded :
      p.captionReady ? "File download started." : `File download started. ${reviewNotice()}`;
  };
  copy.onclick = () => {
    if (privateVideo()) return;
    const p = ready();
    if (!p) return;
    void (async () => {
      try {
        await navigator.clipboard.writeText(p.text);
        if (prepared === p && p.captionReady) status.textContent = "Caption copied.";
      } catch {
        if (prepared === p && p.captionReady)
          status.textContent =
            "Could not copy. Select and copy the full prepared caption.";
      }
    })();
  };
  native.onclick = async () => {
    if (native.disabled) return;
    const p = ready();
    if (!p?.file) return;
    const attempt = run;
    native.disabled = true;
    handoffOutcome = "";
    let outcome: string;
    try {
      await navigator.share(privateVideoHandoff(p.rep.kind, p.file, p.text));
      outcome = p.rep.kind === "video" ? privateVideoCopy.choose : "Handed to share app. Check the file and caption before posting.";
    } catch (error) {
      outcome = (error as Error | null)?.name === "AbortError"
        ? "Share cancelled. Your draft is kept."
        : p.rep.kind === "video" ? privateVideoCopy.failed : "Could not share. Download the file, then paste the copied caption in your app.";
    }
    // An open system chooser can outlast the file grant. Report its outcome
    // only on the same draft, without restoring expired file or link actions.
    if (attempt === run && dialog.open) {
      native.disabled = false;
      handoffOutcome = outcome;
      status.textContent = prepared === p ? outcome : expiredNotice();
    }
  };
  function choose() {
    clearTimeout(settle);
    shareReturn.clear();
    run++;
    abort?.abort();
    resetResources();
    selected =
      selection.value === "" ? undefined : choices[Number(selection.value)];
    clear();
    formatNote.textContent = !selected
      ? choices.length
        ? "The displayed media is no longer available. Choose another representation."
        : "No verified or reported media copy is currently available."
      : captionOnly
        ? "Share the caption and room link while the picture is unavailable."
      : selected.kind === "audio"
        ? "Share file uses the original audio. For X, Bluesky or Threads, use the video copy."
        : selected.kind === "video"
          ? selected.asset ? "The smaller video is available on this device." : "This is the selected video excerpt."
          : "This is the selected JPEG image.";
    prepare.disabled = prepareCaption.disabled = !selected;
    status.textContent = "";
  }
  selection.addEventListener("change", () => {
    captionOnly = false;
    choose();
    if (usingDefaultCaption && selected) input.value = defaultCaption[selected.kind];
    update();
    prepareWhenReady();
  });
  clear();
  return {
    open(card: Card, preferred?: ExportKind | "clip-share", preferredImageId?: string, videoManifest?: string) {
      if (draftRoom !== card.roomId) {
        drafts.clear();
        draftRoom = card.roomId;
      }
      const photo = "stillId" in card;
      videoDialog = preferred === "video";
      draftKey = photo
        ? `${card.roomId}:${card.sourceKey}:photo:${card.stillId}:${card.imageDescriptor.sha256}`
        : `${card.roomId}:${card.sourceKey}:${card.clipId}:${card.manifest.sha256}`;
      if (drafts.size >= 200 && !drafts.has(draftKey))
        drafts.delete(drafts.keys().next().value!);
      choices = options.list(card).filter(rep => !videoDialog || rep.kind === "video");
      const placeholder = document.createElement("option");
      placeholder.value = "";
      placeholder.textContent = "Choose media";
      placeholder.disabled = true;
      selection.replaceChildren(
        placeholder,
        ...choices.map((rep, index) => {
          const option = document.createElement("option");
          option.value = String(index);
          option.textContent = rep.label;
          return option;
        }),
      );
      let chosen: number;
      captionOnly = false;
      if (preferred === "clip-share") {
        chosen = choices.findIndex(rep => rep.kind === "image" && (!preferredImageId || rep.id === preferredImageId));
        if (chosen < 0 && choices.length) {
          captionOnly = true;
          chosen = 0;
        }
      } else if (videoManifest) {
        chosen = choices.findIndex(rep => rep.kind === "video" && rep.binding.sha256 === videoManifest);
      } else {
        chosen = choices.findIndex(rep => rep.kind === "video" && !!rep.asset && (!preferred || preferred === "video"));
        if (chosen < 0) chosen = choices.findIndex(rep => rep.kind === preferred &&
          (preferred !== "image" || !preferredImageId || rep.id === preferredImageId));
      }
      selectionLabel.hidden = videoDialog && (choices.length === 0 || (choices.length === 1 && chosen >= 0));
      selection.value =
        chosen >= 0
          ? String(chosen)
          : preferred || videoManifest
            ? ""
            : choices.length
              ? "0"
              : "";
      const signedNote = photo ? undefined : clipSourceNote(card);
      partialContext = !photo && !!clipContextNote(card);
      shareableNote = signedNote && safeOutboundCaption(signedNote) ? signedNote : "";
      sourceNote.hidden = !signedNote;
      sourceNote.textContent = shareableNote || (signedNote ? "The source note was left out because it may contain a private link or key." : "");
      currentCard = card;
      const source = readSource(card);
      currentSource = source;
      const saved = drafts.get(draftKey);
      // Never extract a prefix: later words may correct or reverse it.
      // Include the complete safe caption alongside a note only when distinct and fitting.
      let suggestion = source.text.trim();
      suggestionNote.textContent = "";
      const kind = (selection.value ? choices[Number(selection.value)]?.kind : undefined) ||
        (preferred === "clip-share" ? "video" : preferred) || "video";
      if (!saved) {
        const author = options.author?.(card) || "the room sharer";
        const suffix = attributionFor(kind, author);
        const combined = [shareableNote, source.text.trim(), suffix].filter(Boolean).join("\n\n") + `\n${inviteLine} ${linkAllowance}`;
        // Punctuation and symbols can change a score or turn a claim into a question.
        const sameWords = (value: string) => value.normalize("NFC").trim().replace(/\s+/gu, " ");
        const redundant = !!shareableNote && sameWords(signedNote!) === sameWords(source.text);
        if (!source.text.trim() || !safeOutboundCaption(source.text) || redundant || (!photo && !twitterText.parseTweet(combined).valid)) {
          // An Editor post too long to post whole is offered as its opening in whole sentences, so the words are ready
          // and the person only has to choose where to post (ADR-078). Any other source keeps the older rule: never
          // cut, because later words may correct or reverse the earlier ones.
          const fitted = !source.shorten || !source.text.trim() || !safeOutboundCaption(source.text) || redundant ? "" :
            openingThatFits(source.text, text => twitterText.parseTweet([shareableNote, text, suffix].filter(Boolean).join("\n\n") + `\n${inviteLine} ${linkAllowance}`).valid);
          suggestion = fitted;
          if (fitted) suggestionNote.textContent = "This is the opening of the post. The full original is available above.";
          else if (!shareableNote && source.text.trim())
            suggestionNote.textContent = "Check the full original before adding more detail.";
        }
      }
      usingDefaultCaption = !saved && !suggestion;
      const initial = saved ?? {...source, text:suggestion || defaultCaption[kind]};
      input.value = initial.text;
      draftAI = initial.ai;
      draftRecognition = 'recognition' in initial && initial.recognition === true;
      draftOriginal = 'original' in initial && typeof initial.original === 'string' ? initial.original : source.text;
      draftEdited = saved?.edited === true;
      sourceAuthor = options.author?.(card) || "the room sharer";
      showSource();
      choose();
      update();
      if (!dialog.open) {
        returnFocus = document.activeElement as HTMLElement | null;
        dialog.showModal();
      }
      title.focus();
      prepareWhenReady();
    },
    sourceChanged,
    authorityChanged(revoked?: ExportBinding) {
      const binding = selected?.binding;
      const selectedWasRevoked = !!revoked && !!binding && revoked.sourceKey === binding.sourceKey &&
        (revoked.postId === "*" || (revoked.postId === binding.postId && revoked.sha256 === binding.sha256));
      if (selectedWasRevoked) {
        run++;
        abort?.abort();
        resetResources();
      }
      if (selected && (selectedWasRevoked || !canPrepare(selected))) shareReturn.clear();
      if (pendingAuthority && !valid(pendingAuthority.rep))
        pendingAuthority.operation.abort();
      if ((linkResource && !valid(linkResource.rep)) || (verifiedFile && !valid(verifiedFile.rep)))
        resetResources();
      if (selectedWasRevoked || (prepared && !valid(prepared.rep))) {
        clear();
        status.textContent = expiredNotice();
      }
    },
    close: closeDialog,
  };
}
