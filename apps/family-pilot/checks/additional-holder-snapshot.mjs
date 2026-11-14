import assert from 'node:assert/strict';
import {descriptorEvidence} from './holder-receipt.mjs';

// This predicate runs in the page. It must return a value, not a Promise:
// Playwright polls the immediate return value of waitForFunction.
export function committedDiskSnapshot(id) {
 const read = window.sameEndPilotTest?.additionalClipStorage;
 if (typeof read !== 'function') return false;
 const snapshot = read(id);
 const disk = snapshot?.copy?.disk;
 if (snapshot?.committed !== true || !snapshot.copy?.manifest || !disk || disk.truncated ||
     !(disk.complete === true || disk.indexed === true) ||
     !Array.isArray(disk.descriptors) || disk.descriptors.length > 97 ||
     !disk.descriptors.some(d => d?.kind === 'media')) return false;
 return snapshot;
}

export async function waitForCommittedDiskEvidence(page, id, timeout) {
 const handle = await page.waitForFunction(committedDiskSnapshot, id, {timeout});
 try {
  const snapshot = await handle.jsonValue();
  const evidence = descriptorEvidence({manifest:snapshot?.copy?.manifest, copy:snapshot?.copy?.disk});
  assert(evidence.complete);
  return evidence;
 } finally {
  await handle.dispose();
 }
}
