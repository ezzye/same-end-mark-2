// One immutable startup snapshot; these bounds do not change hard resource limits.
/** @typedef {{version:1, videoTargetSeconds:number, audioTargetSeconds:number, imageTargetSeconds:number, imageProbeMs:number, audioProbeMs:number, videoProbeMs:number}} DeliverySettings */
/** @type {Readonly<DeliverySettings>} */
export const DEFAULT_DELIVERY_POLICY=Object.freeze({version:1,videoTargetSeconds:180,audioTargetSeconds:180,imageTargetSeconds:60,imageProbeMs:30000,audioProbeMs:60000,videoProbeMs:120000});
const ranges={videoTargetSeconds:[30,300],audioTargetSeconds:[30,300],imageTargetSeconds:[10,120],imageProbeMs:[30000,600000],audioProbeMs:[60000,600000],videoProbeMs:[120000,600000]};
/** Invalid or unsupported settings fall back atomically. @param {unknown} value @returns {Readonly<DeliverySettings>} */
export function deliverySettings(value){
 try {
  if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))return DEFAULT_DELIVERY_POLICY;
  const keys=Object.keys(DEFAULT_DELIVERY_POLICY), descriptors=Object.getOwnPropertyDescriptors(value);
  if(Reflect.ownKeys(descriptors).length!==keys.length||keys.some(k=>!Object.hasOwn(descriptors,k)||!Object.hasOwn(descriptors[k],'value')||!descriptors[k].enumerable))return DEFAULT_DELIVERY_POLICY;
  const copy=Object.fromEntries(keys.map(k=>[k,descriptors[k].value]));if(copy.version!==1)return DEFAULT_DELIVERY_POLICY;
  for(const [k,[min,max]] of Object.entries(ranges))if(!Number.isSafeInteger(copy[k])||copy[k]<min||copy[k]>max)return DEFAULT_DELIVERY_POLICY;
  if(copy.imageTargetSeconds>copy.videoTargetSeconds||copy.imageProbeMs>copy.audioProbeMs||copy.audioProbeMs>copy.videoProbeMs)return DEFAULT_DELIVERY_POLICY;
  return Object.freeze(/** @type {DeliverySettings} */ (copy));
 }catch{return DEFAULT_DELIVERY_POLICY}
}
/** @param {unknown} raw @returns {Readonly<DeliverySettings>} */
export function deliverySettingsFromJson(raw){if(typeof raw!=='string'||raw.length>2048)return DEFAULT_DELIVERY_POLICY;try{return deliverySettings(JSON.parse(raw))}catch{return DEFAULT_DELIVERY_POLICY}}
