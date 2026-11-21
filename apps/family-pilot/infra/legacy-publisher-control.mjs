// Cached room tabs can keep their sockets open across a coordinator update.
const exact = (value, keys) => Object.keys(value).length === keys.length &&
 keys.every(key => Object.hasOwn(value, key));
const key = value => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
const commitTypes = new Set([
 'publisher-post-commit', 'publisher-caption-commit', 'publisher-rendition-commit',
 'publisher-audio-commit', 'publisher-still-commit'
]);

function emptyAuthority(room, now) {
 return {
  type: 'publisher-snapshot',
  revision: (room.publisherRegistry?.revision ?? 0) + 1,
  membershipRevision: room.membershipRevision ?? 0,
  records: [],
  active: [],
  roomExpiresAtMs: room.expiresAtMs,
  asOfMs: now
 };
}

/** Accept the previous protocol's messages without granting or renewing authority. */
export function legacyPublisherResponse(message, room, member, now) {
 const {type, nonce} = message;
 if (type === 'publisher-sync' &&
  (exact(message, ['type']) || exact(message, ['type', 'nonce']) && key(nonce))) {
  return {...emptyAuthority(room, now), ...(nonce ? {syncNonce: nonce} : {})};
 }
 if (type === 'publisher-authority' && member.role === 'host' && exact(message, ['type', 'record'])) {
  return {type: 'publisher-stale', snapshot: emptyAuthority(room, now)};
 }
 if (type === 'publisher-request' && member.role === 'viewer' &&
  exact(message, ['type', 'sourceKey']) && key(message.sourceKey)) return null;
 if (commitTypes.has(type) && exact(message, ['type', 'nonce', 'proof']) && key(nonce)) {
  return {type: 'publisher-post-error', nonce};
 }
 if (type !== 'publisher-post-sync' || !key(nonce)) return undefined;
 const fields = ['type', 'nonce', 'maxPerSource'];
 const {includeCaptions, includeRenditions, includeAudio, includeStills} = message;
 if (!(exact(message, ['type', 'nonce']) || message.maxPerSource === 32 && (
  exact(message, fields) ||
  includeCaptions === 1 && exact(message, [...fields, 'includeCaptions']) ||
  [1, 'ladder-tiny/2', 'ladder-small/2', 'ladder-medium/2'].includes(includeRenditions) &&
   exact(message, [...fields, 'includeRenditions']) ||
  includeAudio === 1 && exact(message, [...fields, 'includeAudio']) ||
  ['primary', 'extra'].includes(includeStills) && exact(message, [...fields, 'includeStills'])
 ))) return undefined;
 // Advance both revisions so cached tabs accept the retirement of prior grants and entries.
 return {
  type: 'publisher-post-snapshot', nonce,
  revision: (room.publisherPostIndex?.revision ?? 0) + 1,
  roomExpiresAtMs: room.expiresAtMs, asOfMs: now, entries: [],
  ...(includeCaptions === 1 ? {captions: []} : {}),
  ...(includeRenditions === 1 ? {renditions: []} : {}),
  ...(typeof includeRenditions === 'string' ? {renditionsV2: []} : {}),
  ...(includeAudio === 1 ? {audio: []} : {}),
  ...(includeStills ? {stills: []} : {})
 };
}
