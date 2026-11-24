export const downloads = "https://same-end-keeper-dist-20261124.s3.eu-west-2.amazonaws.com/keeper/";
export const site = "https://www.sameend.com/";
const installerSuffix = { "darwin-arm64": "mac-arm64.dmg", "win32-x64": "win-x64.exe" };
const stableVersion = /^(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})$/;
const checksum = /^[a-f0-9]{64}$/;
const maxManifestBytes = 64 * 1024;

const version = value => {
  const match = typeof value === "string" && stableVersion.exec(value);
  return match ? match.slice(1).map(Number) : null;
};
const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

export function newestKeeper(latest, installed, platform = process.platform, arch = process.arch) {
  const current = version(installed);
  const installers = latest?.installers;
  if (!current || !installers || typeof installers !== "object" || Array.isArray(installers)) {
    throw Error("Invalid release information.");
  }

  const key = `${platform}-${arch}`;
  if (!Object.hasOwn(installerSuffix, key) || !Object.hasOwn(installers, key)) return null;
  const installer = installers[key];
  const offered = version(installer?.version);
  if (!offered || installer.file !== `Same-End-Room-Keeper-${installer.version}-${installerSuffix[key]}` ||
      typeof installer.sha256 !== "string" || !checksum.test(installer.sha256)) {
    throw Error("Invalid installer information for this computer.");
  }

  if (compare(offered, current) <= 0) return null;
  return { version: installer.version, url: downloads + installer.file, sha256: installer.sha256 };
}

export async function checkForUpdate(installed, fetcher = fetch) {
  const response = await fetcher(downloads + "latest.json", {
    credentials: "omit", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(7000),
  });
  if (!response.ok || response.redirected || !response.body) throw Error("The release note is unavailable.");

  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > maxManifestBytes) throw Error("Release note is too large.");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const note = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
  return newestKeeper(JSON.parse(note), installed);
}
