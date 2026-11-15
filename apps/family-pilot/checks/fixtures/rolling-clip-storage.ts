// Synthetic, locally generated signed clip objects for real IndexedDB tests.
import {openClipStorage, CLIP_DB_NAME} from '../../src/clip-storage';
import {createClipDisk} from '../../src/clip-disk';
import {createPeerEngine} from '../../src/peer-engine';
import {createSourceIdentity, randomKey} from '../../src/authority';
import {signClipCard, CLIP_MANIFEST_MIME} from '../../src/clip-contract';
import type {ClipCard} from '../../src/clip-contract';
import type {ObjectDescriptor} from '../../src/contracts';

type Item={descriptor:ObjectDescriptor;bytes:Uint8Array};
type Fixture={card:ClipCard;items:Item[]};
const ok=(value:unknown,message:string)=>{if(!value)throw Error(message)};
const putOptions=(kind:'init'|'media',sequence:number,bytes:Uint8Array)=>({kind,track:'muxed' as const,sequence,mediaStartMs:0,durationMs:kind==='init'?0:2000,mime:'video/mp4; codecs="avc1.42001e"',codecConfigId:'storage-fixture',bytes});
async function scope(roomId:string,mediaBytes:number){
 const identity=await createSourceIdentity(),sourceKey=identity.publicKey;
 const engine=createPeerEngine({selfId:'aaaaaaaaaaaaaaaa',roomId,iceServers:[],canServe:false,sendSignal(){},onState(){}});
 const init=new Uint8Array(128).fill(17),media=new Uint8Array(mediaBytes).fill(29);
 const initDescriptor=await engine.put(putOptions('init',0,init)),mediaDescriptor=await engine.put(putOptions('media',1,media));
 let sequence=0;
 const make=async(lifetimeMs=1800000):Promise<Fixture>=>{
  const clipId=randomKey(),manifest={version:'semk2-clip-manifest/1',roomId,sourceKey,clipId,objects:[initDescriptor,mediaDescriptor]},bytes=new TextEncoder().encode(JSON.stringify(manifest));
  const descriptor=await engine.put({kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:CLIP_MANIFEST_MIME,codecConfigId:'clip-manifest/1',bytes});
  const now=Date.now(),issuedAtMs=now-(1000-sequence++);
  const card=await signClipCard({type:'clip-card',version:'semk2-clip/1',roomId,sourceKey,clipId,caption:'synthetic storage clip',issuedAtMs,expiresAtMs:issuedAtMs+lifetimeMs,durationMs:2000,totalBytes:init.length+media.length,objectCount:2,manifest:descriptor},identity.privateKey);
  return {card,items:[{descriptor,bytes},{descriptor:initDescriptor,bytes:init},{descriptor:mediaDescriptor,bytes:media}]};
 };
 return {roomId,sourceKey,engine,make,close:()=>engine.close()};
}
const state:any={scopes:[],handles:[],disks:[]};
async function newScope(name:string,size:number){const s=await scope(name,size);state.scopes.push(s);return s}
async function storage(s:any){const h=await openClipStorage(s.roomId,s.sourceKey);state.handles.push(h);return h}
async function closeAll(){for(const d of state.disks)d.close();for(const h of state.handles)h.close();for(const s of state.scopes)s.close();state.disks=[];state.handles=[];state.scopes=[]}
async function countParts(roomId:string,sourceKey:string,id:string){
 const db:IDBDatabase=await new Promise((resolve,reject)=>{const r=indexedDB.open(CLIP_DB_NAME);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
 try{return await new Promise<number>((resolve,reject)=>{const tx=db.transaction('parts-v2','readonly'),r=tx.objectStore('parts-v2').openCursor();let n=0;r.onsuccess=()=>{const c=r.result;if(!c)return;const k=c.primaryKey;if(Array.isArray(k)&&k[0]===JSON.stringify([roomId,sourceKey])&&k[1]===id)n++;c.continue()};tx.oncomplete=()=>resolve(n);tx.onabort=()=>reject(tx.error)})}finally{db.close()}
}
async function largeRollover(){
 const s=await newScope('rolling-size',8250000),h=await storage(s),all:Fixture[]=[];
 for(let i=0;i<4;i++){const x=await s.make();all.push(x);await h.save(x.card,x.items)}
 const before=await h.headers(),fifth=await s.make();ok(before.length===4,'setup four headers');
 let calls=0;const native=IDBObjectStore.prototype.put;
 IDBObjectStore.prototype.put=function(...args:any[]){if(this.name==='parts-v2'&&++calls===2)throw new DOMException('synthetic quota','QuotaExceededError');return Reflect.apply(native,this,args)};
 let rejected=false;try{await h.save(fifth.card,fifth.items,undefined,[all[0].card.clipId])}catch{rejected=true}finally{IDBObjectStore.prototype.put=native}
 const after=await h.headers();ok(rejected&&after.length===4,'quota abort lost headers');
 for(const x of all){ok(after.some(y=>y.id===x.card.clipId),'quota abort removed header');ok(await countParts(s.roomId,s.sourceKey,x.card.clipId)===3,'quota abort lost parts')}
 ok(!(after.some(y=>y.id===fifth.card.clipId)),'quota abort installed new header');
 const nativeDelete=IDBObjectStore.prototype.delete;let forced=false;
 IDBObjectStore.prototype.delete=function(...args:any[]){if(this.name==='parts-v2'&&!forced){forced=true;this.transaction.abort()}return Reflect.apply(nativeDelete,this,args)};
 let aborted=false;try{await h.save(fifth.card,fifth.items,undefined,[all[0].card.clipId])}catch{aborted=true}finally{IDBObjectStore.prototype.delete=nativeDelete}
 const rolledBack=await h.headers();ok(aborted&&forced&&rolledBack.length===4&&!rolledBack.some(y=>y.id===fifth.card.clipId),'forced transaction abort did not roll back');
 for(const x of all)ok(rolledBack.some(y=>y.id===x.card.clipId)&&await countParts(s.roomId,s.sourceKey,x.card.clipId)===3,'forced abort removed old clip');
 const result=await h.save(fifth.card,fifth.items,undefined,[all[0].card.clipId]);
 ok(result.evicted.length===1&&result.evicted[0].id===all[1].card.clipId,'wrong oldest unprotected eviction');
 ok((await h.headers()).length===4&&await countParts(s.roomId,s.sourceKey,all[1].card.clipId)===0,'rollover parts remain');
 await h.clear();return {initialHeaders:4,afterHeaders:4,protectedSurvived:true,rollbackPreserved:true};
}
async function countRollover(){
 const s=await newScope('rolling-count',128),h=await storage(s),all:Fixture[]=[];
 for(let i=0;i<64;i++){const x=await s.make();all.push(x);await h.save(x.card,x.items)}
 const extra=await s.make(),r=await h.save(extra.card,extra.items,undefined,[all[0].card.clipId]);
 ok(r.evicted.length===1&&r.evicted[0].id===all[1].card.clipId&&(await h.headers()).length===64,'64 card rollover');await h.clear();return {headers:64};
}
async function callbacksAndRead(){
 const s=await newScope('rolling-read',2048),h=await storage(s),x=await s.make();await h.save(x.card,x.items);
 const events:string[]=[],disk=createClipDisk();state.disks.push(disk);
 await disk.enable({roomId:s.roomId,sourceKey:s.sourceKey,engine:s.engine,current:()=>true,status(){},removed:ids=>events.push(...ids)});
 // Same-ID replacement while a multipart read is suspended after its manifest.
 let release!:()=>void,ready!:()=>void;const readyP=new Promise<void>(r=>ready=r),gate=new Promise<void>(r=>release=r),arrayBuffer=Blob.prototype.arrayBuffer;let calls=0;
 Blob.prototype.arrayBuffer=async function(){const result=await Reflect.apply(arrayBuffer,this,[]);if(++calls===2){ready();await gate}return result};
 let denied=false;try{
  const reading=disk.readClip(x.card.clipId,new AbortController().signal),outcome=reading.then(()=>null,error=>error);await readyP;
  ok(await disk.save(x.card,x.items)===false,'active read did not protect existing clip');
  const replacement=await h.save(x.card,x.items);const committed=await h.headers();ok(committed.length===1&&committed[0].writeId===replacement.writeId,'replacement header not committed');release();denied=!!(await outcome)
  ok(denied,'mixed-generation read accepted');ok((await h.headers())[0].writeId===replacement.writeId,'old cleanup deleted replacement');
  ok(events.length===1,'missing removal callback');
 }finally{release();Blob.prototype.arrayBuffer=arrayBuffer}
 await h.clear();return {replacementRejected:true,newWriteRetained:true};
}
async function callbackAfterCommit(){
 const s=await newScope('rolling-callback',8250000),h=await storage(s),all:Fixture[]=[];
 for(let i=0;i<4;i++){const x=await s.make();all.push(x);await h.save(x.card,x.items)}
 const events:{id:string;committed:boolean}[]=[],disk=createClipDisk();state.disks.push(disk);
 let committed=false;await disk.enable({roomId:s.roomId,sourceKey:s.sourceKey,engine:s.engine,current:()=>true,status(){},removed:ids=>{for(const id of ids)events.push({id,committed})}});
 const fifth=await s.make(),native=IDBDatabase.prototype.transaction;let instrumented=false;
 IDBDatabase.prototype.transaction=function(...args:any[]){const tx=Reflect.apply(native,this,args) as IDBTransaction;const names=Array.isArray(args[0])?args[0]:[args[0]];if(!instrumented&&args[1]==='readwrite'&&names.includes('clips-v2')){instrumented=true;tx.addEventListener('complete',()=>{committed=true},{once:true})}return tx};
 try{ok(await disk.save(fifth.card,fifth.items,undefined,[all[0].card.clipId]),'disk save failed')}finally{IDBDatabase.prototype.transaction=native}
 ok(instrumented,'save transaction was not observed');
 ok(events.length===1&&events[0].id===all[1].card.clipId&&events[0].committed,'callback before commit or wrong clip');
 await h.clear();return {afterCommit:true};
}
async function rebindAfterCommit(){
 const results=[];
 for(const newerWrite of [false,true]) {
  const s=await newScope(newerWrite?'rebind-newer':'rebind-cleanup',2048),h=await storage(s),x=await s.make(),disk=createClipDisk();state.disks.push(disk);
  const c={roomId:s.roomId,sourceKey:s.sourceKey,engine:s.engine,current:()=>true,status(){}};await disk.enable(c);
  let replacement:Promise<any>|undefined,hooked=false;
  const native=IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction=function(...args:any[]){
   const tx=Reflect.apply(native,this,args) as IDBTransaction;const names=Array.isArray(args[0])?args[0]:[args[0]];
   if(!hooked&&args[1]==='readwrite'&&names.includes('clips-v2')){hooked=true;tx.addEventListener('complete',()=>{
    disk.rebind({...c});if(newerWrite)replacement=h.save(x.card,x.items);
   },{once:true})}
   return tx;
  };
  let result:string|false;
  try{result=await disk.save(x.card,x.items)}finally{IDBDatabase.prototype.transaction=native}
  ok(result===false&&hooked,'stale save should not be accepted');
  if(newerWrite){ok(replacement,'replacement was not started');const next=await replacement;const rows=await h.headers();ok(rows.length===1&&rows[0].writeId===next.writeId,'old cleanup removed newer write')}
  else ok((await h.headers()).length===0,'stale committed write was not removed');
  results.push({newerWrite,passed:true});await h.clear();
 }
 return results;
}
async function globalFull(){
 const scopes:any[]=[],handles:any[]=[],first:Fixture[]=[];
 for (let room = 0; room < 4; room++) {
  const s = await newScope('global-' + room, 8250000), h = await storage(s);
  scopes.push(s); handles.push(h);
  for (let n = 0; n < 4; n++) {
   const f = await s.make(room === 0 && n === 0 ? 60000 : undefined);
   if (n === 0) first.push(f);
   await h.save(f.card, f.items);
  }
 }
 const racers=await Promise.all([newScope('global-race-a',1500000),newScope('global-race-b',1500000)]),raceHandles=await Promise.all(racers.map(storage)),raceItems=await Promise.all(racers.map(s=>s.make()));
 const race=await Promise.allSettled(raceHandles.map((h,i)=>h.save(raceItems[i].card,raceItems[i].items)));
 ok(race.filter(x=>x.status==='fulfilled').length===1&&race.filter(x=>x.status==='rejected').length===1,'global concurrent saves not serialized');
 const target=await newScope('global-target',4000000),targetStore=await storage(target),x=await target.make();let failed=false;
 try{await targetStore.save(x.card,x.items)}catch{failed=true}
 ok(failed&&(await targetStore.headers()).length===0,'global quota should reject');
 for(let i=0;i<4;i++){const rows=await handles[i].headers();ok(rows.length===4&&rows.some((r:any)=>r.id===first[i].card.clipId),'other namespace changed');ok(await countParts(scopes[i].roomId,scopes[i].sourceKey,first[i].card.clipId)===3,'other parts changed')}
 // Advance to the first clip's deadline. Only the new room attempts a save.
 const realNow = Date.now, expired = first[0].card;
 try {
  Date.now = () => expired.expiresAtMs;
  await targetStore.save(x.card, x.items);
  ok(await countParts(scopes[0].roomId, scopes[0].sourceKey, expired.clipId) === 0,
     'expired room still occupies space after quota retry');
  const saved = await targetStore.read(x.card.clipId, 2, x.items[2].descriptor);
  ok(saved.bytes.length === x.items[2].bytes.length && saved.bytes.every((b,i) => b === x.items[2].bytes[i]),
     'replacement clip could not use reclaimed space');
  ok((await handles[0].headers()).length === 3, 'valid old-room clips lost');
  for (const h of handles.slice(1)) ok((await h.headers()).length === 4, 'valid room lost clips');
 } finally { Date.now = realNow; }
 for(const h of [...handles,...raceHandles])await h.clear();await targetStore.clear();
 return {existingNamespaces:4,headersEach:4,globalFailure:true,concurrentOneSucceeded:true,expiredSpaceReused:true};
}
Object.assign(window,{rollingFixture:{largeRollover,countRollover,callbacksAndRead,callbackAfterCommit,rebindAfterCommit,globalFull,closeAll}});
