import {createHash,randomBytes} from 'node:crypto';
const digest=s=>createHash('sha256').update(s).digest('hex');
const text=(s,n)=>typeof s==='string'&&s.trim().length>0&&s.length<=n&&!/[\x00-\x1f\x7f]/.test(s);
const members=r=>r.members instanceof Map?[...r.members.values()]:Object.values(r.members);
const active=(r,now)=>r&&r.started&&r.expiresAtMs>now&&members(r).some(m=>m.role==='host'&&(m.ready!==false));
export const approvedViewer=(room,token)=>typeof token==='string'&&token.length===43&&(room.directoryRequests||[]).some(r=>r.status==='approved'&&r.tokenHash===digest(token));
// Only this explicit projection is public. Never expose source keys, tokens or requests.
export function makeRoomDirectory({list,mutate,hostAuthorised,now=Date.now,maxPeers=8}){
 return async function directory(method,body={}){
  try{
   if(method==='GET')return {status:200,data:{rooms:(await list()).filter(r=>active(r,now())&&r.listing?.listed).map(r=>({roomId:r.roomId,title:r.listing.title,description:r.listing.description,host:r.listing.host,participants:members(r).filter(m=>m.ready!==false).length,capacity:maxPeers,expiresAtMs:r.expiresAtMs}))}};
   if(method!=='POST'||!body||typeof body!=='object'||Array.isArray(body)||typeof body.roomId!=='string')return {status:400,data:{error:'Invalid directory request'}};
   let result;
   await mutate(body.roomId,r=>{
    if(!active(r,now()))throw Error('This room is no longer available');
    const host=hostAuthorised(r,body.hostToken);
    r.directoryRequests ||= [];
    if(body.action==='listing'){
     if(!host)throw Error('Host approval required');
     if(typeof body.listed!=='boolean'||body.listed&&(!text(body.title,80)||!text(body.description,400)||!text(body.host,60)))throw Error('Add a title, description and host name');
     r.listing=body.listed?{listed:true,title:body.title.trim(),description:body.description.trim(),host:body.host.trim()}:{listed:false};result={saved:true};
    }else if(body.action==='request'){
     if(!r.listing?.listed)throw Error('This room is not accepting requests');
     if(!text(body.name,60)||typeof body.message!=='string'||body.message.length>300||/[\x00-\x1f\x7f]/.test(body.message))throw Error('Enter your name and a short message');
     if(r.directoryRequests.length>=24)throw Error('This room has reached its request limit');
     if(members(r).length>=maxPeers)throw Error('This room is full');
     const token=randomBytes(32).toString('base64url'),id=randomBytes(12).toString('base64url');
     r.directoryRequests.push({id,tokenHash:digest(token),name:body.name.trim(),message:body.message.trim(),status:'pending'});result={id,token,status:'pending'};
    }else if(body.action==='status'){
     const request=r.directoryRequests.find(q=>q.id===body.id&&typeof body.token==='string'&&body.token.length===43&&q.tokenHash===digest(body.token));
     if(!request)throw Error('Request unavailable');result={status:request.status,...(request.status==='approved'?{sourceKey:r.sourceKey,profile:r.profile}:{})};
    }else if(body.action==='review'){
     if(!host)throw Error('Host approval required');
     if(body.id){const request=r.directoryRequests.find(q=>q.id===body.id);if(!request||!['approved','declined'].includes(body.decision)||request.status!=='pending')throw Error('Request unavailable');request.status=body.decision;}
     result={requests:r.directoryRequests.map(({tokenHash,...q})=>q)};
    }else throw Error('Unknown directory action');
   });
   return {status:200,data:result};
  }catch(e){return {status:400,data:{error:e.message||'Room unavailable'}};}
 };
}
