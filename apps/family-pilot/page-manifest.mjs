// Shared by the browser, desktop keeper and coordinator. Hashes cover UTF-8
// canonical JSON or the exact bytes of a Uint8Array. Entry order is chronological.
const encoder = new TextEncoder();
const version = 'same-end-page/1';
export const PAGE_MANIFEST_LIMIT_BYTES=8*1024*1024;
export const PAGE_ENTRY_LIMIT=16384;
export const PAGE_REFERENCE_LIMIT=65536;
const fitsManifest=value=>encoder.encode(JSON.stringify(value)).length<=PAGE_MANIFEST_LIMIT_BYTES;
const hex = bytes => [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('');
const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/, '');
const decode = value => Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')), c => c.charCodeAt(0));
const digest = bytes => crypto.subtle.digest('SHA-256', bytes);
const isHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const isId = value => typeof value === 'string' && /^[\x21-\x7e]{1,192}$/.test(value);
const roomIdValid = value => typeof value === 'string' && /^[A-Za-z0-9_-]{21}[AQgw]$/.test(value);
const fields = (o, required, optional = []) => !!o && typeof o === 'object' && !Array.isArray(o) &&
  required.every(key => Object.hasOwn(o,key)) && Object.keys(o).every(key => required.includes(key) || optional.includes(key));
function canonical(value) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string' || Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + Array.from(value, canonical).join(',') + ']';
  if (!value || typeof value !== 'object' || ![Object.prototype,null].includes(Object.getPrototypeOf(value))) throw Error('Invalid page content');
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}
export async function pageContentHash(value) {
  return hex(await digest(value instanceof Uint8Array ? value : encoder.encode(canonical(value))));
}
function publicBytes(sourceKey) {
  if (typeof sourceKey !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(sourceKey)) throw Error('Invalid page key');
  const raw = decode(sourceKey);
  if (b64(raw) !== sourceKey) throw Error('Invalid page key');
  return raw;
}
export async function pageRoomId(sourceKey) {
  // Truncate SHA-256 to match existing 128-bit room ID and invitation parsers.
  return b64(new Uint8Array(await digest(publicBytes(sourceKey))).slice(0,16));
}
function positionValid(value) {
  return roomIdValid(value.roomId) && Number.isSafeInteger(value.revision) && value.revision >= 1 &&
    (value.revision === 1 ? value.previousHash === null : isHash(value.previousHash));
}
function entryValid(entry) {
  return fields(entry,['id','kind','hash','kept','sessionId'],['assets','createdAtMs']) &&
    isId(entry.id) && typeof entry.kind === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(entry.kind) &&
    isHash(entry.hash) && typeof entry.kept === 'boolean' && (entry.sessionId === null || isId(entry.sessionId)) &&
    (entry.createdAtMs === undefined || (Number.isSafeInteger(entry.createdAtMs) && entry.createdAtMs >= 0)) &&
    (entry.assets === undefined || (Array.isArray(entry.assets) && entry.assets.length <= 4096 && entry.assets.every(isHash)));
}
function validEntries(entries) {
  if (!Array.isArray(entries) || entries.length > PAGE_ENTRY_LIMIT) return false;
  const ids=new Set();
  let references=0;
  for (const entry of entries) {
    references+=Array.isArray(entry?.assets)?entry.assets.length:0;
    if (references>PAGE_REFERENCE_LIMIT || !entryValid(entry) || ids.has(entry.id)) return false;
    ids.add(entry.id);
  }
  return true;
}
export function pageProof({roomId,revision,previousHash,hash,signature}) {
  return {roomId,revision,previousHash,hash,signature};
}
function proofBytes({roomId,revision,previousHash,hash}) {
  return encoder.encode(canonical(['same-end-page-head/1',roomId,revision,previousHash,hash]));
}
export function pageChallengeBytes(challenge, proof) {
  return encoder.encode(canonical(['same-end-page-owner/1',challenge,proof.roomId,proof.revision,proof.hash]));
}
/** What an owner signs to delete a page. Distinct from the bytes signed to open it. */
export function pageDeleteBytes(challenge, roomId) {
  return encoder.encode(canonical(['same-end-page-delete/1',challenge,roomId]));
}
export async function signPageBytes(privateKey,bytes) {
  return b64(await crypto.subtle.sign('Ed25519',privateKey,bytes));
}
export async function verifyPageBytes(sourceKey,bytes,signature) {
  try {
    if (typeof signature !== 'string' || !/^[A-Za-z0-9_-]{85}[AQgw]$/.test(signature)) return false;
    const raw=publicBytes(sourceKey), point=raw.slice();
    point[31]&=127;
    // Reject noncanonical y and all compressed Edwards points of order 1, 2, 4 or 8.
    const y=hex(point), p=2n**255n-19n;
    if (BigInt('0x'+hex(point.reverse()))>=p || [
      '00'.repeat(32),'01'+'00'.repeat(31),'ec'+'ff'.repeat(30)+'7f',
      '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05',
      'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a'
    ].includes(y)) return false;
    const key=await crypto.subtle.importKey('raw',raw,'Ed25519',false,['verify']);
    return await crypto.subtle.verify('Ed25519',key,decode(signature),bytes);
  } catch { return false; }
}
export async function verifyPageProof(proof,sourceKey) {
  return fields(proof,['roomId','revision','previousHash','hash','signature']) && positionValid(proof) &&
    isHash(proof.hash) && await pageRoomId(sourceKey) === proof.roomId &&
    await verifyPageBytes(sourceKey,proofBytes(proof),proof.signature);
}
export async function signPageManifest(value,privateKey) {
  if (!fields(value,['roomId','revision','previousHash','entries']) || !positionValid(value) || !validEntries(value.entries)) throw Error('Invalid page manifest');
  const unsigned={version,...structuredClone(value)};
  if (!fitsManifest({...unsigned,hash:'0'.repeat(64),signature:'0'.repeat(86)})) throw Error('Page manifest exceeds the peer transfer limit');
  const hash=await pageContentHash(unsigned);
  return {...unsigned,hash,signature:await signPageBytes(privateKey,proofBytes({...unsigned,hash}))};
}
export async function verifyPageManifest(manifest,sourceKey,expectedHead) {
  try {
    if (!fields(manifest,['version','roomId','revision','previousHash','entries','hash','signature']) ||
      manifest.version !== version || !validEntries(manifest.entries) || !fitsManifest(manifest) ||
      (expectedHead && (manifest.revision !== expectedHead.revision || manifest.hash !== expectedHead.hash ||
       (expectedHead.roomId !== undefined && expectedHead.roomId !== manifest.roomId) ||
       (expectedHead.sourceKey !== undefined && expectedHead.sourceKey !== sourceKey)))) return false;
    const {hash,signature,...unsigned}=manifest;
    return await pageContentHash(unsigned) === hash && await verifyPageProof(pageProof(manifest),sourceKey);
  } catch { return false; }
}
