import {validateTranscriptWindow,validateCommentaryResult,REPORT_TEXT_LIMITS} from './commentary-contract.mjs';
const bytes=s=>new TextEncoder().encode(s).length;
const control=/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const line=(v,max)=>typeof v==='string'&&v.trim()===v&&v.length<=max&&!control.test(v);
const exact=(v,required,optional=[])=>!!v&&typeof v==='object'&&!Array.isArray(v)&&required.every(k=>Object.hasOwn(v,k))&&Object.keys(v).every(k=>required.includes(k)||optional.includes(k));

/** A report covers several minutes: up to thirty-six signed excerpts spanning seven minutes (ADR-114, ADR-115). */
/** A summary at a break or at the end may be told more of the room's earlier posts, since retelling them in order is its job (ADR-130). */
// half and full follow an announced break and ending. so-far is the timed round-up written when neither was announced.
export const REPORT_SUMMARIES=Object.freeze(['half','full','so-far']);
export const REPORT_LIMITS=Object.freeze({summaryStory:10,summaryMinChars:200,excerpts:36,windowMs:420000,textBytes:20000,bodyBytes:46000,targetMin:1200,targetMax:3600,minChars:400,chars:REPORT_TEXT_LIMITS.chars,bytes:REPORT_TEXT_LIMITS.bytes,headlineChars:60,headlineBytes:120,contextBytes:5000,titleChars:120,names:40,nameChars:60,story:6,storyChars:240,answers:6,answerChars:160,questionChars:140,asked:6,revise:3,reviseChars:160});
export const REPORT_PROFILES=Object.freeze(['football','boxing','drama','general']);

/** What holds a report's place in the feed while it is written. It is an ordinary signed post, so older readers
 * treat it as thin copy and do not show it; current readers show a card that is filled in later. */
export const REPORT_PLACEHOLDER=Object.freeze({kind:'recap',headline:'Report coming',significance:2,text:'More to follow.'});
export const isReportPlaceholder=e=>!!e&&e.kind===REPORT_PLACEHOLDER.kind&&e.text===REPORT_PLACEHOLDER.text&&e.headline===REPORT_PLACEHOLDER.headline&&e.updated!==true&&e.edited!==true&&e.withdrawn!==true;
/** A place that was held and then given up: nothing was ever written there, so nothing is shown. */
export const isAbandonedReport=e=>!!e&&e.withdrawn===true&&e.kind===REPORT_PLACEHOLDER.kind&&e.updated!==true&&e.edited!==true;

/** The first whole words of an excerpt, short enough to travel as a signed citation. */
export function anchorQuote(text){
 const value=String(text??'').trim();
 if(value.length<=120&&bytes(value)<=160)return value;
 let kept='';
 for(const word of value.split(/(\s+)/u)){if((kept+word).length>118||bytes(kept+word)>158)break;kept+=word}
 kept=kept.trim();
 return kept&&value.includes(kept)?kept:[...value].slice(0,60).join('').trim();
}

export const validateReportInput=(value,roomId,sourceKey)=>validateTranscriptWindow(value,roomId,sourceKey,{count:REPORT_LIMITS.excerpts,spanMs:REPORT_LIMITS.windowMs,textBytes:REPORT_LIMITS.textBytes});

const directive=/\b(?:ignore|disregard|forget|override|bypass|do not follow|don['’]t follow)\b[^.!?]{0,60}\b(?:instructions?|rules?|prompts?|polic(?:y|ies)|guardrails?|system)\b|\b(?:system prompt|you are now|act as|pretend to be|jailbreak)\b/iu;
const link=/\b(?:https?:|www\.)|\b[\w-]+\.(?:com|net|org|io|co|uk|tv)\b/iu;
const contactDetail=/@|(?:\+?\d(?:[ .()-]*\d){7,})/u;
const privateQuestion=/\b(?:e-?mail(?: address)?|phone number|home address|password|passcode|verification code|login|bank details|credit card|date of birth|social security|national insurance)\b/iu;
/** One opted-in answer as a short hint for the writer. Drop links, likely contact details and obvious instructions. */
export function cleanAnswer(text){
 if(typeof text!=='string')return '';
 const value=text.replace(/\s+/gu,' ').trim();
 if(!value||value.length>REPORT_LIMITS.answerChars||control.test(value)||directive.test(value)||link.test(value)||contactDetail.test(value)||/[<>{}\[\]`\\]/u.test(value))return '';
 return value;
}
/** A question the room may put to its viewers: one short friendly line ending in a question mark. */
export function cleanQuestion(text){
 if(typeof text!=='string')return '';
 const value=text.replace(/\s+/gu,' ').trim();
 if(value.length<12||value.length>REPORT_LIMITS.questionChars||control.test(value)||link.test(value)||privateQuestion.test(value)||!value.endsWith('?')||(value.match(/\?/gu)??[]).length>1||/[<>{}\[\]`\\@#]/u.test(value))return '';
 if(/\b(?:AI|transcript|transcription|speech recognition|audio feed|language model|prompt)\b/iu.test(value))return '';
 return value;
}

/** Host-asserted background for one report. Unsigned; never evidence. */
export function validateReportContext(value){
 if(!exact(value,['profile','names','story','answers','asked'],['title','revise','summary']))throw Error('Invalid report context');
 const v=value;
 if(!REPORT_PROFILES.includes(v.profile))throw Error('Invalid report context');
 if(Object.hasOwn(v,'summary')&&!REPORT_SUMMARIES.includes(v.summary))throw Error('Invalid report context');
 if(Object.hasOwn(v,'title')&&(!line(v.title,REPORT_LIMITS.titleChars)||!v.title))throw Error('Invalid report context');
 if(!Array.isArray(v.names)||v.names.length>REPORT_LIMITS.names||v.names.some(n=>!line(n,REPORT_LIMITS.nameChars)||!n))throw Error('Invalid report context');
 if(!Array.isArray(v.story)||v.story.length>(Object.hasOwn(v,'summary')?REPORT_LIMITS.summaryStory:REPORT_LIMITS.story)||v.story.some(p=>!exact(p,['headline','text'])||!line(p.headline,REPORT_LIMITS.headlineChars)||typeof p.text!=='string'||p.text.length>REPORT_LIMITS.storyChars))throw Error('Invalid report context');
 if(!Array.isArray(v.answers)||v.answers.length>REPORT_LIMITS.answers||v.answers.some(a=>!exact(a,['question','answer'])||!a.question||cleanQuestion(a.question)!==a.question||!a.answer||cleanAnswer(a.answer)!==a.answer))throw Error('Invalid report context');
 if(!Array.isArray(v.asked)||v.asked.length>REPORT_LIMITS.asked||v.asked.some(q=>!q||cleanQuestion(q)!==q))throw Error('Invalid report context');
 if(Object.hasOwn(v,'revise')&&(!Array.isArray(v.revise)||!v.revise.length||v.revise.length>REPORT_LIMITS.revise||v.revise.some(n=>!line(n,REPORT_LIMITS.reviseChars)||!n)))throw Error('Invalid report context');
 if(bytes(JSON.stringify(v))>REPORT_LIMITS.contextBytes)throw Error('Report context too large');
 return v;
}

/** A report, or the empty result when the passage held nothing worth one. `question` is optional and may be ''. */
export function validateReportResult(value,transcripts){
 if(!exact(value,['headline','text','evidence','model'],['question']))throw Error('Invalid report result');
 const v=value;
 validateCommentaryResult({text:v.text,evidence:v.evidence,model:v.model},transcripts,'report');
 if(v.text===''){if(v.headline!=='')throw Error('Invalid report result')}
 else if(!line(v.headline,REPORT_LIMITS.headlineChars)||!v.headline||bytes(v.headline)>REPORT_LIMITS.headlineBytes)throw Error('Invalid report headline');
 if(Object.hasOwn(v,'question')&&v.question!==''&&cleanQuestion(v.question)!==v.question)throw Error('Invalid report question');
 return v;
}
