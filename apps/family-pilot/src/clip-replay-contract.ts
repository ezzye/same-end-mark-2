import canonicalize from 'canonicalize';
import { b64, verifySourceSignature } from './authority';
import { validateClipCard, type ClipCard } from './clip-contract';

export const REPLAY_LIFETIME_MS = 5 * 60_000;
export type ClipReplay = {
  type: 'clip-replay'; version: 'semk2-clip-replay/1'; roomId: string; sourceKey: string;
  id: string; sequence: number; clipId: string; manifestSha256: string;
  issuedAtMs: number; expiresAtMs: number; signature: string;
};
export type UnsignedClipReplay = Omit<ClipReplay, 'signature'>;
const exact = (v: unknown, keys: string[]) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
const key = (v: unknown) => typeof v === 'string' && /^[A-Za-z0-9_-]{43}$/.test(v);
const integer = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;
export const replayPayload = (cue: UnsignedClipReplay): Uint8Array<ArrayBuffer> => new TextEncoder().encode(canonicalize({ domain: 'same-end.clip-replay.v1', cue }) || '');

/** A replay references the signed current card; it never contains media or caption data. */
export function validateClipReplay(value: unknown, roomId: string, sourceKey: string, card: ClipCard, now = Date.now()): ClipReplay {
  const e = value as ClipReplay;
  if (!exact(e, ['type','version','roomId','sourceKey','id','sequence','clipId','manifestSha256','issuedAtMs','expiresAtMs','signature']) ||
      e.type !== 'clip-replay' || e.version !== 'semk2-clip-replay/1' || e.roomId !== roomId || e.sourceKey !== sourceKey ||
      !key(e.id) || !key(e.clipId) || !integer(e.sequence, 0, 1999) || !/^[a-f0-9]{64}$/.test(e.manifestSha256) ||
      !integer(e.issuedAtMs, 0, Number.MAX_SAFE_INTEGER - REPLAY_LIFETIME_MS) ||
      !integer(e.expiresAtMs, e.issuedAtMs + 1, e.issuedAtMs + REPLAY_LIFETIME_MS) ||
      e.issuedAtMs > now + 60_000 || e.expiresAtMs <= now || JSON.stringify(e).length > 2048) throw Error('Invalid replay cue');
  const current = validateClipCard(card, roomId, sourceKey, now);
  if (current.clipId !== e.clipId || current.manifest.sha256 !== e.manifestSha256 || e.expiresAtMs > current.expiresAtMs || e.issuedAtMs < current.issuedAtMs) throw Error('Replay card mismatch');
  const { signature, ...unsigned } = e;
  if (!verifySourceSignature(signature, replayPayload(unsigned), sourceKey)) throw Error('Replay signature rejected');
  return e;
}
export async function signClipReplay(unsigned: UnsignedClipReplay, privateKey: CryptoKey, card: ClipCard, current: () => boolean = () => true): Promise<ClipReplay | undefined> {
  if (!current()) return;
  const signature = b64(new Uint8Array(await crypto.subtle.sign('Ed25519', privateKey, replayPayload(unsigned))));
  if (!current()) return;
  return validateClipReplay({ ...unsigned, signature }, unsigned.roomId, unsigned.sourceKey, card);
}
