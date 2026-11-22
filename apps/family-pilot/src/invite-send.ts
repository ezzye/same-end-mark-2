import { openShareLink } from "./share-download";
import { sendTargets } from "./send-to-people";

export const inviteSendCopy = {
  heading: "Send them the link",
  missing: "This room has no invitation yet. Open Room settings to make one.",
  pasted: (app: string) => `Invitation copied. Paste it into your message in ${app}.`,
  opened: (app: string) => `Choose the recipient in ${app}.`,
} as const;

/**
 * Ways for a host to answer a request to join: a private message that carries the room invitation. The host chooses the recipient in their messaging app.
 */
export function inviteSend(invitation: () => string, say: (text: string) => void): HTMLElement {
  const row = document.createElement("details");
  row.className = "social-share invite-send";
  const heading = document.createElement("summary");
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
      if (target.prefill === "none") {
        const copy = navigator.clipboard?.writeText(text);
        openShareLink(target.href);
        if (copy) void copy.then(() => say(inviteSendCopy.pasted(label)), () => say("Use Copy room link, then paste it into your message."));
        else say("Use Copy room link, then paste it into your message.");
        return;
      }
      openShareLink(target.href);
      say(inviteSendCopy.opened(label));
    };
    row.append(button);
  }
  return row;
}
