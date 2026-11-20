import {validateDialogueExchange,hydrateDialogueResult} from './drama-dialogue.mjs';
import {validateProgrammeReference,dramaProgrammeReference} from './programme-reference.mjs';
import {validateCommentaryResult,validateTranscriptWindow} from './commentary-contract.mjs';
import {EDITOR_PROFILES,EDITOR_GLOSSARIES,isGlossaryText} from './editor-glossary.mjs';
import {backgroundSource,BACKGROUND_LIMITS,BACKGROUND_ROLES,isProgrammeBackground} from './background-card.mjs';
import {HOT_TAKE_LIMITS} from './hot-take.mjs';
const encoder=new TextEncoder(),bytes=s=>encoder.encode(s).length;
const exact=(v,keys)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
// Required keys must all be present; any other key must be in the optional list.
const keyed=(v,required,optional=[])=>!!v&&typeof v==='object'&&!Array.isArray(v)&&required.every(k=>Object.hasOwn(v,k))&&Object.keys(v).every(k=>required.includes(k)||optional.includes(k));
// One line of ordinary text: no control characters or Unicode line separators.
const line=s=>typeof s==='string'&&!/[\u0000-\u001f\u007f\u2028\u2029]/.test(s);
const label=(s,max)=>line(s)&&s.trim()===s&&s.length>=1&&s.length<=max;

/** The live desk's post types. A kind is an editorial label chosen from transcript
 * words; it never verifies that the labelled event occurred. `explainer` is never
 * chosen by the model as a post kind: its wording comes from the vetted glossary. */
export const EDITOR_KINDS=Object.freeze(['key-moment','update','atmosphere','explainer','correction','scene','quote','recap']);
export const EDITOR_MODEL_KINDS=Object.freeze(EDITOR_KINDS.filter(kind=>kind!=='explainer'));
/** Posts the Editor may later replace with a fuller account of the same moment. */
export const EDITOR_REVISABLE_KINDS=Object.freeze(['update','key-moment','atmosphere']);
export const EDITOR_LIMITS=Object.freeze({headlineChars:60,headlineBytes:120,briefChars:71,storyPosts:4,contextBytes:6000,excerpts:12,windowMs:90000,textBytes:9000,notes:6,people:12,threads:6,settled:8,revise:4,explained:24});

/** The Editor reads a longer passage than plain commentary: at most twelve signed
 * excerpts spanning ninety seconds, so that build-up and outcome arrive together. */
export const validateEditorInput=(value,roomId,sourceKey)=>validateTranscriptWindow(value,roomId,sourceKey,{count:EDITOR_LIMITS.excerpts,spanMs:EDITOR_LIMITS.windowMs,textBytes:EDITOR_LIMITS.textBytes});

/** Headline, kind and significance for a post whose text has already been checked.
 * An empty or withdrawn post carries an empty headline. */
export function validateEditorFields(value,empty){
 const v=value;
 if(!v||typeof v!=='object'||!EDITOR_KINDS.includes(v.kind)||!line(v.headline)||![1,2,3].includes(v.significance))throw Error('Invalid editor fields');
 if(empty){if(v.headline!=='')throw Error('Invalid editor fields');return v}
 if(!v.headline||v.headline.trim()!==v.headline||v.headline.length>EDITOR_LIMITS.headlineChars||bytes(v.headline)>EDITOR_LIMITS.headlineBytes)throw Error('Invalid editor headline');
 // Only a key moment or a correction may claim the top significance, and a key moment always does.
 if((v.kind==='key-moment')!==(v.significance===3)&&!(v.kind==='correction'&&v.significance===3))throw Error('Invalid editor significance');
 if(v.kind==='explainer'&&v.significance!==1)throw Error('Invalid editor significance');
 return v;
}

/** The Editor's running record, as sent to the model. Host-asserted background. */
export function validateEditorNotebook(value){
 if(!exact(value,['programme','people','threads','settled'])||!line(value.programme)||value.programme.length>160||!Array.isArray(value.people)||value.people.length>EDITOR_LIMITS.people||!Array.isArray(value.threads)||value.threads.length>EDITOR_LIMITS.threads||!Array.isArray(value.settled)||value.settled.length>EDITOR_LIMITS.settled)throw Error('Invalid editor notebook');
 for(const p of value.people)if(!exact(p,['name','note'])||!label(p.name,40)||!label(p.note,80))throw Error('Invalid editor notebook');
 const ids=new Set();
 for(const t of value.threads){if(!exact(t,['id','text'])||typeof t.id!=='string'||!/^t[1-9][0-9]{0,3}$/.test(t.id)||ids.has(t.id)||!label(t.text,120))throw Error('Invalid editor notebook');ids.add(t.id)}
 for(const s of value.settled)if(!label(s,120))throw Error('Invalid editor notebook');
 return value;
}

/** Host-asserted continuity context. It is unsigned background for the model: the
 * sharer's own source note, the room's recent published AI posts, the Editor's own
 * notebook, a sub-editor's notes on a previous attempt and the glossary terms
 * already explained. It is never evidence and never contains member chat. The
 * gateway neither stores it nor treats it as verified. */
export function validateEditorContext(input){
 if(!keyed(input,['brief','story'],['profile','notebook','revise','explained','listing','screen','graphicText','dialogue','lookedUp','suggest','take']))throw Error('Invalid editor context');
 // Older clients included these fields. Discard them before any provider or context-size check.
 const {screen:_screen,graphicText:_graphicText,...value}=input;
 if(!line(value.brief)||value.brief.length>EDITOR_LIMITS.briefChars||value.brief.trim()!==value.brief||!Array.isArray(value.story)||value.story.length>EDITOR_LIMITS.storyPosts)throw Error('Invalid editor context');
 const ids=new Set();
 for(const post of value.story){
  if(!keyed(post,['kind','headline','text'],['id'])||!EDITOR_KINDS.includes(post.kind)||!line(post.headline)||post.headline.length>EDITOR_LIMITS.headlineChars||typeof post.text!=='string'||!post.text.trim()||post.text.length>400||bytes(post.text)>640)throw Error('Invalid editor context');
  // An id marks a post the Editor may replace; only revisable kinds carry one.
  if(Object.hasOwn(post,'id')){if(typeof post.id!=='string'||!/^p[1-4]$/.test(post.id)||ids.has(post.id)||!EDITOR_REVISABLE_KINDS.includes(post.kind))throw Error('Invalid editor context');ids.add(post.id)}
 }
 if(Object.hasOwn(value,'profile')&&!EDITOR_PROFILES.includes(value.profile))throw Error('Invalid editor context');
 if(Object.hasOwn(value,'dialogue')&&![1,2].includes(value.dialogue))throw Error('Invalid editor context');
 if(Object.hasOwn(value,'listing')){validateProgrammeReference(value.listing);if(value.profile==='drama')value.listing=dramaProgrammeReference(value.listing)}
 if(Object.hasOwn(value,'notebook'))validateEditorNotebook(value.notebook);
 if(Object.hasOwn(value,'revise')&&(!Array.isArray(value.revise)||value.revise.length<1||value.revise.length>EDITOR_LIMITS.revise||value.revise.some(note=>!label(note,160))))throw Error('Invalid editor context');
 if(Object.hasOwn(value,'explained')&&(!Array.isArray(value.explained)||value.explained.length>EDITOR_LIMITS.explained||value.explained.some(term=>!label(term,40))||new Set(value.explained).size!==value.explained.length))throw Error('Invalid editor context');
 // Its presence asks for a "Worth knowing" card (ADR-081); it lists the pages this room has already been shown.
 if(Object.hasOwn(value,'lookedUp')&&(!Array.isArray(value.lookedUp)||value.lookedUp.length>BACKGROUND_LIMITS.lookedUp||value.lookedUp.some(title=>!label(title,BACKGROUND_LIMITS.title))||new Set(value.lookedUp).size!==value.lookedUp.length))throw Error('Invalid editor context');
 // The next name from the sharer's own chosen listing to look up when the Editor chooses nothing: the programme or a cast member.
 if(Object.hasOwn(value,'suggest')&&(!Object.hasOwn(value,'lookedUp')||!keyed(value.suggest,['term','role'],['year'])||!label(value.suggest.term,BACKGROUND_LIMITS.term)||!BACKGROUND_ROLES.includes(value.suggest.role)||(Object.hasOwn(value.suggest,'year')&&(!isProgrammeBackground(value.suggest.role)||!Number.isInteger(value.suggest.year)||value.suggest.year<1800||value.suggest.year>2099))))throw Error('Invalid editor context');
 // Present, and true, when the room wants the Editor's opinion as a separate "Hot take" post.
 if(Object.hasOwn(value,'take')&&value.take!==true)throw Error('Invalid editor context');
 if(bytes(JSON.stringify(value))>EDITOR_LIMITS.contextBytes)throw Error('Editor context too large');
 return value;
}

/** Notebook notes proposed by the model, bound to the signed excerpt each cites.
 * A person's name must occur in the cited excerpt as recognised. Other notes are
 * the model's reading of that excerpt and are not verified beyond the reference. */
export function validateEditorNotes(value,transcripts){
 if(!Array.isArray(value)||value.length>EDITOR_LIMITS.notes)throw Error('Invalid editor notes');
 for(const note of value){
  const shape=note?.op==='programme'||note?.op==='open'?['op','text','id','revision']:note?.op==='person'?['op','name','note','id','revision']:note?.op==='close'?['op','thread','text','id','revision']:undefined;
  if(!shape||!exact(note,shape)||typeof note.id!=='string'||!Number.isInteger(note.revision))throw Error('Invalid editor note');
  const source=transcripts.find(t=>t.id===note.id&&t.revision===note.revision);
  if(!source)throw Error('Unmatched editor note');
  if(note.op==='programme'&&!label(note.text,160))throw Error('Invalid editor note');
  if((note.op==='open'||note.op==='close')&&!label(note.text,120))throw Error('Invalid editor note');
  if(note.op==='close'&&(typeof note.thread!=='string'||!/^t[1-9][0-9]{0,3}$/.test(note.thread)))throw Error('Invalid editor note');
  if(note.op==='person'&&(!label(note.name,40)||!label(note.note,80)||!source.text.toLowerCase().includes(note.name.toLowerCase())))throw Error('Invalid editor note');
 }
 return value;
}

/** A glossary explanation offered beside a post: exact vetted wording, prompted by
 * one quoted excerpt. The wording is never the model's. */
export function validateEditorExplainer(value,transcripts){
 if(!exact(value,['headline','text','evidence'])||!Array.isArray(value.evidence)||value.evidence.length!==1)throw Error('Invalid editor explainer');
 const entry=Object.values(EDITOR_GLOSSARIES).flatMap(glossary=>Object.values(glossary)).find(e=>e.text===value.text&&e.headline===value.headline);
 if(!entry)throw Error('Invalid editor explainer');
 validateCommentaryResult({text:value.text,evidence:value.evidence,model:'deepseek-flash'},transcripts,'commentary');
 return value;
}

/** The Editor's opinion beside a post (ADR-081): a short line resting on the post's own citations. The check shows
 * its size and that the quotations are real, not that the opinion is fair. */
export function validateEditorTake(value,transcripts){
 if(!exact(value,['text','evidence'])||!label(value.text,HOT_TAKE_LIMITS.chars)||value.text.length<HOT_TAKE_LIMITS.min||bytes(value.text)>HOT_TAKE_LIMITS.bytes||!Array.isArray(value.evidence)||value.evidence.length<1)throw Error('Invalid editor take');
 validateCommentaryResult({text:value.text,evidence:value.evidence,model:'deepseek-flash'},transcripts,'commentary');
 return value;
}

/** Background beside a post (ADR-081): Wikipedia's own words about something one quoted excerpt named, closing with
 * its source line. The wording is never the model's. The check shows the shape and the quotation, not that the page
 * is the right one. */
export function validateEditorBackground(value,transcripts){
 if(!exact(value,['headline','text','evidence'])||!Array.isArray(value.evidence)||value.evidence.length!==1)throw Error('Invalid editor background');
 const source=backgroundSource(value.text);
 if(!source||source.title!==value.headline||!source.body.trim()||!label(value.headline,EDITOR_LIMITS.headlineChars))throw Error('Invalid editor background');
 validateCommentaryResult({text:value.text,evidence:value.evidence,model:'deepseek-flash'},transcripts,'commentary');
 return value;
}

/** Text and quotations follow the commentary contract unchanged. Exact quotes show
 * that the words occur in signed input, not that the post follows from them. */
export function validateEditorResult(value,transcripts,freshRefs){
 if(!keyed(value,['kind','headline','text','significance','evidence','model'],['notes','explainer','revises','background','take']))throw Error('Invalid editor result');
 // Validate compact references against the exact signed input, but preserve the
 // compact representation for the HTTP response; the client hydrates locally.
 if(value.kind==='quote'&&value.text==='FULL_DIALOGUE'&&Array.isArray(value.evidence)&&value.evidence.some(e=>e?.quote==='')){const expanded=hydrateDialogueResult(value,transcripts);if(expanded===value)throw Error('Invalid dialogue exchange');validateEditorResult(expanded,transcripts,freshRefs);return value}
 // Exchanges can contain several signed sources; normal quotes and explainers remain short.
 const dialogue=value?.kind==='quote'&&Array.isArray(value.evidence)&&(value.evidence.length>1&&(value.text===value.evidence.map(e=>e.quote).join('\n\n')||value.text===value.evidence.map(e=>transcripts.find(t=>t.id===e.id&&t.revision===e.revision)?.text).join('\n\n'))||value.evidence.length>2||value.evidence.some(e=>typeof e.quote==='string'&&(e.quote.length>120||bytes(e.quote)>160))||value.text?.length>400||bytes(value.text??'')>640);
 if(dialogue){if(!['deepseek-flash','gpt-6-luna'].includes(value.model))throw Error('Invalid editor model');validateDialogueExchange(value.text,value.evidence,transcripts)}
 else validateCommentaryResult({text:value.text,evidence:value.evidence,model:value.model},transcripts,value&&(value.kind==='explainer'||value.kind==='quote'||value.kind==='correction')?'commentary':'passage');
 validateEditorFields(value,value.text==='');
 if(value.text!==''&&freshRefs&&!value.evidence.some(e=>freshRefs.some(ref=>transcripts[ref-1]?.id===e.id&&transcripts[ref-1]?.revision===e.revision)))throw Error('Editor evidence must include fresh excerpt');
 // Explainer wording comes only from the vetted glossary or, for a "Worth knowing" card, from Wikipedia with its
 // source line (ADR-081); never from the model.
 if(value.kind==='explainer'&&value.text!==''&&!isGlossaryText(value.text)&&backgroundSource(value.text)?.title!==value.headline)throw Error('Invalid editor explainer');
 // A quote post is the speakers' own words: its text must occur in a cited excerpt.
 if(value.kind==='quote'&&!dialogue&&!value.evidence.some(e=>transcripts.find(t=>t.id===e.id&&t.revision===e.revision)?.text.includes(value.text)))throw Error('Invalid editor quote');
 if(Object.hasOwn(value,'notes'))validateEditorNotes(value.notes,transcripts);
 if(Object.hasOwn(value,'explainer'))validateEditorExplainer(value.explainer,transcripts);
 if(Object.hasOwn(value,'background')){
  validateEditorBackground(value.background,transcripts);
  if(!value.text||value.kind==='correction'||(freshRefs&&!freshRefs.some(ref=>{
   const excerpt=transcripts[ref-1], citation=value.background.evidence[0];
   return excerpt?.id===citation.id&&excerpt?.revision===citation.revision;
  })))throw Error('Invalid editor background');
 }
 if(Object.hasOwn(value,'take')){
  validateEditorTake(value.take,transcripts);
  if(!value.text||!['key-moment','update','atmosphere','scene'].includes(value.kind)||!value.take.evidence.every(citation=>value.evidence.some(e=>e.id===citation.id&&e.revision===citation.revision&&e.quote===citation.quote)))throw Error('Invalid editor take');
 }
 if(Object.hasOwn(value,'revises')&&(typeof value.revises!=='string'||!/^p[1-4]$/.test(value.revises)||value.text===''||!['update','key-moment'].includes(value.kind)))throw Error('Invalid editor revision');
 return value;
}
