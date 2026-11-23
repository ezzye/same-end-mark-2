type Installer = { url: string; sha256: string };

/** List each platform after its exact installer has been tested and is publicly downloadable. */
export type KeeperRelease = {
  version: string;
  mac?: Installer & { signing: "developer-id-notarised" | "ad-hoc" };
  windows?: Installer & { signing: "authenticode" | "unsigned" };
};

export const keeperRelease: KeeperRelease | null = {
  version: "0.1.1",
  mac: {
    url: "https://github.com/ezzye/same-end/releases/download/keeper-v0.1.1/Same-End-Room-Keeper-0.1.1-mac-arm64.dmg",
    sha256: "f169ab189079c936248c2b0cb65402f8e1fa717f5071600216695118c5f7f2aa",
    signing: "ad-hoc",
  },
};

const HASH = /^[a-f0-9]{64}$/;
const download = (file: Installer | undefined, ending: string) => {
  if (!file || typeof file.sha256 !== "string" || !HASH.test(file.sha256)) return false;
  try {
    const url = new URL(file.url);
    return url.protocol === "https:" && !url.username && !url.password && url.pathname.endsWith(ending);
  } catch {
    return false;
  }
};

export function validKeeperRelease(release: unknown): release is KeeperRelease {
  const r = release as KeeperRelease | null;
  if (!r || typeof r.version !== "string" || !/^\d+\.\d+\.\d+$/.test(r.version) || (!r.mac && !r.windows)) return false;
  return (r.mac === undefined || (download(r.mac, ".dmg") && ["developer-id-notarised", "ad-hoc"].includes(r.mac.signing))) &&
    (r.windows === undefined || (download(r.windows, ".exe") && ["authenticode", "unsigned"].includes(r.windows.signing)));
}

const el = <T extends keyof HTMLElementTagNameMap>(tag: T, words = "") => {
  const node = document.createElement(tag);
  node.textContent = words;
  return node;
};
function steps(heading: string, file: Installer, label: string, lines: string[]) {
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
  const downloads: HTMLElement[] = [];
  if (r.mac) downloads.push(steps("Mac (Apple silicon)", r.mac, `Download for Mac, version ${r.version}`, [
    "Open the downloaded disk image, drag Same End into Applications, then open Same End.",
    ...(r.mac.signing === "ad-hoc" ? [
      "This build uses an ad hoc signature and has no Apple notarisation. Check the SHA-256 below before opening it. If macOS blocks the first launch, System Settings → Privacy & Security may offer Open Anyway for Same End.",
    ] : []),
  ]));
  if (r.windows) downloads.push(steps("Windows (x64)", r.windows, `Download for Windows, version ${r.version}`, [
    ...(r.windows.signing === "unsigned" ? [
      "This installer is unsigned. Check the SHA-256 below before running it. If Windows SmartScreen displays a warning, More info shows which file Windows is blocking.",
    ] : []),
    "Run the installer and open Same End from the Start menu.",
  ]));
  area.replaceChildren(
    el("h3", "Same End for your computer"),
    el("p", "An optional app for the person who owns a page. It keeps your page and its posts on your own computer " +
      "and goes on serving your page to family and friends after you close the window. Share tabs in Chrome as usual. Nobody needs it to read or post."),
    ...downloads,
    el("p", "In Same End, choose your page under Your lasting pages, or paste its private invitation and choose Keep this page on this computer. To reopen the app after signing in, turn on Start when I log in in the Same End menu."),
    el("p", "To stop it, use the Same End icon in the menu bar or system tray and choose Quit and close my room. Closing the window only hides it."),
  );
}
