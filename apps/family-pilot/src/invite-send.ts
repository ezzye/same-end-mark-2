import { openShareLink } from "./share-download";
import { sendTargets } from "./send-to-people";

export const inviteSendCopy = {
  heading: "Send them the link",
  missing: "This room has no invitation yet. Open Room settings to make one.",
  pasted: (app: string) => `Invitation copied. Paste it into your message in ${app}.`,
  opened: (app: string) => `Choose who gets it in ${app}. Same End keeps no phone number or address.`,
} as const;

/**
 * Ways for a host to answer a request to join: a private message that carries the room invitation. The host picks the
 * person in their own app, so Same End never holds a phone number or an email address.
 */
export function inviteSend(invitation: () => string, say: (text: string) => void): HTMLElement {
  const row = document.createElement("div");
  row.className = "social-share invite-send";
  const heading = document.createElement("p");
  heading.className = "social-share-heading";
  heading.textContent = inviteSendCopy.heading;
  row.append(heading);
  for (const { id, label } of sendTargets("", "", "")) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.dataset.inviteApp = id;
    button.onclick = () => {
      const link = invitation();
      if (!link) return say(inviteSendCopy.missing);
      const words = "Join my room on Same End:";
      const text = `${words} ${link}`;
      const target = sendTargets(text, words, link).find(candidate => candidate.id === id);
      if (!target) return;
      if (target.prefill === "none") void navigator.clipboard?.writeText(text).catch(() => {});
      openShareLink(target.href);
      say(target.prefill === "none" ? inviteSendCopy.pasted(label) : inviteSendCopy.opened(label));
    };
    row.append(button);
  }
  return row;
}
