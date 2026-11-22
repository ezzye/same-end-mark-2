export type SendTarget = { id: string; label: string; href: string; prefill: "caption" | "none" };

/**
 * The private apps a message can be started in. `body` and `link` are the two halves of `text`; an app that cannot
 * be given words opens empty and the person pastes them.
 */
export function sendTargets(text: string, body: string, link: string): SendTarget[] {
  const all = encodeURIComponent(text.trim());
  return [
    { id: "whatsapp", label: "WhatsApp", href: `https://wa.me/?text=${all}`, prefill: "caption" },
    { id: "messages", label: "Messages", href: `sms:?&body=${all}`, prefill: "caption" },
    { id: "google-messages", label: "Google Messages", href: "https://messages.google.com/web/conversations/new", prefill: "none" },
    {
      id: "telegram",
      label: "Telegram",
      href: `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(body)}`,
      prefill: "caption",
    },
    { id: "email", label: "Email", href: `mailto:?body=${all}`, prefill: "caption" },
  ];
}
