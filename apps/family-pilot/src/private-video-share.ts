/**
 * Video leaves a room privately. It is saved, or handed to the device's own share sheet, with no words and no room
 * link, so the person sends it to people they choose. It is never offered to a public site.
 */
import { openShareLink } from "./share-download";

const APPS = [
  { id: "whatsapp", label: "Open WhatsApp", href: "https://web.whatsapp.com/" },
  { id: "messages", label: "Open Messages", href: "sms:" },
  { id: "google-messages", label: "Open Google Messages", href: "https://messages.google.com/web/conversations" },
] as const;

export const privateVideoCopy = {
  guidance: "Download the video and attach it in a message. If Share file is available, you can choose an app on this device.",
  choose: "Choose the app and the person. The video goes on its own.",
  ready: "Video ready. It goes on its own, with no room link.",
  downloaded: "Check Downloads for the video, then attach it in your messaging app.",
  failed: "Could not share the video. Download it and attach it in your messaging app.",
} as const;

/** What the device's share sheet receives: a video goes alone; other media keep their words and room link. */
export function privateVideoHandoff(kind: string, file: File, text: string): ShareData {
  return kind === "video" ? { files: [file] } : { files: [file], text };
}

/** The guidance and the private apps shown in place of the public sites when the chosen media is a video. */
export function privateVideoShare(current: () => boolean, status: HTMLElement): HTMLElement[] {
  const guidance = document.createElement("p");
  guidance.textContent = privateVideoCopy.guidance;
  return [guidance, ...APPS.map(app => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = app.label;
    button.dataset.privateApp = app.id;
    button.onclick = () => {
      if (!current()) return;
      try {
        openShareLink(app.href);
        if (app.id === "messages")
          status.textContent = "If Messages doesn’t open, use another messaging app and attach the downloaded video.";
      } catch {
        status.textContent = "Could not open the app. Attach the downloaded video in the app you use.";
      }
    };
    return button;
  })];
}
