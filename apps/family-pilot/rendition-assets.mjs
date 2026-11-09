// Public executable code metadata only. This is never a programme media route.
export const RENDITION_WORKER_VERSION='small-video-worker/1';
export function renditionWorkerAsset(value){
 try{
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.getPrototypeOf(value)!==Object.prototype)return;
  const fields=Object.getOwnPropertyDescriptors(value),keys=['version','path','bytes','sha256','mime'];
  if(Reflect.ownKeys(fields).length!==keys.length||keys.some(k=>!Object.hasOwn(fields,k)||!Object.hasOwn(fields[k],'value')||!fields[k].enumerable))return;
  const v=Object.fromEntries(keys.map(k=>[k,fields[k].value]));
  if(v.version!==RENDITION_WORKER_VERSION||typeof v.sha256!=='string'||!/^[a-f0-9]{64}$/.test(v.sha256)||
    v.path!==`/rendition/small-video-${v.sha256.slice(0,16)}.js`||!Number.isSafeInteger(v.bytes)||v.bytes<1||v.bytes>2*1024*1024||v.mime!=='text/javascript; charset=utf-8')return;
  return Object.freeze(v);
 }catch{return}
}
