import { createHash } from "node:crypto";

export const DEFAULT_BUDGET = 5_000_000_000;
export const MAX_ASSET = 32 * 1024 * 1024;
export const MAX_POST_BATCH = 16 * 1024 * 1024;
export const hashBytes = bytes => createHash("sha256").update(bytes).digest("hex");
export const entryHashes = entry => [entry.hash, ...(entry.assets ?? [])];
export function checkBytes(bytes, limit, hash) {
  if (!(bytes instanceof Uint8Array) || !bytes.byteLength || bytes.byteLength > limit || hashBytes(bytes) !== hash) {
    throw Error("The stored content does not match its signed hash.");
  }
}

/** Entries arrive oldest first. Shared bytes become free only after their last reference disappears. */
export function planRetention(entries, sizes, remaining) {
  const refs = new Map();
  for (const entry of entries) {
    for (const hash of entryHashes(entry)) refs.set(hash, (refs.get(hash) ?? 0) + 1);
  }
  let used = [...refs.keys()].reduce((sum, hash) => sum + sizes.get(hash), 0);
  const removeIds = [];
  const unkept = entries.filter(entry => !entry.kept);
  const media = entry => Boolean(entry.assets?.length) || /(?:clip|photo|still|video|audio|picture|image)/.test(entry.kind);
  for (const entry of [...unkept.filter(media), ...unkept.filter(entry => !media(entry))]) {
    if (used <= remaining) break;
    removeIds.push(entry.id);
    for (const hash of entryHashes(entry)) {
      const left = refs.get(hash) - 1;
      refs.set(hash, left);
      if (!left) used -= sizes.get(hash);
    }
  }
  return { removeIds, fits: used <= remaining, retainedBytes: used };
}
