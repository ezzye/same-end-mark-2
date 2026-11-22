/** What the keeper lets its one window do. Pure, so it is tested without a desktop. */
export const HOME = "https://www.sameend.com/";

/** The page the keeper shows. A test may point it at a local page; anything else falls back to Same End. */
export function homeUrl(override) {
  if (!override) return HOME;
  try {
    const url = new URL(override);
    const local = url.hostname === "127.0.0.1" || url.hostname === "localhost";
    return url.origin === new URL(HOME).origin || (url.protocol === "http:" && local) ? url.href : HOME;
  } catch {
    return HOME;
  }
}

const origin = value => { try { return new URL(value).origin; } catch { return ""; } };

/** True when an address belongs to the page the keeper shows. */
export const sameSite = (address, home = HOME) => !!origin(address) && origin(address) === origin(home);

/** Where a link goes: stay in the window, open in the person's own browser or app, or nowhere. */
export function linkRoute(address, home = HOME) {
  if (sameSite(address, home)) return "stay";
  let protocol = "";
  try { protocol = new URL(address).protocol; } catch { return "refuse"; }
  return ["https:", "mailto:", "sms:"].includes(protocol) ? "outside" : "refuse";
}

const GRANTED = new Set(["clipboard-sanitized-write", "notifications", "fullscreen"]);

/** The keeper serves from disk. Capture stays in the owner's sharing browser. */
export const permitted = (permission, requester, home = HOME) => sameSite(requester, home) && GRANTED.has(permission);
