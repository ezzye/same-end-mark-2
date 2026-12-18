/**
 * Keeps this screen on while its owner is in a room, when they asked for that. A phone's browser stops a page
 * soon after the screen goes off, so this is how a phone without the app goes on keeping a room: on screen, on a charger.
 */
type Sentinel={release():Promise<void>;addEventListener(type:'release',listener:()=>void):void};
type Locks={request(type:'screen'):Promise<Sentinel>};
type Store=Pick<Storage,'getItem'|'setItem'>;
const KEY='same-end.stay-awake.v1';

export function createScreenAwake(o:{
  box:HTMLInputElement;row:HTMLElement;status:HTMLElement;inRoom:()=>boolean;
  /** False where it is not wanted, as in the Android app, which keeps a room with the screen off. */
  offered?:boolean;locks?:Locks;visible?:()=>boolean;store?:()=>Store|undefined;
}){
  const locks=o.locks??(globalThis.navigator as Navigator&{wakeLock?:Locks}|undefined)?.wakeLock;
  const store=o.store??(()=>{try{return globalThis.localStorage}catch{return undefined}});
  const visible=o.visible??(()=>globalThis.document?.visibilityState!=='hidden');
  const offered=o.offered!==false&&!!locks;
  let wanted=false,held:Sentinel|undefined,asking=false,failed=false;
  try{wanted=offered&&store()?.getItem(KEY)==='on'}catch{wanted=false}
  o.row.hidden=!offered;o.box.checked=wanted;
  const say=(words:string)=>{if(o.status.textContent!==words)o.status.textContent=words};
  async function sync(){
    if(!offered)return;
    const need=wanted&&o.inRoom()&&visible();
    if(!need){
      failed=false;
      const old=held;
      held=undefined;
      say(wanted?'The screen can stay on while you are in a room and Same End is visible.':'');
      if(old)await old.release().catch(()=>{});
      return;
    }
    if(held||asking)return;
    asking=true;failed=false;
    try{
      const lock=await locks!.request('screen');
      if(!wanted||!o.inRoom()||!visible()){
        await lock.release().catch(()=>{});
        return;
      }
      held=lock;
      lock.addEventListener('release',()=>{
        if(held!==lock)return;
        held=undefined;failed=true;
        say('The browser released the screen. Turn the setting off and on to try again.');
      });
      say('The screen is staying on while Same End is visible.');
    }catch{
      if(wanted&&o.inRoom()&&visible()){
        failed=true;
        say('This browser would not keep the screen on. A low battery setting can prevent it.');
      }
    }
    finally{asking=false}
  }
  o.box.onchange=()=>{
    wanted=o.box.checked;
    try{store()?.setItem(KEY,wanted?'on':'off')}catch{/* The choice lasts while this page is open. */}
    void sync();
  };
  globalThis.document?.addEventListener?.('visibilitychange',()=>void sync());
  return {sync,holding:()=>!!held,failed:()=>failed};
}
