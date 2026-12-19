// Reports to the site owner, and the site owner's switch (ADR-124).
// A report names a room, and perhaps a person and a post. It never carries content, and nothing identifies who sent it.
// The switch records which rooms are off Home or closed and which person keys are refused. The coordinator consults
// that record; it cannot remove anything from a person's own device.
import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {footballInbox} from './football-feedback.mjs';

const DAY_MS=86_400_000;
const SITE='SITE', REPORTS='REPORTS', ALERT='REPORT-ALERT';
const reportKey=id=>'REPORT#'+id;
const reportId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{12}$/.test(id);
export const REPORT_LIMITS={kept:100,perRoom:10,roomless:20,keptMs:30*DAY_MS,note:300,alertEveryMs:10*60_000,rooms:200,keys:200};
export const REPORT_REASONS=['child','threat','sexual','hate','illegal','other'];
const REPORT_KINDS=['room','post','person'];
const text=(value,limit)=>typeof value==='string'&&value.length<=limit&&!/[\x00-\x1f\x7f]/.test(value);
const personKey=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{43}$/.test(value);
const roomIdShape=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{8,64}$/.test(value);
const postId=value=>typeof value==='string'&&/^[A-Za-z0-9_.:-]{1,80}$/.test(value);
const digest=value=>createHash('sha256').update(String(value)).digest();

/**
 * `ownerKey` is the site owner's secret (43 or more URL-safe characters). Without it the switch is off.
 * `alert` tells the site owner a report is waiting; it is given the reason only, and is called at most once in ten minutes.
 */
export function makeSiteSafety({notes,read,now=Date.now,ownerKey,alert}={}){
 if(!notes)return;
 const tips=footballInbox({notes,ownerKey,now});
 const ownerHash=typeof ownerKey==='string'&&/^[A-Za-z0-9_-]{43,128}$/.test(ownerKey)?digest(ownerKey):undefined;
 const owner=key=>!!ownerHash&&typeof key==='string'&&key.length<=128&&timingSafeEqual(digest(key),ownerHash);
 let cached,cachedAt=-Infinity;
 const shape=data=>({rooms:{...data?.rooms},keys:{...data?.keys}});
 function remember(item,at){
  // An in-flight read cannot replace a newer write in this coordinator.
  if(!cached||(item?.version??0)>=(cached.version??0)){
   cached={version:item?.version,site:shape(item?.data)};
   cachedAt=at;
  }
  return cached;
 }
 /** Read at most every fifteen seconds for directory discovery. Admission reads it fresh. */
 async function snapshot(fresh=false){
  const at=now();
  if(!fresh&&cached&&at-cachedAt<15_000)return cached;
  return remember(await notes.get(SITE),at);
 }
 const state=async fresh=>(await snapshot(fresh)).site;
 const roomOff=(site,roomId)=>Object.hasOwn(site.rooms,roomId);
 const roomClosed=(site,roomId)=>roomOff(site,roomId)&&site.rooms[roomId].closed===true;
 const refused=(site,person)=>personKey(person)&&Object.hasOwn(site.keys,person);

 async function changeSite(update){
  for(let attempt=0;attempt<5;attempt++){
   const item=await notes.get(SITE),data=update(shape(item?.data));
   if(await notes.transact([{key:SITE,expected:item?.version,data,durable:true}])){
    remember({version:(item?.version??0)+1,data},now());
    return;
   }
  }
  throw Error('The site is busy. Try again.');
 }
 const current=data=>(Array.isArray(data?.reports)?data.reports:[]).filter(report=>report.at+REPORT_LIMITS.keptMs>now());
 async function changeReports(id,report){
  for(let attempt=0;attempt<5;attempt++){
   const index=await notes.get(REPORTS);
   const entries=current(index?.data);
   let operation,reports;
   if(report){
    const roomless=report.roomId==='';
    const group=digest(roomless?'person:'+report.person:'room:'+report.roomId).toString('base64url');
    if(entries.length>=REPORT_LIMITS.kept||(roomless&&entries.filter(kept=>kept.roomless).length>=REPORT_LIMITS.roomless)||
     entries.filter(kept=>kept.group===group).length>=REPORT_LIMITS.perRoom)
     throw Error('Reports for this room are already with the site owner. Use the contact address on the About page to add more.');
    reports=[...entries,{id,at:report.at,group,roomless}];
    operation={key:reportKey(id),expected:undefined,data:report,expiresAtMs:report.at+REPORT_LIMITS.keptMs};
   }else{
    if(!entries.some(entry=>entry.id===id))return;
    const previous=await notes.get(reportKey(id));
    if(previous)operation={key:reportKey(id),expected:previous.version,remove:true};
    reports=entries.filter(entry=>entry.id!==id);
   }
   const expiresAtMs=now()+REPORT_LIMITS.keptMs;
   // Retain an empty index so a dismissal and a concurrent submission cannot reuse the same version.
   if(await notes.transact([{key:REPORTS,expected:index?.version,data:{reports},expiresAtMs},...(operation?[operation]:[])]))return;
  }
  throw Error('The site is busy. Try again.');
 }
 async function ownerReports(){
  const index=await notes.get(REPORTS),reports=[];
  const entries=current(index?.data);
  for(let offset=0;offset<entries.length;offset+=16){
   const batch=await Promise.all(entries.slice(offset,offset+16).map(async entry=>(await notes.get(reportKey(entry.id)))?.data));
   reports.push(...batch.filter(report=>report&&report.at+REPORT_LIMITS.keptMs>now()));
  }
  return reports.sort((a,b)=>b.at-a.at);
 }
 async function reserveAlert(){
  for(let attempt=0;attempt<5;attempt++){
   const prior=await notes.get(ALERT),at=now();
   if(prior?.data.nextAt>at)return false;
   const nextAt=at+REPORT_LIMITS.alertEveryMs;
   if(await notes.transact([{key:ALERT,expected:prior?.version,data:{nextAt},expiresAtMs:nextAt}]))return true;
  }
  return false;
 }
 const view=site=>({
  rooms:Object.entries(site.rooms).map(([roomId,row])=>({roomId,...row})).sort((a,b)=>b.at-a.at),
  keys:Object.entries(site.keys).map(([person,row])=>({person,...row})).sort((a,b)=>b.at-a.at)});

 return {
  /** True when the owner's secret is set, so the owner page can work. */
  hasOwner:!!ownerHash,
  tips,
  state,
  roomOff,
  roomClosed,
  refused,
  async closed(roomId){return roomClosed(await state(true),roomId)},
  /** Bind room admission to the switch version so a concurrent closure cancels the write. */
  async admissionCondition(roomId){
   const {version,site}=await snapshot(true);
   return roomClosed(site,roomId)?null:{key:SITE,expected:version,check:true};
  },

  async report(body={}){
   // A person can be reported from a list of people, with no room to name.
   const roomless=body?.kind==='person'&&body.roomId===undefined;
   if(!body||!REPORT_KINDS.includes(body.kind)||!REPORT_REASONS.includes(body.reason)||(!roomless&&!roomIdShape(body.roomId))||
      (body.person!==undefined&&!personKey(body.person))||(body.name!==undefined&&!text(body.name,40))||
      (body.post!==undefined&&!postId(body.post))||(body.note!==undefined&&!text(body.note,REPORT_LIMITS.note))||
      (body.kind==='person'&&!body.person&&!body.name?.trim())||(body.kind==='post'&&!body.post))throw Error('Choose a reason and try again');
   const room=roomless?{}:await read(body.roomId).catch(()=>null);
   if(!room)throw Error('That room is no longer here. Use the contact address on the About page.');
   const roomOwner=room.listing?.person??room.followers?.person??room.directoryPerson;
   const name=body.name?.trim(),note=body.note?.trim();
   const report={id:randomBytes(9).toString('base64url'),at:now(),kind:body.kind,reason:body.reason,roomId:body.roomId??'',
    title:String(room.listing?.title??room.roomTitle?.name??'').slice(0,80),host:String(room.listing?.host??room.followers?.host??'').slice(0,60),
    ...(personKey(roomOwner)?{owner:roomOwner}:{}),
    ...(body.person?{person:body.person}:{}),...(name?{name}:{}),...(body.kind==='post'?{post:body.post}:{}),
    ...(note?{note}:{})};
   await changeReports(report.id,report);
   if(alert&&await reserveAlert().catch(()=>false)){
    await Promise.resolve().then(()=>alert({reason:report.reason})).catch(()=>{});
   }
   return {status:200,data:{sent:true}};
  },

  async owner(body){
   if(!owner(body?.ownerKey))throw Error('That key is not the site owner\'s');
   if(body.action==='owner-room'){
    if(!roomIdShape(body.roomId)||typeof body.off!=='boolean'||(body.closed!==undefined&&typeof body.closed!=='boolean')||(body.title!==undefined&&!text(body.title,80)))throw Error('Invalid owner request');
    await changeSite(site=>{
     if(!body.off&&!body.closed)delete site.rooms[body.roomId];
     else{
      if(!roomOff(site,body.roomId)&&Object.keys(site.rooms).length>=REPORT_LIMITS.rooms)throw Error('Too many rooms are held off. Allow some again first.');
      site.rooms[body.roomId]={at:now(),...(body.closed?{closed:true}:{}),...(body.title?{title:body.title}:site.rooms[body.roomId]?.title?{title:site.rooms[body.roomId].title}:{})};
     }
     return site;
    });
   }else if(body.action==='owner-key'){
    if(!personKey(body.person)||typeof body.refused!=='boolean'||(body.name!==undefined&&!text(body.name,40)))throw Error('Invalid owner request');
    await changeSite(site=>{
     if(!body.refused)delete site.keys[body.person];
     else{
      if(!refused(site,body.person)&&Object.keys(site.keys).length>=REPORT_LIMITS.keys)throw Error('Too many keys are refused. Allow some again first.');
      site.keys[body.person]={at:now(),...(body.name?{name:body.name}:{})};
     }
     return site;
    });
   }else if(body.action==='owner-dismiss'){
    if(!reportId(body.id))throw Error('Invalid owner request');
    await changeReports(body.id);
   }else if(body.action==='owner-football-dismiss'&&tips){
    await tips.dismiss(body.id);
   }else if(body.action!=='owner-reports')throw Error('Invalid owner request');
   const [reports,site,football]=await Promise.all([ownerReports(),state(true),tips?.read().catch(()=>undefined)]);
   return {status:200,data:{reports,...view(site),...(football?.length?{football}:{})}};
  },
 };
}
