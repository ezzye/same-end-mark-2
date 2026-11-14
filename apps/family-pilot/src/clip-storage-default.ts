const KEY='same-end.temporary-original-clips.v1';
type PreferenceStore=Pick<Storage,'getItem'|'setItem'>;
/** Only the on/off choice is saved, never a room ID, invitation or media. */
export function createClipStoragePreference(getStore:()=>PreferenceStore|undefined=()=>{try{return globalThis.localStorage}catch{return undefined}}){
 let store:PreferenceStore|undefined,desired=true,persistent=false;
 try{store=getStore();if(store){const value=store.getItem(KEY);if(value==='off')desired=false;else if(value==='on')desired=true;persistent=true}}catch{store=undefined}
 return {get desired(){return desired},get persistent(){return persistent},set(value:boolean){desired=value;try{if(!store)throw Error('Preference unavailable');store.setItem(KEY,value?'on':'off');persistent=true}catch{persistent=false}}};
}
type View={checked:boolean;deleting:boolean;retry:boolean;message:string};
type Ports={enabled:()=>boolean;busy:()=>boolean;enable:()=>Promise<void>;remove:(roomId:string,sourceKey:string)=>Promise<void>;beforeRemove:()=>void;needsRetry?:()=>boolean;failureReason?:()=>string|undefined;show:(view:View)=>void};
type Binding={roomId:string;sourceKey:string;current:()=>boolean};
/** One page owner. Async callbacks never mutate a later room's UI or storage. */
export function createClipStorageDefault(ports:Ports,preference=createClipStoragePreference(),timers:{set:typeof setTimeout;clear:typeof clearTimeout}={set:(fn,ms)=>setTimeout(fn,ms),clear:id=>clearTimeout(id)}){
 let binding:Binding|undefined,epoch=0,deleting=false,waits=0,timer:ReturnType<typeof setTimeout>|undefined,attempting=false;
 const storageFailure=()=>ports.failureReason?.()==='blocked'?'Saved post and audio storage is blocked by another tab. Close other Same End tabs, then use Retry.':'Complete video copies can be saved. Post context and partial progress storage is unavailable. Try again when storage is available.';
 const note=()=>preference.persistent?'':' Your choice is remembered only while this page is open.';
 const show=(checked:boolean,message:string,retry=false)=>ports.show({checked,deleting,retry,message});
 const active=(b:Binding,v:number)=>binding===b&&epoch===v&&b.current();
 function clearTimer(){if(timer!==undefined)timers.clear(timer);timer=undefined}
 function schedule(b:Binding,v:number){if(timer!==undefined)return;if(++waits>120){if(active(b,v))show(true,'Temporary clip storage is busy. Try again when it is available.'+note(),true);return}timer=timers.set(()=>{timer=undefined;void start(b,v)},500)}
 async function start(b:Binding,v:number){
  if(!active(b,v)||!preference.desired)return;
  if(deleting||attempting||ports.busy()){show(true,'Waiting to prepare temporary clip copies…');schedule(b,v);return}
  if(ports.enabled()&&!ports.needsRetry?.()){show(true,'Temporary clip copies are on. Complete original and smaller videos and verified audio made or downloaded here can be saved. Saved incomplete download progress is eligible for reuse for up to five minutes. Expired data is removed during later storage cleanup; unsaved parts restart. The browser may remove saved copies.'+note());return}
  attempting=true;show(true,'Checking temporary clip storage…');
  try{await ports.enable();if(active(b,v)&&preference.desired){if(ports.enabled()){const retry=ports.needsRetry?.()===true;show(true,retry?storageFailure()+note():'Temporary clip copies are on. Complete original and smaller videos and verified audio made or downloaded here can be saved. Saved incomplete download progress is eligible for reuse for up to five minutes. Expired data is removed during later storage cleanup; unsaved parts restart. The browser may remove saved copies.'+note(),retry)}else show(true,'Temporary clip storage unavailable. Clips use memory only. Try again when it is available.'+note(),true)}}
  catch{if(active(b,v)&&preference.desired)show(true,ports.enabled()?storageFailure()+note():'Temporary clip storage unavailable. Clips use memory only. Try again when it is available.'+note(),true)}
  finally{attempting=false;if(binding&&binding!==b&&preference.desired)schedule(binding,epoch)}
 }
 async function remove(b:Binding,v:number){
  deleting=true;try{ports.beforeRemove()}catch{/* Still attempt scoped deletion. */}show(false,'Deleting this room’s temporary clip copies…');
  let message='Temporary clip copies deleted. Storage is off; other participants may still have copies.';
  try{await ports.remove(b.roomId,b.sourceKey)}catch{message='Could not delete temporary clip copies. Try again when storage is available.'}
  finally{deleting=false;if(active(b,v))show(false,message+note());else if(binding){if(preference.desired)schedule(binding,epoch);else if(binding.current())show(false,'Temporary clip copies are off. Clips use memory only.'+note())}}
 }
 return {
  attach(b:Binding){clearTimer();waits=0;binding=b;const v=++epoch;if(!preference.desired){show(false,'Temporary clip copies are off. Clips use memory only.'+note());return}void start(b,v)},
  detach(){clearTimer();binding=undefined;epoch++},
  choose(value:boolean){const b=binding;if(!b||!b.current()||deleting)return;preference.set(value);clearTimer();waits=0;const v=++epoch;if(value){void start(b,v);return}void remove(b,v)},
  delete(){const b=binding;if(!b||!b.current()||deleting)return;preference.set(false);clearTimer();const v=++epoch;void remove(b,v)},
  retry(){const b=binding;if(!b||!b.current()||!preference.desired||deleting||attempting||ports.busy()||(ports.enabled()&&!ports.needsRetry?.()))return;clearTimer();waits=0;const v=++epoch;void start(b,v)},
  external(message:string,retryable=false){const b=binding;if(!b||!b.current()||deleting)return;const retry=preference.desired&&!attempting&&(retryable||!ports.enabled());show(preference.desired,retry?message+' Try again when storage is available.':message,retry)},
 };
}
