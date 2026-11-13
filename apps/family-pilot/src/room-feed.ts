/** Ephemeral room feed. Peer identity is supplied by the authenticated link. */
export type ParentRef={kind:'text'|'match'|'clip'|'replay'|'image'|'audio'|'transcript'|'commentary';id:string;author?:string};
export type FeedEntry={id:string; author?:string; parent?:ParentRef; name:string; text:string; role:'host'|'viewer'; own:boolean; recipients:string[]; queued:string[]; accepted:string[]; notSent?:string[]; arrivedAtMs?:number};
const bytes=(s:string)=>new TextEncoder().encode(s).length;
const validParent=(v:any):v is ParentRef=>!!v&&typeof v==='object'&&!Array.isArray(v)&&['text','match','clip','replay','image','audio','transcript','commentary'].includes(v.kind)&&typeof v.id==='string'&&/^[A-Za-z0-9_:-]{1,180}$/.test(v.id)&&(v.kind==='text'?Object.keys(v).length===3&&typeof v.author==='string'&&/^[A-Za-z0-9_-]{16}$/.test(v.author):Object.keys(v).length===2);
export const parentKey=(v:ParentRef)=>JSON.stringify(v.kind==='text'?[v.kind,v.id,v.author]:[v.kind,v.id]);
const validId=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9-]{36}$/.test(s);
export function createRoomFeed(send:(peer:string,raw:string)=>boolean,changed:()=>void,now=()=>Date.now(),added?:(entry:FeedEntry)=>void) {
 const entries:FeedEntry[]=[],seen=new Set<string>(),seenOrder:string[]=[];
 const rate=new Map<string,{at:number;n:number}>();
 const allowed=(key:string)=>{const t=now(),r=rate.get(key);if(!r||t-r.at>=1000){if(!r&&rate.size>=32)rate.delete(rate.keys().next().value!);rate.set(key,{at:t,n:1});return true}return ++r.n<=10};
 const remember=(key:string)=>{seen.add(key);seenOrder.push(key);if(seenOrder.length>400)seen.delete(seenOrder.shift()!)};
 const notify=()=>{try{changed()}catch{/* An observer cannot undo accepted chat. */}};
 const add=(e:FeedEntry)=>{const arrival=now();if(Number.isFinite(arrival)&&Number.isFinite(new Date(arrival).getTime()))e.arrivedAtMs=arrival;entries.push(e);if(entries.length>200)entries.shift();try{added?.(e)}catch{/* An observer cannot undo accepted chat. */}notify()};
 return {
  entries,
  send(name:string,text:string,peers:string[],role:'host'|'viewer',parent?:ParentRef,author?:string){
   name=name.trim();text=text.trim();const ids=[...new Set(peers)].slice(0,7);
   if(!ids.length||!text||text.length>1000||name.length>40||parent&&!validParent(parent)||!allowed('local'))return false;
   const id=crypto.randomUUID(),raw=JSON.stringify(parent?{type:'reply',id,name,text,parent}:{type:'text',id,name,text});if(bytes(raw)>4096)return false;
   const sent=ids.filter(peer=>send(peer,raw));if(!sent.length)return false;
   add({id,name,text,role,author,...(parent?{parent}:{}),own:true,recipients:ids,queued:sent,accepted:[],...(sent.length<ids.length?{notSent:ids.filter(peer=>!sent.includes(peer))}:{})});return true;
  },
  receive(peer:string,role:'host'|'viewer',raw:string){
   if(typeof raw!=='string'||raw.length>4096||!allowed(peer)||bytes(raw)>4096)return;
   let m:any;try{m=JSON.parse(raw)}catch{return}if(!m||typeof m!=='object'||Array.isArray(m)||!validId(m.id))return;
   if(m.type==='ack'&&Object.keys(m).length===2){const e=entries.find(e=>e.own&&e.id===m.id);if(e&&e.queued.includes(peer)&&!e.accepted.includes(peer)){e.accepted.push(peer);if(e.notSent)e.notSent=e.notSent.filter(id=>id!==peer);notify();return true}return}
   if(!((m.type==='text'&&Object.keys(m).length===4)||(m.type==='reply'&&Object.keys(m).length===5&&validParent(m.parent)))||typeof m.name!=='string'||m.name.length>40||typeof m.text!=='string'||!m.text.trim()||m.text.length>1000)return;
   const key=peer+':'+m.id;if(seen.has(key))return;remember(key);add({id:m.id,name:m.name,text:m.text,role,author:peer,...(m.type==='reply'?{parent:m.parent}:{}),own:false,recipients:[],queued:[],accepted:[]});
   if(allowed('local'))send(peer,JSON.stringify({type:'ack',id:m.id}));
   return true;
  },
  markNotSent(peer:string,id:string){const e=entries.find(e=>e.own&&e.id===id);if(!e||!e.queued.includes(peer)||e.accepted.includes(peer)||e.notSent?.includes(peer))return;(e.notSent??=[]).push(peer);notify()},
  clear(){entries.length=0;seen.clear();seenOrder.length=0;rate.clear();notify()}
 };
}
