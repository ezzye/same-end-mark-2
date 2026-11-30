import {olderVersion} from "./keeper-shell";
type Installer = { version: string; url: string; sha256: string };
const s3Downloads = "https://same-end-keeper-dist-20261124.s3.eu-west-2.amazonaws.com/keeper/";
const legacyMacDownload = "https://github.com/ezzye/same-end/releases/download/keeper-v0.1.1/Same-End-Room-Keeper-0.1.1-mac-arm64.dmg";

/** List each platform after its exact installer has been tested and is publicly downloadable. */
export type KeeperRelease = {
  mac?: Installer & { signing: "developer-id-notarised" | "ad-hoc" };
  windows?: Installer & { signing: "authenticode" | "unsigned" };
  /** The Android app is signed with the owner's own key and downloaded from here, not from a shop. */
  android?: Installer & { signing: "own-key" };
};

/**
 * Where anyone can read the code and build the apps for themselves. It stays empty until the repository is public;
 * the pages say "open source" only when this is set.
 */
export const sourceUrl: string | null = "https://github.com/ezzye/same-end-source";

export const keeperRelease: KeeperRelease | null = {
  mac: {
    version: "0.1.2",
    url: s3Downloads + "Same-End-Room-Keeper-0.1.2-mac-arm64.dmg",
    sha256: "9632d9fdfa85a469ca877a90e0a8e0d67080910e7ad79b3c6efd3f787afde785",
    signing: "ad-hoc",
  },
  android: {
    version: "0.1.1",
    url: s3Downloads + "Same-End-Room-Keeper-0.1.1-android.apk",
    sha256: "9fd6733122235df3ecfc5bdab34becfd2f1342d0a1726a6ecddb9bf5a8514a45",
    signing: "own-key",
  },
};

const HASH = /^[a-f0-9]{64}$/;
const VERSION = /^(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})$/;
const download = (file: Installer, suffix: "mac-arm64.dmg" | "win-x64.exe" | "android.apk") => {
  if (!file || typeof file.sha256 !== "string" || !HASH.test(file.sha256) ||
      typeof file.version !== "string" || !VERSION.test(file.version)) return false;
  return file.url === `${s3Downloads}Same-End-Room-Keeper-${file.version}-${suffix}` ||
    (suffix === "mac-arm64.dmg" && file.version === "0.1.1" && file.url === legacyMacDownload);
};

export function validKeeperRelease(release: unknown): release is KeeperRelease {
  const r = release as KeeperRelease | null;
  if (!r || (!r.mac && !r.windows && !r.android)) return false;
  return (r.android === undefined || (download(r.android, "android.apk") && r.android.signing === "own-key")) &&
    (r.mac === undefined || (download(r.mac, "mac-arm64.dmg") && ["developer-id-notarised", "ad-hoc"].includes(r.mac.signing))) &&
    (r.windows === undefined || (download(r.windows, "win-x64.exe") && ["authenticode", "unsigned"].includes(r.windows.signing)));
}

const el = <T extends keyof HTMLElementTagNameMap>(tag: T, words = "") => {
  const node = document.createElement(tag);
  node.textContent = words;
  return node;
};
function steps(heading: string, file: Installer, label: string, lines: string[], after: string[] = []) {
  const box = el("div"), link = el("a", label), list = el("ol"), sum = el("p", "SHA-256 " + file.sha256);
  link.href = file.url;
  link.rel = "noopener";
  link.className = "keeper-download-link";
  sum.className = "small keeper-checksum";
  list.append(...lines.map(line => el("li", line)));
  box.append(el("h4", heading), link, list, sum, ...after.map(line => { const p = el("p", line); p.className = "small"; return p; }));
  return box;
}
const validSource = (address: unknown): address is string => typeof address === "string" && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(address);

type Where = boolean | { desktop?: boolean; android?: string; source?: string | null };

/**
 * Fills "Same End on your own device" with each app that has been published. Inside the computer app nothing is
 * offered. Inside the Android app only a newer Android version is.
 */
export function showKeeperRelease(area: HTMLElement | null, release: unknown, where: Where): void {
  if (!area) return;
  const inside = typeof where === "boolean" ? { desktop: where } : where;
  const source = inside.source === undefined ? sourceUrl : inside.source;
  area.hidden = !!inside.desktop || !validKeeperRelease(release);
  if (area.hidden) return;
  const r = release as KeeperRelease;
  if (inside.android) {
    // Someone already in the Android app is told only when a newer one is here.
    const newer = r.android && olderVersion(inside.android, r.android.version) ? r.android : undefined;
    area.hidden = !newer;
    if (newer) area.replaceChildren(steps("A newer Same End app", newer, `Download version ${newer.version} for Android`, [
      "Open the downloaded file and choose Update. Your rooms and kept posts stay.",
    ]));
    return;
  }
  const downloads: HTMLElement[] = [];
  if (r.mac) downloads.push(steps("Mac (Apple silicon)", r.mac, `Download for Mac, version ${r.mac.version}`, r.mac.signing === "ad-hoc" ? [
    "This build is not signed with an Apple developer certificate, so macOS will not open it straight away. Go on only if you trust it and downloaded it from this page.",
    "Check the file is the one published here. In Terminal type shasum -a 256 and a space, drag the downloaded file in, press Return, and compare the result with the SHA-256 below. If they differ, delete the file.",
    "Open the downloaded disk image and drag Same End into Applications.",
    "Open Same End. macOS says it could not check the app. Choose Done; do not move it to the Bin.",
    "Open System Settings, choose Privacy & Security and scroll down to Security. Beside the note about Same End, choose Open Anyway, then confirm with your password or Touch ID.",
    "macOS remembers this. After that Same End opens like any other app.",
  ] : [
    "Open the downloaded disk image, drag Same End into Applications, then open Same End.",
  ], r.mac.signing === "ad-hoc" ? [
    "Why the warning: Apple charges a yearly fee to sign apps, and Same End has not paid it. The warning says Apple has not checked the app, not that anything was found.",
  ] : []));
  if (r.windows) downloads.push(steps("Windows (x64)", r.windows, `Download for Windows, version ${r.windows.version}`, [
    ...(r.windows.signing === "unsigned" ? [
      "This installer is unsigned. Check the SHA-256 below before running it. If Windows SmartScreen displays a warning, More info shows which file Windows is blocking.",
    ] : []),
    "Run the installer and open Same End from the Start menu.",
  ]));
  if (r.android) downloads.push(steps("Android phone or tablet", r.android, `Download for Android, version ${r.android.version}`, [
    "This app comes from here and not from Google Play, so Android asks first whether your browser may install apps. Allow it only if you trust this page.",
    "Open the downloaded file and choose Install.",
    "Open Same End and go into your room, or paste its private invitation under Your lasting pages and choose Keep this room in this app.",
    "Allow the notification when asked. Android lets the app keep a room with the screen off only while that notification shows.",
  ], [
    "The phone must stay switched on and connected. Keeping a room uses battery and data, so a charger and Wi-Fi are best. Stop keeping, on the notification, ends it.",
  ]));
  const code: HTMLElement[] = [];
  if (validSource(source)) {
    const line = el("p", "Same End is open source. Anyone can read the code and build these apps for themselves: "), link = el("a", source.replace("https://", ""));
    link.href = source;
    link.rel = "noopener";
    line.append(link, ".");
    code.push(line);
  }
  area.replaceChildren(
    el("h3", "Same End on your own device"),
    el("p", "A keeper serves the posts saved on your device to other people in the room. You can read and post from a browser."),
    ...code,
    ...downloads,
    ...(r.mac || r.windows ? [
      el("p", "On a computer: in Same End, choose your room under Your lasting pages, or paste its private invitation and choose Keep this room in this app. To reopen the app after signing in, turn on Start when I log in in the Same End menu."),
      el("p", "To stop it, use the Same End icon in the menu bar or system tray and choose Quit and close my room. Closing the window only hides it."),
    ] : []),
  );
}
