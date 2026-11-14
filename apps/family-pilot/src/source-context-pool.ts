/** Bounds attached historical transports independently of active publishers.
 * A dormant context remains owned by the caller, including all its content. */
export function createSourceContextPool<T>(limit:number, hooks:{attach:(item:T)=>void;detach:(item:T)=>void;canDetach:(item:T)=>boolean}){
 const attached=new Set<T>(),active=new Set<T>();
 function trim(){for(;;){const histories=[...attached].filter(x=>!active.has(x));if(histories.length<=limit)return;const victim=histories.find(hooks.canDetach);if(!victim)return;hooks.detach(victim);attached.delete(victim)}}
 function acquire(item:T){
  if(attached.has(item))return true;
  if(!active.has(item))for(;;){const histories=[...attached].filter(x=>!active.has(x));if(histories.length<limit)break;const victim=histories.find(hooks.canDetach);if(!victim)return false;hooks.detach(victim);attached.delete(victim)}
  hooks.attach(item);attached.add(item);return true;
 }
 return {
  acquire,
  isAttached:(item:T)=>attached.has(item),
  setActive(items:Iterable<T>){active.clear();for(const item of items)active.add(item);trim()},
  trim,
  attached:()=>[...attached],
  remove(item:T){if(attached.delete(item))hooks.detach(item);active.delete(item)},
  detachAll(){for(const item of attached)hooks.detach(item);attached.clear()},
  clear(){for(const item of attached)hooks.detach(item);attached.clear();active.clear()}
 };
}
