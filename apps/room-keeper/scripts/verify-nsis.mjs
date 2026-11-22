import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { crc32 } from "node:zlib";

const require = createRequire(import.meta.url);
const signature = Buffer.from("efbeadde4e756c6c736f6674496e7374", "hex");

// NSIS exehead skips the first 512 bytes and stops at the checksum in its
// declared firstheader span. Authenticode can append certificate data after it.
export function verifyNsisBytes(bytes, uninstaller) {
  if (bytes.toString("ascii", 0, 2) !== "MZ") throw Error("Expected an NSIS executable.");
  for (let offset = 512; offset + 28 <= bytes.length; offset += 512) {
    if (!bytes.subarray(offset + 4, offset + 20).equals(signature)) continue;
    const flags = bytes.readUInt32LE(offset);
    const span = bytes.readUInt32LE(offset + 24);
    if ((flags & ~15) !== 0 || Boolean(flags & 1) !== uninstaller || (flags & 4) !== 0 ||
        span < 32 || span > bytes.length - offset) throw Error("Invalid NSIS header or missing checksum.");
    const checksumOffset = offset + span - 4;
    const expected = bytes.readUInt32LE(checksumOffset);
    const actual = crc32(bytes.subarray(512, checksumOffset));
    if (expected !== actual) {
      const label = uninstaller ? "uninstaller" : "installer";
      throw Error(`NSIS ${label} CRC mismatch. Stored ${expected.toString(16)}, calculated ${actual.toString(16)}.`);
    }
    return expected.toString(16).padStart(8, "0");
  }
  throw Error("NSIS first header was missing.");
}

export async function verifyKeeperInstaller(installer, archiver) {
  const outer = verifyNsisBytes(await readFile(installer), false);
  // Use the packaged final member, including any publisher signature and resources.
  // 7-Zip writes the single matched member to stdout, never to the filesystem.
  const seven = archiver ?? process.env.KEEPER_SEVEN_ZIP ??
    await require("app-builder-lib/out/toolsets/7zip.js").getPath7za();
  const bytes = execFileSync(seven, ["x", "-so", installer, "$R0/Uninstall Same End.exe"], {
    maxBuffer: 16 * 1024 * 1024, windowsHide: true,
  });
  const inner = verifyNsisBytes(bytes, true);
  return { installerCrc32: outer, uninstallerCrc32: inner, uninstallerSha256: createHash("sha256").update(bytes).digest("hex") };
}

// electron-builder invokes this after the final installers are written and signed.
export default async function afterAllArtifactBuild({ artifactPaths }) {
  for (const installer of artifactPaths.filter(file => file.toLowerCase().endsWith(".exe"))) {
    console.log("Windows keeper installer integrity", await verifyKeeperInstaller(installer));
  }
  return [];
}
