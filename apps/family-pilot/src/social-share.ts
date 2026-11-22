import twitterText from "twitter-text";
import { privateVideoShare } from "./private-video-share";
import { startShareDownload } from "./share-download";

export { startShareDownload };

type MediaKind = "video" | "image" | "audio";
export type SocialTarget = {
  id: string;
  label: string;
  href: string;
  prefill: "caption" | "link" | "none";
  /** "private" sends to people the person chooses; "public" posts for anyone to see. */
  audience: "private" | "public";
};

const LINK = /https?:\/\/\S+$/u;
const soundAsVideoSites = new Set(["x", "bluesky", "threads"]);
const soundFileSites = new Set(["whatsapp", "telegram"]);

export function splitShareText(prepared: string): { body: string; link: string } | undefined {
  const text = typeof prepared === "string" ? prepared.trim() : "";
  const match = LINK.exec(text);
  if (!match) return;
  try {
    const link = new URL(match[0]);
    if (link.protocol !== "https:" && link.protocol !== "http:") return;
  } catch {
    return;
  }
  return { body: text.slice(0, match.index).trim(), link: match[0] };
}

export function socialTargets(prepared: string, media?: MediaKind): SocialTarget[] {
  const parts = splitShareText(prepared);
  if (!parts) return [];
  const all = encodeURIComponent(prepared.trim());
  const body = encodeURIComponent(parts.body);
  const link = encodeURIComponent(parts.link);
  const visual = media === "image" || media === "video";
  const sendTo: Omit<SocialTarget, "audience">[] = [
    { id: "whatsapp", label: "WhatsApp", href: `https://wa.me/?text=${all}`, prefill: "caption" },
    { id: "messages", label: "Messages", href: `sms:?&body=${all}`, prefill: "caption" },
    { id: "google-messages", label: "Google Messages", href: "https://messages.google.com/web/conversations/new", prefill: "none" },
    { id: "telegram", label: "Telegram", href: `https://t.me/share/url?url=${link}&text=${body}`, prefill: "caption" },
    { id: "email", label: "Email", href: `mailto:?body=${all}`, prefill: "caption" },
  ];
  const postTo: Omit<SocialTarget, "audience">[] = [
    { id: "x", label: "X", href: `https://x.com/intent/tweet?text=${body}&url=${link}`, prefill: "caption" },
    { id: "bluesky", label: "Bluesky", href: `https://bsky.app/intent/compose?text=${all}`, prefill: "caption" },
    { id: "threads", label: "Threads", href: `https://www.threads.com/intent/post?text=${all}`, prefill: "caption" },
    visual
      ? { id: "facebook", label: "Facebook", href: "https://www.facebook.com/", prefill: "none" }
      : { id: "facebook", label: "Facebook", href: `https://www.facebook.com/sharer/sharer.php?u=${link}`, prefill: "link" },
    { id: "instagram", label: "Instagram", href: "https://www.instagram.com/", prefill: "none" },
  ];
  return [
    ...sendTo.map(target => ({ ...target, audience: "private" as const })),
    ...postTo.map(target => ({ ...target, audience: "public" as const })),
  ];
}

// A browser may add a number to a suggested name when the download already exists.
function socialFilename(file: File, key?: string): string {
  if (!key || !/^[a-f0-9]{64}$/u.test(key)) return file.name;
  return file.name.replace(/(\.[^.]+)$/u, `-${key.slice(0, 12)}$1`);
}


async function pngBlob(file: File): Promise<Blob> {
  if (file.type === "image/png") return file;
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  try {
    const context = canvas.getContext("2d");
    if (!context) throw Error("Could not open image canvas");
    context.drawImage(bitmap, 0, 0);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(blob => blob ? resolve(blob) : reject(Error("Could not convert picture")), "image/png"),
    );
  } finally {
    bitmap.close();
  }
}

function startPictureCopy(file: File, current: () => boolean): Promise<void> | undefined {
  if (typeof ClipboardItem !== "function" || !navigator.clipboard?.write ||
      (file.type !== "image/png" && typeof createImageBitmap !== "function")) return;
  const png = pngBlob(file).then(blob => {
    if (!current()) throw Error("Share changed");
    return blob;
  });
  try {
    return navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
  } finally {
    // If the browser rejects before it starts reading the promised image, its
    // conversion may still settle. A rejected conversion must never escape.
    void png.catch(() => {});
  }
}

export function attachSocialShare(options: {
  dialog: HTMLElement;
  full: HTMLElement;
  status: HTMLElement;
  mediaKind?: () => MediaKind | undefined;
  fileReady?: () => boolean;
  durationMs?: () => number | undefined;
  file?: () => File | undefined;
  fileKey?: () => string | undefined;
  onHandoff?: () => void;
  valid?: () => boolean;
  manualOpen?: boolean;
  before?: HTMLElement;
}) {
  const open = document.createElement("button");
  const row = document.createElement("div");
  let generation = 0;
  let attempt = 0;
  let preparedText = "";
  let preparedFileKey: string | undefined;
  const selectedSites = new Set<string>();
  const downloadsRequested = new Map<string, string>();
  let audioPreparation: AbortController | undefined;
  const fileIds = new WeakMap<File, string>();
  let nextFileId = 0;
  function fileKey(file?: File): string | undefined {
    if (!file) return;
    const signedKey = options.fileKey?.();
    if (signedKey) return signedKey;
    if (!fileIds.has(file)) fileIds.set(file, String(++nextFileId));
    return fileIds.get(file);
  }
  function reset() {
    preparedText = "";
    preparedFileKey = undefined;
    selectedSites.clear();
    downloadsRequested.clear();
  }
  open.type = "button";
  open.textContent = "Post to social";
  open.dataset.action = "social-open";
  row.className = "social-share";
  row.hidden = true;
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", "Post to a social site");

  const current = () => options.full.hidden ? "" : (options.full.textContent || "").trim();
  const clear = (focusFallback?: HTMLElement) => {
    audioPreparation?.abort();
    audioPreparation = undefined;
    if (focusFallback && Array.from(row.children).some(child => child === document.activeElement))
      focusFallback.focus({ preventScroll: true });
    generation++;
    row.hidden = true;
    row.replaceChildren();
  };

  function build(quiet: boolean, focusNext = false) {
    const text = current();
    const file = options.file?.();
    const key = fileKey(file);
    const kind = options.mediaKind?.();
    const captionOnly = options.fileReady?.() === false;
    const targets = socialTargets(text, file ? kind : undefined);
    clear();
    if (!targets.length) {
      if (!quiet) options.status.textContent = "Prepare the caption and room link, then choose a site.";
      return;
    }
    const version = generation;
    const stillPrepared = () =>
      version === generation && current() === text && key === fileKey(options.file?.());
    if (text !== preparedText || key !== preparedFileKey) {
      reset();
      preparedText = text;
      preparedFileKey = key;
    }
    if (file && kind === "video" && !captionOnly) {
      // Video is sent privately, without the room link, and is not offered to a public site.
      row.append(...privateVideoShare(() => stillPrepared() && options.valid?.() !== false));
      row.hidden = false;
      return;
    }
    let audioVideo: File | undefined;
    const preparingVideo = file && kind === "audio" ? new AbortController() : undefined;
    audioPreparation = preparingVideo;
    const guidance = document.createElement("p");
    if (kind) {
      guidance.textContent = captionOnly
        ? "These sites receive the caption or room link. Prepare selected media to include the file."
        : kind === "audio"
          ? "Preparing a video copy of this sound for X, Bluesky and Threads. Share file uses the original audio."
          : options.file
            ? `Choose a site, then add the ${kind === "image" ? "picture" : "video"} to your post there.`
            : `To include the ${kind}, use Download media, then attach the file in the composer.`;
      row.append(guidance);
    }
    const progress = document.createElement("p");
    progress.dataset.socialProgress = "";
    progress.setAttribute("aria-live", "polite");
    row.append(progress);
    const buttons = new Map<string, { button: HTMLButtonElement; label: string }>();
    // The round of sites in turn is for public posts. A private app is opened whenever it is wanted.
    const publicSites = new Set(targets.filter(target => target.audience === "public").map(target => target.id));
    const nextSite = () => [...buttons].find(([id, site]) => publicSites.has(id) && !selectedSites.has(id) && (!site.button.disabled || site.button.dataset.preparing === "true"));
    const showProgress = (moveFocus: boolean) => {
      const next = nextSite();
      for (const [id, site] of buttons) {
        const done = selectedSites.has(id);
        site.button.textContent = done ? `${site.label} ✓` : site.label;
        if (done) {
          site.button.dataset.selected = "true";
          site.button.setAttribute("aria-label", `${site.label}, selected. Open again`);
        }
        if (next?.[0] === id) site.button.dataset.next = "true";
        else delete site.button.dataset.next;
      }
      const done = [...buttons].filter(([id]) => selectedSites.has(id)).map(([, site]) => site.label);
      progress.hidden = !done.length;
      progress.textContent = !done.length ? "" : `Selected: ${done.join(", ")}.${next ? ` Next: ${next[1].label}.` : ""}`;
      if (moveFocus && next && !next[1].button.disabled) next[1].button.focus?.({ preventScroll: true });
    };
    let audience: SocialTarget["audience"] | undefined;
    for (const target of targets) {
      if (target.id === "instagram" && (!file || kind !== "image")) continue;
      if (target.audience !== audience) {
        audience = target.audience;
        const heading = document.createElement("p");
        heading.className = "social-share-heading";
        heading.textContent = audience === "private" ? "Send to people" : "Post publicly";
        row.append(heading);
      }
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = target.label;
      button.dataset.social = target.id;
      buttons.set(target.id, { button, label: target.label });
      if (target.id === "x" && !twitterText.parseTweet(text).valid) {
        button.disabled = true;
        button.title = "Edit the caption to fit X’s 280 weighted character limit.";
        button.setAttribute("aria-label", "X unavailable. Edit the caption to fit the 280 weighted character limit.");
      }
      button.onclick = () => {
        if (version !== generation || button.disabled) return;
        if (!stillPrepared() || options.valid?.() === false) {
          if (version === generation) {
            clear();
            options.status.textContent = "Prepare the caption and room link again.";
          }
          return;
        }
        const request = ++attempt;
        const sameHandoff = () => request === attempt && stillPrepared();
        const label = target.label;
        const picture = kind === "image";
        const media = picture ? "picture" : "video";
        const copyCaption = target.prefill !== "caption";
        const manualNote = target.id === "instagram" ? " Instagram caption links are plain text." : "";
        const review = target.prefill === "caption"
          ? target.audience === "private" ? `Choose who to send it to in ${label}.` : `Review the caption and room link in ${label}.`
          : target.prefill === "link"
            ? `Facebook receives the room link. Paste the caption above the link if the composer allows it.`
            : target.audience === "private"
              ? `Start a message in ${label}, then paste the words with the room link.`
              : `Create a post in ${label}, then paste the caption with the room link.${manualNote}`;
        let downloaded = false;
        let copyingPicture = false;
        let copying: Promise<void> | undefined;

        // Start every activation-gated operation before opening a new tab.
        // A destination that needs copied text gets a file download and one
        // clipboard write, so the caption never replaces a copied picture.
        const useAudioVideo = kind === "audio" && soundAsVideoSites.has(target.id);
        const supportsAttachment = useAudioVideo || picture || kind === "video" ||
          (kind === "audio" && soundFileSites.has(target.id));
        const attachment = supportsAttachment ? (useAudioVideo ? audioVideo : file) : undefined;
        const downloadKey = useAudioVideo ? "audio-video" : "original";
        const previousDownload = downloadsRequested.get(downloadKey);
        const filename = attachment ? socialFilename(attachment, key) : "";
        if (attachment) {
          if (picture && !copyCaption) {
            try { copying = startPictureCopy(attachment, () => sameHandoff() && options.valid?.() !== false); } catch {}
            copyingPicture = !!copying;
          }
          if (!copying && !previousDownload) {
            downloaded = startShareDownload(attachment, filename);
            if (downloaded) downloadsRequested.set(downloadKey, filename);
          }
        }
        if (copyCaption) {
          const caption = target.prefill === "link"
            ? splitShareText(text)!.body.replace(/\s*Join our (?:private watchalong|room):$/u, "")
            : text;
          try { copying = navigator.clipboard?.writeText(caption); } catch {}
        }
        const thing = useAudioVideo ? "video" : kind === "audio" ? "sound file" : media;
        const retry = useAudioVideo ? "Download audio as video" : "Download media";
        const fileNote = !attachment || copyingPicture ? "" : downloaded
          ? `Download requested. Attach ${filename} in ${label}.`
          : previousDownload
            ? `Attach ${previousDownload} from Downloads in ${label}. If it is missing, choose ${retry}.`
            : `Use ${retry} to save the ${thing}, then attach it in ${label}.`;
        const durationNote = target.id === "x" && attachment && (kind === "video" || useAudioVideo) &&
          (options.durationMs?.() ?? 0) > 140_000 ? "X may ask you to trim this clip to 2 minutes 20 seconds." : "";
        const report = (handoff = "") => {
          if (!sameHandoff()) return;
          const next = nextSite();
          const onward = selectedSites.has(target.id) && next ? `Come back for ${next[1].label}. If ${label} did not open, select it again.` : "";
          options.status.textContent = [fileNote, durationNote, handoff, review, onward].filter(Boolean).join(" ");
        };
        try {
          // A link such as sms: or mailto: belongs to an app on this device, not to a new tab.
          if (/^https?:/u.test(target.href)) window.open(target.href, "_blank", "noopener,noreferrer");
          else window.location.assign(target.href);
        } catch {
          report(`Could not open ${label}. Try the site again.`);
          void copying?.catch(() => {});
          return;
        }
        // With noopener a successful popup and a blocked one both return null.
        // Track the user's choice; only the destination knows if they posted.
        selectedSites.add(target.id);
        options.onHandoff?.();
        showProgress(true);
        const copyFailed = copyCaption
          ? "Could not copy the caption. Select it in this dialog and copy it."
          : "Could not copy the picture. Use Download media to attach it.";
        report(copying ? "" : copyCaption ? copyFailed : "");
        void copying?.then(
          () => report(copyCaption ? "Caption copied." : "Picture copied. Paste it into the post or use Download media to attach it."),
          () => report(copyFailed),
        );
      };
      row.append(button);
    }
    if (file && preparingVideo) {
      const controls = [...buttons].filter(([id, site]) => soundAsVideoSites.has(id) && !site.button.disabled);
      for (const [, site] of controls) {
        site.button.dataset.preparing = "true";
        site.button.disabled = true;
      }
      const focusBeforePreparation = document.activeElement;
      const signal = preparingVideo.signal;
      void import("./audio-share-video").then(module => {
        signal.throwIfAborted();
        return module.createAudioShareVideo(file, signal);
      }).then(video => {
        if (signal.aborted || !stillPrepared() || options.valid?.() === false) return;
        audioVideo = video;
        guidance.textContent = "X, Bluesky and Threads use a video copy with the original sound. WhatsApp and Telegram can take the audio file.";
        const save = document.createElement("button");
        save.type = "button";
        save.textContent = "Download audio as video";
        save.onclick = () => {
          if (!stillPrepared() || options.valid?.() === false) return;
          const name = socialFilename(video, key);
          if (startShareDownload(video, name)) {
            downloadsRequested.set("audio-video", name);
            options.status.textContent = `Download requested: ${name}.`;
          } else options.status.textContent = "Could not start the video download. Try again.";
        };
        row.append(save);
      }).catch(() => {
        if (!signal.aborted && version === generation)
          guidance.textContent = "Video copy unavailable. X, Bluesky and Threads can take the words and room link. WhatsApp and Telegram can take the sound file.";
      }).finally(() => {
        if (signal.aborted || version !== generation) return;
        for (const [, site] of controls) {
          delete site.button.dataset.preparing;
          site.button.disabled = false;
        }
        showProgress(focusNext && focusBeforePreparation === document.activeElement);
      });
    }
    row.hidden = false;
    showProgress(focusNext);
  }

  if (options.manualOpen !== false) {
    open.onclick = () => build(false);
    options.dialog.addEventListener("close", () => { clear(); reset(); });
    options.dialog.append(open);
  }
  if (options.before) options.dialog.insertBefore(row, options.before);
  else options.dialog.append(row);
  return {
    clear, reset,
    show: (focusNext = false) => build(true, focusNext),
    downloadOriginal(file: File) {
      const name = socialFilename(file, fileKey(file));
      if (!startShareDownload(file, name)) return false;
      downloadsRequested.set("original", name);
      return true;
    },
  };
}
