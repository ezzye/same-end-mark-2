// Ephemeral, room-scoped offers only. Never store object bytes or content metadata.
export const holderHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const holderInventoryValid = m => m && Object.keys(m).length===2 && m.type==='holder-inventory' && Array.isArray(m.hashes) && m.hashes.length<=64 && m.hashes.every(holderHash) && new Set(m.hashes).size===m.hashes.length;
export const holderLookupValid = m => m && Object.keys(m).length===2 && m.type==='holder-lookup' && holderHash(m.hash);
export function replaceHolderInventory(member, hashes, now) {
 if (!(member.role==='host'||member.forwarding)) return false;
 if (!hashes.length&&!(member.holderHashes?.length||member.holderHookHasOffers)) return false;
 // Empty inventory always withdraws promptly, even within the update window.
 if (hashes.length && member.holderInventoryAt!==undefined && now-member.holderInventoryAt<1000) return false;
 member.holderInventoryAt=now;
 member.holderHashes=hashes;
 member.holderExpiresAt=now+30000;
 return true;
}
export function holderLookupAllowed(member, now) {
 if (member.holderLookupWindow===undefined || now-member.holderLookupWindow>=1000 || now<member.holderLookupWindow) {member.holderLookupWindow=now;member.holderLookupCount=0;}
 if (member.holderLookupCount>=8) return false;
 member.holderLookupCount++;
 return true;
}
export function findHolders(members, callerId, hash, now) {
 return [...members].filter(m=>m.id!==callerId && m.ready!==false && (m.role==='host'||m.forwarding) && m.holderExpiresAt>now && m.holderHashes?.includes(hash)).map(m=>m.id);
}
