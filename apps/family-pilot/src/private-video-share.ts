/**
 * Video leaves a room privately. It is saved, or handed to the device's own share sheet, with no words and no room
 * link, so the person sends it to people they choose. It is never offered to a public site.
 */
const APPS = [
  { id: "whatsapp", label: "Open WhatsApp", href: "https://web.whatsapp.com/" },
  { id: "messages", label: "Open Messages", href: "sms:" },
  { id: "google-messages", label: "Open Google Messages", href: "https://messages.google.com/web/conversations" },
] as const;

export const privateVideoCopy = {
  guidance: "Save it with Download media, or use Share file. Then open the app and choose who gets it.",
  choose: "Choose the app and the person. The video goes on its own.",
  ready: "Video ready. It goes on its own, with no room link.",
} as const;

/** What the device's share sheet receives: a video goes alone; other media keep their words and room link. */
export function privateVideoHandoff(kind: string, file: File, text: string): ShareData {
  return kind === "video" ? { files: [file] } : { files: [file], text };
}

function openApp(href: string): void {
  if (href.startsWith("https:")) window.open(href, "_blank", "noopener,noreferrer");
  else window.location.assign(href);
}

/** The guidance and the private apps shown in place of the public sites when the chosen media is a video. */
export function privateVideoShare(current: () => boolean): HTMLElement[] {
  const guidance = document.createElement("p");
  guidance.textContent = privateVideoCopy.guidance;
  return [guidance, ...APPS.map(app => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = app.label;
    button.dataset.privateApp = app.id;
    button.onclick = () => { if (current()) openApp(app.href); };
    return button;
  })];
}
