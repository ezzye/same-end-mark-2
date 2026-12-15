import {invitationWithToken} from './invitation-session';
import {roomInvitationLimit,shortenPageLink} from './public-room-link';

type Room = {generation:number; id:string; role:'host'|'viewer'; oneUse:boolean};
type OwnerRoom = {room:Room; template:string; ready:string; pending?:Promise<void>; limit?:unknown};
type Outcome = 'sent'|'busy'|'ready'|'unavailable'|'cancelled';
export type InvitationHandoff = (deliver:(href:string,isCurrent:()=>boolean)=>void|Promise<void>)=>Promise<Outcome>;

export function createRoomInvitations(options:{
 current:()=>Room|undefined;
 newOwnerToken:(room:Room)=>Promise<string>;
 memberLink:(room:Room)=>Promise<string>;
 renderStandby:(href:string)=>void;
 /** One of the owner's one-use invitations has just been handed to someone. `link` is the full link, not the short one. */
 handedOver?:(link:string,room:Room,fromRoomControls:boolean)=>void;
 busy:(value:boolean)=>void;
}) {
 let owner:OwnerRoom|undefined;
 let sending:Room|undefined;
 const same=(a?:Room,b?:Room)=>!!a&&!!b&&a.generation===b.generation&&a.id===b.id&&a.role===b.role;
 const current=(room:Room)=>same(room,options.current());
 function render() {
  options.renderStandby(owner&&current(owner.room)?shortenPageLink(owner.ready):'');
  options.busy(same(sending,options.current()));
 }
 function refresh(state:OwnerRoom) {
  if(!state.room.oneUse||state.ready||!current(state.room))return;
  state.pending??=(async()=>{
   try{
    const token=await options.newOwnerToken(state.room);
    if(owner!==state||!current(state.room))return;
    state.limit=undefined;
    state.ready=invitationWithToken(state.template,token);
    render();
   }catch(error){
    // Keep the invitation blank and let the next action retry.
    state.limit=roomInvitationLimit(error)?error:undefined;
   }
  })().finally(()=>{state.pending=undefined});
  return state.pending;
 }
 function open(template:string,unused:boolean) {
  const room=options.current();
  if(!room||room.role!=='host')return;
  owner={room,template,ready:unused||!room.oneUse?template:''};
  render();
  void refresh(owner);
 }
 async function handoff(deliver:(href:string,stillInRoom:()=>boolean)=>void|Promise<void>,needsGesture=false,fromRoomControls=false):Promise<Outcome> {
  const room=options.current();
  if(!room)return 'unavailable';
  if(same(sending,room))return 'busy';
  sending=room;
  render();
  try{
   const state=room.role==='host'&&owner&&same(owner.room,room)?owner:undefined;
   if(state&&!state.ready) {
    await refresh(state);
    if(!current(room)||owner!==state)return 'cancelled';
    if(state.limit)throw state.limit;
    if(!state.ready)return 'unavailable';
    // Do not ask a browser to open a share sheet after waiting for the network.
    if(needsGesture)return 'ready';
   }
   const href=state?shortenPageLink(state.ready):room.role==='viewer'?await options.memberLink(room):'';
   if(!current(room)||state&&owner!==state)return 'cancelled';
   if(!href)return 'unavailable';
   if(state?.room.oneUse) {
    const handed=state.ready;
    // Reserve before giving any surface the link. Clipboard fallbacks and messaging targets can also expose it.
    state.ready='';
    try{options.handedOver?.(handed,room,fromRoomControls);}catch{/* Naming the invitation never stops it being sent. */}
    render();
    void refresh(state);
   }
   await deliver(href,()=>current(room));
   return current(room)?'sent':'cancelled';
  }finally{
   if(sending===room){sending=undefined;render();}
  }
 }
 return {open,handoff,clear(){owner=undefined;sending=undefined;render();}};
}
