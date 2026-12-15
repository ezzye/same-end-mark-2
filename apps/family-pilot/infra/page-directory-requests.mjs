import {pageDirectoryKey,pageInboxKey,offlinePage} from './page-directory-state.mjs';
import {standaloneRoomId} from '../room-storage-key.mjs';

const lifetime=24*60*60*1000;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

// Pending names and notes live in a bounded TTL item. Decisions stay in the
// host's transport epoch so an old approval cannot open a later one.
export function makePageRequestMutation({store,now=Date.now,readEpoch,commit,readTells}) {
 return async function mutatePageRequest(id,body,apply) {
  const {action}=body;
  if(!['request','status','review'].includes(action)||!standaloneRoomId(id))return false;
  const directoryKey=pageDirectoryKey(id),inboxKey=pageInboxKey(id);
  for(let attempt=0;attempt<8;attempt++){
   const listing=await store.get(directoryKey);
   if(!listing)return false;
   const record=listing.data;
   if(record.roomId!==id)throw Error('This room is not accepting requests');
   // A page kept off Home has no inbox. The room itself decides, and takes requests only from its owner's followers (ADR-122).
   if(!record.listing?.listed)return false;
   const [inbox,epoch]=await Promise.all([store.get(inboxKey),readEpoch(id)]);
   const at=now(),active=epoch?.data?.pageEpoch&&epoch.data.sourceKey===record.sourceKey&&epoch.data.expiresAtMs>at;
   const original=active?epoch.data:offlinePage(record);
   const kept=original.directoryRequests??[];
   const awaiting=(inbox?.data.requests??[]).filter(q=>q.listingGeneration===record.listingGeneration&&q.expiresAtMs>at);
   const requests=[...kept,...awaiting];
   if(action==='status'||(action==='review'&&!body.id)){
    const tells=action==='review'&&active&&readTells?await readTells(id,original,at):undefined;
    apply({...original,directoryRequests:requests,...(tells?{tells}:{})});
    return true;
   }
   const room={...original,directoryRequests:requests.map(q=>q.id===body.id?{...q}:q)};
   if(apply(room)===false)return true;
   const priorIds=new Set(kept.map(q=>q.id));
   const pending=[],epochRequests=[];
   for(const q of room.directoryRequests){
    // An invited guest already entered the live room. Keep their request with that room
    // when the owner withdraws or changes the Home listing during the handshake.
    if(!q.invited&&q.status==='pending'&&!priorIds.has(q.id))pending.push({...q,expiresAtMs:q.expiresAtMs??at+lifetime});
    else {
     const {expiresAtMs,...decision}=q;
     epochRequests.push(decision);
    }
   }
   const operations=[{key:directoryKey,expected:listing.version,check:true}];
   if(pending.length)operations.push({key:inboxKey,expected:inbox?.version,data:{requests:pending},expiresAtMs:Math.max(...pending.map(q=>q.expiresAtMs))});
   else if(inbox)operations.push({key:inboxKey,expected:inbox.version,remove:true});
   const update=active&&!same(original.directoryRequests??[],epochRequests);
   // A held-page grant depends on the member and publication read from this
   // epoch. Its write already conditions on that epoch's version.
   const requestedUntil=awaiting.find(q=>q.id===body.id)?.expiresAtMs??Infinity;
   if(update&&Math.min(original.expiresAtMs,requestedUntil)<=now())continue;
   if(await commit(epoch,update?{...original,directoryRequests:epochRequests}:null,operations))return true;
  }
  throw Error('The room has changed. Try again.');
 };
}
