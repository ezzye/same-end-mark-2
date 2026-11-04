import {ed25519} from '@noble/curves/ed25519.js';
const b64=bytes=>btoa(String.fromCharCode(...bytes)).replace(/=+$/,'').replace(/\+/g,'-').replace(/\//g,'_');
const unb64=text=>Uint8Array.from(atob(text.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
export function verifySourceSignature(
  signature,
  message,
  sourceKey,
) {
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
