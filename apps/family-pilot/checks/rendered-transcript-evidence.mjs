import {createHash} from 'node:crypto';
import {validateTranscript} from '../transcript-contract.mjs';
const digest=s=>createHash('sha256').update(s).digest('hex');
const key=(text,label)=>digest(JSON.stringify([text,label]));
const label=e=>`Automatic · audio ${(e.startMs/1000).toFixed(1)}–${(e.endMs/1000).toFixed(1)}s`;
// A bounded run-long registry keeps ambiguity decisions after the hot cache evicts.
export function createRenderedTranscriptEvidence({roomId,sourceKey,maxIds=32000,hotLimit=200}){
 if(!roomId||!sourceKey)throw Error('Missing transcript scope');const byId=new Map(),byKey=new Map(),hot=new Map(),credited=new Map();let rejected=0,overflow=false,ambiguous=0;
 return {
  wire(raw,role){try{const e=validateTranscript(typeof raw==='string'?JSON.parse(raw):raw,roomId,sourceKey);if(!['host','desktop-forwarder','phone-context'].includes(role))throw Error('Unknown role');if(e.revision!==0)return false;const k=key(e.text,label(e));const old=byId.get(e.id);if(old&&(old.key!==k||old.endMs!==e.endMs))throw Error('Conflicting ID');if(!old){if(byId.size>=maxIds){overflow=true;return false}byId.set(e.id,{key:k,endMs:e.endMs});const prior=byKey.get(k);if(prior===undefined)byKey.set(k,e.id);else if(prior!==e.id&&prior!==null){byKey.set(k,null);ambiguous++}}let roles=hot.get(e.id);if(!roles){roles=new Set();hot.set(e.id,roles)}roles.add(role);if(hot.size>hotLimit)hot.delete(hot.keys().next().value);return true}catch{rejected++;return false}},
  rows(role,rows){let maxEnd=0;const done=credited.get(role)||new Set();credited.set(role,done);for(const row of rows){if(typeof row?.text!=='string'||typeof row?.label!=='string')continue;const id=byKey.get(key(row.text,row.label)),entry=byId.get(id);if(!id||!entry||!hot.get(id)?.has(role)||done.has(id))continue;done.add(id);maxEnd=Math.max(maxEnd,entry.endMs)}return maxEnd},
  stats(){return {registered:byId.size,ambiguous,rejected,overflow,scope:'rendered-content correlation, no DOMID exposed'}}
 };
}
