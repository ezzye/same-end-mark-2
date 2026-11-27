import {validateTranscript} from './transcript-contract.mjs';
const bytes=(s)=>new TextEncoder().encode(s).length;
const shape=(v,keys)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===keys.sort().join(',');
/** A bounded, source-signed transcript window. Plain commentary uses the defaults. */
export function validateTranscriptWindow(value,roomId,sourceKey,{count=6,spanMs=25000,textBytes=6000}={}){
 if(!Array.isArray(value)||value.length<1||value.length>count)throw Error('Invalid commentary transcripts');
 const seen=new Set();let total=0;
 const entries=value.map(v=>{if(bytes(JSON.stringify(v))>1200)throw Error('Transcript frame too large');const e=validateTranscript(v,roomId,sourceKey);if(e.version==='semk2-transcript/2')throw Error('Transcript requires review');if(seen.has(e.id))throw Error('Duplicate transcript');seen.add(e.id);total+=bytes(e.text);if(total>textBytes)throw Error('Transcript text too large');return e});
 if(Math.max(...entries.map(e=>e.endMs))-Math.min(...entries.map(e=>e.startMs))>spanMs)throw Error('Commentary window too long');
 return entries;
}
export const validateCommentaryInput=(value,roomId,sourceKey)=>validateTranscriptWindow(value,roomId,sourceKey);
/** A passage is the Editor's longer post: several paragraphs, so that one slip leaves the gist intact. */
export const PASSAGE_LIMITS=Object.freeze({chars:1500,bytes:2400,shortChars:400,shortBytes:640});
/** A report is the Editor's long form: several minutes told in up to eight paragraphs (ADR-115). With its two
 * signed citations it still fits the 8 KiB a post may occupy on the wire. */
export const REPORT_TEXT_LIMITS=Object.freeze({chars:4000,bytes:5200});
export function validateCommentaryResult(value,transcripts,purpose='commentary'){
 if(purpose!=='commentary'&&purpose!=='clip-caption'&&purpose!=='passage'&&purpose!=='report')throw Error('Invalid AI purpose');const maxChars=purpose==='clip-caption'?120:purpose==='report'?REPORT_TEXT_LIMITS.chars:purpose==='passage'?PASSAGE_LIMITS.chars:400,maxBytes=purpose==='clip-caption'?240:purpose==='report'?REPORT_TEXT_LIMITS.bytes:purpose==='passage'?PASSAGE_LIMITS.bytes:640;
 if(!shape(value,['text','evidence','model']))throw Error('Invalid commentary result');const v=value;
 if(typeof v.text!=='string'||v.text.length>maxChars||bytes(v.text)>maxBytes||!['deepseek-flash','gpt-6-luna'].includes(v.model)||!Array.isArray(v.evidence)||v.evidence.length>2||(!v.text.trim()&&v.evidence.length)||(!v.text.trim()&&v.text!==''))throw Error('Invalid commentary result');
 const seen=new Set();for(const e of v.evidence){if(!shape(e,['id','revision','quote'])||typeof e.id!=='string'||!Number.isInteger(e.revision)||typeof e.quote!=='string'||!e.quote.trim()||e.quote.length>120||bytes(e.quote)>160||seen.has(e.id))throw Error('Invalid commentary evidence');const t=transcripts.find(t=>t.id===e.id&&t.revision===e.revision);if(!t||!t.text.includes(e.quote))throw Error('Unmatched commentary evidence');seen.add(e.id)}
 if(v.text&&!v.evidence.length)throw Error('Commentary evidence required');return v;
}
