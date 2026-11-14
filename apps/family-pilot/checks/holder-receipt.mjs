import {createHmac} from 'node:crypto';

// Raw peer identifiers and the per-run HMAC key never enter the receipt.
export function pseudonym(key, id) {
 if (!Buffer.isBuffer(key) || key.length < 32 || typeof id !== 'string' || !/^[A-Za-z0-9_-]{16}$/.test(id)) throw Error('Invalid peer evidence');
 return createHmac('sha256', key).update('same-end-holder-receipt-v1\0').update(id).digest('hex');
}
export function descriptorEvidence(value) {
 if (!value?.manifest || !Array.isArray(value.copy?.descriptors) || value.copy.descriptors.length > 97 || value.copy.truncated) throw Error('Incomplete descriptor evidence');
 const descriptor = d => {
  if (!['manifest','init','media'].includes(d.kind) || !/^[a-f0-9]{40}$/.test(d.infoHash) || !/^[a-f0-9]{64}$/.test(d.sha256)) throw Error('Invalid descriptor evidence');
  return {kind:d.kind, infoHash:d.infoHash, sha256:d.sha256};
 };
 if (!/^[a-f0-9]{40}$/.test(value.manifest.infoHash) || !/^[a-f0-9]{64}$/.test(value.manifest.sha256)) throw Error('Invalid manifest evidence');
 return {manifest:{infoHash:value.manifest.infoHash,sha256:value.manifest.sha256}, descriptors:value.copy.descriptors.map(descriptor), complete:value.copy.complete===true||value.copy.indexed===true};
}
export function pieceEvidence(wire) {
 if (!Array.isArray(wire?.errors) || wire.errors.length || !Array.isArray(wire.events)) throw Error('Wire evidence unavailable');
 const pieces=wire.events.filter(e=>e.phase==='newcomer'&&e.type==='piece');
 if (pieces.length>512) throw Error('Piece evidence exceeds limit');
 return pieces.map(e=>{
  if (!/^[a-f0-9]{40}$/.test(e.hash) || !Number.isSafeInteger(e.length) || e.length<=0 || !Number.isSafeInteger(e.phaseElapsedMs) || e.phaseElapsedMs<0) throw Error('Invalid piece evidence');
  return {infoHash:e.hash,bytes:e.length,elapsedMs:e.phaseElapsedMs};
 });
}
