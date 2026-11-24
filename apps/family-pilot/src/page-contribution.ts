import type {ObjectDescriptor} from './contracts';
import type {ObjectEngine} from './current-engine';
import {CHUNK,LIMIT,seal,unseal,validDescriptor} from './kept-page-replica-wire';
import type {PostMedia} from './post-media';

/**
 * How a reader adds a picture, sound or video to someone else's page. The reader offers it; nothing moves until the
 * owner agrees; then the owner's device pulls the file peer to peer, checks it, and posts it to the signed page.
 */
const type='kept-page-add/1';
const KINDS={'image/jpeg':'photo','audio/mp4':'audio','video/mp4':'clip'} as const;
const PER_PERSON=3, WAITING=12, OFFER_MS=10*60_000, REPLY_MS=12_000;

export type PageAsk={key:string;peer:string;id:string;by:string;text:string;kind:PostMedia['kind'];mime:PostMedia['mime'];size:number};
type Options={
  roomId:string; engine:ObjectEngine; live:()=>boolean; owner:()=>boolean;
  send:(peer:string,raw:string)=>boolean;
  /** Owner: the offers now waiting for a decision. */
  asked:(waiting:readonly PageAsk[])=>void;
  /** Owner: post an accepted file. False when the page cannot take it. */
  add:(by:string,text:string,media:PostMedia)=>boolean;
  /** Reader: the owner's answer, or false when nobody answered in time. */
  answered:(added:boolean)=>void;
};

const scope=(roomId:string,id:string,index:number)=>JSON.stringify([roomId,'add',id,index]);
const isId=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f-]{36}$/.test(v);

/** A file must be what it says it is before it goes on a page. */
export function looksLike(mime:PostMedia['mime'],bytes:Uint8Array){
  if(mime==='image/jpeg')return bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff;
  return bytes.length>12&&String.fromCharCode(...bytes.subarray(4,8))==='ftyp';
}

export function createPageContributions(o:Options){
  const offered=new Map<string,{media:PostMedia;peers:Set<string>;timer:ReturnType<typeof setTimeout>}>();
  const waiting=new Map<string,PageAsk>();
  const replies=new Map<string,{ok:(d:ObjectDescriptor)=>void;no:(e:Error)=>void}>();
  const rates=new Map<string,{start:number;n:number}>();
  // The room serves a part only to the person it was offered to, and only while the offer stands.
  const grants=new Map<string,{peer:string;id:string;index:number;descriptor:ObjectDescriptor;until:number}>();
  const send=(peer:string,details:Record<string,unknown>)=>o.live()&&o.send(peer,JSON.stringify({type,...details}));
  const publish=()=>o.asked([...waiting.values()]);

  function offer(peers:readonly string[],by:string,text:string,media:PostMedia){
    if(!o.live()||offered.size>=PER_PERSON||!media.bytes.length||media.bytes.length>LIMIT)return false;
    const id=crypto.randomUUID(),reached=new Set<string>();
    for(const peer of peers)if(send(peer,{op:'offer',id,by:by.slice(0,40),text:text.slice(0,280),mime:media.mime,size:media.bytes.length}))reached.add(peer);
    if(!reached.size)return false;
    offered.set(id,{media,peers:reached,timer:setTimeout(()=>settle(id,false),OFFER_MS)});
    return true;
  }
  function settle(id:string,added:boolean){
    const mine=offered.get(id);if(!mine)return;
    clearTimeout(mine.timer);offered.delete(id);o.answered(added);
  }
  async function supply(peer:string,id:string,index:number){
    const mine=offered.get(id);
    if(!mine?.peers.has(peer)||index*CHUNK>=mine.media.bytes.length)return;
    const bytes=seal(mine.media.bytes.subarray(index*CHUNK,(index+1)*CHUNK),scope(o.roomId,id,index));
    const d=await o.engine.put({kind:'init',track:'muxed',sequence:index,mediaStartMs:0,durationMs:0,mime:'application/octet-stream',codecConfigId:'kept/1',bytes});
    if(!offered.has(id))return;
    for(const [hash,g] of grants)if(g.until<Date.now())grants.delete(hash);
    if(grants.size>=256)grants.delete(grants.keys().next().value!);
    grants.set(d.infoHash,{peer,id,index,descriptor:d,until:Date.now()+30_000});
    send(peer,{op:'part',id,i:index,d});
  }
  function grant(hash:string,peer?:string){
    const g=grants.get(hash),mine=g&&offered.get(g.id);
    return g&&mine&&g.until>=Date.now()&&(!peer||g.peer===peer)&&o.live()?{...g,media:mine.media}:undefined;
  }
  function loadObject(hash:string,peer?:string){
    const g=grant(hash,peer);if(!g)return undefined;
    return {descriptor:g.descriptor,bytes:seal(g.media.bytes.subarray(g.index*CHUNK,(g.index+1)*CHUNK),scope(o.roomId,g.id,g.index))};
  }

  function ask(peer:string,id:string,index:number){
    return new Promise<ObjectDescriptor>((ok,no)=>{
      const key=peer+' '+id+' '+index;
      const timer=setTimeout(()=>{replies.delete(key);no(Error('The file stopped arriving.'));},REPLY_MS);
      replies.set(key,{ok:d=>{clearTimeout(timer);ok(d);},no:e=>{clearTimeout(timer);no(e);}});
      if(!send(peer,{op:'get',id,i:index})){clearTimeout(timer);replies.delete(key);no(Error('That person has left.'));}
    });
  }
  async function pull(a:PageAsk){
    const out=new Uint8Array(a.size);
    for(let i=0;i*CHUNK<a.size;i++){
      const d=await ask(a.peer,a.id,i),mark=scope(o.roomId,a.id,i),expected=Math.min(CHUNK,a.size-i*CHUNK);
      if(!validDescriptor(d,i)||d.lengthBytes!==expected+seal(new Uint8Array(),mark).length)throw Error('That file was not as described.');
      const part=unseal(await o.engine.fetch(d,[a.peer]),mark);
      if(part.length!==expected||!o.live())throw Error('The file stopped arriving.');
      out.set(part,i*CHUNK);
    }
    if(!looksLike(a.mime,out))throw Error('That file was not as described.');
    return out;
  }
  /** The owner's decision. Resolves true when the file is on the page. */
  async function decide(key:string,add:boolean){
    const a=waiting.get(key);if(!a)return false;
    waiting.delete(key);publish();
    let added=false;
    try{added=add&&o.owner()&&o.add(a.by,a.text,{kind:a.kind,mime:a.mime,bytes:await pull(a)});}
    finally{send(a.peer,{op:added?'added':'declined',id:a.id});}
    return added;
  }

  function receive(peer:string,raw:string){
    if(!o.live()||typeof raw!=='string'||raw.length>2048||!raw.includes(type))return false;
    let m;try{m=JSON.parse(raw);}catch{return false;}
    if(m?.type!==type)return false;
    const now=Date.now(),rate=rates.get(peer);
    if(!rate||now-rate.start>=1000)rates.set(peer,{start:now,n:1});else if(++rate.n>64)return true;
    if(!isId(m.id))return true;
    if(m.op==='offer'&&o.owner()){
      const mime=m.mime as PostMedia['mime'],kind=Object.hasOwn(KINDS,mime)?KINDS[mime]:undefined,key=peer+' '+m.id;
      const fromPeer=[...waiting.values()].filter(a=>a.peer===peer).length;
      if(!kind||!Number.isSafeInteger(m.size)||m.size<1||m.size>LIMIT||typeof m.by!=='string'||typeof m.text!=='string'||
        m.by.length>40||m.text.length>280||waiting.has(key)||fromPeer>=PER_PERSON||waiting.size>=WAITING){send(peer,{op:'declined',id:m.id});return true;}
      waiting.set(key,{key,peer,id:m.id,by:m.by.trim()||'Guest',text:m.text.trim(),kind,mime,size:m.size});publish();
    }
    if(m.op==='get'&&Number.isSafeInteger(m.i)&&m.i>=0&&m.i<LIMIT/CHUNK)void supply(peer,m.id,m.i).catch(()=>{});
    if(m.op==='part'&&Number.isSafeInteger(m.i)){const key=peer+' '+m.id+' '+m.i,r=replies.get(key);if(r){replies.delete(key);r.ok(m.d);}}
    if((m.op==='added'||m.op==='declined')&&offered.get(m.id)?.peers.has(peer)){
      const mine=offered.get(m.id)!;
      // Only the owner answers "added". Anyone else declining just means they are not the owner.
      if(m.op==='added')settle(m.id,true);
      else{mine.peers.delete(peer);if(!mine.peers.size)settle(m.id,false);}
    }
    return true;
  }
  function forget(peer:string){
    rates.delete(peer);
    for(const [key,r] of replies)if(key.startsWith(peer+' ')){replies.delete(key);r.no(Error('That person has left.'));}
    let changed=false;
    for(const [key,a] of waiting)if(a.peer===peer){waiting.delete(key);changed=true;}
    if(changed)publish();
    for(const [id,mine] of offered)if(mine.peers.delete(peer)&&!mine.peers.size)settle(id,false);
  }
  function stop(){
    for(const mine of offered.values())clearTimeout(mine.timer);
    offered.clear();waiting.clear();grants.clear();
    for(const r of replies.values())r.no(Error('The page closed.'));
    replies.clear();
  }
  return {offer,decide,receive,forget,stop,canServeHash:(hash:string,peer?:string)=>!!grant(hash,peer),loadObject};
}
