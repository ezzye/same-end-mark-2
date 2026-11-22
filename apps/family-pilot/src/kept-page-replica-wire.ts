import type {ObjectDescriptor} from './contracts';
export {PAGE_MANIFEST_LIMIT_BYTES as MANIFEST_LIMIT} from '../page-manifest.mjs';
export const CHUNK=256*1024, LIMIT=32*1024*1024;
export type Target={kind:'manifest'|'post'|'asset';key:string};
const enc=new TextEncoder(), prefix=enc.encode('same-end-kept-object/1\n');
export function seal(bytes:Uint8Array,scope:string){
  const mark=enc.encode(scope+'\n'),out=new Uint8Array(prefix.length+mark.length+bytes.length);
  out.set(prefix);out.set(mark,prefix.length);out.set(bytes,prefix.length+mark.length);return out;
}
export function unseal(bytes:Uint8Array,scope:string){
  const header=seal(new Uint8Array(),scope);
  if(bytes.length<=header.length||!header.every((b,i)=>b===bytes[i]))throw Error('Wrong kept object');
  return bytes.subarray(header.length);
}
export function chunkScope(roomId:string,head:string,target:Target,index:number){
  return JSON.stringify([roomId,head,target.kind,target.key,index]);
}
export function validTarget(t:unknown):t is Target{
  if(!t||typeof t!=='object')return false;
  const target=t as Target;
  return typeof target.key==='string' && (target.kind==='manifest'?target.key==='':target.kind==='asset'?/^[0-9a-f]{64}$/.test(target.key):
    target.kind==='post' && /^[!-~]{1,192}$/.test(target.key));
}
export function validDescriptor(d:ObjectDescriptor,index:number){
  return d && d.track==='muxed'&&d.kind==='init'&&d.sequence===index&&d.durationMs===0&&d.mediaStartMs===0&&
    d.mime==='application/octet-stream'&&d.codecConfigId==='kept/1'&&Number.isSafeInteger(d.lengthBytes)&&
    d.lengthBytes>0&&d.lengthBytes<=CHUNK+1024&&/^[0-9a-f]{40}$/.test(d.infoHash)&&/^[0-9a-f]{64}$/.test(d.sha256);
}
