// One tab-local bounded session identity. It is never included in the share URL.
const KEY='same-end-direct-viewer-session-v1';
export function directViewerSession(storage:Storage|undefined,roomId:string,random:()=>string):string {
 try {const value=JSON.parse(storage?.getItem(KEY)||'null');if(value?.roomId===roomId&&typeof value.key==='string'&&/^[A-Za-z0-9_-]{43}$/.test(value.key))return value.key;} catch {/* Storage can be unavailable. */}
 const key=random();try{storage?.setItem(KEY,JSON.stringify({roomId,key}));}catch{/* A fresh session can still join when capacity permits. */}return key;
}
export function clearDirectViewerSession(storage:Storage|undefined){try{storage?.removeItem(KEY)}catch{/* Storage may be unavailable. */}}
