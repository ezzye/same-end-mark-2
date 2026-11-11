import canonicalize from "canonicalize";
import { b64, verifySourceSignature } from "./authority";
import { expandAudioRenditionDescriptor } from "./live-audio-rendition-contract";
import type {
  AudioInitTuple,
  AudioMediaTuple,
} from "./live-audio-rendition-contract";
import type { AudioTimebase } from "./audio-mp4-timing";
import type { ObjectDescriptorV2 } from "./contracts-v2";
import { assertProgrammeAudioMediaEnvelope } from "./programme-audio-envelope";
export type ArchiveProfile = "legacy" | "aac96" | "aac48mono";
export type ArchiveGroup = Readonly<{
  recordingId: string;
  profile: ArchiveProfile;
  epochId: string;
}>;
export type ArchiveScope = Readonly<{
  roomId: string;
  sourceKey: string;
}>;
export type ArchivePolicy = Readonly<{
  roomExpiresAtMs: number;
  forward: "members-until-expiry";
}>;
type Common = Readonly<{
  version: 1;
  roomId: string;
  sourceKey: string;
  group: ArchiveGroup;
  policy: ArchivePolicy;
  map: AudioTimebase;
  init: AudioInitTuple;
  signature: string;
}>;
export type ArchiveMediaRecord = Common &
  Readonly<{
    type: "same-end-audio-archive";
    media: [AudioMediaTuple];
  }>;
export type ArchiveTerminalRecord = Common &
  Readonly<{
    type: "same-end-audio-archive-terminal";
    final: AudioMediaTuple | null;
    state: "ended" | "error";
  }>;
export type ArchiveRecord = ArchiveMediaRecord | ArchiveTerminalRecord;
export type ArchiveObject = Readonly<{
  descriptor: ObjectDescriptorV2;
  bytes: Uint8Array;
}>;
export type ArchiveCursor = Readonly<{
  group: ArchiveGroup;
  sourceSeconds: number;
  revision: number;
  ownerFence: number;
  deletionGeneration: number;
  commitOrder: number;
}>;
export type ArchiveCoverageEntry = Readonly<
  | {
      kind: "media";
      sequence: number;
      proofDigest: string;
    }
  | {
      kind: "terminal";
      proofDigest: string;
    }
>;
export type ArchiveCommitResult =
  | "committed"
  | "idempotent"
  | "conflict"
  | "quota"
  | "stale";
const encoder = new TextEncoder();
const encoded = (value: unknown) => encoder.encode(canonicalize(value) || "");
const exact = (v: any, keys: string[]) =>
  !!v &&
  typeof v === "object" &&
  !Array.isArray(v) &&
  Object.keys(v).length === keys.length &&
  keys.every((k) => Object.hasOwn(v, k));
const id = (v: unknown) =>
  typeof v === "string" && /^[A-Za-z0-9_-]{43}$/.test(v);
const snapshot = (value: unknown): any => {
  let nodes = 0,
    characters = 0;
  const seen = new Set<object>();
  const visit = (v: unknown, depth: number): any => {
    if (++nodes > 256 || depth > 8) throw Error("Archive record too complex");
    if (v === null || typeof v === "boolean") return v;
    if (typeof v === "number") {
      if (!Number.isFinite(v)) throw Error("Invalid archive number");
      return v;
    }
    if (typeof v === "string") {
      characters += v.length;
      if (v.length > 4096 || characters > 4096)
        throw Error("Archive record too large");
      return v;
    }
    if (!v || typeof v !== "object" || seen.has(v))
      throw Error("Invalid archive data");
    const array = Array.isArray(v),
      proto = Object.getPrototypeOf(v);
    if (
      array
        ? proto !== Array.prototype
        : proto !== Object.prototype && proto !== null
    )
      throw Error("Invalid archive object");
    const length = array
      ? Object.getOwnPropertyDescriptor(v, "length")?.value
      : undefined;
    if (array && (!Number.isSafeInteger(length) || length < 0 || length > 8))
      throw Error("Invalid archive array");
    const keys = Reflect.ownKeys(v);
    if (
      keys.some((k) => typeof k !== "string") ||
      keys.length > (array ? length + 1 : 32) ||
      (array && keys.length !== length + 1)
    )
      throw Error("Invalid archive fields");
    const out: any = array ? [] : {};
    seen.add(v);
    try {
      for (const key of keys) {
        if (key === "length" && array) continue;
        if (
          typeof key !== "string" ||
          key.length > 128 ||
          (array && !/^(0|[1-9][0-9]*)$/.test(key))
        )
          throw Error("Invalid archive key");
        characters += key.length;
        if (characters > 4096) throw Error("Archive record too large");
        const d = Object.getOwnPropertyDescriptor(v, key);
        if (!d || !("value" in d) || !d.enumerable)
          throw Error("History accessors unsupported");
        Object.defineProperty(out, key, {
          value: visit(d.value, depth + 1),
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      if (array && out.length !== length) throw Error("Sparse archive array");
      return out;
    } finally {
      seen.delete(v);
    }
  };
  const result = visit(value, 0),
    serialized = JSON.stringify(result);
  if (!serialized || new TextEncoder().encode(serialized).length > 4096)
    throw Error("Archive record too large");
  return result;
};
const unsignedPayload = (r: any) =>
  encoded({
    domain:
      r.type === "same-end-audio-archive"
        ? "same-end.audio-archive.record.v1"
        : "same-end.audio-archive.terminal.v1",
    record: r,
  });
export function validateArchiveRecord(
  raw: unknown,
  scope: ArchiveScope,
): ArchiveRecord {
  scope = snapshot(scope);
  if (
    !exact(scope, ["roomId", "sourceKey"]) ||
    typeof scope.roomId !== "string" ||
    !scope.roomId ||
    scope.roomId.length > 256 ||
    !id(scope.sourceKey)
  )
    throw Error("Invalid archive scope");
  const r = snapshot(raw),
    terminal = r.type === "same-end-audio-archive-terminal";
  if (
    !exact(r, [
      "type",
      "version",
      "roomId",
      "sourceKey",
      "group",
      "policy",
      "map",
      "init",
      ...(terminal ? ["final", "state"] : ["media"]),
      "signature",
    ]) ||
    (!terminal && r.type !== "same-end-audio-archive") ||
    r.version !== 1 ||
    typeof r.roomId !== "string" ||
    !r.roomId ||
    r.roomId.length > 256 ||
    r.roomId !== scope.roomId ||
    r.sourceKey !== scope.sourceKey ||
    !id(r.sourceKey) ||
    !exact(r.group, ["recordingId", "profile", "epochId"]) ||
    !id(r.group.recordingId) ||
    !id(r.group.epochId) ||
    !["legacy", "aac96", "aac48mono"].includes(r.group.profile) ||
    !exact(r.policy, ["roomExpiresAtMs", "forward"]) ||
    !Number.isSafeInteger(r.policy.roomExpiresAtMs) ||
    r.policy.roomExpiresAtMs <= 0 ||
    r.policy.forward !== "members-until-expiry" ||
    typeof r.signature !== "string" ||
    !/^[A-Za-z0-9_-]{86}$/.test(r.signature)
  )
    throw Error("Invalid archive record");
  if (
    (r.group.profile === "aac48mono") ===
    (r.group.recordingId === r.group.epochId)
  )
    throw Error("Invalid archive capture identity");
  if (
    terminal
      ? !["ended", "error"].includes(r.state) ||
        !(r.final === null || Array.isArray(r.final))
      : !Array.isArray(r.media) || r.media.length !== 1
  )
    throw Error("Invalid archive terminal or media");
  const p = r.group.profile === "legacy" ? "aac96" : r.group.profile;
  expandAudioRenditionDescriptor(r.init, "init", p, r.map);
  const m = terminal ? r.final : r.media[0];
  if (m) {
    const d = expandAudioRenditionDescriptor(m, "media", p, r.map);
    assertProgrammeAudioMediaEnvelope({
      profile: r.group.profile,
      durationTicks: d.durationTicks,
      timescale: r.map.timescale,
      lengthBytes: d.lengthBytes,
    });
    if (d.infoHash === r.init[1] || d.sha256 === r.init[2])
      throw Error("Duplicate archive object");
  }
  if (encoded(r).length > 3000) throw Error("Archive record too large");
  return r;
}
export async function signArchiveRecord(
  body:
    | Omit<ArchiveMediaRecord, "signature">
    | Omit<ArchiveTerminalRecord, "signature">,
  key: CryptoKey,
): Promise<ArchiveRecord> {
  const owned = snapshot(body);
  const r = validateArchiveRecord(
    { ...owned, signature: "A".repeat(86) },
    { roomId: owned.roomId, sourceKey: owned.sourceKey },
  );
  const { signature: _, ...unsigned } = r;
  const signature = b64(
    new Uint8Array(
      await crypto.subtle.sign("Ed25519", key, unsignedPayload(unsigned)),
    ),
  );
  return validateArchiveRecord(
    { ...unsigned, signature },
    { roomId: owned.roomId, sourceKey: owned.sourceKey },
  );
}
export function verifyArchiveRecord(
  raw: unknown,
  scope: ArchiveScope,
): ArchiveRecord {
  scope = snapshot(scope);
  const r = validateArchiveRecord(raw, scope),
    { signature, ...body } = r;
  if (!verifySourceSignature(signature, unsignedPayload(body), scope.sourceKey))
    throw Error("Archive signature rejected");
  return r;
}
export async function archiveRecordDigest(
  record: ArchiveRecord,
): Promise<string> {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", encoded(record))),
  )
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("");
}
export function archiveRecordDescriptors(r: ArchiveRecord): {
  init: ObjectDescriptorV2;
  media: ObjectDescriptorV2 | null;
} {
  const p = r.group.profile === "legacy" ? "aac96" : r.group.profile;
  const m = r.type === "same-end-audio-archive" ? r.media[0] : r.final;
  return {
    init: expandAudioRenditionDescriptor(r.init, "init", p, r.map),
    media: m ? expandAudioRenditionDescriptor(m, "media", p, r.map) : null,
  };
}
/** Validate the actual encoded wire wrapper, including escaped peer names. */
export function validateArchiveProofWrapper(
  record: ArchiveRecord,
  nonce: string,
  requester: string,
  supplier: string,
): void {
  if (
    !id(nonce) ||
    typeof requester !== "string" ||
    !requester ||
    requester.length > 256 ||
    typeof supplier !== "string" ||
    !supplier ||
    supplier.length > 256 ||
    encoder.encode(
      JSON.stringify({
        type: "live-audio-archive-proof",
        version: 1,
        nonce,
        requester,
        supplier,
        record,
      }),
    ).length > 4096
  )
    throw Error("Archive proof wrapper too large or invalid");
}
