import canonicalize from 'canonicalize';
import { b64, verifySourceSignature } from './authority';
import { validateClipAudioAssetCard, type ClipAudioAssetCard } from './clip-audio-asset-contract';
import type { ClipCard } from './clip-contract';
import type { ObjectDescriptor } from './contracts';

export const AUDIO_FRAGMENT_SIZE = 65536,
  AUDIO_FRAGMENT_MAX = 48;
export const AUDIO_FRAGMENT_MIME = 'application/vnd.same-end.audio-fragments+json';
export const AUDIO_FRAGMENT_CONFIG = 'audio-fragments/1';
export type AudioFragmentCard = {
  type: 'clip-audio-fragment-card';
  version: 'semk2-audio-fragments/1';
  roomId: string;
  sourceKey: string;
  clipId: string;
  audioSha256: string;
  audioSignature: string;
  expiresAtMs: number;
  manifest: ObjectDescriptor;
  signature: string;
};
const exact = (v: any, keys: string[]) =>
  !!v &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  Object.keys(v).length === keys.length &&
  keys.every((k) => Object.hasOwn(v, k));
const validateDescriptor = (d: ObjectDescriptor) => {
  if (
    !exact(d, [
      'kind',
      'track',
      'sequence',
      'mediaStartMs',
      'durationMs',
      'mime',
      'codecConfigId',
      'lengthBytes',
      'infoHash',
      'sha256',
    ]) ||
    d.track !== 'muxed' ||
    !Number.isSafeInteger(d.lengthBytes) ||
    d.lengthBytes < 1 ||
    d.lengthBytes > 65536 ||
    typeof d.infoHash !== 'string' ||
    !/^[a-f0-9]{40}$/.test(d.infoHash) ||
    typeof d.sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/.test(d.sha256)
  )
    throw Error('Invalid audio fragment descriptor');
};
const payload = (card: Omit<AudioFragmentCard, 'signature'>) =>
  new TextEncoder().encode(canonicalize({ domain: 'same-end.clip-audio-fragments.v1', card }) || '');
export async function signAudioFragmentCard(
  card: Omit<AudioFragmentCard, 'signature'>,
  key: CryptoKey,
): Promise<AudioFragmentCard> {
  return { ...card, signature: b64(new Uint8Array(await crypto.subtle.sign('Ed25519', key, payload(card)))) };
}
export function validateAudioFragmentCard(
  value: unknown,
  audio: ClipAudioAssetCard,
  parent: ClipCard,
  now = Date.now(),
): AudioFragmentCard {
  validateClipAudioAssetCard(audio, parent.roomId, parent.sourceKey, parent, now);
  const c = value as AudioFragmentCard;
  if (
    !exact(c, [
      'type',
      'version',
      'roomId',
      'sourceKey',
      'clipId',
      'audioSha256',
      'audioSignature',
      'expiresAtMs',
      'manifest',
      'signature',
    ]) ||
    c.type !== 'clip-audio-fragment-card' ||
    c.version !== 'semk2-audio-fragments/1' ||
    c.roomId !== audio.roomId ||
    c.sourceKey !== audio.sourceKey ||
    c.clipId !== audio.clipId ||
    c.audioSha256 !== audio.audioDescriptor.sha256 ||
    c.audioSignature !== audio.signature ||
    c.expiresAtMs !== audio.expiresAtMs ||
    c.expiresAtMs <= now
  )
    throw Error('Invalid audio fragment card');
  validateDescriptor(c.manifest);
  if (
    c.manifest.kind !== 'init' ||
    c.manifest.sequence !== 0 ||
    c.manifest.mediaStartMs !== 0 ||
    c.manifest.durationMs !== 0 ||
    c.manifest.mime !== AUDIO_FRAGMENT_MIME ||
    c.manifest.codecConfigId !== AUDIO_FRAGMENT_CONFIG ||
    c.manifest.lengthBytes > 32768
  )
    throw Error('Invalid audio fragment manifest');
  const { signature, ...unsigned } = c;
  if (!verifySourceSignature(signature, payload(unsigned), audio.sourceKey))
    throw Error('Audio fragment signature rejected');
  return c;
}
export function validateAudioFragmentManifest(value: unknown, audio: ClipAudioAssetCard): ObjectDescriptor[] {
  const m = value as any;
  if (
    !exact(m, ['version', 'audioSha256', 'objects']) ||
    m.version !== 'semk2-audio-fragments/1' ||
    m.audioSha256 !== audio.audioDescriptor.sha256 ||
    !Array.isArray(m.objects) ||
    m.objects.length !== Math.ceil(audio.audioDescriptor.lengthBytes / AUDIO_FRAGMENT_SIZE) ||
    m.objects.length < 1 ||
    m.objects.length > AUDIO_FRAGMENT_MAX
  )
    throw Error('Invalid audio fragment manifest');
  for (let i = 0; i < m.objects.length; i++) {
    const d = m.objects[i];
    validateDescriptor(d);
    const size = Math.min(AUDIO_FRAGMENT_SIZE, audio.audioDescriptor.lengthBytes - i * AUDIO_FRAGMENT_SIZE);
    if (
      d.kind !== 'init' ||
      d.sequence !== 0 ||
      d.mediaStartMs !== 0 ||
      d.durationMs !== 0 ||
      d.mime !== 'application/octet-stream' ||
      d.codecConfigId !== AUDIO_FRAGMENT_CONFIG ||
      d.lengthBytes !== size
    )
      throw Error('Invalid audio fragment descriptor');
  }
  return m.objects;
}
