import {pageDirectoryKey,pageInboxKey,pageFollowersKey,listedPageId} from './page-directory-state.mjs';
import {createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import {readFileSync,writeFileSync,renameSync,unlinkSync,statSync} from 'node:fs';

// Single-process companion to the signaling snapshot. Include consumed nonces
// so a process restart during a challenge's one-minute life cannot replay it.
export function localPageStore(stateFile,secret) {
  const path=stateFile ? stateFile+'.pages' : null;
  const mac=data=>createHmac('sha256',secret).update('same-end-page-store/1\0').update(data).digest();
  const maxBytes=16*1024*1024;
  let rows=new Map();
  if (path) {
    try {
      if (statSync(path).size>maxBytes) throw Error('Local page store too large');
      const {data,tag}=JSON.parse(readFileSync(path,'utf8'));
      if (typeof data!=='string' || !/^[a-f0-9]{64}$/.test(tag) || !timingSafeEqual(mac(data),Buffer.from(tag,'hex'))) throw Error('Local page authentication failed');
      rows=new Map(JSON.parse(data));
    } catch (error) { if (error.code!=='ENOENT') throw error; }
  }
  return {
    get(key) { return rows.get(key); },
    pruneExpired() {
      for(const row of rows.values())if(row.expiresAtMs&&row.expiresAtMs<=Date.now())return this.transact([]);
    },
    listedPages() {return [...rows].filter(([key,row])=>listedPageId(key)&&row.data?.listing?.listed===true).map(([,row])=>row.data);},
    setDirectory(roomId,data,publication) {
      const key=pageDirectoryKey(roomId);
      const prior=rows.get(key),ops=[{key,expected:prior?.version,data}];
      const inboxKey=pageInboxKey(roomId),inbox=rows.get(inboxKey);
      if(inbox&&prior?.data.listingGeneration!==data.listingGeneration)
        ops.push({key:inboxKey,expected:inbox.version,remove:true});
      if(publication!==undefined){
        const key=pageFollowersKey(roomId),previous=rows.get(key);
        if(publication?.handles.length)ops.push({key,expected:previous?.version,data:publication,expiresAtMs:publication.expiresAtMs});
        else if(previous)ops.push({key,expected:previous.version,remove:true});
      }
      return this.transact(ops);
    },
    transact(ops) {
      if (ops.some(op=>rows.get(op.key)?.version!==op.expected)) return false;
      const next=new Map([...rows].filter(([,row])=>!row.expiresAtMs || row.expiresAtMs>Date.now()));
      for (const op of ops) {
        if(op.remove)next.delete(op.key);
        else if(!op.check)next.set(op.key,{version:(op.expected??0)+1,data:op.data,...(op.expiresAtMs?{expiresAtMs:op.expiresAtMs}:{})});
      }
      if (path) {
        const data=JSON.stringify([...next]), contents=JSON.stringify({data,tag:mac(data).toString('hex')});
        if (Buffer.byteLength(contents)>maxBytes) throw Error('Local page store too large');
        const tmp=path+'.'+randomBytes(12).toString('hex');
        try { writeFileSync(tmp,contents,{flag:'wx',mode:0o600,flush:true});renameSync(tmp,path); }
        catch (error) {try{unlinkSync(tmp)}catch{}throw error;}
      }
      rows=next;
      return true;
    }
  };
}
