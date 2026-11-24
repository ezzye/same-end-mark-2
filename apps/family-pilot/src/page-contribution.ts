import {pageContentHash} from '../page-manifest.mjs';
import type {ObjectDescriptor} from './contracts';
import type {ObjectEngine} from './current-engine';
import {CHUNK,LIMIT,seal,unseal,validDescriptor} from './kept-page-replica-wire';
import {isPostMedia,type PostMedia} from './post-media';

const type='kept-page-add/1';
const kinds={'image/jpeg':'photo','audio/mp4':'audio','video/mp4':'clip'} as const;
const PER_PERSON=3, WAITING=12, RECEIPTS=64, OFFER_MS=10*60_000, REPLY_MS=12_000, PART_MS=45_000;
const isId=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
const isDigest=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const scope=(roomId:string,id:string,index:number)=>JSON.stringify([roomId,'add',id,index]);

export type PageAsk={key:string;peer:string;id:string;by:string;text:string;kind:PostMedia['kind'];mime:PostMedia['mime'];size:number;hash:string;fetching:boolean};
export type PageAnswer='added'|'declined'|'unconfirmed';
type Options={
  roomId:string;engine:ObjectEngine;live:()=>boolean;owner:()=>boolean;
  /** The coordinator-authenticated host of this page's current epoch, with a ready chat link. */
  ownerPeer:()=>string|undefined;
  send:(peer:string,raw:string)=>boolean;
  asked:(waiting:readonly PageAsk[])=>void;
  add:(id:string,by:string,text:string,media:PostMedia)=>Promise<boolean>;
  answered:(answer:PageAnswer)=>void;
};
type Offer={id:string;peer:string;media:PostMedia;hash:string;timer:ReturnType<typeof setTimeout>;next:number;
  grant?:{index:number;descriptor:ObjectDescriptor};supplying:boolean};
type Request={ask:PageAsk;timer:ReturnType<typeof setTimeout>};
type Transfer={request:Request;controller:AbortController;part?:{index:number;resolve:(d:ObjectDescriptor)=>void}};

export function createPageContributions(o:Options){
  let stopped=false,preparing=0,active:Transfer|undefined;
  const offered=new Map<string,Offer>();
  const waiting=new Map<string,Request>();
  const receipts=new Map<string,{hash:string;answer:PageAnswer;until:number}>();
  const rates=new Map<string,{start:number;n:number}>();
  const live=()=>!stopped&&o.live();
  const send=(peer:string,details:Record<string,unknown>)=>live()&&o.send(peer,JSON.stringify({type,...details}));
  const publish=()=>o.asked([...waiting.values()].map(r=>({...r.ask,fetching:r===active?.request})));
  function settle(id:string,answer?:PageAnswer){
    const mine=offered.get(id);if(!mine)return;
    clearTimeout(mine.timer);offered.delete(id);
    if(answer)o.answered(answer);
  }
  async function offer(by:string,text:string,media:PostMedia){
    const peer=o.ownerPeer();
    if(!peer||!live()||offered.size+preparing>=PER_PERSON||!media.bytes.length||media.bytes.length>LIMIT)return false;
    preparing++;
    try{
      const hash=await pageContentHash(media.bytes);
      if(!live()||o.ownerPeer()!==peer)return false;
      const id=crypto.randomUUID();
      offered.set(id,{id,peer,media,hash,next:0,supplying:false,timer:setTimeout(()=>settle(id,'unconfirmed'),OFFER_MS)});
      if(send(peer,{op:'offer',id,hash,by:by.slice(0,40),text:text.slice(0,280),mime:media.mime,size:media.bytes.length}))return true;
      settle(id);return false;
    }finally{preparing--;}
  }
  function grant(hash:string,peer?:string){
    if(!peer||!live()||o.ownerPeer()!==peer)return undefined;
    for(const mine of offered.values()){
      const g=mine.grant;
      if(mine.peer===peer&&g?.descriptor.infoHash===hash)return {mine,...g};
    }
  }
  function loadObject(hash:string,peer?:string){
    const g=grant(hash,peer);if(!g)return undefined;
    return {descriptor:g.descriptor,bytes:seal(g.mine.media.bytes.subarray(g.index*CHUNK,(g.index+1)*CHUNK),scope(o.roomId,g.mine.id,g.index))};
  }
  async function supply(peer:string,id:string,index:number,hash:string){
    const mine=offered.get(id);
    if(!mine||mine.peer!==peer||o.ownerPeer()!==peer||mine.hash!==hash||index!==mine.next||mine.supplying||index*CHUNK>=mine.media.bytes.length)return;
    mine.supplying=true;
    try{
      const bytes=seal(mine.media.bytes.subarray(index*CHUNK,(index+1)*CHUNK),scope(o.roomId,id,index));
      const descriptor=await o.engine.put({kind:'init',track:'muxed',sequence:index,mediaStartMs:0,durationMs:0,mime:'application/octet-stream',codecConfigId:'kept/1',bytes});
      if(!live()||offered.get(id)!==mine||o.ownerPeer()!==peer)return;
      mine.grant={index,descriptor};
      if(send(peer,{op:'part',id,i:index,d:descriptor}))mine.next++;
      else mine.grant=undefined;
    }finally{mine.supplying=false;}
  }
  async function ask(transfer:Transfer,index:number){
    const a=transfer.request.ask,signal=transfer.controller.signal;
    signal.throwIfAborted();
    return new Promise<ObjectDescriptor>((resolve,reject)=>{
      const finish=(error?:unknown,d?:ObjectDescriptor)=>{
        clearTimeout(timer);signal.removeEventListener('abort',abort);transfer.part=undefined;
        if(d)resolve(d);else reject(error);
      };
      const abort=()=>finish(signal.reason);
      const timer=setTimeout(()=>finish(Error('The file stopped arriving.')),REPLY_MS);
      transfer.part={index,resolve:d=>finish(undefined,d)};
      signal.addEventListener('abort',abort,{once:true});
      if(!send(a.peer,{op:'get',id:a.id,hash:a.hash,i:index}))finish(Error('That person has left.'));
    });
  }
  async function pull(transfer:Transfer){
    const a=transfer.request.ask,controller=transfer.controller,out=new Uint8Array(a.size);
    for(let i=0;i*CHUNK<a.size;i++){
      const d=await ask(transfer,i),mark=scope(o.roomId,a.id,i),expected=Math.min(CHUNK,a.size-i*CHUNK);
      if(!d||typeof d.infoHash!=='string'||typeof d.sha256!=='string'||!validDescriptor(d,i)||
        d.lengthBytes!==expected+seal(new Uint8Array(),mark).length)throw Error('That file was not as described.');
      const timeout=setTimeout(()=>controller.abort(Error('The file stopped arriving.')),PART_MS);
      try{
        const part=unseal(await o.engine.fetch(d,[a.peer],controller.signal),mark);
        if(part.length!==expected||!live())throw Error('The file stopped arriving.');
        out.set(part,i*CHUNK);
      }finally{clearTimeout(timeout);}
    }
    if(await pageContentHash(out)!==a.hash||!isPostMedia(a.mime,out))throw Error('That file was not as described.');
    controller.signal.throwIfAborted();
    if(a.mime==='image/jpeg'&&typeof createImageBitmap==='function'){
      try{
        const image=await createImageBitmap(new Blob([out],{type:a.mime}));
        image.close();
      }catch{throw Error('That picture could not be opened.');}
    }
    controller.signal.throwIfAborted();
    return out;
  }
  function clear(request:Request){
    clearTimeout(request.timer);waiting.delete(request.ask.key);
  }
  function reply(peer:string,id:string,hash:string,answer:PageAnswer){
    receipts.set(peer+' '+id,{hash,answer,until:Date.now()+OFFER_MS});
    if(receipts.size>RECEIPTS)receipts.delete(receipts.keys().next().value!);
    send(peer,{op:answer,id,hash});
  }
  function finish(request:Request,answer:PageAnswer){
    if(waiting.get(request.ask.key)!==request)return;
    const a=request.ask;
    clear(request);reply(a.peer,a.id,a.hash,answer);publish();
  }
  async function decide(key:string,add:boolean){
    const request=waiting.get(key);
    if(!request||!live()||!o.owner()||active?.request===request)return false;
    if(!add){finish(request,'declined');return false;}
    if(active)throw Error('Another attachment is being added. Try again when it finishes.');
    const controller=new AbortController(),transfer={request,controller};
    active=transfer;publish();
    const a=request.ask;
    let answer:PageAnswer='declined';
    try{
      const bytes=await pull(transfer);
      if(!live()||!o.owner()||waiting.get(key)!==request)return false;
      clearTimeout(request.timer);
      // A publishing error can leave a signed successor for the owner to recover.
      answer='unconfirmed';
      const added=await o.add('post:'+a.peer+':'+a.id+':'+a.hash,a.by,a.text,{kind:a.kind,mime:a.mime,bytes});
      answer=added?'added':'declined';
      return added;
    }finally{
      if(active===transfer)active=undefined;
      finish(request,answer);
    }
  }
  function receive(peer:string,raw:string){
    if(!live()||typeof raw!=='string'||raw.length>2048||!raw.includes(type))return false;
    let m;try{m=JSON.parse(raw);}catch{return false;}
    if(m?.type!==type)return false;
    const now=Date.now(),rate=rates.get(peer);
    if(!rate||now-rate.start>=1000)rates.set(peer,{start:now,n:1});else if(++rate.n>64)return true;
    if(!isId(m.id))return true;
    if(m.op==='offer'&&o.owner()){
      const mime=m.mime as PostMedia['mime'],kind=typeof mime==='string'&&Object.hasOwn(kinds,mime)?kinds[mime]:undefined,key=peer+' '+m.id;
      if(!kind||!isDigest(m.hash)||!Number.isSafeInteger(m.size)||m.size<1||m.size>LIMIT||typeof m.by!=='string'||
        typeof m.text!=='string'||m.by.length>40||m.text.length>280)return true;
      if(waiting.has(key))return true;
      const receipt=receipts.get(key);
      if(receipt&&receipt.until>now){
        if(receipt.hash===m.hash)send(peer,{op:receipt.answer,id:m.id,hash:m.hash});
        return true;
      }
      if(waiting.size>=WAITING||[...waiting.values()].filter(r=>r.ask.peer===peer).length>=PER_PERSON){
        reply(peer,m.id,m.hash,'declined');return true;
      }
      const request:Request={ask:{key,peer,id:m.id,by:m.by.trim()||'Guest',text:m.text.trim(),kind,mime,size:m.size,hash:m.hash,fetching:false},
        timer:setTimeout(()=>{
          if(active?.request===request)active.controller.abort(Error('That offer expired.'));
          finish(request,'declined');
        },OFFER_MS)};
      waiting.set(key,request);publish();
    }
    if(m.op==='get'&&Number.isSafeInteger(m.i)&&m.i>=0&&m.i<LIMIT/CHUNK&&isDigest(m.hash))
      void supply(peer,m.id,m.i,m.hash).catch(()=>{});
    if(m.op==='part'&&active?.request.ask.peer===peer&&active.request.ask.id===m.id&&active.part?.index===m.i)
      active.part?.resolve(m.d);
    if((m.op==='added'||m.op==='declined'||m.op==='unconfirmed')&&o.ownerPeer()===peer){
      const mine=offered.get(m.id);
      if(mine?.peer===peer&&mine.hash===m.hash)settle(m.id,m.op);
    }
    return true;
  }
  function forget(peer:string){
    rates.delete(peer);
    if(active?.request.ask.peer===peer)active.controller.abort(Error('That person has left.'));
    let changed=false;
    for(const request of waiting.values())if(request.ask.peer===peer){clear(request);changed=true;}
    if(changed)publish();
    for(const mine of offered.values())if(mine.peer===peer)settle(mine.id,'unconfirmed');
  }
  function canSend(peer:string,m:{op?:string;id?:string;hash?:string;i?:number;d?:ObjectDescriptor}){
    if(!live()||!m.id)return false;
    const mine=offered.get(m.id);
    if(m.op==='offer')return mine?.peer===peer&&o.ownerPeer()===peer&&mine.hash===m.hash;
    if(m.op==='get')return active?.request.ask.peer===peer&&active.request.ask.id===m.id&&active.request.ask.hash===m.hash&&
      active.part?.index===m.i&&!active.controller.signal.aborted;
    if(m.op==='part')return mine?.peer===peer&&o.ownerPeer()===peer&&mine.grant?.index===m.i&&mine.grant?.descriptor.infoHash===m.d?.infoHash;
    const receipt=receipts.get(peer+' '+m.id);
    return !!receipt&&receipt.until>Date.now()&&receipt.hash===m.hash&&receipt.answer===m.op;
  }
  function stop(){
    stopped=true;active?.controller.abort(Error('The page closed.'));
    for(const mine of offered.values())settle(mine.id);
    for(const request of waiting.values())clear(request);
    receipts.clear();rates.clear();
  }
  return {offer,decide,receive,forget,stop,canSend,canServeHash:(hash:string,peer?:string)=>!!grant(hash,peer),loadObject};
}
