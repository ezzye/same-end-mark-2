import {createPeerEngineV2} from '../../src/peer-engine-v2';
// @ts-ignore Existing test-only bounded BEP-3 observer is JavaScript.
import {createBep3PieceObserver} from './independent-proof-bep3.mjs';
let engine:any, id:string, pending:any, aborter:AbortController; const signals:any[]=[]; const states:any[]=[];
let holding=false, heldBytes=0, held:any[]=[], heldAt=0;
let corruption:any, reverse:any;
const original=RTCDataChannel.prototype.send;
(RTCDataChannel.prototype as any).send=function(data:any){
 const binary=data instanceof ArrayBuffer?new Uint8Array(data):ArrayBuffer.isView(data)?new Uint8Array(data.buffer,data.byteOffset,data.byteLength):null;
 if(corruption && typeof data==='string' && this.label==='v2-muxed-control'){
  const message=JSON.parse(data);if(message.op==='OPEN_ACK'&&message.hash===corruption.infoHash){
   if(corruption.selected)throw Error('duplicate selected corruption transfer');
   corruption.selected={slot:message.slot,generation:message.g};corruption.parser=createBep3PieceObserver(corruption.infoHash,{allowAnyFirstPiece:true,pieceCount:corruption.pieceCount});
  }
 }
 if(corruption?.selected && binary && this.label===`v2-muxed-slot-${corruption.selected.slot}` && binary.length>=5 && new DataView(binary.buffer,binary.byteOffset,binary.byteLength).getUint32(0)===corruption.selected.generation && binary[4]===0 && !corruption.complete){
  let altered:Uint8Array|undefined;const parser=corruption.parser;
  for(let i=5;i<binary.length;i++){
   const p=parser.state;
   if(!corruption.applied && p.id===7 && p.header===8 && p.remaining>0){
    const header=new DataView(Uint8Array.from(p.headerBytes).buffer);
    const index=header.getUint32(0);if(index>=corruption.pieceCount||header.getUint32(4)!==0)throw Error('selected corruption piece header invalid');corruption.pieceIndex=index;
    altered=binary.slice();altered[i]^=1;corruption.applied=true;
   }
   if(parser.push(binary.subarray(i,i+1))>=0)corruption.complete=true;
  }
  if(altered)return (original as any).call(this,altered);
 }
 if(id==='a' && this.label.startsWith('v2-muxed-slot-') && binary && ((holding && held.length && held[0].channel===this) || (holding && !held.length && binary.length>1024 && binary[4]===0))){
  if(heldBytes+binary.length>512*1024)throw Error('hold bound exceeded'); held.push({channel:this,data:binary.slice()});heldBytes+=binary.length;if(!heldAt)heldAt=Date.now();return;
 }
 return (original as any).call(this,data);
};
const input=(track:'audio'|'muxed',bytes:Uint8Array,kind:'init'|'media'='media',sequence=1)=>({track,bytes,kind,sequence,mediaStartMs:0,durationMs:1000,startTicks:0,durationTicks:kind==='init'?0:90000,mime:'application/octet-stream',codecConfigId:'generated'});
const digest=async(bytes:Uint8Array)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes as BufferSource)),x=>x.toString(16).padStart(2,'0')).join('');
const random=(length:number)=>{const b=new Uint8Array(length);for(let i=0;i<length;i+=65536)crypto.getRandomValues(b.subarray(i,Math.min(length,i+65536)));return b;};
(window as any).fixture={
 init(name:string,canServe=true){id=name;engine=createPeerEngineV2({selfId:id,roomId:'local-test',iceServers:[],canServe,sendSignal:(to:string,data:any)=>{signals.push({to,data});(window as any).relay(to,id,data);},onState:(...x:any[])=>states.push(x)});},
 connect(peer:string,initiator:boolean){return engine.connect(peer,initiator);}, signal(from:string,data:any){return engine.handleSignal(from,data);},
 status(){return {stats:engine.stats(),states,heldBytes,heldAt,heldFrames:held.length,pending:pending?.state,pendingResult:pending};},
 hold(){holding=true;held=[];heldBytes=0;heldAt=0;}, release(){holding=false;const q=held;held=[];for(const x of q)(original as any).call(x.channel,x.data);},
 async put(track:'audio'|'muxed',length:number,kind:'init'|'media'='media',sequence=1){const bytes=random(length), generatedAt=Date.now(), hash=await digest(bytes);const descriptor=await engine.put(input(track,bytes,kind,sequence));return {descriptor,hash,generatedAt};},
 startFetch(descriptor:any,peer:string){aborter=new AbortController();pending={state:'pending'};engine.fetch(descriptor,[peer],aborter.signal).then(async(bytes:Uint8Array)=>{pending={state:'fulfilled',hash:await digest(bytes),length:bytes.length,at:Date.now()};},(e:Error)=>{pending={state:'rejected',error:e.name+': '+e.message,at:Date.now()};});},
 abort(){aborter.abort();}, async rejectedEmpty(descriptor:any){try{await engine.fetch(descriptor,[]);return false;}catch{return true;}}, async rejectedFetch(descriptor:any,peer:string){try{await engine.fetch(descriptor,[peer]);return false;}catch{return true;}}, async fetch(descriptor:any,peer:string){const bytes=await engine.fetch(descriptor,[peer]);return {hash:await digest(bytes),length:bytes.length,at:Date.now()};},
 armCorruption(infoHash:string,pieceCount:number){if(!/^[0-9a-f]{40}$/.test(infoHash)||corruption||!Number.isSafeInteger(pieceCount)||pieceCount<1||pieceCount>64)throw Error('Invalid corruption setup');corruption={infoHash,pieceCount,applied:false,complete:false};},
 corruptionStatus(){return {selected:!!corruption?.selected,applied:!!corruption?.applied,complete:!!corruption?.complete,pieces:corruption?.parser?.state.pieces??0,pieceIndex:corruption?.pieceIndex,parsedIndex:corruption?.parser?.state.firstPieceIndex};},
 has(descriptor:any){return engine.has(descriptor.infoHash,descriptor.track);},
 async startReverseInit(descriptor:any,peer:string){
  if(reverse)throw Error('Reverse init case already active');
  const subtle=crypto.subtle as any, prior=subtle.digest, native=(...args:any[])=>prior.apply(subtle,args);let release!:()=>void,entered!:()=>void;
  const gate=new Promise<void>(r=>release=r),started=new Promise<void>(r=>entered=r);
  reverse={fetch:'pending',put:'not-started',gateHits:0,release,prior,timedOut:false};
  const deadline=setTimeout(()=>{reverse.timedOut=true;release();},10000);reverse.deadline=deadline;
  subtle.digest=async (...args:any[])=>{
   const algorithm=typeof args[0]==='string'?args[0]:args[0]?.name;
   if(algorithm==='SHA-256' && args[1]?.byteLength===descriptor.lengthBytes && !reverse.gateHits){reverse.gateHits++;entered();await gate;}
   return native(...args);
  };
  reverse.fetchPromise=engine.fetch(descriptor,[peer]).then(async(bytes:Uint8Array)=>{reverse.fetch='fulfilled';reverse.fetchedHash=await digest(bytes)},(e:Error)=>{reverse.fetch='rejected';reverse.fetchError=e.message});
  try{
   let timer:ReturnType<typeof setTimeout>|undefined;try{await Promise.race([started,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('init digest gate timeout')),8000)})]);}finally{clearTimeout(timer);}
   reverse.put='pending';reverse.putPromise=engine.put(input('audio',new Uint8Array([21,22,23]),'init',0)).then((x:any)=>{reverse.put='fulfilled';reverse.putHash=x.sha256},(e:Error)=>{reverse.put='rejected';reverse.putError=e.message});
   await new Promise(r=>setTimeout(r,75));reverse.waited=reverse.fetch==='pending'&&reverse.put==='pending';
   return {waited:reverse.waited,gateHits:reverse.gateHits};
  }catch(e){release();clearTimeout(deadline);subtle.digest=prior;throw e;}
 },
 async finishReverseInit(descriptor:any){
  if(!reverse)throw Error('Reverse init case not started');const r=reverse;
  try{r.release();await Promise.all([r.fetchPromise,r.putPromise]);return {waited:r.waited,timedOut:r.timedOut,gateHits:r.gateHits,fetch:r.fetch,fetchedHash:r.fetchedHash,put:r.put,putError:r.putError,hasA:engine.has(descriptor.infoHash,'audio'),stats:engine.stats()};}
  finally{clearTimeout(r.deadline);(crypto.subtle as any).digest=r.prior;reverse=undefined;}
 },
 async mixedInitChecks(descriptor:any){
  const make=()=>createPeerEngineV2({selfId:'isolated',roomId:'local-test',iceServers:[],sendSignal:()=>{},onState:()=>{}});
  const subtle=crypto.subtle as any, originalDigest=subtle.digest.bind(subtle);let release!:()=>void, entered!:()=>void;
  const gate=new Promise<void>(r=>release=r), started=new Promise<void>(r=>entered=r);let intercept=true;
  subtle.digest=async (...args:any[])=>{if(intercept){intercept=false;entered();await gate;}return originalDigest(...args);};
  const e=make();let putResult:any, fetchResult:any,fetchWaited=false;try{
   const put=e.put(input('audio',new Uint8Array([11,12]),'init',0)).then((v:any)=>putResult={ok:true,hash:v.sha256},(err:Error)=>putResult={ok:false,error:err.message});
   await started;const fetch=e.fetch(descriptor,[]).then(()=>fetchResult={ok:true},(err:Error)=>fetchResult={ok:false,error:err.message});
   await new Promise(r=>setTimeout(r,50));fetchWaited=fetchResult===undefined;release();await Promise.all([put,fetch]);
   if(!fetchWaited||!putResult.ok||fetchResult.ok||!fetchResult.error.includes('new transport session'))throw Error('mixed init lock failed');
  }finally{subtle.digest=originalDigest;e.close();}
  const f=make();let failEntered!:()=>void, failRelease!:()=>void;const failStarted=new Promise<void>(r=>failEntered=r),failGate=new Promise<void>(r=>failRelease=r);let first=true;
  subtle.digest=async (...args:any[])=>{if(first){first=false;failEntered();await failGate;throw Error('controlled digest failure');}return originalDigest(...args);};
  let failed:any, succeeded:any;try{
   const a=f.put(input('audio',new Uint8Array([13]),'init',0)).then(()=>failed={ok:true},(err:Error)=>failed={ok:false,error:err.message});await failStarted;
   const b=f.put(input('audio',new Uint8Array([14]),'init',0)).then((v:any)=>succeeded={ok:true,hash:v.sha256},(err:Error)=>succeeded={ok:false,error:err.message});
   await new Promise(r=>setTimeout(r,50));const queued=succeeded===undefined;failRelease();await Promise.all([a,b]);if(!queued||failed.ok||!failed.error.includes('controlled digest failure')||!succeeded.ok)throw Error('failed init did not unlock');
   return {putBeforeFetch:{fetchWaited,putResult,fetchResult},failureUnlock:{queued,failed,succeeded}};
  }finally{subtle.digest=originalDigest;f.close();}
 },
 async localChecks(){
  const bytes=new Uint8Array([1,2,3]);const x=input('audio',bytes,'media',5);const p=engine.put(x);bytes[0]=9;x.sequence=8;const d=await p;const owned=await engine.fetch(d,[]);
  const init=await engine.put(input('audio',new Uint8Array([4]),'init',0));let pin=false;try{await engine.put(input('audio',new Uint8Array([5]),'init',0));}catch{pin=true;}
  const queue=Array.from({length:33},(_,i)=>engine.put(input('muxed',new Uint8Array([i+1]),'media',i+10)));const settled=await Promise.allSettled(queue);const queueBound=settled.filter(x=>x.status==='rejected').length===1;
  let badLane=false;try{await engine.handleSignal('bad',{track:'bad',signal:{}});}catch{badLane=true;}
  return {owned:owned[0]===1&&d.sequence===5,pin,badLane,queueBound,initHash:init.sha256,init};
 }, close(){engine.close();}, async closedChecks(){let put=false,signal=false;try{await engine.put(input('audio',new Uint8Array([1])));}catch{put=true;}try{await engine.handleSignal('late',{track:'audio',signal:{}});}catch{signal=true;}return {put,signal,stats:engine.stats()};}
};
