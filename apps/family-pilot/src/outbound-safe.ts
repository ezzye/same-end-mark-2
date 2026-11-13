/** Reject likely bearer material while allowing ordinary public citation URLs.
 * A URL carrying any query or fragment is excluded because its parameters may
 * be credentials even when named in an unfamiliar way. */
export function safeOutboundCaption(text: string): boolean {
  if (/(?:^|[\s?#&])(?:room|join|source|token|invite|key)\s*=/i.test(text))
    return false;
  if (/(?:^|[^A-Za-z0-9_-])[A-Za-z0-9_-]{43}(?:$|[^A-Za-z0-9_-])/.test(text))
    return false;
  for (const match of text.matchAll(/(?:https?:\/\/|www\.)[^\s<>]+/gi)) {
    const url = match[0].replace(/[.,;:!?)]*$/, "");
    if (url.includes("?") || url.includes("#")) return false;
  }
  return true;
}
