// Installed only in the Editor viewer context before app code. The app's native
// object-URL behaviour is unchanged; unavailable/oversize entries fail closed.
export function installEditorBlobRegistry() {
  const maximumBytes=16*1024*1024,maximumEntries=16,entries=new Map();
  const create=URL.createObjectURL,revoke=URL.revokeObjectURL;
  let total=0;
  URL.createObjectURL=function(value){
    const url=Reflect.apply(create,this,[value]);
    if(value instanceof Blob&&value.size>0&&value.size<=maximumBytes&&entries.size<maximumEntries&&total+value.size<=maximumBytes){entries.set(url,value);total+=value.size}
    return url;
  };
  URL.revokeObjectURL=function(url){
    const blob=entries.get(String(url));if(blob){entries.delete(String(url));total-=blob.size}
    return Reflect.apply(revoke,this,[url]);
  };
  Object.defineProperty(window,'editorBlobRegistry',{value:Object.freeze({
    get(url){const blob=entries.get(url);if(!blob)throw Error('editor object URL unavailable or revoked');return blob},
    isActive(url,blob){return entries.get(url)===blob}
  }),configurable:false});
  addEventListener('pagehide',()=>{entries.clear();total=0},{once:true});
}
