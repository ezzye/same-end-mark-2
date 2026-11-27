import {POST_LIMIT} from './post-text';
/** Peer identity for live entries is supplied by the authenticated link. */
export type ParentRef={kind:'text'|'match'|'clip'|'replay'|'image'|'audio'|'transcript'|'commentary';id:string;author?:string};
export type EditorChatUse='question'|'answer';
export const validEditorChat=(use:unknown,role:unknown,parent:unknown):use is EditorChatUse=>
 use==='question'?role==='host'&&parent==null:use==='answer'&&role==='viewer'&&validParent(parent)&&parent.kind==='text';
export type FeedEntry={id:string; author?:string; parent?:ParentRef; editor?:EditorChatUse; name:string; text:string; role:'host'|'viewer'; own:boolean; recipients:string[]; queued:string[]; accepted:string[]; notSent?:string[]; issuedAtMs?:number; arrivedAtMs?:number};
const bytes=(s:string)=>new TextEncoder().encode(s).length;
export const validParent=(v:any):v is ParentRef=>!!v&&typeof v==='object'&&!Array.isArray(v)&&['text','match','clip','replay','image','audio','transcript','commentary'].includes(v.kind)&&typeof v.id==='string'&&/^[A-Za-z0-9_:-]{1,180}$/.test(v.id)&&(v.kind==='text'?Object.keys(v).length===3&&typeof v.author==='string'&&/^[A-Za-z0-9_-]{16}$/.test(v.author):Object.keys(v).length===2);
export const parentKey=(v:ParentRef)=>JSON.stringify(v.kind==='text'?[v.kind,v.id,v.author]:[v.kind,v.id]);
const validId=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9-]{36}$/.test(s);
export function createRoomFeed(send:(peer:string,raw:string)=>boolean,changed:()=>void,now=()=>Date.now(),added?:(entry:FeedEntry)=>void) {
 const entries:FeedEntry[]=[],seen=new Set<string>(),seenOrder:string[]=[],restored=new WeakSet<FeedEntry>();
 const originals=new WeakSet<FeedEntry>(),signedOriginals=new WeakSet<FeedEntry>(),attempted=new WeakMap<FeedEntry,Set<string>>();
 let signer:((entry:FeedEntry)=>string|undefined)|undefined,committed:((raw:string)=>void)|undefined,requireSignature=false,nameRequired=false;
 const rate=new Map<string,{at:number;n:number}>();
 const allowed=(key:string)=>{const t=now(),r=rate.get(key);if(!r||t-r.at>=1000){if(!r&&rate.size>=32)rate.delete(rate.keys().next().value!);rate.set(key,{at:t,n:1});return true}return ++r.n<=10};
 const remember=(key:string)=>{seen.add(key);seenOrder.push(key);if(seenOrder.length>400)seen.delete(seenOrder.shift()!)};
 const replayState=(e:FeedEntry,self:string):'ordinary'|'eligible'|'older'|'identity'=>{if(!originals.has(e)||!e.own||!entries.includes(e))return 'ordinary';if(e.author!==self)return 'identity';if(!entries.filter(x=>originals.has(x)&&x.own&&x.author===self).slice(-8).includes(e))return 'older';return 'eligible'};
 const notify=()=>{try{changed()}catch{/* An observer cannot undo accepted chat. */}};
 const add=(e:FeedEntry)=>{const arrival=now();if(Number.isFinite(arrival)&&Number.isFinite(new Date(arrival).getTime()))e.arrivedAtMs=arrival;entries.push(e);if(entries.length>200)entries.shift();try{added?.(e)}catch{/* An observer cannot undo accepted chat. */}notify()};
 return {
  entries,
  send(name:string,text:string,peers:string[],role:'host'|'viewer',parent?:ParentRef,author?:string,editor?:EditorChatUse){
   name=name.trim();text=text.trim();const ids=[...new Set(peers)];
   if(nameRequired&&!name)return false;
   const localOnly=!ids.length&&role==='host'&&!parent&&typeof author==='string'&&/^[A-Za-z0-9_-]{16}$/.test(author);
   if((!ids.length&&!localOnly)||editor!==undefined&&!validEditorChat(editor,role,parent)||!text||[...text].length>POST_LIMIT||name.length>40||parent&&!validParent(parent)||!allowed('local'))return false;
   const id=crypto.randomUUID(),entry:FeedEntry={id,name,text,role,author,...(parent?{parent}:{}),...(editor?{editor}:{}),own:true,recipients:ids,queued:[],accepted:[]};
   const legacy=JSON.stringify(parent?{type:'reply',id,name,text,parent}:{type:'text',id,name,text}),signed=signer?.(entry),raw=signed??legacy;if((requireSignature||editor)&&!signed||bytes(raw)>4096||bytes(legacy)>4096)return false;
   // Version-1 peers understand the direct authenticated frame. A signed
   // copy is also offered to capable peers; only that copy may be relayed.
   const sent=ids.filter(peer=>{const first=send(peer,raw);return signed?(send(peer,legacy)||first):first});if(!sent.length&&!localOnly)return false;
   entry.queued=sent;if(sent.length<ids.length)entry.notSent=ids.filter(peer=>!sent.includes(peer));if(signed)signedOriginals.add(entry);if(typeof author==='string'&&/^[A-Za-z0-9_-]{16}$/.test(author))originals.add(entry);add(entry);if(signed)committed?.(signed);return true;
  },
  /** From now on this page sends nothing without a name. What others send is still shown. */
  requireName(required=true){nameRequired=required},
  isSigned(entry:FeedEntry){return signedOriginals.has(entry)},
  demoteSigned(){for(const e of entries)if(signedOriginals.has(e)){e.own=false;e.recipients=[];e.queued=[];e.accepted=[];e.notSent=[]}notify()},
  setSigner(create?:((entry:FeedEntry)=>string|undefined),save?:((raw:string)=>void),required=false){signer=create;committed=save;requireSignature=required},
  acceptVerified(entry:FeedEntry){
   if(!entry.author)return false;const old=entries.find(e=>e.author===entry.author&&e.id===entry.id);
   if(old){
    if(restored.has(old))entries.splice(entries.indexOf(old),1);
    else{
     const same=old.role===entry.role&&old.name===entry.name&&old.text===entry.text&&
      JSON.stringify(old.parent??null)===JSON.stringify(entry.parent??null);
     if(!same)return false;
     if(entry.issuedAtMs===undefined)return true;
     if(old.issuedAtMs!==undefined)return old.issuedAtMs===entry.issuedAtMs&&old.editor===entry.editor;
     // An authenticated envelope can give earlier unsigned observations their
     // first issue time. Later copies cannot change that signed placement.
     old.issuedAtMs=entry.issuedAtMs;old.editor=entry.editor;notify();return true;
    }
   }
   const key=entry.author+':'+entry.id;if(!seen.has(key))remember(key);add({...entry,own:false,recipients:[],queued:[],accepted:[]});return true;
  },
  // Only this page's own originals, under the current authenticated identity, may be replayed.
  // Restored observations are display-only and never enter this set.
  replayState,
  canRetry(self:string,peers:string[]){return peers.some(peer=>entries.some(e=>replayState(e,self)==='eligible'&&!e.accepted.includes(peer)))},
  retry(self:string,peers:string[]){if(!allowed('local'))return;for(const peer of [...new Set(peers)])this.ready(peer,self,true)},
  ready(peer:string,self:string,force=false){
   if(!/^[A-Za-z0-9_-]{16}$/.test(self)||!peer||peer===self)return;
   let changed=false;for(const e of entries.filter(e=>originals.has(e)&&e.own&&e.author===self).slice(-8)){
    if(e.accepted.includes(peer)||!force&&attempted.get(e)?.has(peer))continue;
    const raw=JSON.stringify(e.parent?{type:'reply',id:e.id,name:e.name,text:e.text,parent:e.parent}:{type:'text',id:e.id,name:e.name,text:e.text});
    if(!e.recipients.includes(peer))e.recipients.push(peer);
    if(send(peer,raw)){let peers=attempted.get(e);if(!peers){peers=new Set();attempted.set(e,peers)}peers.add(peer);if(!e.queued.includes(peer))e.queued.push(peer);if(e.notSent)e.notSent=e.notSent.filter(id=>id!==peer)}else if(!e.notSent?.includes(peer))(e.notSent??=[]).push(peer);
    changed=true;
   }if(changed)notify();
  },
  unready(peer:string){for(const e of entries){attempted.get(e)?.delete(peer);e.recipients=e.recipients.filter(x=>x!==peer);e.queued=e.queued.filter(x=>x!==peer);e.accepted=e.accepted.filter(x=>x!==peer);if(e.notSent)e.notSent=e.notSent.filter(x=>x!==peer)}},
  receive(peer:string,role:'host'|'viewer',raw:string){
   if(typeof raw!=='string'||raw.length>4096||!allowed(peer)||bytes(raw)>4096)return;
   let m:any;try{m=JSON.parse(raw)}catch{return}if(!m||typeof m!=='object'||Array.isArray(m)||!validId(m.id))return;
   if(m.type==='ack'&&Object.keys(m).length===2){const e=entries.find(e=>e.own&&e.id===m.id);if(e&&e.queued.includes(peer)&&!e.accepted.includes(peer)){e.accepted.push(peer);if(e.notSent)e.notSent=e.notSent.filter(id=>id!==peer);notify();return true}return}
   if(!((m.type==='text'&&Object.keys(m).length===4)||(m.type==='reply'&&Object.keys(m).length===5&&validParent(m.parent)))||typeof m.name!=='string'||m.name.length>40||typeof m.text!=='string'||!m.text.trim()||m.text.length>1000)return;
   const key=peer+':'+m.id;const old=entries.find(e=>e.author===peer&&e.id===m.id&&restored.has(e));if(old){entries.splice(entries.indexOf(old),1)}else if(seen.has(key)){const existing=entries.find(e=>!e.own&&e.author===peer&&e.id===m.id);if(existing&&existing.role===role&&existing.name===m.name&&existing.text===m.text&&JSON.stringify(existing.parent??null)===JSON.stringify(m.type==='reply'?m.parent:null)&&allowed('local'))send(peer,JSON.stringify({type:'ack',id:m.id}));return}if(!seen.has(key))remember(key);add({id:m.id,name:m.name,text:m.text,role,author:peer,...(m.type==='reply'?{parent:m.parent}:{}),own:false,recipients:[],queued:[],accepted:[]});
   if(allowed('local'))send(peer,JSON.stringify({type:'ack',id:m.id}));
   return true;
  },
  restore(saved:FeedEntry[], beforeNotify?:(entries:FeedEntry[])=>void){
   // Saved data is display-only: it cannot grant export or receipt authority.
   const inserted:FeedEntry[]=[];for(const e of saved){const key=e.author+':'+e.id;if(seen.has(key)||entries.some(x=>x.author===e.author&&x.id===e.id))continue;const item={...e,own:false,recipients:[],queued:[],accepted:[]};delete item.editor;restored.add(item);entries.push(item);inserted.push(item);}
   entries.sort((a,b)=>(a.arrivedAtMs??0)-(b.arrivedAtMs??0));if(entries.length>200)entries.splice(0,entries.length-200);const retained=inserted.filter(e=>entries.includes(e)).sort((a,b)=>(a.arrivedAtMs??0)-(b.arrivedAtMs??0));beforeNotify?.(retained);notify();return retained;
  },
  markNotSent(peer:string,id:string){const e=entries.find(e=>e.own&&e.id===id);if(!e||!e.queued.includes(peer)||e.accepted.includes(peer)||e.notSent?.includes(peer))return;(e.notSent??=[]).push(peer);notify()},
  markQueued(peer:string,id:string){const e=entries.find(e=>e.own&&e.id===id&&signedOriginals.has(e));if(!e||e.accepted.includes(peer))return;if(!e.recipients.includes(peer))e.recipients.push(peer);if(!e.queued.includes(peer))e.queued.push(peer);if(e.notSent)e.notSent=e.notSent.filter(x=>x!==peer);notify()},
  clear(){entries.length=0;seen.clear();seenOrder.length=0;rate.clear();notify()}
 };
}
