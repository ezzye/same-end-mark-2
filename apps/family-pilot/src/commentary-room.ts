import {dialogueParts,dialogueSegments} from '../drama-dialogue.mjs';
import {createCommentaryReplay,type ReplayItem} from './commentary-replay';
import {isDeskVersion} from './desk-version';
import {PASSAGE_LIMITS,REPORT_TEXT_LIMITS} from '../commentary-contract.mjs';
import canonicalize from 'canonicalize';
import {b64,unb64,randomKey,verifySourceSignature} from './authority';
import {validateTranscript,type TranscriptEntry} from './transcript-room';
import {isReportPlaceholder} from '../report-contract.mjs';
import {readableNarrative} from './public-narrative';
import {validateCommentaryResult,validateEditorFields,validateEditorResult,isEditorResult,type CommentaryResult,type EditorPost,type EditorKind} from './commentary-contract';
/** Version 2 is a live-desk Editor post: version 1 plus a signed kind, headline and significance, and
 * `updated`, set when the Editor itself replaced the post with a fuller account of the same moment. */
export type CommentaryEntry={type:'ai-commentary';version:'semk2-commentary/1'|'semk2-commentary/2'|'semk2-commentary/3'|'semk2-commentary/4'|'semk2-commentary/5';profile?:'drama';dialogue?:{id:string;index:number;total:number};kind?:EditorKind;headline?:string;significance?:1|2|3;updated?:boolean;roomId:string;sourceKey:string;id:string;revision:number;text:string;model:'deepseek-flash'|'gpt-6-luna';evidence:{transcript:TranscriptEntry;quote:string}[];edited:boolean;withdrawn:boolean;signature:string};
const ENTRY_BYTES_PASSAGE=8192;
/** Version 5 is a report: a `recap` longer than a passage (ADR-115). It travels in the same parts as a passage. */
const REPORT='semk2-commentary/5';
const textChars=(e:CommentaryEntry)=>e.version===REPORT?REPORT_TEXT_LIMITS.chars:(e.version==='semk2-commentary/3'||e.version==='semk2-commentary/4'&&e.profile==='drama')?PASSAGE_LIMITS.chars:400;
const textBytes=(e:CommentaryEntry)=>e.version===REPORT?REPORT_TEXT_LIMITS.bytes:(e.version==='semk2-commentary/3'||e.version==='semk2-commentary/4'&&e.profile==='drama')?PASSAGE_LIMITS.bytes:640;
const entryBytes=(e:CommentaryEntry)=>e.version===REPORT||e.version==='semk2-commentary/3'||e.version==='semk2-commentary/4'&&e.profile==='drama'?ENTRY_BYTES_PASSAGE:4096;
const reportLength=(text:unknown)=>typeof text==='string'&&(text.length>PASSAGE_LIMITS.chars||new TextEncoder().encode(text).length>PASSAGE_LIMITS.bytes);
const FRAME_BYTES=4096, PART_BYTES=2100, PART_TTL=15000;
// Legacy viewers receive a complete, source-signed opening under the same post identity.
function legacyPassage(text:string, headline?:string){
 const opening=text.match(/^(.+?[.!?])(?:\s|$)/s)?.[1]?.trim();
 if(opening && opening.length<=PASSAGE_LIMITS.shortChars && bytes(opening)<=PASSAGE_LIMITS.shortBytes)return opening;
 return headline?.trim()||'Room update';
}
const longText=(text:unknown)=>typeof text==='string'&&(text.length>PASSAGE_LIMITS.shortChars||new TextEncoder().encode(text).length>PASSAGE_LIMITS.shortBytes);
function legacyText(entry:Pick<CommentaryEntry,'version'|'text'|'headline'>){
 if(!longText(entry.text))return entry.text;
 const opening=legacyPassage(entry.text,entry.headline);
 if(entry.version!==REPORT)return opening;
 // Earlier live feeds require two readable sentences even for a signed recap.
 const preview=opening+' Read the full report in the current version of Same End.';
 return !longText(preview)&&readableNarrative(preview)?preview:
  'A longer report is available. Read it in the current version of Same End.';
}
function wireParts(e:CommentaryEntry):string[]{
 const raw=JSON.stringify(e),data=new TextEncoder().encode(raw);
 if(data.length<=FRAME_BYTES)return [raw];
 const total=Math.ceil(data.length/PART_BYTES),parts:string[]=[];
 for(let index=0;index<total;index++)parts.push(JSON.stringify({type:'commentary-part/1',id:e.id,revision:e.revision,signature:e.signature,index,total,data:b64(data.slice(index*PART_BYTES,(index+1)*PART_BYTES))}));
 return parts;
}
type Unsigned=Omit<CommentaryEntry,'signature'>;
type Context={roomId:string;sourceKey:string;privateKey?:CryptoKey;current:()=>boolean;peers:()=>string[];send:(id:string,raw:string)=>boolean;changed:()=>void;transcripts:()=>TranscriptEntry[];transcriptVersion?:()=>number};
const bytes=(s:string)=>new TextEncoder().encode(s).length;
const key=(s:unknown)=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s)&&'AEIMQUYcgkosw048'.includes(s[42]);
const payload=(entry:Unsigned)=>new TextEncoder().encode(canonicalize({domain:entry.version===REPORT?'same-end.ai-commentary.v5':entry.version==='semk2-commentary/4'?'same-end.ai-commentary.v4':entry.version==='semk2-commentary/3'?'same-end.ai-commentary.v3':entry.version==='semk2-commentary/2'?'same-end.ai-commentary.v2':'same-end.ai-commentary.v1',entry})||'');
const V1_KEYS=['type','version','roomId','sourceKey','id','revision','text','model','evidence','edited','withdrawn','signature'],V2_KEYS=[...V1_KEYS,'kind','headline','significance','updated'],V4_KEYS=[...V2_KEYS,'dialogue'],V4_DRAMA_KEYS=[...V2_KEYS,'profile'];
export function validateCommentaryEntry(value:unknown,roomId:string,sourceKey:string,known:readonly TranscriptEntry[]=[]):CommentaryEntry{
 const e=value as CommentaryEntry;
 if(!e||typeof e!=='object'||Array.isArray(e)||!['semk2-commentary/1','semk2-commentary/2','semk2-commentary/3','semk2-commentary/4',REPORT].includes(e.version)||Object.keys(e).sort().join(',')!==[...(e.version==='semk2-commentary/4'?(e.profile==='drama'?V4_DRAMA_KEYS:V4_KEYS):isDeskVersion(e.version)?V2_KEYS:V1_KEYS)].sort().join(',')||e.type!=='ai-commentary'||e.roomId!==roomId||e.sourceKey!==sourceKey||!key(sourceKey)||!key(e.id)||!Number.isInteger(e.revision)||e.revision<0||e.revision>99||typeof e.edited!=='boolean'||typeof e.withdrawn!=='boolean'||typeof e.text!=='string'||e.text.length>textChars(e)||bytes(e.text)>textBytes(e)||!['deepseek-flash','gpt-6-luna'].includes(e.model)||!Array.isArray(e.evidence)||e.evidence.length<1||e.evidence.length>2||bytes(JSON.stringify(e))>entryBytes(e)||(!e.withdrawn&&!e.text.trim())||(e.withdrawn&&e.text!==''))throw Error('Invalid commentary');
 if(e.version==='semk2-commentary/4'&&e.profile!=='drama'&&(!e.dialogue||Object.keys(e.dialogue).sort().join(',')!=='id,index,total'||!key(e.dialogue.id)||!Number.isInteger(e.dialogue.index)||!Number.isInteger(e.dialogue.total)||e.dialogue.total<2||e.dialogue.total>64||e.dialogue.index<0||e.dialogue.index>=e.dialogue.total||e.kind!=='quote'))throw Error('Invalid dialogue group');
 const evidence=e.evidence.map(p=>{if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).sort().join(',')!=='quote,transcript'||bytes(JSON.stringify(p.transcript))>1200)throw Error('Invalid proof');const t=validateTranscript(p.transcript,roomId,sourceKey);const existing=known.find(k=>k.id===t.id&&k.revision===t.revision);if(existing&&canonicalize(existing)!==canonicalize(t))throw Error('Conflicting transcript');return {id:t.id,revision:t.revision,quote:p.quote}});
 validateCommentaryResult({text:e.withdrawn?'withdrawn':e.text,evidence,model:e.model},e.evidence.map(p=>p.transcript),e.version===REPORT?'report':(e.version==='semk2-commentary/3'||e.version==='semk2-commentary/4'&&e.profile==='drama'&&!['quote','correction','explainer'].includes(e.kind??''))?'passage':'commentary');
 // A passage is only for copy too long for the earlier format, and never for the speakers' own words or glossary wording.
 if(e.version==='semk2-commentary/3'&&!e.withdrawn&&(e.kind==='quote'||e.kind==='explainer'||e.kind==='correction'||(e.revision===0&&e.text.length<=PASSAGE_LIMITS.shortChars&&bytes(e.text)<=PASSAGE_LIMITS.shortBytes)))throw Error('Invalid commentary');
 // A report is the Editor's long form and nothing else; shorter copy uses the earlier formats.
 if(e.version===REPORT&&(e.kind!=='recap'||(!e.withdrawn&&!e.edited&&!reportLength(e.text))))throw Error('Invalid commentary');
 if(isDeskVersion(e.version)){validateEditorFields({kind:e.kind,headline:e.headline,significance:e.significance},e.withdrawn);if(typeof e.updated!=='boolean')throw Error('Invalid commentary');
  // An unedited quote post is the speakers' words: it must occur in a signed excerpt it cites.
  if(e.kind==='quote'&&!e.edited&&!e.withdrawn&&!e.evidence.some(p=>p.transcript.text.includes(e.text)))throw Error('Invalid quote')}
 const {signature,...unsigned}=e;if(!verifySourceSignature(signature,payload(unsigned),sourceKey))throw Error('Commentary signature rejected');return e;
}
export function validateCommentaryFallback(value:unknown, entry:CommentaryEntry) {
 if(entry.version!=='semk2-commentary/3'&&entry.version!=='semk2-commentary/4'&&entry.version!==REPORT)throw Error('Invalid commentary fallback');
 const legacy=validateCommentaryEntry(value,entry.roomId,entry.sourceKey);
 const {signature:_signature,version:_version,profile:_profile,dialogue:_dialogue,text:_text,...subject}=entry;
 const {signature:_legacySignature,version,text:opening,...legacySubject}=legacy;
 if(version!=='semk2-commentary/2'||opening!==legacyText(entry)||
    canonicalize(subject)!==canonicalize(legacySubject))throw Error('Invalid commentary fallback');
 return legacy;
}
// A sharer's edit keeps the signed label and headline; removal clears the headline with the text.
const editorial=(e:CommentaryEntry,withdrawn=false)=>isDeskVersion(e.version)?{kind:e.kind,headline:withdrawn?'':e.headline,significance:e.significance,updated:e.updated,...(e.version==='semk2-commentary/4'?(e.profile==='drama'?{profile:'drama' as const}:{dialogue:e.dialogue}):{})}:{};
export function createCommentaryRoom(added:(entry:CommentaryEntry)=>void, locallyIssued?:(entry:CommentaryEntry)=>void, accepted?:(entry:CommentaryEntry,fallback?:CommentaryEntry)=>void){
 let ctx:Context|undefined,version=0,pending=0;const entries=new Map<string,CommentaryEntry>(),seen=new Set<string>(),rates=new Map<string,{at:number;count:number}>();
 let observedTranscriptVersion:number|undefined;
 const history=new Map<string,{revision:number;canonical:string}>();
 const ackPeers=new Set<string>(),syncPeers=new Set<string>(),passagePeers=new Set<string>(),dialoguePeers=new Set<string>(),reportPeers=new Set<string>();
 // Each peer gets the fullest form it has said it can read; the rest get the signed opening.
 const forPeer=(peer:string,e:CommentaryEntry,fallback=fallbacks.get(e.id))=>(e.version===REPORT?reportPeers:e.version==='semk2-commentary/4'?dialoguePeers:passagePeers).has(peer)?e:(fallback??e);
 const fallbacks=new Map<string,CommentaryEntry>();
 const assemblies=new Map<string,Map<string,{at:number;id:string;revision:number;signature:string;parts:(string|undefined)[]}>>();
 const pendingSnapshots=new Map<string,string>(),controlRates=new Map<string,{at:number;count:number}>();
 function allowControl(peer:string,type:string){const k=peer+':'+type,now=Date.now(),r=controlRates.get(k);if(!r||now-r.at>=10000){controlRates.set(k,{at:now,count:1});return true}return ++r.count<=40}
 const replayQueue=createCommentaryReplay({
  current:peer=>!!ctx?.privateKey&&ctx.current()&&ctx.peers().includes(peer),
  valid:item=>{
   if(item.kind==='post')return entries.get(item.id)?.signature===item.signature||fallbacks.get(item.id)?.signature===item.signature;
   if(item.dependentPost)observeCurrentTranscripts();
   return history.get(item.id)?.canonical===item.rawProof;
  },
  nextProof:(post,acknowledged)=>{
   const c=ctx,e=entries.get(post.id);
   if(!c||!e||e.roomId!==c.roomId||e.sourceKey!==c.sourceKey||e.kind!=='correction'||e.edited||e.withdrawn)return;
   observeCurrentTranscripts();
   // A newly spoken correction usually cites a new transcript at revision zero.
   // Send only its cited proofs here, just before the replayed correction.
   for(const {transcript} of e.evidence){
    const h=history.get(transcript.id);
    if(!h||h.revision<transcript.revision||(h.revision===transcript.revision&&h.canonical!==canonicalize(transcript)))continue;
    const proof=proofItem(h.canonical,c);
    if(proof&&acknowledged.get(proof.id)!==proof.signature)return proof;
   }
  },
  send:(peer,raw)=>sendWire(peer,raw),
 });
 function sendWire(peer:string,raw:string){
  const c=ctx;if(!c)return false;
  if(bytes(raw)<=FRAME_BYTES)return c.send(peer,raw);
  let e:CommentaryEntry;try{e=JSON.parse(raw)}catch{return false}
  if(!passagePeers.has(peer)||e.type!=='ai-commentary'||!(e.version==='semk2-commentary/3'||e.version==='semk2-commentary/4'&&dialoguePeers.has(peer)||e.version===REPORT&&reportPeers.has(peer))||entries.get(e.id)?.signature!==e.signature)return false;
  for(const part of wireParts(e))if(bytes(part)>FRAME_BYTES||!c.send(peer,part))return false;
  return true;
 }
 function postItem(e:CommentaryEntry,modern:boolean):ReplayItem {
  const marker=modern?JSON.stringify({type:'commentary-snapshot/1',id:e.id,revision:e.revision,signature:e.signature}):undefined;
  return {kind:'post',id:e.id,revision:e.revision,signature:e.signature,raw:JSON.stringify(e),marker};
 }
 function proofItem(canonical:string,c:Context):ReplayItem|undefined {
  try{
   const t=validateTranscript(JSON.parse(canonical),c.roomId,c.sourceKey);
   return {kind:'proof',id:t.id,revision:t.revision,signature:t.signature,raw:JSON.stringify({type:'commentary-proof/1',transcript:t}),rawProof:canonical};
  }catch{}
 }
 function replay(peer:string,modern:boolean) {
  const c=ctx;if(!c?.privateKey||!c.current()||!c.peers().includes(peer))return;
  const proofs:ReplayItem[]=[];
  if(modern){
   observeCurrentTranscripts();
   const ids=new Set([...entries.values()].flatMap(e=>e.evidence.map(p=>p.transcript.id)));
   for(const id of ids){
    const h=history.get(id);if(!h||h.revision===0)continue;
    const proof=proofItem(h.canonical,c);
    if(proof)proofs.push(proof);
   }
  }
  replayQueue.start(peer,[...proofs,...[...entries.values()].map(e=>postItem(forPeer(peer,e),modern))],modern);
 }
 // Current transcript cards and evidence on visible commentary must survive history rotation.
 // Other observations are retained in insertion/revision order up to the fixed limit.
 function observe(transcripts:readonly TranscriptEntry[],visible:readonly TranscriptEntry[]=ctx?.transcripts()??[]){
  const pinned=new Set<string>();
  for(const t of visible.slice(-200))pinned.add(t.id);
  for(const e of entries.values())for(const p of e.evidence)pinned.add(p.transcript.id);
  for(const t of transcripts){
   if(!t||!key(t.id)||!Number.isInteger(t.revision)||t.revision<0||t.revision>99||typeof t.text!=='string'||t.text.length>500)continue;
   const previous=history.get(t.id);if(previous&&t.revision<=previous.revision)continue;
   let canonical:string;try{canonical=canonicalize(t)||''}catch{continue}if(!canonical||canonical.length>ENTRY_BYTES_PASSAGE)continue;
   if(!previous&&history.size>=2000){let victim:string|undefined;for(const id of history.keys()){if(!pinned.has(id)){victim=id;break}}if(victim===undefined)continue;history.delete(victim)}
   if(previous)history.delete(t.id);history.set(t.id,{revision:t.revision,canonical});
  }
 }
 // A transcript revision can change every post that cites it. Only skip walking
 // the admitted transcript list when its owner confirms the same version.
 function observeCurrentTranscripts(){
  if(!ctx)return;
  const current=ctx.transcriptVersion?.();
  if(current!==undefined && current===observedTranscriptVersion)return;
  const visible=ctx.transcripts();
  observe(visible,visible);
  observedTranscriptVersion=current;
 }
 function proofState(e:CommentaryEntry):'current'|'unknown'|'stale'{observeCurrentTranscripts();let unknown=false;for(const p of e.evidence){const h=history.get(p.transcript.id);if(!h){unknown=true;continue}if(h.revision>p.transcript.revision)return 'stale';if(h.revision!==p.transcript.revision||h.canonical!==canonicalize(p.transcript))unknown=true}return unknown?'unknown':'current'}
 const stale=(e:CommentaryEntry)=>proofState(e)==='stale';
 function validateKnown(e:CommentaryEntry){for(const p of e.evidence){const h=history.get(p.transcript.id);if(h&&h.revision===p.transcript.revision&&h.canonical!==canonicalize(p.transcript))throw Error('Conflicting transcript history')}}
 function apply(e:CommentaryEntry,snapshot=false,restored=false){const old=entries.get(e.id);if(!old&&(seen.has(e.id)||seen.size>=2000))return false;if(old){
  // A source-signed v2 opening can be replaced by its full v3 counterpart at
  // the same revision when the viewer's capability handshake completes.
  if(e.revision===old.revision&&old.version==='semk2-commentary/2'&&e.version==='semk2-commentary/4'&&!old.withdrawn){
   const {version:ov,signature:os,text:ot,...o}=old,{version:nv,signature:ns,dialogue:nd,profile:np,text:nt,...n}=e;
   if(ot!==nt&&ot!==legacyPassage(nt,e.headline))return false;
   if(canonicalize(o)!==canonicalize(n))return false;
   entries.set(e.id,e);if(!restored)ctx?.changed();return true;
  }
  if(e.revision===old.revision&&old.version==='semk2-commentary/2'&&(e.version==='semk2-commentary/3'||e.version===REPORT)&&(old.text===e.text||old.text===legacyText(e))&&!old.withdrawn){
   const {version:ov,text:ot,signature:os,...o}=old,{version:nv,text:nt,signature:ns,...n}=e;
   if(canonicalize(o)!==canonicalize(n))return false;
   entries.set(e.id,e);if(!restored)ctx?.changed();return true;
  }
  if(e.revision<=old.revision||old.withdrawn||!(old.version===e.version||old.version==='semk2-commentary/2'&&(e.version==='semk2-commentary/3'||e.version==='semk2-commentary/4'||e.version===REPORT)))return false;
  if(old.version==='semk2-commentary/4'&&(old.profile!==e.profile||canonicalize(old.dialogue??null)!==canonicalize(e.dialogue??null)))return false;
  const changedUpdate=isDeskVersion(e.version)&&e.updated===true&&!old.updated;
  if(snapshot){
   // A skipped Editor update is valid only before any sharer edit and must
   // retain all previously signed evidence. Edits and withdrawals never undo.
   if(old.edited&&!e.edited)return false;
   if(old.updated&&!e.updated)return false;
   if(!changedUpdate&&!e.edited&&!e.withdrawn&&e.text!==old.text)return false;
   if(changedUpdate){
    if(old.edited||!old.evidence.every(p=>e.evidence.some(q=>canonicalize(p)===canonicalize(q))))return false;
   }else if(canonicalize(e.evidence)!==canonicalize(old.evidence)||old.kind!==e.kind||old.significance!==e.significance||(!e.withdrawn&&old.headline!==e.headline))return false;
  }else{
   const update=changedUpdate&&!e.edited&&!e.withdrawn&&!old.edited;
   if(update&&!old.evidence.every(p=>e.evidence.some(q=>canonicalize(p)===canonicalize(q))))return false;
   if(!update&&(canonicalize(e.evidence)!==canonicalize(old.evidence)||old.kind!==e.kind||old.significance!==e.significance||(!e.withdrawn&&old.headline!==e.headline)||(e.updated??false)!==(old.updated??false)))return false;
  }
 }if(!old&&entries.size>=200){const victim=entries.keys().next().value!;entries.delete(victim);fallbacks.delete(victim)}entries.set(e.id,e);if(!old){seen.add(e.id);if(!restored)added(e)}if(!restored)ctx?.changed();return true}
 function restore(value:unknown,savedFallback?:unknown) {
  const c=ctx;if(!c?.current())return;
  try {
   observeCurrentTranscripts();
   const entry=validateCommentaryEntry(value,c.roomId,c.sourceKey,c.transcripts());
   validateKnown(entry);
   if(!apply(entry,true,true))return;
   fallbacks.delete(entry.id);
   if(savedFallback)try{fallbacks.set(entry.id,validateCommentaryFallback(savedFallback,entry))}catch{}
   return entry;
  }catch{/* Reject unauthenticated or conflicting stored commentary. */}
 }
 async function issue(base:Omit<Unsigned,'signature'|'type'|'version'|'roomId'|'sourceKey'|'id'|'revision'>,id=randomKey(),revision=0,stillCurrent:()=>boolean=()=>true,ordered=false){const c=ctx,v=version;if(!c?.privateKey||!c.current()||pending>=8)throw Error('Commentary unavailable');pending++;
 try{
  const old=entries.get(id),unsigned:Unsigned={type:'ai-commentary',version:base.dialogue||base.profile==='drama'?'semk2-commentary/4':base.headline===undefined?'semk2-commentary/1':old?.version===REPORT||base.kind==='recap'&&reportLength(base.text)?REPORT:old?.version==='semk2-commentary/3'||longText(base.text)?'semk2-commentary/3':'semk2-commentary/2',roomId:c.roomId,sourceKey:c.sourceKey,id,revision,...base};
  if(unsigned.version===REPORT&&old&&isReportPlaceholder(old)&&unsigned.evidence.length>old.evidence.length&&
     bytes(JSON.stringify({...unsigned,signature:'A'.repeat(86)}))>ENTRY_BYTES_PASSAGE)unsigned.evidence=old.evidence;
  const signature=b64(new Uint8Array(await crypto.subtle.sign('Ed25519',c.privateKey,payload(unsigned))));if(ctx!==c||version!==v||!c.current()||!stillCurrent())return;const e=validateCommentaryEntry({...unsigned,signature},c.roomId,c.sourceKey,c.transcripts());validateKnown(e);
 let fallback:CommentaryEntry|undefined;
 if(e.version==='semk2-commentary/3'||e.version==='semk2-commentary/4'||e.version===REPORT){
  const {dialogue:_dialogue,profile:_profile,...legacyBase}=unsigned;
  const legacy:Unsigned={...legacyBase,version:'semk2-commentary/2',text:legacyText(e)};
  const legacySignature=b64(new Uint8Array(await crypto.subtle.sign('Ed25519',c.privateKey,payload(legacy))));
  if(ctx!==c||version!==v||!c.current()||!stillCurrent())return;
  fallback=validateCommentaryEntry({...legacy,signature:legacySignature},c.roomId,c.sourceKey,c.transcripts());
 }
 if((!e.withdrawn&&stale(e))||!apply(e))throw Error('Commentary stale or limit reached');
 if(fallback)fallbacks.set(id,fallback);else fallbacks.delete(id);
 try{accepted?.(e,fallback)}catch{}
 for(const peer of c.peers()){const selected=forPeer(peer,e,fallback);if(!ordered||!ackPeers.has(peer))sendWire(peer,JSON.stringify(selected));if(ackPeers.has(peer))replayQueue.append(peer,postItem(selected,true))}
 try{locallyIssued?.(e)}catch{/* A capture observer cannot undo a signed publication. */}
 }finally{pending--}}
 return {attach(c:Context){replayQueue.clear();ackPeers.clear();syncPeers.clear();passagePeers.clear();dialoguePeers.clear();reportPeers.clear();pendingSnapshots.clear();assemblies.clear();controlRates.clear();ctx=c;version++;observedTranscriptVersion=undefined;observeCurrentTranscripts()},detach(){replayQueue.clear();ackPeers.clear();syncPeers.clear();passagePeers.clear();dialoguePeers.clear();reportPeers.clear();pendingSnapshots.clear();assemblies.clear();controlRates.clear();ctx=undefined;version++;rates.clear()},clear(){replayQueue.clear();ackPeers.clear();syncPeers.clear();passagePeers.clear();dialoguePeers.clear();reportPeers.clear();pendingSnapshots.clear();assemblies.clear();controlRates.clear();ctx=undefined;version++;entries.clear();fallbacks.clear();seen.clear();rates.clear();history.clear()},restore,storedFallback:(id:string)=>fallbacks.get(id),list(){return [...entries.values()]},canSend(raw:string){try{const m=JSON.parse(raw);if(m.type==='ai-commentary'||m.type==='commentary-snapshot/1')return entries.get(m.id)?.signature===m.signature||fallbacks.get(m.id)?.signature===m.signature;if(m.type==='commentary-part/1'){const e=entries.get(m.id);return !!e&&(e.version==='semk2-commentary/3'||e.version==='semk2-commentary/4'||e.version===REPORT)&&e.signature===m.signature&&wireParts(e).includes(raw)}if(m.type==='commentary-proof/1')return history.get(m.transcript?.id)?.canonical===canonicalize(m.transcript);return true}catch{return false}},historySize(){return history.size},stale,proofState,observe,observeCurrentTranscripts,publish(result:CommentaryResult|EditorPost,transcripts:TranscriptEntry[],current:()=>boolean,profile?:'drama'){ const valid=isEditorResult(result)?validateEditorResult(result,transcripts):validateCommentaryResult(result,transcripts);if(!valid.text)return Promise.resolve();
   // Issue each exact source segment as an ordinary signed quote, so peers that
   // predate the dialogue exchange can still receive all its words.
   const exchange=isEditorResult(valid)&&valid.kind==='quote'&&(valid.text===valid.evidence.map(p=>p.quote).join('\n\n')||valid.text===valid.evidence.map(p=>transcripts.find(t=>t.id===p.id&&t.revision===p.revision)?.text).join('\n\n'))&&(valid.evidence.length>1||longText(valid.text)||valid.evidence.some(p=>p.quote.length>120||bytes(p.quote)>160));
   if(exchange)return (async()=>{const parts=dialogueParts(dialogueSegments(valid.text,valid.evidence,transcripts)),group=randomKey();for(const [index,part] of parts.entries()){if(!current())return;await issue({kind:'quote',headline:'From the scene',significance:valid.significance,updated:false,...(parts.length>1?{dialogue:{id:group,index,total:parts.length}}:{}),text:part.text,model:valid.model,evidence:[{transcript:transcripts.find(t=>t.id===part.evidence.id&&t.revision===part.evidence.revision)!,quote:part.evidence.quote}],edited:false,withdrawn:false},undefined,0,current,true)}})();
   return issue({...(isEditorResult(valid)?{kind:valid.kind,headline:valid.headline,significance:valid.significance,updated:false,...(profile==='drama'?{profile:'drama' as const}:{})}:{}),text:valid.text,model:valid.model,evidence:valid.evidence.map(p=>({transcript:transcripts.find(t=>t.id===p.id&&t.revision===p.revision)!,quote:p.quote})),edited:false,withdrawn:false},undefined,0,current)},/** Replace a held place with its report (ADR-114, ADR-115). The place's own citation is kept. */
  fillReport(id:string,report:EditorPost,transcripts:TranscriptEntry[],current:()=>boolean){const e=entries.get(id);validateCommentaryResult({text:report.text,evidence:report.evidence,model:report.model},transcripts,'report');validateEditorFields(report,false);
   if(!e||!isReportPlaceholder(e)||e.revision!==0||stale(e)||report.kind!=='recap'||!report.text.trim())throw Error('Commentary unavailable');
   const evidence=report.evidence.map(p=>({transcript:transcripts.find(t=>t.id===p.id&&t.revision===p.revision)!,quote:p.quote}));
   for(const prior of e.evidence)if(!evidence.some(p=>canonicalize(p)===canonicalize(prior)))throw Error('Commentary unavailable');
   return issue({kind:'recap',headline:report.headline,significance:report.significance,updated:true,text:report.text,model:report.model,evidence,edited:false,withdrawn:false},id,1,current)
    .then(()=>entries.get(id)?.revision===1&&entries.get(id)?.updated===true)},
  /** Sign a post that keeps a place in the feed for writing still to come (ADR-114). Resolves to its id once it stands. */
  hold(result:EditorPost,transcripts:TranscriptEntry[],current:()=>boolean):Promise<string|undefined>{const valid=validateEditorResult(result,transcripts),id=randomKey();return issue({kind:valid.kind,headline:valid.headline,significance:valid.significance,updated:false,text:valid.text,model:valid.model,evidence:valid.evidence.map(p=>({transcript:transcripts.find(t=>t.id===p.id&&t.revision===p.revision)!,quote:p.quote})),edited:false,withdrawn:false},id,0,current).then(()=>entries.get(id)?.revision===0?id:undefined)},/** The Editor replaces its own earlier post with the complete account of the same moment. */
  revise(id:string,result:EditorPost,transcripts:TranscriptEntry[],current:()=>boolean){const e=entries.get(id),valid=validateEditorResult(result,transcripts);if(!e||!isDeskVersion(e.version)||e.revision>=99||e.withdrawn||e.edited||e.updated||stale(e)||!valid.text)throw Error('Commentary unavailable');
   // Preserve the whole earlier proof alongside the new one, or decline the combined post.
   const evidence=valid.evidence.map(p=>({transcript:transcripts.find(t=>t.id===p.id&&t.revision===p.revision)!,quote:p.quote}));
   for(const prior of e.evidence){
    if(!transcripts.some(t=>canonicalize(t)===canonicalize(prior.transcript)))throw Error('Commentary unavailable');
    const same=evidence.find(p=>p.transcript.id===prior.transcript.id);
    if(same&&canonicalize(same)!==canonicalize(prior))throw Error('Commentary unavailable');
    if(!same)evidence.push(prior);
   }
   if(evidence.length>2)throw Error('Commentary unavailable');
   return issue({kind:valid.kind,headline:valid.headline,significance:valid.significance,updated:true,...(e.profile==='drama'?{profile:'drama' as const}:{}),text:valid.text,model:valid.model,evidence,edited:false,withdrawn:false},id,e.revision+1,current)},edit(id:string,text:string){const e=entries.get(id);if(!e||e.revision>=99||e.withdrawn||stale(e))throw Error('Commentary unavailable');return issue({...editorial(e),text:text.trim(),model:e.model,evidence:e.evidence,edited:true,withdrawn:false},id,e.revision+1)},remove(id:string){const e=entries.get(id);if(!e||e.revision>=99||e.withdrawn)throw Error('Commentary unavailable');return issue({...editorial(e,true),text:'',model:e.model,evidence:e.evidence,edited:e.edited,withdrawn:true},id,e.revision+1)},ready(peer:string){const c=ctx;if(!c||!c.current()||!c.peers().includes(peer))return;if(c.privateKey)replay(peer,false);else {syncPeers.add(peer);c.send(peer,JSON.stringify({type:'commentary-hello/4'}));c.send(peer,JSON.stringify({type:'commentary-hello/3'}));c.send(peer,JSON.stringify({type:'commentary-hello/2'}));c.send(peer,JSON.stringify({type:'commentary-hello/1'}))}},receive(peer:string,raw:string,assembled=false){if(bytes(raw)>(assembled?ENTRY_BYTES_PASSAGE:FRAME_BYTES))return false;let m:any;try{m=JSON.parse(raw)}catch{return false}if(!['ai-commentary','commentary-hello/1','commentary-hello/2','commentary-hello/3','commentary-hello/4','commentary-ack/1','commentary-proof/1','commentary-snapshot/1','commentary-part/1'].includes(m?.type))return false;const c=ctx;if(!c||!c.current())return true;
 if(assembled&&(m.type!=='ai-commentary'||!['semk2-commentary/3','semk2-commentary/4',REPORT].includes(m.version)))return true;
 if(m.type==='commentary-part/1'){
  if(assembled||c.privateKey||!syncPeers.has(peer)||!allowControl(peer,m.type)||Object.keys(m).sort().join(',')!=='data,id,index,revision,signature,total,type'||!key(m.id)||!Number.isInteger(m.revision)||m.revision<0||m.revision>99||typeof m.signature!=='string'||m.signature.length>100||!Number.isInteger(m.total)||m.total<2||m.total>4||!Number.isInteger(m.index)||m.index<0||m.index>=m.total||typeof m.data!=='string'||m.data.length>2800||!/^[A-Za-z0-9_-]+$/.test(m.data))return true;
  const now=Date.now();for(const [p,items] of assemblies){for(const [sig,a] of items)if(now-a.at>PART_TTL)items.delete(sig);if(!items.size)assemblies.delete(p)}
  let items=assemblies.get(peer);if(!items){if(assemblies.size>=8)return true;items=new Map();assemblies.set(peer,items)}
  let a=items.get(m.signature);if(!a){if(items.size>=4)return true;a={at:now,id:m.id,revision:m.revision,signature:m.signature,parts:Array.from({length:m.total},()=>undefined)};items.set(m.signature,a)}
  if(a.id!==m.id||a.revision!==m.revision||a.parts.length!==m.total||a.parts[m.index]&&a.parts[m.index]!==m.data){items.delete(m.signature);return true}
  a.parts[m.index]=m.data;
  if(a.parts.every(x=>typeof x==='string')){
   items.delete(m.signature);if(!items.size)assemblies.delete(peer);
   try{const chunks=a.parts.map(x=>unb64(x!));const total=chunks.reduce((n,x)=>n+x.length,0);if(total>ENTRY_BYTES_PASSAGE)return true;const joined=new Uint8Array(total);let offset=0;for(const chunk of chunks){joined.set(chunk,offset);offset+=chunk.length}const text=new TextDecoder('utf-8',{fatal:true}).decode(joined),entry=JSON.parse(text);if(entry.id!==a.id||entry.revision!==a.revision||entry.signature!==a.signature)return true;this.receive(peer,text,true)}catch{}
  }return true;
 }
 if(m.type==='commentary-hello/4'){if(c.privateKey&&c.peers().includes(peer)&&Object.keys(m).length===1&&!reportPeers.has(peer)){reportPeers.add(peer);dialoguePeers.add(peer);passagePeers.add(peer);ackPeers.add(peer);replay(peer,true)}return true}
 if(m.type==='commentary-hello/3'){if(c.privateKey&&c.peers().includes(peer)&&Object.keys(m).length===1&&!dialoguePeers.has(peer)){dialoguePeers.add(peer);passagePeers.add(peer);ackPeers.add(peer);replay(peer,true)}return true}
 if(m.type==='commentary-hello/2'){if(c.privateKey&&c.peers().includes(peer)&&Object.keys(m).length===1&&!passagePeers.has(peer)){passagePeers.add(peer);ackPeers.add(peer);replay(peer,true)}return true}
 if(m.type==='commentary-hello/1'){if(c.privateKey&&c.peers().includes(peer)&&Object.keys(m).length===1&&!ackPeers.has(peer)){ackPeers.add(peer);replay(peer,true)}return true}
 if(m.type==='commentary-proof/1'){if(!allowControl(peer,m.type))return true;if(!c.privateKey&&syncPeers.has(peer)&&Object.keys(m).sort().join(',')==='transcript,type')try{const t=validateTranscript(m.transcript,c.roomId,c.sourceKey);observe([t]);c.changed();c.send(peer,JSON.stringify({type:'commentary-ack/1',id:t.id,revision:t.revision,signature:t.signature}))}catch{}return true}
 if(m.type==='commentary-ack/1'){
  if(Object.keys(m).sort().join(',')==='id,revision,signature,type')replayQueue.acknowledge(peer,m.id,m.revision,m.signature);
  return true;
 }
 if(m.type==='commentary-snapshot/1'){
  if(!allowControl(peer,m.type))return true;
  if(!c.privateKey&&syncPeers.has(peer)&&Object.keys(m).sort().join(',')==='id,revision,signature,type'&&key(m.id)&&Number.isInteger(m.revision)&&m.revision>=0&&m.revision<=99&&typeof m.signature==='string'&&m.signature.length<=100)pendingSnapshots.set(peer,m.signature);
  return true;
 }
const now=Date.now(),rate=rates.get(peer);if(!rate||now-rate.at>=10000)rates.set(peer,{at:now,count:1});else if(++rate.count>40)return true;try{observeCurrentTranscripts();const e=validateCommentaryEntry(m,c.roomId,c.sourceKey,c.transcripts());validateKnown(e);const snapshot=pendingSnapshots.get(peer)===e.signature;pendingSnapshots.delete(peer);if(apply(e,snapshot))try{accepted?.(e)}catch{}if(!c.privateKey&&syncPeers.has(peer))c.send(peer,JSON.stringify({type:'commentary-ack/1',id:e.id,revision:e.revision,signature:e.signature}))}catch{}return true},forgetPeer(id:string){replayQueue.stop(id);ackPeers.delete(id);syncPeers.delete(id);passagePeers.delete(id);dialoguePeers.delete(id);reportPeers.delete(id);pendingSnapshots.delete(id);assemblies.delete(id);for(const k of controlRates.keys())if(k.startsWith(id+':'))controlRates.delete(k);rates.delete(id)}};
}
