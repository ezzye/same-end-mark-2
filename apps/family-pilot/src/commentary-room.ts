import canonicalize from 'canonicalize';
import {b64,randomKey,verifySourceSignature} from './authority';
import {validateTranscript,type TranscriptEntry} from './transcript-room';
import {validateCommentaryResult,validateEditorFields,validateEditorResult,isEditorResult,type CommentaryResult,type EditorPost,type EditorKind} from './commentary-contract';
/** Version 2 is a live-desk Editor post: version 1 plus a signed kind, headline and significance, and
 * `updated`, set when the Editor itself replaced the post with a fuller account of the same moment. */
export type CommentaryEntry={type:'ai-commentary';version:'semk2-commentary/1'|'semk2-commentary/2';kind?:EditorKind;headline?:string;significance?:1|2|3;updated?:boolean;roomId:string;sourceKey:string;id:string;revision:number;text:string;model:'deepseek-flash';evidence:{transcript:TranscriptEntry;quote:string}[];edited:boolean;withdrawn:boolean;signature:string};
type Unsigned=Omit<CommentaryEntry,'signature'>;
type Context={roomId:string;sourceKey:string;privateKey?:CryptoKey;current:()=>boolean;peers:()=>string[];send:(id:string,raw:string)=>boolean;changed:()=>void;transcripts:()=>TranscriptEntry[]};
const bytes=(s:string)=>new TextEncoder().encode(s).length;
const key=(s:unknown)=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s)&&'AEIMQUYcgkosw048'.includes(s[42]);
const payload=(entry:Unsigned)=>new TextEncoder().encode(canonicalize({domain:entry.version==='semk2-commentary/2'?'same-end.ai-commentary.v2':'same-end.ai-commentary.v1',entry})||'');
const V1_KEYS=['type','version','roomId','sourceKey','id','revision','text','model','evidence','edited','withdrawn','signature'],V2_KEYS=[...V1_KEYS,'kind','headline','significance','updated'];
export function validateCommentaryEntry(value:unknown,roomId:string,sourceKey:string,known:readonly TranscriptEntry[]=[]):CommentaryEntry{
 const e=value as CommentaryEntry;
 if(!e||typeof e!=='object'||Array.isArray(e)||!['semk2-commentary/1','semk2-commentary/2'].includes(e.version)||Object.keys(e).sort().join(',')!==[...(e.version==='semk2-commentary/2'?V2_KEYS:V1_KEYS)].sort().join(',')||e.type!=='ai-commentary'||e.roomId!==roomId||e.sourceKey!==sourceKey||!key(sourceKey)||!key(e.id)||!Number.isInteger(e.revision)||e.revision<0||e.revision>99||typeof e.edited!=='boolean'||typeof e.withdrawn!=='boolean'||typeof e.text!=='string'||e.text.length>400||bytes(e.text)>640||e.model!=='deepseek-flash'||!Array.isArray(e.evidence)||e.evidence.length<1||e.evidence.length>2||bytes(JSON.stringify(e))>4096||(!e.withdrawn&&!e.text.trim())||(e.withdrawn&&e.text!==''))throw Error('Invalid commentary');
 const evidence=e.evidence.map(p=>{if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).sort().join(',')!=='quote,transcript'||bytes(JSON.stringify(p.transcript))>1200)throw Error('Invalid proof');const t=validateTranscript(p.transcript,roomId,sourceKey);const existing=known.find(k=>k.id===t.id&&k.revision===t.revision);if(existing&&canonicalize(existing)!==canonicalize(t))throw Error('Conflicting transcript');return {id:t.id,revision:t.revision,quote:p.quote}});
 validateCommentaryResult({text:e.withdrawn?'withdrawn':e.text,evidence,model:e.model},e.evidence.map(p=>p.transcript));
 if(e.version==='semk2-commentary/2'){validateEditorFields({kind:e.kind,headline:e.headline,significance:e.significance},e.withdrawn);if(typeof e.updated!=='boolean')throw Error('Invalid commentary');
  // An unedited quote post is the speakers' words: it must occur in a signed excerpt it cites.
  if(e.kind==='quote'&&!e.edited&&!e.withdrawn&&!e.evidence.some(p=>p.transcript.text.includes(e.text)))throw Error('Invalid quote')}
 const {signature,...unsigned}=e;if(!verifySourceSignature(signature,payload(unsigned),sourceKey))throw Error('Commentary signature rejected');return e;
}
// A sharer's edit keeps the signed label and headline; removal clears the headline with the text.
const editorial=(e:CommentaryEntry,withdrawn=false)=>e.version==='semk2-commentary/2'?{kind:e.kind,headline:withdrawn?'':e.headline,significance:e.significance,updated:e.updated}:{};
export function createCommentaryRoom(added:(entry:CommentaryEntry)=>void){
 let ctx:Context|undefined,version=0,pending=0;const entries=new Map<string,CommentaryEntry>(),seen=new Set<string>(),rates=new Map<string,{at:number;count:number}>();
 const history=new Map<string,{revision:number;canonical:string}>();
 // Current transcript cards and evidence on visible commentary must survive history rotation.
 // Other observations are retained in insertion/revision order up to the fixed limit.
 function observe(transcripts:readonly TranscriptEntry[]){
  const pinned=new Set<string>();
  for(const t of (ctx?.transcripts()??[]).slice(-200))pinned.add(t.id);
  for(const e of entries.values())for(const p of e.evidence)pinned.add(p.transcript.id);
  for(const t of transcripts){
   if(!t||!key(t.id)||!Number.isInteger(t.revision)||t.revision<0||t.revision>99||typeof t.text!=='string'||t.text.length>500)continue;
   const previous=history.get(t.id);if(previous&&t.revision<=previous.revision)continue;
   let canonical:string;try{canonical=canonicalize(t)||''}catch{continue}if(!canonical||canonical.length>4096)continue;
   if(!previous&&history.size>=2000){let victim:string|undefined;for(const id of history.keys()){if(!pinned.has(id)){victim=id;break}}if(victim===undefined)continue;history.delete(victim)}
   if(previous)history.delete(t.id);history.set(t.id,{revision:t.revision,canonical});
  }
 }
 function proofState(e:CommentaryEntry):'current'|'unknown'|'stale'{if(ctx)observe(ctx.transcripts());let unknown=false;for(const p of e.evidence){const h=history.get(p.transcript.id);if(!h){unknown=true;continue}if(h.revision>p.transcript.revision)return 'stale';if(h.revision!==p.transcript.revision||h.canonical!==canonicalize(p.transcript))unknown=true}return unknown?'unknown':'current'}
 const stale=(e:CommentaryEntry)=>proofState(e)==='stale';
 function validateKnown(e:CommentaryEntry){for(const p of e.evidence){const h=history.get(p.transcript.id);if(h&&h.revision===p.transcript.revision&&h.canonical!==canonicalize(p.transcript))throw Error('Conflicting transcript history')}}
 function apply(e:CommentaryEntry){const old=entries.get(e.id);if(!old&&(seen.has(e.id)||seen.size>=2000))return false;if(old){
  if(e.revision<=old.revision||old.withdrawn||old.version!==e.version)return false;
  // An Editor update may replace words, label and evidence of a post the sharer has not edited.
  // Every other revision may change the words or withdraw the post, never its label or evidence.
  const update=e.version==='semk2-commentary/2'&&e.updated===true&&!e.edited&&!e.withdrawn&&!old.edited&&!old.updated;
  // A developed post retains every original proof: correcting any source must still mark it stale.
  if(update&&!old.evidence.every(p=>e.evidence.some(q=>canonicalize(p)===canonicalize(q))))return false;
  if(!update&&(canonicalize(e.evidence)!==canonicalize(old.evidence)||old.kind!==e.kind||old.significance!==e.significance||(!e.withdrawn&&old.headline!==e.headline)||(e.updated??false)!==(old.updated??false)))return false;
 }if(!old&&entries.size>=200)entries.delete(entries.keys().next().value!);entries.set(e.id,e);if(!old){seen.add(e.id);added(e)}ctx?.changed();return true}
 async function issue(base:Omit<Unsigned,'signature'|'type'|'version'|'roomId'|'sourceKey'|'id'|'revision'>,id=randomKey(),revision=0,stillCurrent:()=>boolean=()=>true){const c=ctx,v=version;if(!c?.privateKey||!c.current()||pending>=8)throw Error('Commentary unavailable');pending++;try{const unsigned:Unsigned={type:'ai-commentary',version:base.headline===undefined?'semk2-commentary/1':'semk2-commentary/2',roomId:c.roomId,sourceKey:c.sourceKey,id,revision,...base};const signature=b64(new Uint8Array(await crypto.subtle.sign('Ed25519',c.privateKey,payload(unsigned))));if(ctx!==c||version!==v||!c.current()||!stillCurrent())return;const e=validateCommentaryEntry({...unsigned,signature},c.roomId,c.sourceKey,c.transcripts());validateKnown(e);if((!e.withdrawn&&stale(e))||!apply(e))throw Error('Commentary stale or limit reached');const raw=JSON.stringify(e);for(const peer of c.peers())c.send(peer,raw)}finally{pending--}}
 return {attach(c:Context){ctx=c;version++;observe(c.transcripts())},detach(){ctx=undefined;version++;rates.clear()},clear(){ctx=undefined;version++;entries.clear();seen.clear();rates.clear();history.clear()},list(){return [...entries.values()]},historySize(){return history.size},stale,proofState,observe,publish(result:CommentaryResult|EditorPost,transcripts:TranscriptEntry[],current:()=>boolean){const valid=isEditorResult(result)?validateEditorResult(result,transcripts):validateCommentaryResult(result,transcripts);if(!valid.text)return Promise.resolve();return issue({...(isEditorResult(valid)?{kind:valid.kind,headline:valid.headline,significance:valid.significance,updated:false}:{}),text:valid.text,model:valid.model,evidence:valid.evidence.map(p=>({transcript:transcripts.find(t=>t.id===p.id&&t.revision===p.revision)!,quote:p.quote})),edited:false,withdrawn:false},undefined,0,current)},/** The Editor replaces its own earlier post with the complete account of the same moment. */
  revise(id:string,result:EditorPost,transcripts:TranscriptEntry[],current:()=>boolean){const e=entries.get(id),valid=validateEditorResult(result,transcripts);if(!e||e.version!=='semk2-commentary/2'||e.revision>=99||e.withdrawn||e.edited||e.updated||stale(e)||!valid.text)throw Error('Commentary unavailable');
   // Preserve the whole earlier proof alongside the new one, or decline the combined post.
   const evidence=valid.evidence.map(p=>({transcript:transcripts.find(t=>t.id===p.id&&t.revision===p.revision)!,quote:p.quote}));
   for(const prior of e.evidence){
    if(!transcripts.some(t=>canonicalize(t)===canonicalize(prior.transcript)))throw Error('Commentary unavailable');
    const same=evidence.find(p=>p.transcript.id===prior.transcript.id);
    if(same&&canonicalize(same)!==canonicalize(prior))throw Error('Commentary unavailable');
    if(!same)evidence.push(prior);
   }
   if(evidence.length>2)throw Error('Commentary unavailable');
   return issue({kind:valid.kind,headline:valid.headline,significance:valid.significance,updated:true,text:valid.text,model:valid.model,evidence,edited:false,withdrawn:false},id,e.revision+1,current)},edit(id:string,text:string){const e=entries.get(id);if(!e||e.revision>=99||e.withdrawn||stale(e))throw Error('Commentary unavailable');return issue({...editorial(e),text:text.trim(),model:e.model,evidence:e.evidence,edited:true,withdrawn:false},id,e.revision+1)},remove(id:string){const e=entries.get(id);if(!e||e.revision>=99||e.withdrawn)throw Error('Commentary unavailable');return issue({...editorial(e,true),text:'',model:e.model,evidence:e.evidence,edited:e.edited,withdrawn:true},id,e.revision+1)},receive(peer:string,raw:string){if(raw.length>4096)return false;let m:any;try{m=JSON.parse(raw)}catch{return false}if(m?.type!=='ai-commentary')return false;const c=ctx;if(!c||!c.current())return true;const now=Date.now(),rate=rates.get(peer);if(!rate||now-rate.at>=10000)rates.set(peer,{at:now,count:1});else if(++rate.count>40)return true;try{observe(c.transcripts());const e=validateCommentaryEntry(m,c.roomId,c.sourceKey,c.transcripts());validateKnown(e);apply(e)}catch{}return true},forgetPeer(id:string){rates.delete(id)}};
}
