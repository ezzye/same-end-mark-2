// Complete local source closure of owned browser, resource guard and guidance monitor.
// Paths are relative to apps/family-pilot, as used by gate input inventories.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
export const OWNED_RESOURCE_INPUTS=Object.freeze([
 'checks/owned-resource-inputs.mjs','checks/owned-resource-browser.mjs','checks/owned-guidance-gate.mjs',
 'checks/profile-handoff.mjs','checks/adoption-gate.mjs','checks/adoption-os-probe.mjs','checks/secure-receipt.mjs',
 'checks/resource-baseline.mjs','checks/retained-receipt.mjs','checks/retained-flush.mjs','checks/profile-session-seams.mjs',
 'checks/owned-browser.mjs','checks/owned-browser-safety.mjs','checks/owned-runtime-census.mjs',
 'checks/owned-process-native.c','checks/owned-process-native-state.mjs','checks/owned-process-memory.c','checks/owned-process-memory.mjs',
 'checks/owned-combined-native.c','checks/owned-combined-native.mjs','checks/owned-combined-validation.mjs','checks/owned-resource-transaction.mjs','checks/owned-persist-observation.mjs',
 'checks/owned-memory-admission.mjs','checks/audio-now-memory-diagnostics.mjs','checks/owned-lifecycle-fence.mjs','checks/guidance-monitor.mjs','checks/invite-census-settle.mjs'
]);
export async function fingerprintOwnedResourceInputs(read=readFile){return Object.fromEntries(await Promise.all(OWNED_RESOURCE_INPUTS.map(async path=>[path,createHash('sha256').update(await read(path)).digest('hex')])))}
export function sameOwnedResourceInputs(a,b){return !!a&&!!b&&Object.keys(a).length===OWNED_RESOURCE_INPUTS.length&&Object.keys(b).length===OWNED_RESOURCE_INPUTS.length&&OWNED_RESOURCE_INPUTS.every(path=>typeof a[path]==='string'&&/^[a-f0-9]{64}$/.test(a[path])&&a[path]===b[path])}
