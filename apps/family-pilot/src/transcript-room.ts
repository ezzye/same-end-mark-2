import canonicalize from 'canonicalize';
import {b64,randomKey,verifySourceSignature} from './authority';

export type TranscriptEntry={type:'automatic-transcript';version:'semk2-transcript/1';roomId:string;sourceKey:string;id:string;revision:number;text:string;startMs:number;endMs:number;signature:string};
type Unsigned=Omit<TranscriptEntry,'signature'>;
type Context={roomId:string;sourceKey:string;privateKey?:CryptoKey;current:()=>boolean;peers:()=>string[];send:(id:string,raw:string)=>boolean;changed:()=>void};
const key=(s:unknown)=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s)&&'AEIMQUYcgkosw048'.includes(s[42]);
const payload=(entry:Unsigned)=>new TextEncoder().encode(canonicalize({domain:'same-end.automatic-transcript.v1',entry})||'');
const number=(x:unknown,min:number,max:number)=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
export function validateTranscript(value:unknown,roomId:string,sourceKey:string):TranscriptEntry {
 const e=value as TranscriptEntry;
 if(!e||typeof e!=='object'||Array.isArray(e)||Object.keys(e).sort().join(',')!==['endMs','id','revision','roomId','signature','sourceKey','startMs','text','type','version'].sort().join(',')||e.type!=='automatic-transcript'||e.version!=='semk2-transcript/1'||e.roomId!==roomId||e.sourceKey!==sourceKey||!key(sourceKey)||!key(e.id)||!number(e.revision,0,99)||typeof e.text!=='string'||!e.text.trim()||e.text.length>500||!number(e.startMs,0,86400000)||!number(e.endMs,e.startMs,86400000))throw Error('Invalid transcript');
 const {signature,...unsigned}=e;if(!verifySourceSignature(signature,payload(unsigned),sourceKey))throw Error('Transcript signature rejected');return e;
}
/** Private bounded in-memory room state. Only the source key may issue revisions. */
export function createTranscriptRoom(added:(entry:TranscriptEntry)=>void){
 let ctx:Context|undefined,version=0,pending=0;const entries=new Map<string,TranscriptEntry>(),seen=new Set<string>(),rates=new Map<string,{at:number,count:number}>();
 const notify=()=>{try{ctx?.changed()}catch{}};
 function apply(e:TranscriptEntry){const old=entries.get(e.id);if(!old&&(seen.has(e.id)||seen.size>=2000))return false;if(old&&(e.revision<=old.revision||e.startMs!==old.startMs||e.endMs!==old.endMs))return false;if(!old&&entries.size>=200)entries.delete(entries.keys().next().value!);entries.set(e.id,e);if(!old){seen.add(e.id);try{added(e)}catch{}}notify();return true}
 async function issue(text:string,startMs:number,endMs:number,id=randomKey(),revision=0,stillCurrent:()=>boolean=()=>true){const c=ctx,v=version;if(!c?.privateKey||!c.current()||pending>=8)throw Error('Transcript unavailable');pending++;try{const unsigned:Unsigned={type:'automatic-transcript',version:'semk2-transcript/1',roomId:c.roomId,sourceKey:c.sourceKey,id,revision,text:text.trim(),startMs:Math.round(startMs),endMs:Math.round(endMs)};const signature=b64(new Uint8Array(await crypto.subtle.sign('Ed25519',c.privateKey,payload(unsigned))));if(ctx!==c||v!==version||!c.current()||!stillCurrent())return;const e=validateTranscript({...unsigned,signature},c.roomId,c.sourceKey);if(!apply(e))throw Error('Transcript limit or stale revision');const raw=JSON.stringify(e);for(const peer of c.peers())c.send(peer,raw)}finally{pending--}}
 return {attach(c:Context){ctx=c;version++},detach(){ctx=undefined;version++;rates.clear()},clear(){ctx=undefined;version++;entries.clear();seen.clear();rates.clear()},list(){return [...entries.values()]},publish(text:string,startMs:number,endMs:number,stillCurrent?:()=>boolean){return issue(text,startMs,endMs,undefined,0,stillCurrent)},correct(id:string,text:string){const old=entries.get(id);if(!old||old.revision>=99)throw Error('Transcript no longer available');return issue(text,old.startMs,old.endMs,id,old.revision+1)},receive(peer:string,raw:string){if(raw.length>4096)return false;let m:any;try{m=JSON.parse(raw)}catch{return false}if(m?.type!=='automatic-transcript')return false;const c=ctx;if(!c||!c.current())return true;const now=Date.now(),rate=rates.get(peer);if(!rate||now-rate.at>=10000)rates.set(peer,{at:now,count:1});else if(++rate.count>40)return true;try{apply(validateTranscript(m,c.roomId,c.sourceKey))}catch{}return true},forgetPeer(id:string){rates.delete(id)}};
}
