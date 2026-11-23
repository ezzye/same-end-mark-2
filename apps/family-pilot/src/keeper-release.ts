/**
 * The published desktop app, or null while there is none. Publishing is a commit: upload the two installers, then
 * set their addresses, version and checksums here. Nothing is shown on Home until this is filled in.
 */
export type KeeperRelease = {
  version: string;
  /** True when the Mac build is notarised and the Windows build carries the company certificate. */
  signed: boolean;
  mac: { url: string; sha256: string };
  windows: { url: string; sha256: string };
};

export const keeperRelease: KeeperRelease | null = null;

const HASH = /^[a-f0-9]{64}$/;
const download = (file: { url: string; sha256: string } | undefined, ending: string) => {
  try {
    const url = new URL(file?.url ?? "");
    return url.protocol === "https:" && !url.username && !url.password && url.pathname.endsWith(ending) && HASH.test(file!.sha256);
  } catch {
    return false;
  }
};

/** A release is shown only when it is complete: a version, and an https installer with a checksum for each system. */
export function validKeeperRelease(release: unknown): release is KeeperRelease {
  const r = release as KeeperRelease | null;
  return !!r && /^\d+\.\d+\.\d+$/.test(r.version) && typeof r.signed === "boolean" && download(r.mac, ".dmg") && download(r.windows, ".exe");
}

const el = <T extends keyof HTMLElementTagNameMap>(tag: T, words = "") => {
  const node = document.createElement(tag);
  node.textContent = words;
  return node;
};
function steps(heading: string, file: { url: string; sha256: string }, label: string, lines: string[]) {
  const box = el("div"), link = el("a", label), list = el("ol"), sum = el("p", "SHA-256 " + file.sha256);
  link.href = file.url;
  link.rel = "noopener";
  link.className = "keeper-download-link";
  sum.className = "small keeper-checksum";
  list.append(...lines.map(line => el("li", line)));
  box.append(el("h4", heading), link, list, sum);
  return box;
}

/** Fills Home's "Same End for your computer" block, or leaves it hidden when there is no release or we are in the app. */
export function showKeeperRelease(area: HTMLElement | null, release: unknown, insideKeeper: boolean): void {
  if (!area) return;
  area.hidden = insideKeeper || !validKeeperRelease(release);
  if (area.hidden) return;
  const r = release as KeeperRelease;
  const mac = [
    "Open the downloaded file and drag Same End into Applications.",
    r.signed ? "Open Same End from Applications." : "The first time, right-click Same End in Applications and choose Open, then Open again. This build is not yet signed by Apple.",
    "Choose your page under Your lasting pages, or paste its private invitation and press Keep this page on this computer.",
  ];
  const windows = [
    "Run the downloaded installer.",
    r.signed ? "Open Same End from the Start menu." : "If Windows shows “Windows protected your PC”, choose More info, then Run anyway. This build is not yet signed.",
    "Choose your page under Your lasting pages, or paste its private invitation and press Keep this page on this computer.",
  ];
  area.replaceChildren(
    el("h3", "Same End for your computer"),
    el("p", "An optional app for the person who owns a page. It keeps your page and its posts on your own computer, starts when you log in, " +
      "and goes on serving your page to family and friends after you close the window. Share tabs in Chrome as usual. Nobody needs it to read or post."),
    steps("Mac (Apple silicon)", r.mac, `Download for Mac, version ${r.version}`, mac),
    steps("Windows (64-bit)", r.windows, `Download for Windows, version ${r.version}`, windows),
    el("p", "To stop it, use the Same End icon in the menu bar or system tray and choose Quit and close my room. Closing the window only hides it."),
  );
}
