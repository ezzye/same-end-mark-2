// A fsynced pending record precedes memory commit. A pending record alone is
// never a completed ownership/resource qualification after a process crash.
import * as nativeFs from 'node:fs/promises';
import {dirname} from 'node:path';
const check=signal=>{if(signal?.aborted)throw Error('combined receipt aborted')};
export async function publishPendingReceipt({receipt,temp,data,signal,fs=nativeFs}){
 check(signal);
 if(data?.passed!==false||data?.measurementCommit?.resourceAccepted!==false||!['pending','failed-attempt-recorded'].includes(data?.measurementCommit?.status))throw Error('unaccepted pending or failed-attempt receipt required');
 let file,dir;
 try{
  file=await fs.open(temp,'wx',0o600);await file.writeFile(JSON.stringify(data,null,2)+'\n');await file.sync();await file.close();file=null;
  check(signal);await fs.rename(temp,receipt);
  dir=await fs.open(dirname(receipt),'r');await dir.sync();await dir.close();dir=null;
  check(signal);
 }finally{if(file)await file.close();if(dir)await dir.close();await fs.rm(temp,{force:true})}
}
