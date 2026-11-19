import twitterText from "twitter-text";

type MediaKind = "video" | "image" | "audio";
export type SocialTarget = {
  id: string;
  label: string;
  href: string;
  prefill: "caption" | "link" | "none";
};

const LINK = /https?:\/\/\S+$/u;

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
  return [
    { id: "x", label: "X", href: `https://x.com/intent/tweet?text=${body}&url=${link}`, prefill: "caption" },
    { id: "whatsapp", label: "WhatsApp", href: `https://wa.me/?text=${all}`, prefill: "caption" },
    { id: "threads", label: "Threads", href: `https://www.threads.net/intent/post?text=${all}`, prefill: "caption" },
    { id: "bluesky", label: "Bluesky", href: `https://bsky.app/intent/compose?text=${all}`, prefill: "caption" },
    { id: "telegram", label: "Telegram", href: `https://t.me/share/url?url=${link}&text=${body}`, prefill: "caption" },
    visual
      ? { id: "facebook", label: "Facebook", href: "https://www.facebook.com/", prefill: "none" }
      : { id: "facebook", label: "Facebook", href: `https://www.facebook.com/sharer/sharer.php?u=${link}`, prefill: "link" },
    { id: "instagram", label: "Instagram", href: "https://www.instagram.com/", prefill: "none" },
    { id: "tiktok", label: "TikTok", href: "https://www.tiktok.com/upload", prefill: "none" },
  ];
}

export function startShareDownload(file: File): boolean {
  let url: string | undefined;
  try {
    url = URL.createObjectURL(file);
    const downloadUrl = url;
    const anchor = document.createElement("a");
    anchor.href = downloadUrl;
    anchor.download = file.name;
    anchor.click();
    const timer = setTimeout(() => URL.revokeObjectURL(downloadUrl), 60000);
    (timer as unknown as { unref?: () => void }).unref?.();
    return true;
  } catch {
    if (url) URL.revokeObjectURL(url);
    return false;
  }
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
  file?: () => File | undefined;
  valid?: () => boolean;
  manualOpen?: boolean;
  before?: HTMLElement;
}) {
  const open = document.createElement("button");
  const row = document.createElement("div");
  let generation = 0;
  let attempt = 0;
  open.type = "button";
  open.textContent = "Post to social";
  open.dataset.action = "social-open";
  row.className = "social-share";
  row.hidden = true;
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", "Post to a social site");

  const current = () => options.full.hidden ? "" : (options.full.textContent || "").trim();
  const clear = (focusFallback?: HTMLElement) => {
    if (focusFallback && Array.from(row.children).some(child => child === document.activeElement))
      focusFallback.focus({ preventScroll: true });
    generation++;
    row.hidden = true;
    row.replaceChildren();
  };

  function build(quiet: boolean) {
    const text = current();
    const file = options.file?.();
    const kind = options.mediaKind?.();
    const captionOnly = options.fileReady?.() === false;
    const targets = socialTargets(text, file ? kind : undefined);
    clear();
    if (!targets.length) {
      if (!quiet) options.status.textContent = "Prepare the caption and room link, then choose a site.";
      return;
    }
    const version = generation;
    if (kind) {
      const guidance = document.createElement("p");
      guidance.textContent = captionOnly
        ? "These sites receive the caption or room link. Prepare selected media to include the file."
        : kind === "audio"
          ? "These sites receive the caption or room link. Use Share file or Download media to take the audio with you."
          : options.file
            ? "Choose a site, then add the picture or video in its composer."
            : `To include the ${kind}, use Download media, then attach the file in the composer.`;
      row.append(guidance);
    }
    for (const target of targets) {
      if ((target.id === "instagram" && (!file || (kind !== "image" && kind !== "video"))) ||
          (target.id === "tiktok" && (!file || kind !== "video"))) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = target.id === "x" && kind ? "Open X" : target.label;
      button.dataset.social = target.id;
      if (target.id === "x" && !twitterText.parseTweet(text).valid) {
        button.disabled = true;
        button.title = "Edit the caption to fit X’s 280 weighted character limit.";
        button.setAttribute("aria-label", "X unavailable. Edit the caption to fit the 280 weighted character limit.");
      }
      button.onclick = () => {
        if (version !== generation || button.disabled) return;
        if (current() !== text || options.valid?.() === false) {
          if (version === generation) {
            clear();
            options.status.textContent = "Prepare the caption and room link again.";
          }
          return;
        }
        const request = ++attempt;
        const sameHandoff = () => version === generation && request === attempt && current() === text;
        const label = target.label;
        const picture = kind === "image";
        const media = picture ? "picture" : "video";
        const copyCaption = target.prefill !== "caption";
        const manualNote = target.id === "instagram" ? " Instagram caption links are plain text." : "";
        const review = target.prefill === "caption"
          ? `Review the caption and room link in ${label}.`
          : target.prefill === "link"
            ? `Facebook receives the room link. Paste the caption above the link if the composer allows it.`
            : `Create a post in ${label}, then paste the caption with the room link.${manualNote}`;
        let downloaded = false;
        let copyingPicture = false;
        let copying: Promise<void> | undefined;

        // Start every activation-gated operation before opening a new tab.
        // A destination that needs copied text gets a file download and one
        // clipboard write, so the caption never replaces a copied picture.
        if (file && (picture || kind === "video")) {
          if (picture && !copyCaption) {
            try { copying = startPictureCopy(file, () => sameHandoff() && options.valid?.() !== false); } catch {}
            copyingPicture = !!copying;
          }
          if (!copying) downloaded = startShareDownload(file);
        }
        if (copyCaption) {
          const caption = target.prefill === "link"
            ? splitShareText(text)!.body.replace(/\s*Join our (?:private watchalong|room):$/u, "")
            : text;
          try { copying = navigator.clipboard?.writeText(caption); } catch {}
        }
        const fileNote = downloaded
          ? `The ${media} download started. Attach the file in ${label}.`
          : file && (picture || kind === "video") && !copyingPicture
            ? `Use Download media to save the ${media}, then attach it in ${label}.`
            : "";
        const report = (handoff = "") => {
          if (sameHandoff()) options.status.textContent = [fileNote, handoff, review].filter(Boolean).join(" ");
        };
        try {
          window.open(target.href, "_blank", "noopener,noreferrer");
        } catch {
          report(`Could not open ${label}. Try the site again.`);
          void copying?.catch(() => {});
          return;
        }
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
    row.hidden = false;
  }

  if (options.manualOpen !== false) {
    open.onclick = () => build(false);
    options.dialog.addEventListener("close", () => clear());
    options.dialog.append(open);
  }
  if (options.before) options.dialog.insertBefore(row, options.before);
  else options.dialog.append(row);
  return { clear, show: () => build(true) };
}
