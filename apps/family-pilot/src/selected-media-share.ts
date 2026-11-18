import { safeOutboundCaption } from "./outbound-safe";
import { attachSocialShare } from "./social-share";
import twitterText from "twitter-text";
import { clipContextNote, clipScoreObservation, clipSourceNote } from "./clip-presentation";
import type { ClipCard } from "./clip-contract";
import type {
  ExportKind,
  ExportRepresentation,
} from "./selected-representations";

type SourceCaption = { text: string; ai: boolean; recognition?: boolean };

function formatFileSize(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  const size = bytes < 1_000_000
    ? `${(bytes / 1000).toFixed(1)} KB`
    : `${(bytes / 1_000_000).toFixed(1)} MB`;
  return `${size} (${bytes.toLocaleString()} bytes)`;
}

/** Exports only the exact signed clip selected by the user. Authority and byte
 * verification are supplied by the source-grant manager and clip room. */
export function createSelectedMediaShare(options: {
  list: (card: ClipCard) => ExportRepresentation[];
  current: (rep: ExportRepresentation) => boolean;
  authorized: (rep: ExportRepresentation) => boolean;
  request: (rep: ExportRepresentation) => boolean;
  read: (
    rep: ExportRepresentation,
    signal: AbortSignal,
  ) => Promise<Uint8Array[]>;
  author?: (card: ClipCard) => string;
  caption?: (card: ClipCard) => SourceCaption | undefined;
  link: (roomId: string, signal: AbortSignal, parent: ClipCard) => Promise<string>;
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
    download = document.createElement("button"),
    copy = document.createElement("button"),
    native = document.createElement("button"),
    close = document.createElement("button");
  for (const b of [prepare, download, copy, native, close]) b.type = "button";
  prepare.textContent = "Prepare selected media";
  download.textContent = "Download media";
  copy.textContent = "Copy caption";
  native.textContent = "Share file";
  close.textContent = "Close";
  dialog.append(
    title,
    note,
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
    prepare,
    native,
    copy,
    download,
    close,
    status,
    preview,
    image,
    view,
    fullCaption,
  );
  // The clip file is offered beside the social links, for sites that need the video uploaded by hand.
  const social = attachSocialShare({ dialog, full: fullCaption, status, mediaKind: () => prepared?.rep.kind, valid: () => !!ready() });
  document.body.append(dialog);
  let previewUrl = "",
    draftRoom = "";
  let expiryTimer: ReturnType<typeof setTimeout> | undefined;
  let selected: ExportRepresentation | undefined,
    choices: ExportRepresentation[] = [],
    run = 0,
    abort: AbortController | undefined,
    pendingAuthority:
      | { rep: ExportRepresentation; operation: AbortController }
      | undefined,
    prepared:
      | { rep: ExportRepresentation; file: File; text: string; captionReady: boolean; at: number }
      | undefined;
  const drafts = new Map<string, {text:string; ai:boolean;recognition?:boolean;edited?:boolean;original:string}>();
  let draftKey = "", draftAI = false, draftRecognition = false, draftEdited = false, draftOriginal = "", sourceAuthor = "the room sharer";

  const valid = (rep: ExportRepresentation) =>
    options.current(rep) &&
    options.authorized(rep) &&
    rep.expiresAtMs > Date.now();
  let handoffOutcome = "";
  const expiredNotice = () =>
    [handoffOutcome, "Permission or preparation expired. Prepare again."].filter(Boolean).join(" ");
  const resetHandoff = () => {
    handoffOutcome = "";
    native.disabled = false;
  };
  const clear = () => {
    social.clear();
    const focusOnAction = dialog.open && [download, copy, native].some(button => button === document.activeElement);
    prepare.hidden = false;
    if (focusOnAction && !prepare.disabled) prepare.focus({preventScroll: true});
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
  const inviteLine = "Join our room:";
  let shareableNote = "", partialContext = false;
  let currentCard: ClipCard | undefined;
  let currentSource: SourceCaption = { text: "", ai: false };
  const readSource = (card: ClipCard): SourceCaption =>
    options.caption?.(card) ?? { text: clipScoreObservation(card.caption) ?? (clipSourceNote(card) ? "" : card.caption), ai: false };
  const matchesDraftSource = () => currentSource.text === draftOriginal &&
    currentSource.ai === draftAI && !!currentSource.recognition === draftRecognition;
  const showSource = () => {
    const changed = !matchesDraftSource();
    useFull.hidden = !currentSource.text;
    useFull.textContent = changed ? "Use updated source caption" : "Use full original caption";
    updatedSource.hidden = !changed;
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
    if (!dialog.open || !currentCard) return false;
    const next = readSource(currentCard);
    if (next.text === currentSource.text && next.ai === currentSource.ai &&
        !!next.recognition === !!currentSource.recognition) return false;
    currentSource = next;
    showSource();
    run++;
    abort?.abort();
    if (prepared) {
      // The file still has its own grant and deadline. Only the caption handoff is obsolete.
      prepared.captionReady = false;
      prepared.text = "";
      prepare.hidden = false;
      if (document.activeElement === copy || document.activeElement === native)
        prepare.focus({preventScroll: true});
      fullCaption.hidden = true;
      fullCaption.textContent = "";
      social.clear();
      copy.hidden = native.hidden = true;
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
  const attributionFor = (kind: ExportKind, author: string, text: string, ai: boolean, recognition: boolean, edited: boolean) => {
    const media = mediaLabels[kind];
    const sharer = author === "the room sharer";
    const origin = partialContext && sharer
      ? `Sharer’s ${media.toLowerCase()}`
      : `${media} from ${sharer ? "the sharer" : author}`;
    const context = partialContext ? ", limited context" : "";
    const provenance = ai ? "Caption" : recognition ? "Transcript" : "";
    const label = edited && recognition && !ai ? "Edited transcript" : edited ? `Edited ${provenance}` : provenance;
    return `${origin}${context}.`;
  };
  const update = () => {
    resetHandoff();
    attribution.textContent = selected
      ? attributionFor(selected.kind, sourceAuthor, input.value, draftAI, draftRecognition, draftEdited)
      : "";
    const result = twitterText.parseTweet(`${captionWithSource(input.value)}\n${inviteLine} ${linkAllowance}`);
    fit.textContent = `X: ${result.weightedLength}/280 weighted characters including room link allowance${result.valid ? "" : " — edit to fit"}`;
    clear();
  };
  input.addEventListener("input", () => {
    draftEdited = input.value.trim() !== draftOriginal.trim();
    if (selected) drafts.set(draftKey, {text:input.value, ai:draftAI,recognition:draftRecognition,edited:draftEdited,original:draftOriginal});
    run++;
    abort?.abort();
    status.textContent = "";
    update();
  });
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
  close.onclick = () => dialog.close();
  dialog.addEventListener("close", () => {
    const previous = returnFocus;
    returnFocus = null;
    if (previous?.isConnected && document.activeElement !== previous) previous.focus();
    run++;
    abort?.abort();
    abort = undefined;
    selected = undefined;
    currentCard = undefined;
    clear();
  });
  const ready = (withCaption = true) => {
    if (withCaption && !requireCurrentSource()) return;
    const p = prepared;
    if (
      !p ||
      !selected ||
      p.rep !== selected ||
      !valid(p.rep) ||
      Date.now() - p.at > 30000
    ) {
      clear();
      status.textContent = expiredNotice();
      return;
    }
    if (withCaption && !p.captionReady) {
      status.textContent = reviewNotice();
      return;
    }
    return p;
  };

  const watchAuthority = () => {
    if (!prepared) return;
    if (!valid(prepared.rep) || Date.now() - prepared.at > 30000) {
      clear();
      status.textContent = expiredNotice();
      return;
    }
    expiryTimer = setTimeout(watchAuthority, 1000);
  };

  prepare.onclick = () => {
    if (!requireCurrentSource()) return;
    const rep = selected;
    if (!rep || !options.current(rep)) {
      status.textContent = "This media is no longer available.";
      return;
    }
    const text = input.value.trim();
    if ((!text && !shareableNote) || !safeOutboundCaption(text)) {
      status.textContent =
        "Add a caption without private links, invitation details or credentials.";
      return;
    }
    const generation = ++run;
    resetHandoff();
    abort?.abort();
    abort = new AbortController();
    const operation = abort;
    clear();
    status.textContent = "Preparing verified media…";
    void (async () => {
      try {
        if (!options.authorized(rep)) {
          if (!options.request(rep)) {
            status.textContent =
              "Permission could not be requested. Check the source author’s sharing setting and connection.";
            return;
          }
          status.textContent = "Requesting the source author’s permission…";
          const until = Date.now() + 5000;
          while (
            generation === run &&
            options.current(rep) &&
            !options.authorized(rep) &&
            Date.now() < until
          )
            await new Promise((resolve) => setTimeout(resolve, 100));
          if (generation !== run) return;
          if (!valid(rep)) {
            status.textContent =
              "Permission was not received. The source author may need to enable outside sharing.";
            return;
          }
        }
        status.textContent = "Preparing verified media…";
        pendingAuthority = { rep, operation };
        // The source grant can expire or be withdrawn during a peer fetch or
        // directory request. Fence both even when a dependency never settles.
        const deadline = Date.now() + 30000;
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
        checkAuthority();
        try {
          if (operation.signal.aborted)
            throw new DOMException("Preparation cancelled", "AbortError");
          const parts = await bounded(options.read(rep, operation.signal));
          if (generation !== run || !valid(rep) || input.value.trim() !== text)
            return;
          if (!requireCurrentSource()) return;
          const file = new File(parts as BlobPart[], rep.filename, {
            type: rep.mime,
          });
          if (file.size !== rep.byteLength) throw Error("Selected file size mismatch");
          const link = await bounded(options.link(rep.parent.roomId, operation.signal, rep.parent));
          if (generation !== run || !valid(rep) || input.value.trim() !== text) return;
          if (!requireCurrentSource()) return;
          const caption = `${captionWithSource(text)}\n${inviteLine} ${link}`;
          const result = twitterText.parseTweet(caption);
          fit.textContent = `X: ${result.weightedLength}/280 weighted characters${result.valid ? "" : " — edit to fit"}`;
          prepared = { rep, file, text: caption, captionReady: true, at: Date.now() };
          fullCaption.textContent = caption;
          fullCaption.hidden = false;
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
          download.hidden = copy.hidden = false;
          try {
            native.hidden = !(
              typeof navigator.share === "function" &&
              typeof navigator.canShare === "function" &&
              navigator.canShare({ files: [file], text: caption })
            );
          } catch {
            native.hidden = true;
          }
          status.textContent = native.hidden
            ? "Attach the downloaded file and paste the copied caption with its room link."
            : "File and room link ready. If your share app leaves out the caption, use Copy caption.";
          const focusOnPrepare = document.activeElement === prepare;
          prepare.hidden = true;
          if (focusOnPrepare) (native.hidden ? copy : native).focus({preventScroll: true});
          social.show();
          watchAuthority();
        } finally {
          if (guard !== undefined) clearTimeout(guard);
          if (pendingAuthority?.operation === operation)
            pendingAuthority = undefined;
        }
      } catch {
        if (generation === run) {
          clear();
          status.textContent = operation.signal.aborted
            ? "Permission expired or preparation timed out. Prepare again."
            : "Could not prepare this verified media. Try again when it is available.";
        }
      }
    })();
  };
  download.onclick = () => {
    const p = ready(false);
    if (!p) return;
    const url = URL.createObjectURL(p.file),
      a = document.createElement("a");
    a.href = url;
    a.download = p.file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    sourceChanged();
    status.textContent = p.captionReady ? "File download started." : `File download started. ${reviewNotice()}`;
  };
  copy.onclick = () => {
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
    if (!p) return;
    const attempt = run;
    native.disabled = true;
    handoffOutcome = "";
    let outcome: string;
    try {
      await navigator.share({ files: [p.file], text: p.text });
      outcome = "Handed to share app.";
    } catch (error) {
      outcome = (error as Error | null)?.name === "AbortError"
        ? "Share cancelled. Your draft is kept."
        : "Could not share. Download the file, then paste the copied caption in your app.";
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
    run++;
    abort?.abort();
    selected =
      selection.value === "" ? undefined : choices[Number(selection.value)];
    clear();
    formatNote.textContent = !selected
      ? choices.length
        ? "The displayed media is no longer available. Choose another representation."
        : "No verified or reported media copy is currently available."
      : selected.kind === "audio"
        ? "Audio can be downloaded or shared generally; it is not qualified as an X attachment."
        : selected.kind === "video"
          ? selected.asset ? "The smaller video is available on this device." : "This is the selected video excerpt."
          : "This is the selected JPEG image.";
    prepare.disabled = !selected;
    status.textContent = "";
  }
  selection.addEventListener("change", () => {
    choose();
    update();
  });
  clear();
  return {
    open(card: ClipCard, preferred?: ExportKind, preferredImageId?: string, videoManifest?: string) {
      if (draftRoom !== card.roomId) {
        drafts.clear();
        draftRoom = card.roomId;
      }
      draftKey = `${card.roomId}:${card.sourceKey}:${card.clipId}:${card.manifest.sha256}`;
      if (drafts.size >= 200 && !drafts.has(draftKey))
        drafts.delete(drafts.keys().next().value!);
      choices = options.list(card);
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
      if (videoManifest) {
        chosen = choices.findIndex(rep => rep.kind === "video" && rep.binding.sha256 === videoManifest);
      } else {
        chosen = choices.findIndex(rep => rep.kind === "video" && !!rep.asset && (!preferred || preferred === "video"));
        if (chosen < 0) chosen = choices.findIndex(rep => rep.kind === preferred &&
          (preferred !== "image" || !preferredImageId || rep.id === preferredImageId));
      }
      selection.value =
        chosen >= 0
          ? String(chosen)
          : preferred || videoManifest
            ? ""
            : choices.length
              ? "0"
              : "";
      const signedNote = clipSourceNote(card);
      partialContext = !!clipContextNote(card);
      shareableNote = signedNote && safeOutboundCaption(signedNote) ? `Sharer’s note · ${signedNote}` : "";
      sourceNote.hidden = !signedNote;
      sourceNote.textContent = shareableNote || (signedNote ? "The source note was left out because it may contain a private link or key." : "");
      currentCard = card;
      const source = readSource(card);
      currentSource = source;
      const saved = drafts.get(draftKey);
      // Never extract a prefix: later words may correct or reverse it.
      // Include the complete safe caption alongside a note only when distinct and fitting.
      let suggestion = source.text;
      suggestionNote.textContent = "";
      if (!saved) {
        const author = options.author?.(card) || "the room sharer";
        const kind = choices[Number(selection.value)]?.kind || "video";
        const recognition = "recognition" in source && source.recognition === true;
        const suffix = attributionFor(kind, author, source.text, source.ai, recognition, false);
        const combined = [shareableNote, source.text.trim(), suffix].filter(Boolean).join("\n\n") + `\n${inviteLine} ${linkAllowance}`;
        // Punctuation and symbols can change a score or turn a claim into a question.
        const sameWords = (value: string) => value.normalize("NFC").trim().replace(/\s+/gu, " ");
        const redundant = !!shareableNote && sameWords(signedNote!) === sameWords(source.text);
        if (!source.text.trim() || !safeOutboundCaption(source.text) || redundant || !twitterText.parseTweet(combined).valid) {
          suggestion = "";
          if (!shareableNote && source.text.trim())
            suggestionNote.textContent = "Write a caption to fit. The full original is available above; check it for context and private details.";
        }
      }
      const initial = saved ?? {...source, text:suggestion};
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
    },
    sourceChanged,
    authorityChanged() {
      if (pendingAuthority && !valid(pendingAuthority.rep))
        pendingAuthority.operation.abort();
      if (prepared && !valid(prepared.rep)) {
        clear();
        status.textContent = expiredNotice();
      }
    },
    close() {
      if (dialog.open) dialog.close();
    },
  };
}
