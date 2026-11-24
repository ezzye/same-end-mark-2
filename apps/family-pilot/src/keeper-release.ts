type Installer = { version: string; url: string; sha256: string };
const s3Downloads = "https://same-end-keeper-dist-20261124.s3.eu-west-2.amazonaws.com/keeper/";
const legacyMacDownload = "https://github.com/ezzye/same-end/releases/download/keeper-v0.1.1/Same-End-Room-Keeper-0.1.1-mac-arm64.dmg";

/** List each platform after its exact installer has been tested and is publicly downloadable. */
export type KeeperRelease = {
  mac?: Installer & { signing: "developer-id-notarised" | "ad-hoc" };
  windows?: Installer & { signing: "authenticode" | "unsigned" };
};

export const keeperRelease: KeeperRelease | null = {
  mac: {
    version: "0.1.2",
    url: s3Downloads + "Same-End-Room-Keeper-0.1.2-mac-arm64.dmg",
    sha256: "9632d9fdfa85a469ca877a90e0a8e0d67080910e7ad79b3c6efd3f787afde785",
    signing: "ad-hoc",
  },
};

const HASH = /^[a-f0-9]{64}$/;
const VERSION = /^(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})$/;
const download = (file: Installer, suffix: "mac-arm64.dmg" | "win-x64.exe") => {
  if (!file || typeof file.sha256 !== "string" || !HASH.test(file.sha256) ||
      typeof file.version !== "string" || !VERSION.test(file.version)) return false;
  return file.url === `${s3Downloads}Same-End-Room-Keeper-${file.version}-${suffix}` ||
    (suffix === "mac-arm64.dmg" && file.version === "0.1.1" && file.url === legacyMacDownload);
};

export function validKeeperRelease(release: unknown): release is KeeperRelease {
  const r = release as KeeperRelease | null;
  if (!r || (!r.mac && !r.windows)) return false;
  return (r.mac === undefined || (download(r.mac, "mac-arm64.dmg") && ["developer-id-notarised", "ad-hoc"].includes(r.mac.signing))) &&
    (r.windows === undefined || (download(r.windows, "win-x64.exe") && ["authenticode", "unsigned"].includes(r.windows.signing)));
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
  if (r.mac) downloads.push(steps("Mac (Apple silicon)", r.mac, `Download for Mac, version ${r.mac.version}`, [
    "Open the downloaded disk image, drag Same End into Applications, then open Same End.",
    ...(r.mac.signing === "ad-hoc" ? [
      "This build uses an ad hoc signature and has no Apple notarisation. Check the SHA-256 below before opening it. If macOS blocks the first launch, System Settings → Privacy & Security may offer Open Anyway for Same End.",
    ] : []),
  ]));
  if (r.windows) downloads.push(steps("Windows (x64)", r.windows, `Download for Windows, version ${r.windows.version}`, [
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
