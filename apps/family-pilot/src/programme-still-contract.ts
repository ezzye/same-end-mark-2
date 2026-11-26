import canonicalize from 'canonicalize';
import {ROOM_ID_PATTERN} from '../room-profile.mjs';
import {b64,verifySourceSignature} from './authority';
import {CLIP_JPEG_MAX_BYTES,validateClipJpeg} from './clip-jpeg';
import {verifyObjectBytes} from './object-integrity';
import type {ObjectDescriptor} from './contracts';

export const PROGRAMME_STILL_ID = /^[A-Za-z0-9_-]{43}$/;
export const PROGRAMME_STILL_LIMIT = 96;
export const PROGRAMME_STILL_MAX_BYTES = CLIP_JPEG_MAX_BYTES;
export const PROGRAMME_STILL_CAPTION_LIMIT = 600;

export type ProgrammeStillInput = {
  bytes: Uint8Array;
  width: number;
  height: number;
  capturedAtMs: number;
  caption: string;
};

export type ProgrammeStillCard = Readonly<Omit<ProgrammeStillInput,'bytes'> & {
  type: 'programme-still-card';
  version: 'semk2-programme-still/1';
  roomId: string;
  sourceKey: string;
  stillId: string;
  issuedAtMs: number;
  expiresAtMs: number;
  imageDescriptor: Readonly<ObjectDescriptor>;
  signature: string;
}>;

type Unsigned = Omit<ProgrammeStillCard,'signature'>;
export type ProgrammeStillScope = {roomId: string; sourceKey: string; roomExpiresAtMs: number};
const encoder = new TextEncoder();
const payload = (card: Unsigned) => encoder.encode(canonicalize({domain:'same-end.programme-still.v1',card}) ?? '');
const exact = (value: unknown, keys: string[]) => !!value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value,key));
const int = (value: unknown, min: number, max: number) => typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;

export function validProgrammeStillCaption(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= PROGRAMME_STILL_CAPTION_LIMIT &&
    value.trim() === value && !/[\u0000-\u0008\u000b-\u001f\u007f]/.test(value) && encoder.encode(value).length <= 1800;
}

export async function signProgrammeStillCard(card: Unsigned, privateKey: CryptoKey): Promise<ProgrammeStillCard> {
  const signature = b64(new Uint8Array(await crypto.subtle.sign('Ed25519',privateKey,payload(card))));
  return {...card,signature};
}

/** Authenticates the room source, image identity and caption. */
export function validateProgrammeStillCard(value: unknown, scope: ProgrammeStillScope, now = Date.now()): ProgrammeStillCard {
  const card = value as ProgrammeStillCard;
  if (!exact(card,['type','version','roomId','sourceKey','stillId','capturedAtMs','issuedAtMs','expiresAtMs','caption','width','height','imageDescriptor','signature']) ||
      card.type !== 'programme-still-card' || card.version !== 'semk2-programme-still/1' || card.roomId !== scope.roomId || !ROOM_ID_PATTERN.test(card.roomId) ||
      card.sourceKey !== scope.sourceKey || typeof card.stillId !== 'string' || !PROGRAMME_STILL_ID.test(card.stillId) ||
      !int(card.issuedAtMs,1,now+60_000) || !int(card.capturedAtMs,Math.max(1,card.issuedAtMs-60_000),card.issuedAtMs) ||
      !int(card.expiresAtMs,card.issuedAtMs+1,scope.roomExpiresAtMs) || card.expiresAtMs <= now ||
      !int(card.width,1,640) || !int(card.height,1,360) || !validProgrammeStillCaption(card.caption) || typeof card.signature !== 'string') {
    throw Error('Invalid programme still');
  }
  const descriptor = card.imageDescriptor;
  if (!exact(descriptor,['kind','track','sequence','mediaStartMs','durationMs','mime','codecConfigId','lengthBytes','infoHash','sha256']) ||
      descriptor.kind !== 'init' || descriptor.track !== 'muxed' || descriptor.sequence !== 0 || descriptor.mediaStartMs !== 0 || descriptor.durationMs !== 0 ||
      descriptor.mime !== 'image/jpeg' || descriptor.codecConfigId !== 'semk2-still/1' || !int(descriptor.lengthBytes,1,PROGRAMME_STILL_MAX_BYTES) ||
      typeof descriptor.infoHash !== 'string' || !/^[a-f0-9]{40}$/.test(descriptor.infoHash) || typeof descriptor.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(descriptor.sha256)) {
    throw Error('Invalid programme still image descriptor');
  }
  const {signature,...unsigned} = card;
  if (!verifySourceSignature(signature,payload(unsigned),scope.sourceKey)) throw Error('Programme still signature rejected');
  return card;
}

export type ProgrammeStillCopy = Readonly<{card: ProgrammeStillCard; bytes?: Uint8Array}>;

export function programmeStillOrder(a: ProgrammeStillCard, b: ProgrammeStillCard) {
  return a.capturedAtMs-b.capturedAtMs || a.issuedAtMs-b.issuedAtMs || (a.stillId < b.stillId ? -1 : a.stillId > b.stillId ? 1 : 0);
}

export async function verifiedProgrammeStillBytes(bytes: Uint8Array, card: ProgrammeStillCard) {
  if (!(bytes instanceof Uint8Array) || bytes.length !== card.imageDescriptor.lengthBytes) throw Error('Programme still size changed');
  const verified = bytes.slice();
  validateClipJpeg(verified,card);
  if (!await verifyObjectBytes(verified,card.imageDescriptor)) throw Error('Programme still integrity failed');
  return verified;
}
