import canonicalize from "canonicalize";
import { ed25519 } from "@noble/curves/ed25519.js";
import type { LiveHead, ObjectDescriptor } from "./contracts";
const encoder = new TextEncoder();
export const b64 = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
export const unb64 = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
    c.charCodeAt(0),
  );
export function verifySourceSignature(
  signature: string,
  message: Uint8Array,
  sourceKey: string,
): boolean {
  try {
    if (
      !/^[A-Za-z0-9_-]{86}$/.test(signature) ||
      !/^[A-Za-z0-9_-]{43}$/.test(sourceKey)
    )
      return false;
    const sig = unb64(signature),
      key = unb64(sourceKey);
    if (
      sig.length !== 64 ||
      key.length !== 32 ||
      b64(sig) !== signature ||
      b64(key) !== sourceKey
    )
      return false;
    return ed25519.verify(sig, message, key, { zip215: false });
  } catch {
    return false;
  }
}
export const randomKey = () => b64(crypto.getRandomValues(new Uint8Array(32)));
const encode = (value: unknown) => encoder.encode(canonicalize(value) || "");
const integer = (n: unknown, min: number, max: number): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= min && n <= max;
const exact = (o: unknown, keys: string[]) =>
  !!o &&
  typeof o === "object" &&
  !Array.isArray(o) &&
  Object.keys(o).length === keys.length &&
  Object.keys(o).every((k) => keys.includes(k));
export function validateDescriptor(o: ObjectDescriptor) {
  if (
    !exact(o, [
      "kind",
      "track",
      "sequence",
      "mediaStartMs",
      "durationMs",
      "mime",
      "codecConfigId",
      "lengthBytes",
      "infoHash",
      "sha256",
    ]) ||
    !["init", "media"].includes(o.kind) ||
    o.track !== "muxed" ||
    !integer(o.sequence, 0, Number.MAX_SAFE_INTEGER) ||
    !integer(o.mediaStartMs, 0, Number.MAX_SAFE_INTEGER) ||
    !integer(
      o.durationMs,
      o.kind === "init" ? 0 : 1,
      o.kind === "init" ? 0 : 6000,
    ) ||
    !integer(o.lengthBytes, 1, 8 * 1024 * 1024) ||
    typeof o.mime !== "string" ||
    o.mime.length > 180 ||
    !/^video\/mp4;\s*codecs=/.test(o.mime) ||
    typeof o.codecConfigId !== "string" ||
    o.codecConfigId.length > 128 ||
    !/^[a-f0-9]{40}$/.test(o.infoHash) ||
    !/^[a-f0-9]{64}$/.test(o.sha256)
  )
    throw Error("Invalid media metadata");
}
export async function createSourceIdentity() {
  const keys = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  return {
    privateKey: keys.privateKey,
    publicKey: b64(
      new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey)),
    ),
  };
}
export async function signHead(
  unsigned: Omit<LiveHead, "signature">,
  privateKey: CryptoKey,
): Promise<LiveHead> {
  return {
    ...unsigned,
    signature: b64(
      new Uint8Array(
        await crypto.subtle.sign("Ed25519", privateKey, encode(unsigned)),
      ),
    ),
  };
}
export async function verifyHead(
  head: LiveHead,
  roomId: string,
  sourceKey: string,
) {
  if (
    !exact(head, [
      "version",
      "roomId",
      "epochId",
      "sequence",
      "issuedAtMs",
      "expiresAtMs",
      "ended",
      "objects",
      "signature",
    ]) ||
    head.version !== "semk2-pilot/1" ||
    head.roomId !== roomId ||
    typeof head.epochId !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/.test(head.epochId) ||
    !integer(head.sequence, 0, Number.MAX_SAFE_INTEGER) ||
    !integer(head.issuedAtMs, 0, Number.MAX_SAFE_INTEGER) ||
    !integer(head.expiresAtMs, head.issuedAtMs, head.issuedAtMs + 60000) ||
    head.expiresAtMs < Date.now() ||
    Math.abs(Date.now() - head.issuedAtMs) > 60000 ||
    typeof head.ended !== "boolean" ||
    !Array.isArray(head.objects) ||
    head.objects.length > 128 ||
    JSON.stringify(head).length > 180 * 1024
  )
    throw Error("Untrusted live metadata");
  const unique = new Set<string>();
  for (const o of head.objects) {
    validateDescriptor(o);
    const key = o.kind + ":" + o.sequence;
    if (unique.has(key)) throw Error("Duplicate media sequence");
    unique.add(key);
  }
  const { signature, ...unsigned } = head;
  if (!verifySourceSignature(signature, encode(unsigned), sourceKey))
    throw Error("Source signature rejected");
  return head;
}
