import {assertProgrammeAudioMediaEnvelope} from './programme-audio-envelope';
import {LIVE_AUDIO_RENDITION_WINDOW,packAudioRenditionDescriptor,signAudioRenditionHead,verifyAudioRenditionHead} from './live-audio-rendition-contract';
import type {AudioInitTuple,AudioMediaTuple,AudioRenditionHead,AudioRenditionProfile,UnsignedAudioRenditionHead} from './live-audio-rendition-contract';
import type {AudioTimebase} from './audio-mp4-timing';
import type {ObjectDescriptorV2} from './contracts-v2';
type Final='ended'|'error';
type Slot={epoch:string;map?:AudioTimebase;init?:AudioInitTuple;media:AudioMediaTuple[];revision:number;sequence:number;lastIssued:number;lastStart:number;running:boolean;timer?:ReturnType<typeof setTimeout>;dirty:boolean;final?:Final;closed:boolean;head?:AudioRenditionHead;error?:string};
type Options={roomId:string;sourceKey:string;privateKey:CryptoKey;current:()=>boolean;onHead:(head:AudioRenditionHead)=>void;onError?:(profile:AudioRenditionProfile,error:Error)=>void;now?:()=>number;clock?:()=>number;setTimer?:(fn:()=>void,ms:number)=>ReturnType<typeof setTimeout>;clearTimer?:(timer:ReturnType<typeof setTimeout>)=>void;sign?:(body:UnsignedAudioRenditionHead,key:CryptoKey)=>Promise<AudioRenditionHead>};
const names=['timescale','movieTimescale','editMediaTimeTicks','firstPtsTicks','firstCommonTicks','commonTimescale'] as const;
const id=(s:string)=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s);
function copyMap(value:AudioTimebase):AudioTimebase{if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value))||Reflect.ownKeys(value).length!==names.length)throw Error('Invalid audio map');const result:any={};for(const key of names){const d=Object.getOwnPropertyDescriptor(value,key);if(!d||!('value'in d)||!d.enumerable)throw Error('Invalid audio map');result[key]=d.value}return result;}
const sameMap=(a:AudioTimebase,b:AudioTimebase)=>names.every(k=>a[k]===b[k]);
const detached=<T>(x:T):T=>JSON.parse(JSON.stringify(x));
/** Source-owned metadata only: caller owns object storage, transfer and publication isolation. */
export function createLiveAudioRenditionPublisher(o:Options){
 const now=o.now??Date.now,clock=o.clock??(()=>performance.now()),setTimer=o.setTimer??setTimeout,clearTimer=o.clearTimer??clearTimeout,sign=o.sign??signAudioRenditionHead;
 let parent='',generation=0,closed=false,lastPublishedParent='',lastPublishedIssued=-1;const publishedEpoch:Partial<Record<AudioRenditionProfile,string>>={};const busy:Record<AudioRenditionProfile,boolean>={aac96:false,aac48mono:false};const slots:Partial<Record<AudioRenditionProfile,Slot>>={};const pending=new Set<Promise<unknown>>();
 const active=()=>!closed&&o.current();
 const track=<T>(p:Promise<T>):Promise<T>=>{const raw=Promise.resolve(p);pending.add(raw);void raw.then(()=>pending.delete(raw),()=>pending.delete(raw));return raw;};
 const newSlot=(epoch:string):Slot=>({epoch,media:[],revision:0,sequence:0,lastIssued:-1,lastStart:-Infinity,running:false,dirty:false,closed:false});
 const clear=(slot:Slot|undefined)=>{if(!slot)return;slot.closed=true;if(slot.timer!==undefined)try{clearTimer(slot.timer)}catch{}slot.timer=undefined;};
 const failure=(profile:AudioRenditionProfile,slot:Slot,e:unknown)=>{if(slot.closed||closed)return;slot.closed=true;if(slot.timer!==undefined)try{clearTimer(slot.timer)}catch{}slot.timer=undefined;slot.error=e instanceof Error?e.message:String(e);try{o.onError?.(profile,new Error(slot.error))}catch{}};
 const pump=(profile:AudioRenditionProfile,slot:Slot)=>{
  try{
   if(!active()||slot.closed||slots[profile]!==slot||busy[profile]||!slot.dirty||!slot.init||!slot.map||!slot.media.length)return;
   const t=clock();if(!Number.isFinite(t)||t<slot.lastStart)throw Error('Invalid publisher clock');
   const wait=slot.final?0:Math.max(0,1000-(t-slot.lastStart));
   if(wait>0){if(slot.timer===undefined)slot.timer=setTimer(()=>{slot.timer=undefined;pump(profile,slot)},wait);return;}
   const wall=now(),advance=lastPublishedParent!==parent||!!publishedEpoch[profile]&&publishedEpoch[profile]!==slot.epoch;
   const issued=Math.max(wall,slot.lastIssued,lastPublishedIssued+(advance?1:0)),expires=wall+15000;
   if(!Number.isSafeInteger(wall)||wall<0||!Number.isSafeInteger(issued)||!Number.isSafeInteger(expires)||expires<=issued||issued-wall>1000)throw Error('Invalid publisher wall clock');
   const fence=generation,revision=slot.revision,state=slot.final??'running';
   const body:UnsignedAudioRenditionHead={type:'live-audio-rendition-head',version:2,roomId:o.roomId,sourceKey:o.sourceKey,recordingId:parent,epochId:slot.epoch,profile,sequence:++slot.sequence,issuedAtMs:issued,expiresAtMs:expires,state,map:detached(slot.map),init:detached(slot.init),media:detached(slot.media)};
   slot.dirty=false;slot.running=true;busy[profile]=true;slot.lastStart=t;
   const chain=Promise.resolve().then(()=>sign(body,o.privateKey)).then(head=>{
    if(!active()||generation!==fence||slots[profile]!==slot||slot.closed)return;
    const verified=verifyAudioRenditionHead(head,o.roomId,o.sourceKey,now());if(verified.recordingId!==body.recordingId||verified.epochId!==body.epochId||verified.profile!==profile||verified.sequence!==body.sequence||JSON.stringify({...verified,signature:''})!==JSON.stringify({...body,signature:''}))throw Error('Signed rendition differs from requested metadata');
    if(slot.revision!==revision)return;
    // Another profile may have committed a newer parent/epoch while this signature was pending.
    const needsAdvance=lastPublishedParent!==body.recordingId||!!publishedEpoch[profile]&&publishedEpoch[profile]!==body.epochId;
    if(issued<lastPublishedIssued+(needsAdvance?1:0)){slot.dirty=true;return;}
    o.onHead(detached(verified));
    // The callback may replace or close the capture after it has accepted this head.
    // Preserve the accepted issuance watermark, but never commit to a retired slot.
    lastPublishedIssued=Math.max(lastPublishedIssued,issued);
    // Epoch watermarks belong to the accepted parent. The head book also clears
    // both profiles on a new parent; its first two heads may share an issue time.
    if(lastPublishedParent!==body.recordingId){delete publishedEpoch.aac96;delete publishedEpoch.aac48mono;}
    lastPublishedParent=body.recordingId;publishedEpoch[profile]=body.epochId;
    if(!active()||generation!==fence||slots[profile]!==slot||slot.closed||parent!==body.recordingId)return;
    slot.head=verified;slot.lastIssued=issued;
   }).catch(e=>failure(profile,slot,e)).finally(()=>{slot.running=false;busy[profile]=false;const latest=slots[profile];if(latest&&!closed)pump(profile,latest)});
   track(chain);
  }catch(e){failure(profile,slot,e)}
 };
 const beginCapture=(recordingId:string)=>{if(!active()||!id(recordingId))throw Error('Invalid audio recording');generation++;clear(slots.aac96);clear(slots.aac48mono);delete slots.aac48mono;parent=recordingId;slots.aac96=newSlot(recordingId);};
 const beginRendition=(profile:AudioRenditionProfile,epoch:string)=>{if(!active()||!parent||profile!=='aac48mono'||!id(epoch))throw Error('Invalid optional audio rendition');clear(slots[profile]);slots[profile]=newSlot(epoch);};
 // Validate against the current slot without changing it. The room uses this
 // before object storage and add() repeats the check against the actual hash.
 const prepare=(profile:AudioRenditionProfile,descriptor:ObjectDescriptorV2,mapping:AudioTimebase)=>{
  const slot=slots[profile];if(!active()||!slot||slot.closed||slot.final)throw Error('Audio rendition unavailable');
  const map=copyMap(mapping);const kind=Object.getOwnPropertyDescriptor(descriptor,'kind');if(!kind||!('value'in kind))throw Error('Invalid audio descriptor');const tuple=packAudioRenditionDescriptor(descriptor,profile,map);
  if(kind.value==='init'){
   if(slot.init||slot.map)throw Error('Duplicate rendition init');return {slot,map,init:tuple as AudioInitTuple};
  }
  if(!slot.init||!slot.map||!sameMap(slot.map,map))throw Error('Invalid rendition mapping');const d=tuple as AudioMediaTuple,last=slot.media.at(-1);
  assertProgrammeAudioMediaEnvelope({profile,durationTicks:d[2],timescale:map.timescale,lengthBytes:d[3],previous:last?{durationTicks:last[2],timescale:slot.map.timescale}:undefined});
  if(d[0]!==((last?.[0]??0)+1)||last&&d[1]!==last[1]+last[2])throw Error('Discontinuous rendition media');
  const next=[...slot.media,d];while(next.length>LIVE_AUDIO_RENDITION_WINDOW||BigInt(next.at(-1)![1]+next.at(-1)![2])-BigInt(next[0][1])>30n*BigInt(map.timescale)||slot.init[0]+next.reduce((sum,x)=>sum+x[3],0)>3*1024*1024){if(next.length===1)throw Error('Audio rendition window exceeds limits');next.shift();}
  return {slot,map,next};
 };
 const validate=(profile:AudioRenditionProfile,descriptor:ObjectDescriptorV2,mapping:AudioTimebase)=>{prepare(profile,descriptor,mapping);};
 const add=(profile:AudioRenditionProfile,descriptor:ObjectDescriptorV2,mapping:AudioTimebase)=>{
  const candidate=prepare(profile,descriptor,mapping),slot=candidate.slot;
  if(candidate.init){slot.init=candidate.init;slot.map=candidate.map;}
  else {slot.media=candidate.next!;slot.revision++;slot.dirty=true;pump(profile,slot);}
 };
 const finish=(profile:AudioRenditionProfile,state:Final='ended')=>{const slot=slots[profile];if(!active()||!slot||slot.closed||slot.final||!['ended','error'].includes(state))throw Error('Audio rendition unavailable');if(!slot.init||!slot.map||!slot.media.length)throw Error('Audio rendition has no media');slot.final=state;slot.revision++;slot.dirty=true;if(slot.timer!==undefined){try{clearTimer(slot.timer)}catch(e){failure(profile,slot,e);return}slot.timer=undefined}pump(profile,slot);};
 const head=(profile:AudioRenditionProfile)=>slots[profile]?.head?detached(slots[profile]!.head):undefined;
 const status=(profile:AudioRenditionProfile)=>{const s=slots[profile];return s?{epoch:s.epoch,revision:s.revision,signing:busy[profile],timerPending:s.timer!==undefined,dirty:s.dirty,terminal:s.final??null,error:s.error??null}:undefined};
 const close=()=>{if(closed)return;closed=true;generation++;clear(slots.aac96);clear(slots.aac48mono);delete slots.aac96;delete slots.aac48mono;parent='';};
 const whenSettled=async()=>{while(pending.size)await Promise.allSettled([...pending]);return {pendingOperations:pending.size,pendingTimers:[slots.aac96,slots.aac48mono].filter(s=>s?.timer!==undefined).length};};
 return {beginCapture,beginRendition,validate,add,finish,head,status,close,whenSettled};
}
