import canonicalize from 'canonicalize';
import {b64, verifySourceSignature} from './authority';
import {validateHeadV2, validateHeadTransitionV2} from '../protocol-v2.mjs';
import type {LiveHeadV2} from './contracts-v2';
const encode=(value: unknown)=>new TextEncoder().encode(canonicalize(value)||'');
// Structural validation and the UTF-8 envelope limit run before making an owned copy.
function snapshot(input: unknown, roomId: string, sourceKey: string): LiveHeadV2 {
  validateHeadV2(input,roomId,sourceKey);
  const copy: unknown=JSON.parse(JSON.stringify(input));
  return validateHeadV2(copy,roomId,sourceKey);
}
function freeze<T>(value: T): T {
  if(value && typeof value==='object') {
    for(const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
export async function signHeadV2(unsigned: Omit<LiveHeadV2,'signature'>, privateKey: CryptoKey): Promise<LiveHeadV2> {
  const head=snapshot({...unsigned,signature:'A'.repeat(86)},unsigned.roomId,unsigned.sourceKey);
  const {signature: _placeholder,...ownedUnsigned}=head;
  head.signature=b64(new Uint8Array(await crypto.subtle.sign('Ed25519',privateKey,encode(ownedUnsigned))));
  validateHeadV2(head,head.roomId,head.sourceKey);
  return freeze(head);
}
export async function verifyHeadV2(input: unknown, roomId: string, sourceKey: string, previous?: LiveHeadV2): Promise<LiveHeadV2> {
  const head=snapshot(input,roomId,sourceKey);
  const {signature,...unsigned}=head;
  if(!verifySourceSignature(signature,encode(unsigned),sourceKey))throw Error('Source signature rejected');
  validateHeadTransitionV2(head,previous);
  return freeze(head);
}
