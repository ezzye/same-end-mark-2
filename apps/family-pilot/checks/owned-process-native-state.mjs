// Test-only strict macOS kinfo_proc identity policy; native backend supplies selected records.
export function validateNativeSnapshot(value){
  if(!value||value.schema!==1||!Number.isSafeInteger(value.recordSize)||value.recordSize<=0||!Array.isArray(value.records))throw Error('invalid native snapshot');
  const seen=new Set();for(const r of value.records){
    if(!r||!Number.isSafeInteger(r.pid)||r.pid<1||seen.has(r.pid)||!Number.isSafeInteger(r.ppid)||r.ppid<0||!Number.isSafeInteger(r.uid)||r.uid<0||!Number.isSafeInteger(r.status)||r.status<1||r.status>5||!Number.isSafeInteger(r.startSec)||r.startSec<=0||!Number.isSafeInteger(r.startUsec)||r.startUsec<0||r.startUsec>=1000000||!['updater','other','unknown'].includes(r.role))throw Error('invalid native process record');seen.add(r.pid);
  }return value.records;
}
export function reconcileNative({known,records,rootPid,exists}){
  const byPid=new Map(records.map(r=>[r.pid,r]));if(byPid.size!==records.length)throw Error('duplicate native PID');
  const next=new Map([...known].map(([id,x])=>[id,{...x}])),present=[],zombies=[];
  const mismatch=(reason,old,current)=>{const e=Error(reason);e.identity={old:{...old},current:{...current}};throw e};
  const absent=id=>{if(byPid.has(id))return false;return !exists(id)};
  if(!next.has(rootPid)){const r=byPid.get(rootPid);if(!r||r.status===5)throw Error('owned root identity unavailable');next.set(rootPid,{...r,updaterTainted:r.role==='updater',zombie:false});present.push({...next.get(rootPid)});}
  for(const [id,old] of known){
    const r=byPid.get(id);if(!r){if(exists(id))throw Error('present PID absent from native snapshot');continue;}
    if(r.uid!==old.uid||r.startSec!==old.startSec||r.startUsec!==old.startUsec)mismatch('native process identity changed',old,r);
    const zombie=r.status===5;if(old.zombie&&!zombie)mismatch('zombie process resurrected',old,r);
    if(zombie&&id!==rootPid&&!known.has(old.ppid))mismatch('zombie parent not owned',old,r);
    if(r.ppid!==old.ppid){const parent=known.get(old.ppid);if(r.ppid!==1||!parent||!absent(parent.pid))mismatch('unverified process reparent',old,r);}
    const item={...old,status:r.status,role:r.role,updaterTainted:old.updaterTainted||r.role==='updater',zombie:old.zombie||zombie};
    if(zombie&&!old.zombie)zombies.push({pid:id,ppid:r.ppid,uid:r.uid,startSec:r.startSec,startUsec:r.startUsec,status:r.status,updaterTainted:item.updaterTainted});
    next.set(id,item);present.push({...item,ppid:r.ppid});
  }
  const trusted=new Set(present.map(r=>r.pid));
  const timeAtOrAfter=(child,parent)=>child.startSec>parent.startSec||(child.startSec===parent.startSec&&child.startUsec>=parent.startUsec);
  const rejectDiscovery=(message,child,parent)=>{const e=Error(message);e.identity={candidate:{...child},parent:parent?{...parent}:null};throw e};
  for(let changed=true;changed;){changed=false;for(const r of records){if(next.has(r.pid)||!trusted.has(r.ppid))continue;
    const parentRecord=byPid.get(r.ppid),parentOwner=next.get(r.ppid);
    if(!parentRecord||!parentOwner||parentOwner.zombie||parentRecord.status===5||parentRecord.uid!==r.uid||!timeAtOrAfter(r,parentRecord))rejectDiscovery(r.status===5?'unverified newly observed zombie':'unverified newly observed child',r,parentRecord);
    const zombie=r.status===5;
    const item={...r,updaterTainted:r.role==='updater',zombie,adoption:{parentPid:r.ppid,parentUid:parentRecord.uid,parentStartSec:parentRecord.startSec,parentStartUsec:parentRecord.startUsec,kind:zombie?'verified-parent-zombie':'verified-parent-child'}};
    next.set(r.pid,item);trusted.add(r.pid);present.push({...item});
    if(zombie)zombies.push({pid:r.pid,ppid:r.ppid,uid:r.uid,startSec:r.startSec,startUsec:r.startUsec,status:r.status,updaterTainted:item.updaterTainted,adoption:{...item.adoption}});
    changed=true;
  }}
  if(!next.has(rootPid))throw Error('owned root identity unavailable');return {known:next,present,zombies};
}
export function readBeforeDeadline(deadline,read,now=Date.now){const left=deadline-now();if(left<=0)throw Error('observed-process-exit timeout');const result=read(Math.max(1,Math.min(1000,left)));if(now()>=deadline)throw Error('observed-process-exit timeout');return result;}
