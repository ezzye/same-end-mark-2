import {completeRecognition, qualifiedClipSample, supportsClipCaption} from './clip-source-reading';
import {CLIP_ROOM_CARD_LIMIT} from './clip-policy';
import {createPacedRoomSnapshot} from './paced-room-snapshot';
import canonicalize from 'canonicalize';
import {b64,verifySourceSignature} from './authority';
import {validateClipCard,type ClipCard} from './clip-contract';
import {clipAudioPayload,validateClipAudioProof,validateClipCaptionInput,type ClipAudioProof} from './clip-caption-contract';
import {validateCommentaryResult,type CommentaryResult} from './commentary-contract';

export type ClipCaptionEntry={type:'ai-clip-caption';version:'semk2-clip-caption/1';roomId:string;sourceKey:string;clipId:string;manifestSha256:string;durationMs:number;text:string;model:'deepseek-flash'|'gpt-6-luna';evidence:{transcript:ClipAudioProof;quote:string}[];signature:string};
export type ClipAudioPassages={type:'clip-audio-passages/1';primary:ClipAudioProof;secondary:ClipAudioProof};
export type ClipCaptionReading={caption?:ClipCaptionEntry;recognition?:ClipAudioProof;passages?:ClipAudioPassages};
type SampleReading={recognition?:ClipAudioProof;passages?:ClipAudioPassages};

/** Choose one signed reading for both peer arrival and disk reconciliation. */
export function preferIncomingReading(held:SampleReading,incoming:SampleReading):boolean {
 if(!incoming.recognition)return false;
 if(!held.recognition)return true;
 if(incoming.recognition.signature===held.recognition.signature){
   if(!incoming.passages)return false;
   if(!held.passages)return true;
 }
 const strongest=(reading:SampleReading)=>qualifiedClipSample(reading.passages?
   [reading.passages.primary,reading.passages.secondary]:[reading.recognition!]);
 const previous=strongest(held),next=strongest(incoming);
 if(!next)return false;
 if(!previous)return true;
 if(previous.signature===next.signature)return !held.passages&&!!incoming.passages;
 return qualifiedClipSample([previous,next])===next;
}
type Unsigned=Omit<ClipCaptionEntry,'signature'>;
type Context={roomId:string;sourceKey:string;privateKey?:CryptoKey;current:()=>boolean;peers:()=>string[];send:(id:string,raw:string)=>boolean;changed:()=>void;card:(clipId:string)=>ClipCard|undefined};
const bytes=(s:string)=>new TextEncoder().encode(s).length;
const payload=(entry:Unsigned)=>new TextEncoder().encode(canonicalize({domain:'same-end.ai-clip-caption.v1',entry})||'');
const binding=(card:ClipCard)=>({clipId:card.clipId,manifestSha256:card.manifest.sha256,durationMs:card.durationMs});
const sameCard=(a:ClipCard|undefined,b:ClipCard)=>!!a&&canonicalize(a)===canonicalize(b);
export async function signClipAudioProof(unsigned:Omit<ClipAudioProof,'signature'>,privateKey:CryptoKey,card:ClipCard,stillCurrent:()=>boolean=()=>true):Promise<ClipAudioProof|undefined>{
 validateClipCard(card,card.roomId,card.sourceKey);if(!stillCurrent())return;
 const signature=b64(new Uint8Array(await crypto.subtle.sign('Ed25519',privateKey,clipAudioPayload(unsigned))));
 if(!stillCurrent())return;validateClipCard(card,card.roomId,card.sourceKey);
 return validateClipAudioProof({...unsigned,signature},card.roomId,card.sourceKey,binding(card));
}
export function validateClipRecognition(value:unknown,roomId:string,sourceKey:string,card:ClipCard):ClipAudioProof{
 validateClipCard(card,roomId,sourceKey);const proof=validateClipAudioProof(value,roomId,sourceKey,binding(card));if(!completeRecognition(proof.text))throw Error('Incomplete recognition');return proof;
}
/** A companion preserves two exact signed samples, not an assertion of a single event. */
export function validateClipAudioPassages(value:unknown,roomId:string,sourceKey:string,card:ClipCard):ClipAudioPassages {
 const e=value as ClipAudioPassages;
 if(!e||typeof e!=='object'||Array.isArray(e)||Object.keys(e).sort().join(',')!=='primary,secondary,type'||e.type!=='clip-audio-passages/1'||bytes(JSON.stringify(e))>4096)throw Error('Invalid sampled passages');
 const primary=validateClipRecognition(e.primary,roomId,sourceKey,card);
 const secondary=validateClipAudioProof(e.secondary,roomId,sourceKey,binding(card));
 // Capitalisation is presentation, not a reason to modify the signed text.
 const text=secondary.text;
 if(/^(?:and|but|or|so|then|for|to|with|as|which|who|where|when|because|while|that|after|before|during)\b/iu.test(text)||!/^[\p{L}]/u.test(text)||!completeRecognition(text[0].toLocaleUpperCase('en')+text.slice(1))||primary.revision!==0||secondary.revision!==0||primary.id===secondary.id||primary.sampleEndMs!==secondary.sampleStartMs)throw Error('Invalid sampled passages');
 return e;
}
/** The card and proofs must match; signatures attest to the sharer, not to the content's truth. */
export function validateClipCaptionEntry(value:unknown,roomId:string,sourceKey:string,card:ClipCard):ClipCaptionEntry{
 validateClipCard(card,roomId,sourceKey);const e=value as ClipCaptionEntry;
 if(!e||typeof e!=='object'||Array.isArray(e)||Object.keys(e).sort().join(',')!==['type','version','roomId','sourceKey','clipId','manifestSha256','durationMs','text','model','evidence','signature'].sort().join(',')||e.type!=='ai-clip-caption'||e.version!=='semk2-clip-caption/1'||e.roomId!==roomId||e.sourceKey!==sourceKey||e.clipId!==card.clipId||e.manifestSha256!==card.manifest.sha256||e.durationMs!==card.durationMs||typeof e.text!=='string'||!e.text.trim()||!['deepseek-flash','gpt-6-luna'].includes(e.model)||!Array.isArray(e.evidence)||e.evidence.length<1||e.evidence.length>2||bytes(JSON.stringify(e))>4096)throw Error('Invalid clip caption');
 const proofs=e.evidence.map(p=>{if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).sort().join(',')!=='quote,transcript')throw Error('Invalid caption evidence');return validateClipAudioProof(p.transcript,roomId,sourceKey,binding(card))});
 validateClipCaptionInput(proofs,roomId,sourceKey);validateCommentaryResult({text:e.text,model:e.model,evidence:e.evidence.map(p=>({id:p.transcript.id,revision:p.transcript.revision,quote:p.quote}))},proofs,'clip-caption');
 const {signature,...unsigned}=e;if(!verifySourceSignature(signature,payload(unsigned),sourceKey))throw Error('Caption signature rejected');return e;
}
export function createClipCaptionRoom(added:(entry:ClipCaptionEntry)=>void=()=>{},recognitionAdded:(entry:ClipAudioProof)=>void=()=>{}){
 let ctx:Context|undefined,readContext:Pick<Context,'roomId'|'sourceKey'|'card'>|undefined,version=0,pending=0;const entries=new Map<string,ClipCaptionEntry>(),recognitions=new Map<string,ClipAudioProof>(),passageEntries=new Map<string,ClipAudioPassages>(),seen=new Set<string>(),rates=new Map<string,{at:number;count:number}>();
 function validCard(c:Pick<Context,'roomId'|'sourceKey'|'card'>,id:string){const card=c.card(id);if(!card)return;try{return validateClipCard(card,c.roomId,c.sourceKey)}catch{return}}
 function purge(){const c=ctx;if(!c)return;for(const map of [entries,recognitions])for(const [id,e] of map){const card=validCard(c,id);if(!card||card.manifest.sha256!==e.manifestSha256||card.durationMs!==e.durationMs)map.delete(id)}for(const [id,e] of passageEntries)if(!recognitions.has(id)||JSON.stringify(recognitions.get(id))!==JSON.stringify(e.primary))passageEntries.delete(id)}
 function applyReading(recognition:ClipAudioProof,passages?:ClipAudioPassages){
  purge();
  const id=recognition.clipId,held=recognitions.get(id);
  if(!held && recognitions.size>=CLIP_ROOM_CARD_LIMIT)return false;
  if(!preferIncomingReading({recognition:held,passages:passageEntries.get(id)},{recognition,passages}))return false;
  recognitions.set(id,recognition);
  if(passages)passageEntries.set(id,passages);else passageEntries.delete(id);
  try{recognitionAdded(recognition)}catch{}
  try{ctx?.changed()}catch{}
  return true;
 }
 function apply(e:ClipCaptionEntry){purge();if(entries.has(e.clipId)||seen.has(e.clipId)||seen.size>=2000||entries.size>=CLIP_ROOM_CARD_LIMIT)return false;entries.set(e.clipId,e);seen.add(e.clipId);try{added(e)}catch{}try{ctx?.changed()}catch{}return true}
 function send(peer:string,raw:string){if(bytes(raw)<=4096)ctx?.send(peer,raw)}
 function currentFrame(peer:string,raw:string){
  const c=ctx;if(!c?.current()||!c.peers().includes(peer)||bytes(raw)>4096)return false;
  let m:any;try{m=JSON.parse(raw)}catch{return false}
  if(m?.type==='clip-caption-hello')return Object.keys(m).length===1;
  if(m?.type==='clip-caption-want')return Object.keys(m).sort().join(',')==='clipId,type'&&!!validCard(c,m.clipId);
  if(m?.type==='clip-audio-passages/1'){purge();const e=passageEntries.get(m.primary?.clipId);return !!e&&JSON.stringify(e)===raw}
  if(m?.type==='clip-audio-transcript'){purge();const e=recognitions.get(m.clipId);return !!e&&JSON.stringify(e)===raw}
  if(m?.type!=='ai-clip-caption')return false;
  purge();const e=entries.get(m.clipId);return !!e&&JSON.stringify(e)===raw;
 }
 const sync=createPacedRoomSnapshot({peers:()=>ctx?.current()?ctx.peers():[],frames:()=>{purge();return [...passageEntries.values(),...recognitions.values(),...entries.values()].reverse().map(e=>JSON.stringify(e))},valid:currentFrame,send:(peer,raw)=>ctx?.send(peer,raw)===true});
 return {
  /** Live targeted read: retain the same parent signature, binding and time checks
   * without purging every other caption for each displayed row. */
  readFor(id:string):ClipCaptionReading{
   const owner=ctx,c=owner??readContext,v=version;if(!c)return {};
   const card=validCard(c,id);if(ctx!==owner||version!==v)return {};
   if(!card){entries.delete(id);recognitions.delete(id);passageEntries.delete(id);return {}}
   const matches=(e:ClipCaptionEntry|ClipAudioProof)=>e.manifestSha256===card.manifest.sha256&&e.durationMs===card.durationMs;
   const caption=entries.get(id),recognition=recognitions.get(id);
   if(caption&&!matches(caption))entries.delete(id);if(recognition&&!matches(recognition))recognitions.delete(id);
   const passages=passageEntries.get(id);
   if(passages&&(!recognitions.has(id)||JSON.stringify(recognitions.get(id))!==JSON.stringify(passages.primary)))passageEntries.delete(id);
   return JSON.parse(JSON.stringify({caption:entries.get(id),recognition:recognitions.get(id),passages:passageEntries.get(id)}));
  },
  restoreRecognition(entry:ClipAudioProof){const c=ctx;if(!c?.current())return;try{const parent=validCard(c,entry.clipId);if(parent)applyReading(validateClipRecognition(entry,c.roomId,c.sourceKey,parent))}catch{}},
  recognitions(){purge();return [...recognitions.values()]},
  passages(){purge();return [...passageEntries.values()]},
  restorePassages(entry:ClipAudioPassages){const c=ctx;if(!c?.current())return;try{const parent=validCard(c,entry.primary.clipId);if(parent)applyReading(entry.primary,validateClipAudioPassages(entry,c.roomId,c.sourceKey,parent))}catch{}},
  publishPassages(card:ClipCard,primary:ClipAudioProof,secondary:ClipAudioProof,stillCurrent:()=>boolean=()=>true){const c=ctx;if(!c?.privateKey||!c.current()||!stillCurrent()||!sameCard(validCard(c,card.clipId),card))return false;try{const e=validateClipAudioPassages({type:'clip-audio-passages/1',primary,secondary},c.roomId,c.sourceKey,card);if(!stillCurrent()||!applyReading(e.primary,e))return false;for(const peer of c.peers())send(peer,JSON.stringify(e));return true}catch{return false}},
  publishRecognition(card:ClipCard,proof:ClipAudioProof,stillCurrent:()=>boolean=()=>true){const c=ctx;if(!c?.privateKey||!c.current()||!stillCurrent()||!sameCard(validCard(c,card.clipId),card))return false;const e=validateClipRecognition(proof,c.roomId,c.sourceKey,card);if(!stillCurrent()||!applyReading(e))return false;for(const peer of c.peers())send(peer,JSON.stringify(e));return true},
  restore(entry:ClipCaptionEntry){const c=ctx;if(!c?.current())return;try{const parent=validCard(c,entry.clipId);if(parent)apply(validateClipCaptionEntry(entry,c.roomId,c.sourceKey,parent))}catch{}},
  attach(c:Context){sync.clear();ctx=c;readContext={roomId:c.roomId,sourceKey:c.sourceKey,card:c.card};version++;purge()},detach(){sync.clear();ctx=undefined;version++;rates.clear()},clear(){sync.clear();ctx=undefined;readContext=undefined;version++;entries.clear();recognitions.clear();passageEntries.clear();seen.clear();rates.clear()},list(){purge();return [...entries.values()]},
  async publish(card:ClipCard,result:CommentaryResult,proofs:ClipAudioProof[],stillCurrent:()=>boolean=()=>true){
   const c=ctx,v=version;
   if(!c?.privateKey||!c.current()||pending>=4||!sameCard(validCard(c,card.clipId),card)||!stillCurrent())throw Error('Clip caption unavailable');
   const input=validateClipCaptionInput(proofs,c.roomId,c.sourceKey);
   for(const p of input)validateClipAudioProof(p,c.roomId,c.sourceKey,binding(card));
   const valid=validateCommentaryResult(result,input,'clip-caption');
   const evidence=valid.evidence.map(ref=>({transcript:input.find(p=>p.id===ref.id&&p.revision===ref.revision)!,quote:ref.quote}));
   if(!valid.text||qualifiedClipSample(input)||!supportsClipCaption(valid.text,evidence))return;
   pending++;
   try{
    const unsigned:Unsigned={type:'ai-clip-caption',version:'semk2-clip-caption/1',roomId:c.roomId,sourceKey:c.sourceKey,clipId:card.clipId,manifestSha256:card.manifest.sha256,durationMs:card.durationMs,text:valid.text,model:valid.model,evidence};
    const signature=b64(new Uint8Array(await crypto.subtle.sign('Ed25519',c.privateKey,payload(unsigned))));
    if(ctx!==c||v!==version||!c.current()||!stillCurrent()||!sameCard(validCard(c,card.clipId),card))return;
    const e=validateClipCaptionEntry({...unsigned,signature},c.roomId,c.sourceKey,card);
    if(!apply(e))throw Error('Clip caption already exists or limit reached');
    const raw=JSON.stringify(e);for(const peer of c.peers())send(peer,raw);return e;
   }finally{pending--}
  },
  request(peer:string,clipId:string){if(ctx?.current()&&validCard(ctx,clipId))send(peer,JSON.stringify({type:'clip-caption-want',clipId}))},
  ready(peer:string){const c=ctx;if(!c||!c.current())return;send(peer,JSON.stringify({type:'clip-caption-hello'}));sync.start(peer)},
  tick:sync.tick,canSend:currentFrame,
  receive(peer:string,raw:string){if(bytes(raw)>4096)return false;let m:any;try{m=JSON.parse(raw)}catch{return false}if(m?.type!=='ai-clip-caption'&&m?.type!=='clip-audio-passages/1'&&m?.type!=='clip-audio-transcript'&&m?.type!=='clip-caption-hello'&&m?.type!=='clip-caption-want')return false;const c=ctx;if(!c||!c.current())return true;const now=Date.now(),rate=rates.get(peer);if(!rate||now-rate.at>=10000)rates.set(peer,{at:now,count:1});else if(++rate.count>40)return true;if(m.type==='clip-caption-hello'){if(Object.keys(m).length!==1)return true;sync.start(peer);return true}if(m.type==='clip-caption-want'){if(Object.keys(m).sort().join(',')!=='clipId,type'||typeof m.clipId!=='string')return true;purge();const r=recognitions.get(m.clipId),p=passageEntries.get(m.clipId),e=entries.get(m.clipId);if(r)send(peer,JSON.stringify(r));if(p)send(peer,JSON.stringify(p));if(e)send(peer,JSON.stringify(e));return true}try{const card=validCard(c,m.type==='clip-audio-passages/1'?m.primary?.clipId:m.clipId);if(card){if(m.type==='clip-audio-passages/1')applyReading(m.primary,validateClipAudioPassages(m,c.roomId,c.sourceKey,card));else if(m.type==='clip-audio-transcript')applyReading(validateClipRecognition(m,c.roomId,c.sourceKey,card));else apply(validateClipCaptionEntry(m,c.roomId,c.sourceKey,card))}}catch{}return true},forgetPeer(id:string){sync.forget(id);rates.delete(id)}
 };
}
