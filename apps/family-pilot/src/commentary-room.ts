import canonicalize from 'canonicalize';
import {b64,randomKey,verifySourceSignature} from './authority';
import {validateTranscript,type TranscriptEntry} from './transcript-room';
import {validateCommentaryResult,type CommentaryResult} from './commentary-contract';
export type CommentaryEntry={type:'ai-commentary';version:'semk2-commentary/1';roomId:string;sourceKey:string;id:string;revision:number;text:string;model:'deepseek-flash';evidence:{transcript:TranscriptEntry;quote:string}[];edited:boolean;withdrawn:boolean;signature:string};
type Unsigned=Omit<CommentaryEntry,'signature'>;
type Context={roomId:string;sourceKey:string;privateKey?:CryptoKey;current:()=>boolean;peers:()=>string[];send:(id:string,raw:string)=>boolean;changed:()=>void;transcripts:()=>TranscriptEntry[]};
const bytes=(s:string)=>new TextEncoder().encode(s).length;
const key=(s:unknown)=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s)&&'AEIMQUYcgkosw048'.includes(s[42]);
const payload=(entry:Unsigned)=>new TextEncoder().encode(canonicalize({domain:'same-end.ai-commentary.v1',entry})||'');
export function validateCommentaryEntry(value:unknown,roomId:string,sourceKey:string,known:readonly TranscriptEntry[]=[]):CommentaryEntry{
 const e=value as CommentaryEntry;
 if(!e||typeof e!=='object'||Array.isArray(e)||Object.keys(e).sort().join(',')!==['type','version','roomId','sourceKey','id','revision','text','model','evidence','edited','withdrawn','signature'].sort().join(',')||e.type!=='ai-commentary'||e.version!=='semk2-commentary/1'||e.roomId!==roomId||e.sourceKey!==sourceKey||!key(sourceKey)||!key(e.id)||!Number.isInteger(e.revision)||e.revision<0||e.revision>99||typeof e.edited!=='boolean'||typeof e.withdrawn!=='boolean'||typeof e.text!=='string'||e.text.length>400||bytes(e.text)>640||e.model!=='deepseek-flash'||!Array.isArray(e.evidence)||e.evidence.length<1||e.evidence.length>2||bytes(JSON.stringify(e))>4096||(!e.withdrawn&&!e.text.trim())||(e.withdrawn&&e.text!==''))throw Error('Invalid commentary');
 const evidence=e.evidence.map(p=>{if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).sort().join(',')!=='quote,transcript'||bytes(JSON.stringify(p.transcript))>1200)throw Error('Invalid proof');const t=validateTranscript(p.transcript,roomId,sourceKey);const existing=known.find(k=>k.id===t.id&&k.revision===t.revision);if(existing&&canonicalize(existing)!==canonicalize(t))throw Error('Conflicting transcript');return {id:t.id,revision:t.revision,quote:p.quote}});
 validateCommentaryResult({text:e.withdrawn?'withdrawn':e.text,evidence,model:e.model},e.evidence.map(p=>p.transcript));
 const {signature,...unsigned}=e;if(!verifySourceSignature(signature,payload(unsigned),sourceKey))throw Error('Commentary signature rejected');return e;
}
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
 function apply(e:CommentaryEntry){const old=entries.get(e.id);if(!old&&(seen.has(e.id)||seen.size>=2000))return false;if(old&&(e.revision<=old.revision||canonicalize(e.evidence)!==canonicalize(old.evidence)||old.withdrawn))return false;if(!old&&entries.size>=200)entries.delete(entries.keys().next().value!);entries.set(e.id,e);if(!old){seen.add(e.id);added(e)}ctx?.changed();return true}
 async function issue(base:Omit<Unsigned,'signature'|'type'|'version'|'roomId'|'sourceKey'|'id'|'revision'>,id=randomKey(),revision=0,stillCurrent:()=>boolean=()=>true){const c=ctx,v=version;if(!c?.privateKey||!c.current()||pending>=8)throw Error('Commentary unavailable');pending++;try{const unsigned:Unsigned={type:'ai-commentary',version:'semk2-commentary/1',roomId:c.roomId,sourceKey:c.sourceKey,id,revision,...base};const signature=b64(new Uint8Array(await crypto.subtle.sign('Ed25519',c.privateKey,payload(unsigned))));if(ctx!==c||version!==v||!c.current()||!stillCurrent())return;const e=validateCommentaryEntry({...unsigned,signature},c.roomId,c.sourceKey,c.transcripts());validateKnown(e);if((!e.withdrawn&&stale(e))||!apply(e))throw Error('Commentary stale or limit reached');const raw=JSON.stringify(e);for(const peer of c.peers())c.send(peer,raw)}finally{pending--}}
 return {attach(c:Context){ctx=c;version++;observe(c.transcripts())},detach(){ctx=undefined;version++;rates.clear()},clear(){ctx=undefined;version++;entries.clear();seen.clear();rates.clear();history.clear()},list(){return [...entries.values()]},historySize(){return history.size},stale,proofState,observe,publish(result:CommentaryResult,transcripts:TranscriptEntry[],current:()=>boolean){const valid=validateCommentaryResult(result,transcripts);if(!valid.text)return Promise.resolve();return issue({text:valid.text,model:valid.model,evidence:valid.evidence.map(p=>({transcript:transcripts.find(t=>t.id===p.id&&t.revision===p.revision)!,quote:p.quote})),edited:false,withdrawn:false},undefined,0,current)},edit(id:string,text:string){const e=entries.get(id);if(!e||e.revision>=99||e.withdrawn||stale(e))throw Error('Commentary unavailable');return issue({text:text.trim(),model:e.model,evidence:e.evidence,edited:true,withdrawn:false},id,e.revision+1)},remove(id:string){const e=entries.get(id);if(!e||e.revision>=99||e.withdrawn)throw Error('Commentary unavailable');return issue({text:'',model:e.model,evidence:e.evidence,edited:e.edited,withdrawn:true},id,e.revision+1)},receive(peer:string,raw:string){if(raw.length>4096)return false;let m:any;try{m=JSON.parse(raw)}catch{return false}if(m?.type!=='ai-commentary')return false;const c=ctx;if(!c||!c.current())return true;const now=Date.now(),rate=rates.get(peer);if(!rate||now-rate.at>=10000)rates.set(peer,{at:now,count:1});else if(++rate.count>40)return true;try{observe(c.transcripts());const e=validateCommentaryEntry(m,c.roomId,c.sourceKey,c.transcripts());validateKnown(e);apply(e)}catch{}return true},forgetPeer(id:string){rates.delete(id)}};
}
