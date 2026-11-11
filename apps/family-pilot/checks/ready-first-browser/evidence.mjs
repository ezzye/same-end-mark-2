// A transfer must have advanced under the same slot and generation, and the
// hash must be one of the objects authenticated against the played asset.
export function selectedTransferProgress(before,after,opens,verifiedHashes){
 if(!before||!after||!opens||!Array.isArray(verifiedHashes)||!verifiedHashes.length)return false;
 return Object.entries(opens).some(([key,hash])=>/^[0-9]+\/[01]\/[0-9]+$/.test(key)&&verifiedHashes.includes(hash)&&Number.isSafeInteger(before[key])&&before[key]>0&&Number.isSafeInteger(after[key])&&after[key]-before[key]>=1024);
}
