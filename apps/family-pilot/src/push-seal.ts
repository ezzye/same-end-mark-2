import {b64, unb64} from './b64url';

/** Where a browser's push service delivers to, and the keys only that browser can decrypt with. */
export type PushAddress = {endpoint:string; p256dh:string; auth:string};

const text = (words:string) => new TextEncoder().encode(words);
const join = (...parts:Uint8Array[]) => {
  const whole = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let at = 0;
  for (const part of parts) { whole.set(part, at); at += part.length; }
  return whole;
};
const curve = {name:'ECDH', namedCurve:'P-256'} as const;

export function isPushAddress(value:unknown):value is PushAddress {
  const address = value as PushAddress;
  if (!address || typeof address !== 'object' || typeof address.endpoint !== 'string' || address.endpoint.length > 700 ||
      typeof address.p256dh !== 'string' || !/^[A-Za-z0-9_-]{87}$/.test(address.p256dh) ||
      typeof address.auth !== 'string' || !/^[A-Za-z0-9_-]{22}$/.test(address.auth)) return false;
  try { return /^https?:$/.test(new URL(address.endpoint).protocol); } catch { return false; }
}

async function derive(salt:Uint8Array, secret:Uint8Array, info:Uint8Array, bytes:number) {
  const key = await crypto.subtle.importKey('raw', secret as BufferSource, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({name:'HKDF', hash:'SHA-256', salt:salt as BufferSource, info:info as BufferSource}, key, bytes * 8));
}

/**
 * Encrypts one message so that only the browser holding the address's keys can read it: Message Encryption for Web
 * Push, RFC 8291, in a single aes128gcm record. The coordinator and the push service pass on bytes they cannot open.
 * `once` and `salt` are given only by the check that reproduces the RFC's own example.
 */
export async function sealPush(address:PushAddress, message:Uint8Array, fixed?:{once:CryptoKeyPair; salt:Uint8Array}):Promise<string|undefined> {
  if (!isPushAddress(address) || message.length > 600) return;
  try {
    const theirs = unb64(address.p256dh);
    const once = fixed?.once ?? await crypto.subtle.generateKey(curve, false, ['deriveBits']) as CryptoKeyPair;
    const mine = new Uint8Array(await crypto.subtle.exportKey('raw', once.publicKey));
    const shared = new Uint8Array(await crypto.subtle.deriveBits(
      {name:'ECDH', public:await crypto.subtle.importKey('raw', theirs, curve, false, [])}, once.privateKey, 256));
    const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
    const input = await derive(unb64(address.auth), shared, join(text('WebPush: info\0'), theirs, mine), 32);
    const key = await crypto.subtle.importKey('raw', await derive(salt, input, text('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
    const nonce = await derive(salt, input, text('Content-Encoding: nonce\0'), 12);
    // One record: the message, then the byte that marks the last record.
    const sealed = new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM', iv:nonce}, key, join(message, new Uint8Array([2]))));
    return b64(join(salt, new Uint8Array([0, 0, 16, 0, mine.length]), mine, sealed));
  } catch { /* This address cannot be written to. */ }
}
