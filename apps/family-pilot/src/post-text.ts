/** What a person writes in a room: short like a post on X, with web addresses that open. */
export const POST_LIMIT = 280;
const NEAR = 40;
const ADDRESS = /https:\/\/[^\s<>"']+/gu;
const TRAILING = /[.,;:!?)\]}’”]+$/u;

export type PostPart = string | { href: string; label: string };

/** Splits words from https addresses. Anything that is not a plain https address stays as words. */
export function postParts(text: string): PostPart[] {
  const parts: PostPart[] = [];
  let from = 0;
  for (const match of text.matchAll(ADDRESS)) {
    const address = match[0].replace(TRAILING, "");
    let url: URL;
    try { url = new URL(address); } catch { continue; }
    if (url.protocol !== "https:" || url.username || url.password) continue;
    if (match.index > from) parts.push(text.slice(from, match.index));
    const path = url.pathname === "/" ? "" : url.pathname;
    const label = url.hostname.replace(/^www\./u, "") + (path.length > 24 ? path.slice(0, 23) + "…" : path);
    parts.push({ href: url.href, label });
    from = match.index + address.length;
  }
  if (from < text.length) parts.push(text.slice(from));
  return parts;
}

/** Shows a post's words, with its addresses as links that open away from the room. */
export function showPostText(element: HTMLElement, text: string): void {
  if (element.dataset.postText === text) return;
  element.dataset.postText = text;
  const parts = postParts(text);
  if (parts.every(part => typeof part === "string")) {
    element.textContent = text;
    return;
  }
  element.replaceChildren(...parts.map(part => {
    if (typeof part === "string") return document.createTextNode(part);
    const link = document.createElement("a");
    link.href = part.href;
    link.textContent = part.label;
    link.title = part.href;
    link.target = "_blank";
    link.rel = "noopener noreferrer nofollow";
    link.className = "post-link";
    return link;
  }));
}

/** Characters left, counted as a person would count them. Empty until the limit is near. */
export function postRoomLeft(text: string): string {
  const left = POST_LIMIT - [...text].length;
  if (left < 0) return `${-left} over the limit`;
  return left > NEAR ? "" : left === 1 ? "1 character left" : `${Math.max(left, 0)} characters left`;
}

/** Holds a box to the post limit and says how much room is left once it is nearly full. Returns a refresh. */
export function limitPost(input: HTMLInputElement | HTMLTextAreaElement, counter: HTMLElement): () => void {
  // The native field counts UTF-16 units. Count code points for the post limit.
  input.maxLength = POST_LIMIT * 2;
  const show = () => {
    const words = postRoomLeft(input.value || "");
    input.setCustomValidity?.([...(input.value || "")].length > POST_LIMIT ? words : "");
    counter.textContent = words;
    counter.hidden = !words;
  };
  input.addEventListener("input", show);
  show();
  return show;
}
