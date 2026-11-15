import { validParent } from "./room-feed";

/** Find a signed text reply's immediate parent. Stored bytes may be malformed. */
export function memberTextParent(raw: string | undefined): string | undefined {
  if (!raw) return;
  try {
    const parent = JSON.parse(raw)?.parent;
    if (validParent(parent) && parent.kind === "text") {
      return `text:${parent.author}:${parent.id}`;
    }
  } catch {
    // A damaged record cannot identify another post.
  }
}
