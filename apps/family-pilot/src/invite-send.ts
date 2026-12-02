import { openShareLink } from "./share-download";
import { sendTargets } from "./send-to-people";
import type { InvitationHandoff } from "./room-invitations";
import { roomInvitationLimit } from "./public-room-link";

export const inviteSendCopy = {
  heading: "Send them the link",
  missing: "Could not make an invitation. Check your connection and try again.",
  pasted: (app: string) => `Invitation copied. Paste it into your message in ${app}.`,
  opened: (app: string) => `Choose the recipient in ${app}.`,
} as const;

/**
 * Ways for a host to answer a request to join: a private message that carries the room invitation. The host chooses the recipient in their messaging app.
 */
export function inviteSend(handoff: InvitationHandoff, say: (text: string) => void): HTMLElement {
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
    button.onclick = async () => {
      button.disabled = true;
      try {
        const outcome = await handoff(async (link,current) => {
          const words = "Join my room on Same End:";
          const text = `${words} ${link}`;
          const target = sendTargets(text, words, link).find(candidate => candidate.id === id);
          if (!target || !current()) return;
          if (target.prefill === "none") {
            try {
              if (typeof navigator.clipboard?.writeText !== "function") throw Error("Clipboard unavailable");
              const copy = navigator.clipboard.writeText(text);
              openShareLink(target.href);
              await copy;
              if (current()) say(inviteSendCopy.pasted(label));
            } catch { if (current()) say("Use Copy room link, then paste it into your message."); }
            return;
          }
          openShareLink(target.href);
          say(inviteSendCopy.opened(label));
        });
        if (outcome === "unavailable") say(inviteSendCopy.missing);
        if (outcome === "ready") say(`Invitation ready. Choose ${label} again.`);
        if (outcome === "busy") say("Finish sharing the current invitation, then try again.");
      } catch (error) {
        say(roomInvitationLimit(error)??inviteSendCopy.missing);
      } finally {
        button.disabled = false;
      }
    };
    row.append(button);
  }
  return row;
}
