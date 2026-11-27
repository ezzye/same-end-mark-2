import {ed25519} from '@noble/curves/ed25519.js';
import canonicalize from 'canonicalize';
import {b64,unb64,verifySourceSignature} from './authority';
import {validEditorChat,validParent,type EditorChatUse,type FeedEntry,type ParentRef} from './room-feed';

// Membership bindings arrive only over this room's authenticated coordinator
// connection. Envelopes cannot nominate their own verification key.
const BINDING_PAGE_SIZE=64;
type Binding={peerId:string;role:'host'|'viewer';key:string;issuedAtMs:number};
export type MemberHistoryEnvelope={type:'member-post/1';roomId:string;author:string;id:string;name:string;text:string;role:'host'|'viewer';parent:ParentRef|null;editor?:EditorChatUse;issuedAtMs:number;expiresAtMs:number;signature:string};
const peer=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{16}$/.test(x);
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
const exact=(v:any,keys:string[])=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const encode=(v:unknown)=>new TextEncoder().encode(canonicalize(v)||'');
const ref=(e:Pick<MemberHistoryEnvelope,'author'|'id'>)=>`text:${e.author}:${e.id}`;
type StoredMember={raw:string;entry:MemberHistoryEnvelope};
const parentRef=(record:StoredMember|undefined)=>{
 const parent=record?.entry.parent;
 return parent?.kind==='text'?`text:${parent.author}:${parent.id}`:undefined;
};
export function createMemberHistory(o:{roomId:string;selfId:string;role:'host'|'viewer';expiresAtMs:number;current:()=>boolean;send:(peer:string,raw:string)=>boolean;peers:()=>string[];selected:()=>string|undefined;canRelay:()=>boolean;deliver:(e:FeedEntry)=>boolean;persist:(raw:string)=>void;persistPin:(ref:string)=>void;sync:()=>void;now?:()=>number}) {
 const now=o.now??Date.now,secret=crypto.getRandomValues(new Uint8Array(32)),key=b64(ed25519.getPublicKey(secret));
 let revision=-1,bound=false,closed=false,lastSync=0,restoreTimer:ReturnType<typeof setTimeout>|undefined;const bindings=new Map<string,Binding>(),records=new Map<string,StoredMember>(),pendingHistorical=new Map<string,StoredMember>(),pins=new Set<string>(),rates=new Map<string,{at:number;n:number}>();
 let writingCache:MemberHistoryEnvelope[]|undefined;
 let assembling:{revision:number;pages:Map<number,Binding[]>}|undefined;
 const live=()=>!closed&&o.current()&&now()<o.expiresAtMs;
 const postFields=['type','roomId','author','id','name','text','role','parent','issuedAtMs','expiresAtMs','signature'];
 const envelopeShape=(v:any):v is MemberHistoryEnvelope=>{
  const editor=Object.hasOwn(v??{},'editor');
  if(!live()||!exact(v,editor?[...postFields,'editor']:postFields)||v.type!=='member-post/1'||v.roomId!==o.roomId||!peer(v.author)||!uuid(v.id)||typeof v.name!=='string'||v.name.length>40||typeof v.text!=='string'||!v.text.trim()||v.text.length>1000||!['host','viewer'].includes(v.role)||!(v.parent===null||validParent(v.parent))||!Number.isSafeInteger(v.issuedAtMs)||!Number.isSafeInteger(v.expiresAtMs)||v.expiresAtMs!==o.expiresAtMs||v.issuedAtMs>now()+60000||v.issuedAtMs>=v.expiresAtMs||v.expiresAtMs<=now()||typeof v.signature!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(v.signature))return false;
  return !editor||validEditorChat(v.editor,v.role,v.parent);
 };
 const verified=(v:MemberHistoryEnvelope)=>{
  const binding=bindings.get(v.author);if(!binding||binding.role!==v.role||v.issuedAtMs<binding.issuedAtMs-60000)return false;
  const {signature,...unsigned}=v;return verifySourceSignature(signature,encode(unsigned),binding.key);
 };
 const valid=(v:unknown):v is MemberHistoryEnvelope=>envelopeShape(v)&&verified(v);
 function read(raw:string){
  try{
   if(new TextEncoder().encode(raw).length>4096)return;
   const entry=JSON.parse(raw);
   if(valid(entry))return {raw,entry};
  }catch{/* Invalid retained post. */}
 }
 function rememberVerified(record:StoredMember,persist=true){
  const id=ref(record.entry),old=records.get(id);
  if(old)return old.raw===record.raw;
  records.set(id,record);writingCache=undefined;trim();if(persist)o.persist(record.raw);return true;
 }
 function remember(raw:string,persist=true){const record=read(raw);return !!record&&rememberVerified(record,persist)}
 function deliver(entry:MemberHistoryEnvelope){
  const {id,issuedAtMs,author,name,text,role,parent,editor}=entry;
  return o.deliver({id,issuedAtMs,author,name,text,role,...(parent?{parent}:{}),...(editor?{editor}:{}),own:false,recipients:[],queued:[],accepted:[]});
 }
 function syncIfNeeded(){
  const time=now();
  if(time-lastSync>=1100){lastSync=time;o.sync()}
 }
 function acceptHistorical(record:StoredMember){
  const known=records.get(ref(record.entry));
  if(known)return known.raw===record.raw;
  if(!bound||!bindings.has(record.entry.author)){
   pendingHistorical.set(record.raw,record);
   if(pendingHistorical.size>40)pendingHistorical.delete(pendingHistorical.keys().next().value!);
   syncIfNeeded();return false;
  }
  return verified(record.entry)&&deliver(record.entry)&&rememberVerified(record);
 }
 function chronologicalRecords(){
  return [...records.values()].sort((a,b)=>a.entry.issuedAtMs-b.entry.issuedAtMs);
 }
 function trim(){
  if(records.size<=40)return;
  const keep=new Set(pins);
  for(const id of pins){
   const parent=parentRef(records.get(id));
   if(parent)keep.add(parent);
  }
  for(const record of chronologicalRecords()){
   const id=ref(record.entry);
   if(!keep.has(id)){records.delete(id);writingCache=undefined;}
   if(records.size<=40)break;
  }
 }
 function request(peerId:string){const selected=o.selected();if(live()&&peer(peerId))o.send(peerId,JSON.stringify({type:'member-history-request/1',selected:typeof selected==='string'&&selected.startsWith('text:')?selected:null}))}
 return {
  key,
  isReady(){return live()&&bound},
  snapshot(m:any){
   if(!live()||m?.roomId!==o.roomId||m.expiresAtMs!==o.expiresAtMs||!Number.isSafeInteger(m.revision)||m.revision<Math.max(revision,assembling?.revision??-1)||!Array.isArray(m.records)||m.records.length>BINDING_PAGE_SIZE)return false;
   const paged=m.type==='member-bindings-page';
   if(paged){
    const pages=Math.ceil(m.revision/BINDING_PAGE_SIZE);
    if(!exact(m,['type','roomId','expiresAtMs','revision','records','page','pages'])||pages<2||m.pages!==pages||!Number.isSafeInteger(m.page)||m.page<1||m.page>pages||m.records.length!==Math.min(BINDING_PAGE_SIZE,m.revision-(m.page-1)*BINDING_PAGE_SIZE))return false;
   }else if(m.type!=='member-bindings'||!exact(m,['type','roomId','expiresAtMs','revision','records'])||m.revision!==m.records.length)return false;
   for(const b of m.records){
    if(!exact(b,['peerId','role','key','issuedAtMs'])||!peer(b.peerId)||!['host','viewer'].includes(b.role)||typeof b.key!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(b.key)||!Number.isSafeInteger(b.issuedAtMs)||b.issuedAtMs>=o.expiresAtMs)return false;
    const old=bindings.get(b.peerId);
    if(old&&JSON.stringify(old)!==JSON.stringify(b))return false;
   }
   let received:Binding[]=m.records;
   if(paged){
    const state=assembling&&assembling.revision===m.revision?assembling:{revision:m.revision,pages:new Map<number,Binding[]>()};
    assembling=state;
    const previous=state.pages.get(m.page);
    if(previous&&JSON.stringify(previous)!==JSON.stringify(received)){assembling=undefined;return false;}
    state.pages.set(m.page,received);
    if(state.pages.size!==m.pages)return false;
    received=[...state.pages.values()].flat();
   }
   assembling=undefined;
   const next=new Map(received.map(b=>[b.peerId,b]));
   if(next.size!==m.revision)return false;
   for(const id of bindings.keys())if(!next.has(id))return false;
   bindings.clear();for(const [id,b] of next)bindings.set(id,b);revision=m.revision;
   bound=bindings.get(o.selfId)?.key===key&&bindings.get(o.selfId)?.role===o.role;
   if(bound)for(const [raw,record] of pendingHistorical){
    if(!bindings.has(record.entry.author))continue;
    pendingHistorical.delete(raw);
    if(envelopeShape(record.entry))acceptHistorical(record);
   }
   for(const p of o.peers())request(p);return true;
  },
  create(entry:FeedEntry){if(!live()||!bound||entry.author!==o.selfId)return undefined;const unsigned={type:'member-post/1' as const,roomId:o.roomId,author:o.selfId,id:entry.id,name:entry.name,text:entry.text,role:o.role,parent:entry.parent??null,...(entry.editor?{editor:entry.editor}:{}),issuedAtMs:now(),expiresAtMs:o.expiresAtMs};const raw=JSON.stringify({...unsigned,signature:b64(ed25519.sign(encode(unsigned),secret))});entry.issuedAtMs=unsigned.issuedAtMs;return raw},
  remember,
  ready(peerId:string){request(peerId)},
  retry(peerId:string){const ids:string[]=[];if(!live()||!peer(peerId))return ids;for(const {entry,raw} of chronologicalRecords().slice(-8)){if(entry.author===o.selfId&&o.send(peerId,raw))ids.push(entry.id)}return ids},
  canSend(raw:string){if(!live())return false;try{const m=JSON.parse(raw);if(m.type==='member-post/1')return valid(m)&&(m.author===o.selfId||o.canRelay());return ['member-history-request/1','member-history-pin/1','member-history-ready/1'].includes(m.type)}catch{return false}},
  pin(id:string,announce=false,persist=true){const record=records.get(id);if(!record)return false;pins.delete(id);pins.add(id);while(pins.size>8)pins.delete(pins.values().next().value!);trim();if(persist)o.persistPin(id);if(announce&&record.entry.author===o.selfId)for(const peerId of o.peers()){o.send(peerId,record.raw);o.send(peerId,JSON.stringify({type:'member-history-pin/1',ref:id}))}return true},
  has(id:string){return live()&&records.has(id)},
  pins(){return [...pins]},
  notifyRestored(current:()=>boolean=()=>true){if(restoreTimer!==undefined)clearTimeout(restoreTimer);restoreTimer=setTimeout(()=>{restoreTimer=undefined;if(live()&&current())for(const p of o.peers()){if(!live()||!current())return;o.send(p,JSON.stringify({type:'member-history-ready/1'}))}},1200)},
  retained(){return [...records.values()].map(record=>record.raw)},
  writingRecords():readonly MemberHistoryEnvelope[]{
   if(!live()||!bound)return [];
   return writingCache??=[...records.values()].map(record=>record.entry);
  },
  restoreHistorical(entry:unknown){
   if(!envelopeShape(entry))return false;
   const raw=JSON.stringify(entry);
   if(new TextEncoder().encode(raw).length>4096)return false;
   return acceptHistorical({raw,entry});
  },
  receive(sender:string,raw:string){if(typeof raw!=='string'||raw.length>4096||new TextEncoder().encode(raw).length>4096)return false;let m:any;try{m=JSON.parse(raw)}catch{return false}if(m?.type==='member-history-request/1'){
    if(!live()||!peer(sender)||!exact(m,['type','selected'])||!(m.selected===null||typeof m.selected==='string'&&/^text:[A-Za-z0-9_-]{16}:[a-f0-9-]{36}$/.test(m.selected)))return true;
    const t=now(),rate=rates.get(sender);
    if(rate&&t-rate.at<1000)return true;
    rates.set(sender,{at:t,n:1});
    while(rates.size>8)rates.delete(rates.keys().next().value!);
    const permitted=(record:StoredMember)=>o.canRelay()||record.entry.author===o.selfId;
    const selected=records.get(m.selected);
    const thread:StoredMember[]=[];
    if(selected&&permitted(selected)){
     this.pin(m.selected);
     const parentId=parentRef(selected);
     const parent=parentId&&records.get(parentId);
     // Send context first so a selected reply can appear in its thread on arrival.
     if(parent&&parent!==selected&&permitted(parent))thread.push(parent);
     thread.push(selected);
    }
    const recent=chronologicalRecords().filter(permitted).slice(-8)
     .filter(raw=>!thread.includes(raw)).slice(-(9-thread.length));
    for(const {raw:wire} of [...thread,...recent])o.send(sender,wire);
    return true;
   }
   if(m?.type==='member-history-ready/1'){if(live()&&peer(sender)&&exact(m,['type'])){const t=now(),k='r:'+sender,prior=rates.get(k);if(!prior||t-prior.at>=1000){rates.set(k,{at:t,n:1});while(rates.size>16)rates.delete(rates.keys().next().value!);request(sender)}}return true}
   if(m?.type==='member-history-pin/1'){if(live()&&peer(sender)&&exact(m,['type','ref'])&&typeof m.ref==='string'&&m.ref.startsWith(`text:${sender}:`))this.pin(m.ref);return true}
   if(m?.type!=='member-post/1')return false;
   if(!live()||!peer(sender))return true;const t=now(),bucket=rates.get('v:'+sender);if(bucket&&t-bucket.at<1000){if(++bucket.n>12)return true}else rates.set('v:'+sender,{at:t,n:1});while(rates.size>16)rates.delete(rates.keys().next().value!);if(!bindings.has(m.author)){syncIfNeeded();return true}if(!valid(m))return true;const old=records.get(ref(m));if(old&&old.raw!==raw)return true;if(!deliver(m)||!rememberVerified({entry:m,raw}))return true;if(sender===m.author)o.send(sender,JSON.stringify({type:'ack',id:m.id}));return true;
  },
  restore(raw:string){const record=read(raw);if(record&&rememberVerified(record,false))deliver(record.entry)},
  close(){closed=true;if(restoreTimer!==undefined)clearTimeout(restoreTimer);secret.fill(0);assembling=undefined;bindings.clear();records.clear();pendingHistorical.clear();writingCache=undefined;pins.clear();rates.clear()}
 };
}
