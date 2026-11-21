import {ROOM_LIFETIME_MS} from '../room-lifetime.mjs';
import {validateTranscript as validateSignedTranscript,transcriptPayload} from '../transcript-contract.mjs';
import {b64,randomKey} from './authority';

export type TranscriptEntry={type:'automatic-transcript';version:'semk2-transcript/1'|'semk2-transcript/2';concern?:'repetitive-speech';roomId:string;sourceKey:string;id:string;revision:number;text:string;startMs:number;endMs:number;signature:string};
type Unsigned=Omit<TranscriptEntry,'signature'>;
type Context={roomId:string;sourceKey:string;privateKey?:CryptoKey;current:()=>boolean;peers:()=>string[];send:(id:string,raw:string)=>boolean;changed:()=>void};
export function validateTranscript(value:unknown,roomId:string,sourceKey:string):TranscriptEntry{return validateSignedTranscript(value,roomId,sourceKey) as TranscriptEntry}
// Retain IDs for a day of one new publication per 500 ms, without retaining evicted text.
const MAX_TRANSCRIPT_IDS=ROOM_LIFETIME_MS/500+1;
/** Private bounded in-memory room state. Only the source key may issue revisions. */
export function createTranscriptRoom(added:(entry:TranscriptEntry)=>void,accepted?:(entry:TranscriptEntry)=>void){
 let ctx:Context|undefined,version=0,pending=0,transcriptVersion=0;const entries=new Map<string,TranscriptEntry>(),seen=new Set<string>(),rates=new Map<string,{at:number,count:number}>();
 const notify=()=>{try{ctx?.changed()}catch{}};
 function apply(e:TranscriptEntry,restored=false){const old=entries.get(e.id);if(!old&&(seen.has(e.id)||seen.size>=MAX_TRANSCRIPT_IDS))return false;if(old&&(e.revision<=old.revision||e.startMs!==old.startMs||e.endMs!==old.endMs))return false;if(!old&&entries.size>=200)entries.delete(entries.keys().next().value!);entries.set(e.id,e);transcriptVersion++;if(!old){seen.add(e.id);if(!restored)try{added(e)}catch{}}if(!restored){try{accepted?.(e)}catch{}notify()}return true}
 function restore(value:unknown){
  const c=ctx;if(!c?.current())return;
  try{const e=validateTranscript(value,c.roomId,c.sourceKey);if(apply(e,true))return e}catch{/* Invalid local evidence. */}
 }
 async function issue(text:string,startMs:number,endMs:number,id=randomKey(),revision=0,stillCurrent:()=>boolean=()=>true,concern?:'repetitive-speech'){const c=ctx,v=version;if(!c?.privateKey||!c.current()||pending>=8)throw Error('Transcript unavailable');pending++;try{const unsigned:Unsigned={type:'automatic-transcript',version:concern?'semk2-transcript/2':'semk2-transcript/1',...(concern?{concern}:{}),roomId:c.roomId,sourceKey:c.sourceKey,id,revision,text:text.trim(),startMs:Math.round(startMs),endMs:Math.round(endMs)};const signature=b64(new Uint8Array(await crypto.subtle.sign('Ed25519',c.privateKey,transcriptPayload(unsigned))));if(ctx!==c||v!==version||!c.current()||!stillCurrent())return;const e=validateTranscript({...unsigned,signature},c.roomId,c.sourceKey);if(!apply(e))throw Error('Transcript limit or stale revision');const raw=JSON.stringify(e);for(const peer of c.peers())c.send(peer,raw);return e}finally{pending--}}
 return {attach(c:Context){ctx=c;version++},detach(){ctx=undefined;version++;rates.clear()},clear(){ctx=undefined;version++;entries.clear();transcriptVersion++;seen.clear();rates.clear()},restore,transcriptVersion:()=>transcriptVersion,list(){return [...entries.values()]},publish(text:string,startMs:number,endMs:number,stillCurrent?:()=>boolean,concern?:'repetitive-speech'){return issue(text,startMs,endMs,undefined,0,stillCurrent,concern)},correct(id:string,text:string){const old=entries.get(id);if(!old||old.revision>=99)throw Error('Transcript no longer available');return issue(text,old.startMs,old.endMs,id,old.revision+1)},receive(peer:string,raw:string){if(raw.length>4096)return false;let m:any;try{m=JSON.parse(raw)}catch{return false}if(m?.type!=='automatic-transcript')return false;const c=ctx;if(!c||!c.current())return true;const now=Date.now(),rate=rates.get(peer);if(!rate||now-rate.at>=10000)rates.set(peer,{at:now,count:1});else if(++rate.count>40)return true;try{apply(validateTranscript(m,c.roomId,c.sourceKey))}catch{}return true},forgetPeer(id:string){rates.delete(id)}};
}
