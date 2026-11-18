import {readableNarrative} from './public-narrative';
import {isSharerEditorAdvertising} from './editor-ad-policy';
import {isGoalEventCue} from './goal-event-cue';
import {goalDecisionPending,protectUncertainScore} from './editor-uncertain-score';
import {correctionAfter,isCorrectionCue,MAX_COMMENTARY_WINDOW_MS} from './commentary-window';
import {withScoreLine} from './score-line';
import {editorialWindow,repeatsAcceptedResult} from './commentary-editorial';
import type {CommentaryResult,EditorResult,EditorPost,EditorProfile} from './commentary-contract';
import {composeEditorContext,type StoryPost} from './editor-context';
import {createEditorNotebook} from './editor-notebook';
import {createSessionTranscript} from './session-transcript';
import {subedit,dropClosingQuestion} from './editor-subedit';
import {EDITOR_GLOSSARIES} from '../editor-glossary.mjs';
import {transcriptNeedsReview} from '../speech-concern.mjs';
import {boundedRequest,CommentaryPublicLimitError,CommentaryRateLimitError,CommentaryRoomDayLimitError,CommentaryUnavailableError} from './ai-request';
import {randomKey} from './authority';
import {validateCommentaryInput,validateCommentaryResult,validateEditorInput,validateEditorResult,EDITOR_LIMITS} from './commentary-contract';
import type {TranscriptEntry} from './transcript-room';
const MAX_PENDING_FRAMES=48,MAX_PENDING_AGE_MS=10*60*1000;
// After a key moment the desk holds routine posts briefly so the big one can be read.
const KEY_MOMENT_QUIET_MS=40000,MAX_EXPLAINED=24;
// Explainers are a garnish: at most one every three minutes, and never on the heels of a correction.
const EXPLAINER_GAP_MS=180000;
// Words that mean the room should hear now, not when the passage is full.
export function isUrgentCommentary(text:string):boolean {
 if(typeof text!=='string'||!text.trim()||text.length>2000)return false;
 if(isCorrectionCue(text))return true;
 return text.split(/[.!?;]+/u).some(part=>{
  if(/\b(?:earlier|previously|yesterday|last (?:match|game|week|month|season|year)|years? ago|this season|previous seasons?|history)\b/i.test(part))return false;
  return part.split(/,/u).some(clause=>{
  const sentence=clause.trim();if(!sentence)return false;
  if(/\b(?:no|not|never|without|would|could|might|may|if|unless|denied|disallowed)\b|n['’]t\b/i.test(sentence))return false;
  if(isGoalEventCue(sentence+'!')||/\b(?:score|scores(?!\s+(?:are|were|remain|remained|stand|stood)\b)|equalis(?:es|ed)|equaliz(?:es|ed))\b/i.test(sentence))return true;
  if(/^penalty$/i.test(sentence)||/\b(?:penalty for|(?:it is|it's|that is|that's) a penalty)\b/i.test(sentence))return true;
  return /\b(?:penalty (?:is |has been )?(?:awarded|given|scored|saved|missed)|(?:awards?|gives?|concedes?|wins?) (?:a |the )?penalty|red card|sent off|sending off|final whistle|full[- ]time|half[- ]time|knock(?:s|ed)? (?:him |her )?(?:down|out)|knockdowns?|knockouts?|(?:fight|bout) (?:is |was |has been )?stopped|stoppage (?:wins?|victory)|waves? it off|counted out|the winner)\b/i.test(sentence);
  });
 });
}
/** What the app supplies for the live-desk Editor: the standing posts, the sharer's note and profile, and a way to replace a post. */
export type EditorDesk={listing?:()=>import('./commentary-contract').EditorContext['listing']|null;story:()=>StoryPost[];brief:()=>string;profile:()=>EditorProfile;/** What the sharer's laptop has lately read from the shared picture, as one line, or ''. */screen?:()=>string;/** Optional, recent text extracted by the host’s opted-in graphic reader. */graphicText?:(freshEndMs:number)=>string;/** Hold posts to the live-text house rules: full sentences, two to four of them. */liveText?:boolean;/** Gather this many fresh words, or wait this long, before writing; a decisive cue is written at once (ADR-072). */gather?:{words:number;maxMs:number};/** The score currently read from the sharer's screen, as a ready sentence, or ''. */scoreLine?:(post:EditorPost,snapshot:TranscriptEntry[])=>string;revise:(entryId:string,post:EditorPost,snapshot:TranscriptEntry[],current:()=>boolean)=>Promise<unknown>};
const glossaryKey=(headline:string)=>{for(const glossary of Object.values(EDITOR_GLOSSARIES as Record<string,Record<string,{headline:string}>>))for(const [key,entry] of Object.entries(glossary))if(entry.headline===headline)return key};
type Config={available:boolean;url:string;editorialBatchMs?:number};
type Context={roomId:string;sourceKey:string;token:string;config:Config;current:()=>boolean;active:()=>boolean;transcripts:()=>TranscriptEntry[];publish:(result:CommentaryResult|EditorPost,snapshot:TranscriptEntry[],current:()=>boolean)=>Promise<unknown>;status:(s:string)=>void;editor?:EditorDesk;request?:(body:unknown,signal:AbortSignal,purpose:'commentary',current?:()=>boolean,options?:{prepare?:()=>unknown})=>Promise<unknown>};
/** One request at a time; only newly seen signed segments enter a bounded batch.
 * With an Editor desk the controller acts as the live desk: it sends a longer window
 * (twelve excerpts, ninety seconds) to the Editor purpose with the room's running order
 * and its own notebook, applies the returned notebook notes, runs the sub-editing
 * checks with one bounded retry, lets a post develop in place, spaces routine posts
 * after a key moment and publishes any glossary explainer as its own post. The
 * notebook, the session transcript and the sub-editor's notes never leave this device
 * except as request context. */
export function createCommentaryController(){
 let ctx:Context|undefined,enabled=false,generation=0,abort:AbortController|undefined,timer:ReturnType<typeof setTimeout>|undefined,last=0,retryNotBefore=0;const queued=new Map<string,TranscriptEntry>(),queuedAt=new Map<string,number>(),observed=new Map<string,string>();let accepted:TranscriptEntry[]=[],lastResult:CommentaryResult|undefined,omitted=false,phase='Off',correctionFence=-1,correctionEpoch=0;const attempts=new Map<string,number>();let retryJob:{snapshot:TranscriptEntry[];freshIds:Set<string>}|undefined;
 // Keep a source-switch fence through reconnects to the same room/source.
 const excludedBeforeSource=new Set<string>();let excludedScope='';
 const notebook=createEditorNotebook(),session=createSessionTranscript();let explained:string[]=[],reviseNotes:{key:string;notes:string[]}|undefined,lastKeyAt=-Infinity,lastExplainerAt=-Infinity;
 function resetEditor(){notebook.clear();session.clear();if(ctx)session.reset(ctx.roomId,ctx.sourceKey);explained=[];reviseNotes=undefined;lastKeyAt=-Infinity;lastExplainerAt=-Infinity}
 const status=(c:Context,text:string)=>{phase=text;c.status(omitted?`${text} · Some older excerpts were not written up.`:text)};
 const markOmitted=(c:Context)=>{omitted=true;status(c,phase)};
 const stopTimer=()=>{if(timer)clearTimeout(timer);timer=undefined};
 function invalidate(){generation++;abort?.abort();abort=undefined;last=performance.now();stopTimer()}
 function currentSnapshot(c:Context,snapshot:TranscriptEntry[]){const now=c.transcripts();return snapshot.every(t=>{const n=now.find(x=>x.id===t.id);return !!n&&JSON.stringify(n)===JSON.stringify(t)})}
 function removeQueued(id:string){queued.delete(id);queuedAt.delete(id);attempts.delete(id)}
 function pruneQueued(c:Context){const now=performance.now(),live=new Map(c.transcripts().map(t=>[t.id,JSON.stringify(t)]));let removed=0;for(const [id,t] of queued){const at=queuedAt.get(id);if(at===undefined||now-at>=MAX_PENDING_AGE_MS||live.get(id)!==JSON.stringify(t)){removeQueued(id);removed++}}if(removed)markOmitted(c)}
 // A passage needs material. The desk waits until the fresh excerpts hold enough words, or the oldest has waited
 // long enough, and writes at once when one of them carries a decisive cue or a correction.
 function gatherDelay(c:Context){const g=c.editor?.gather;if(!g||retryJob||urgent)return 0;const now=performance.now();let words=0,oldest=now;for(const [id,t] of queued){if(isUrgentCommentary(t.text))return 0;words+=t.text.trim().split(/\s+/u).filter(Boolean).length;oldest=Math.min(oldest,queuedAt.get(id)??now)}return words>=g.words?0:Math.max(0,oldest+g.maxMs-now)}
 let gathering=false,urgent=false;
 function schedule(){const c=ctx;if(!c||!enabled||!c.current()||!c.active()||abort||!queued.size)return;const priority=urgent||[...queued.values()].some(t=>isUrgentCommentary(t.text));if(timer){if(!gathering&&!priority)return;stopTimer()}const wait=gatherDelay(c),delay=Math.max(0,retryNotBefore-performance.now(),priority?0:last+(c.config.editorialBatchMs??0)-performance.now(),wait);gathering=wait>0;timer=setTimeout(()=>{timer=undefined;gathering=false;urgent=false;void run()},delay)}
 async function run(){
  const c=ctx;if(!c||!enabled||!c.current()||!c.active()||abort||!queued.size)return;
  pruneQueued(c);if(!queued.size)return;
  const v=generation,a=abort=new AbortController(),requestId=randomKey();
  const limits=c.editor?{frames:EDITOR_LIMITS.excerpts,spanMs:EDITOR_LIMITS.windowMs}:undefined,validateInput=c.editor?validateEditorInput:validateCommentaryInput;
  // The Editor may read earlier, already handled excerpts of this source as context, never from before a correction.
  const availableAccepted=()=>(c.editor?session.list().filter(t=>!queued.has(t.id)&&t.startMs>correctionFence&&!transcriptNeedsReview(t)&&(!c.editor||!isSharerEditorAdvertising(t.text))&&t.endMs-t.startMs<=MAX_COMMENTARY_WINDOW_MS):accepted).filter(t=>currentSnapshot(c,[t]));
  let snapshot=editorialWindow(availableAccepted(),[...queued.values()],limits),freshIds=new Set(queued.keys()),prepared=false,snapshotCorrectionEpoch=correctionEpoch;
  const job:{state:'queued'|'inflight'|'retryable'|'completed'|'superseded'}={state:'queued'};
  // Background only: a faulty context supplier fails this attempt before any provider call.
  let storyIds=new Map<string,string>();
  const firstFresh=()=>snapshot.find(t=>freshIds.has(t.id)&&queued.get(t.id)===t)?.id;
  const graphicForFreshSpeech=()=>{
    const fresh=snapshot.filter(entry=>freshIds.has(entry.id));
    if(!fresh.length)return undefined;
    try{return c.editor?.graphicText?.(Math.max(...fresh.map(entry=>entry.endMs)))}catch{return undefined}
  };
  const editorBody=()=>{if(!c.editor)return {};const key=firstFresh(),composed=composeEditorContext({listing:c.editor.listing?.()??undefined,brief:c.editor.brief(),story:c.editor.story(),profile:c.editor.profile(),screen:(()=>{try{return c.editor!.screen?.()??''}catch{return ''}})(),graphicText:graphicForFreshSpeech(),notebook:notebook.context(),revise:reviseNotes&&reviseNotes.key===key?reviseNotes.notes:undefined,explained});storyIds=composed.ids;return {purpose:'editor' as const,context:composed.context}};
  let recoveredFrom:number|undefined;
  const rulingOvertookGoal=()=>{
   const start=recoveredFrom;
   // Recognition windows may overlap. A ruling that reaches into the scoring
   // call also supersedes it, even if the new words started before it ended.
   return start!==undefined&&session.list().some(t=>t.endMs>start&&goalDecisionPending(t.text));
  };
  const owned=()=>ctx===c&&enabled&&v===generation&&!a.signal.aborted;
  const fenced=()=>snapshotCorrectionEpoch!==correctionEpoch||(correctionFence>=0&&snapshot.length>0&&Math.max(...snapshot.map(t=>t.endMs))<=correctionFence);
  const valid=()=>{try{return owned()&&c.current()&&owned()&&c.active()&&owned()&&(!prepared||(currentSnapshot(c,snapshot)&&!fenced()&&!correctionAfter(snapshot,[...queued.values()])&&!rulingOvertookGoal()))&&owned()}catch{return false}};
  const prepare=()=>{
   if(!valid())return;
   pruneQueued(c);const captured=[...queued.values()];
   if(retryJob&&(!currentSnapshot(c,retryJob.snapshot)||retryJob.snapshot.some(t=>retryJob!.freshIds.has(t.id)&&queued.get(t.id)!==t)||correctionAfter(retryJob.snapshot,captured)))retryJob=undefined;
   const fresh=retryJob?.snapshot??editorialWindow(availableAccepted(),captured,limits);
   if(!fresh.length)return;
   validateInput(fresh,c.roomId,c.sourceKey);
   if(!valid()||!currentSnapshot(c,fresh)||!owned())return;
   snapshot=fresh;snapshotCorrectionEpoch=correctionEpoch;job.state='inflight';const capturedIds=new Set(captured.map(t=>t.id));freshIds=retryJob?new Set(retryJob.freshIds):new Set(fresh.filter(t=>capturedIds.has(t.id)).map(t=>t.id));prepared=true;
   return {roomId:c.roomId,sourceKey:c.sourceKey,requestId,transcripts:snapshot,freshRefs:snapshot.flatMap((t,i)=>freshIds.has(t.id)?[i+1]:[]),...editorBody()};
  };
  status(c,'Generating');const timeout=c.request?undefined:setTimeout(()=>a.abort(),21000);
  try{
   validateInput(snapshot,c.roomId,c.sourceKey);if(!valid())return;
   const initial={roomId:c.roomId,sourceKey:c.sourceKey,requestId,transcripts:snapshot,freshRefs:snapshot.flatMap((t,i)=>freshIds.has(t.id)?[i+1]:[]),...editorBody()};
   const data=await (c.request?c.request(initial,a.signal,'commentary',valid,{prepare}):(()=>{const body=prepare();if(!body)throw Error('Commentary unavailable');return boundedRequest(c.config.url,{method:'POST',headers:{Authorization:'Bearer '+c.token,'Content-Type':'application/json'},body:JSON.stringify(body),credentials:'omit',redirect:'error'},a.signal)})()) as any;
   prepared=true;if(!valid()){if(ctx===c&&enabled&&v===generation)status(c,'Waiting');return;}
   if(!data||Object.keys(data).sort().join(',')!=='requestId,result'||data.requestId!==requestId)throw Error('Invalid response');
   if(c.editor){
    const desk=c.editor,r=validateEditorResult(data.result,snapshot) as EditorResult;
    const protectedResult=protectUncertainScore({kind:r.kind,headline:r.headline,significance:r.significance,text:r.text,evidence:r.evidence,model:r.model},desk.profile(),snapshot,freshIds);
    if(protectedResult.recoveredGoal)recoveredFrom=snapshot.at(-1)?.startMs;
    const post:EditorPost=protectedResult.post;
    const unsafeEvidence=(e:{id:string;revision:number})=>isSharerEditorAdvertising(snapshot.find(t=>t.id===e.id&&t.revision===e.revision)?.text);
    if(post.text&&(isSharerEditorAdvertising(post.text)||isSharerEditorAdvertising(post.headline)||post.evidence.some(unsafeEvidence))){
     // Retry the same signed source once; if the model repeats the mistake the
     // existing bounded failure path reports the omission and retains raw speech.
     throw Error('Editor returned advertising');
    }
    // The room is asked a question at most every other post; a second one in a row is dropped, not sent back.
    const latest=desk.story().at(-1);if(latest?.text.trim().endsWith('?')&&post.kind!=='quote'&&post.kind!=='explainer')post.text=dropClosingQuestion(post.text);
    // A developing post is compared with the others, not with the post it replaces.
    const target=!protectedResult.guarded&&r.revises?storyIds.get(r.revises):undefined;
    const key=firstFresh(),faults=post.text&&!protectedResult.guarded?subedit(post,desk.story().filter(p=>p.entryId!==target),notebook.context().people.map(p=>p.name),{liveText:desk.liveText===true}):[];
    // Even important or guarded results must be readable; a recovered direct goal is safe to report immediately.
    const bareGoal=/^\s*goal\s*!+\s*$/iu.test(post.text);
    const directGoal=bareGoal&&post.evidence.some(e=>/^\s*goal\s*!+\s*$/iu.test(e.quote))&&!snapshot.some(t=>goalDecisionPending(t.text)||/\b(?:replay|replayed|earlier|if|would|could|might|no goal|not a goal)\b/iu.test(t.text));
    const thin=desk.liveText===true&&!!post.text&&post.kind!=='explainer'&&!protectedResult.recoveredGoal&&(!readableNarrative(post.text)||(bareGoal&&!directGoal));
    if(thin)faults.unshift('Write a complete standalone paragraph of at least two substantive sentences, using only supported details; otherwise return no post.');
    // Sub-editing: one more attempt at the same excerpts with the specific notes.
    if(faults.length&&key&&reviseNotes?.key!==key){reviseNotes={key,notes:faults};retryJob={snapshot:[...snapshot],freshIds:new Set(freshIds)};job.state='retryable';status(c,'Waiting');return}
    const failedTwice=faults.length>0;reviseNotes=undefined;job.state='completed';retryJob=undefined;
    for(const t of snapshot)if(freshIds.has(t.id)&&queued.get(t.id)===t)removeQueued(t.id);
    const now=performance.now(),routine=post.significance===1&&post.kind!=='correction';
    // A second style failure is published only when the substance matters more than the style.
    const publishable=!!post.text&&post.evidence.some(e=>freshIds.has(e.id))&&!repeatsAcceptedResult(post,lastResult)&&!(failedTwice&&(thin||post.significance<3&&post.kind!=='correction'))&&!(routine&&now-lastKeyAt<KEY_MOMENT_QUIET_MS);
    if(publishable&&valid()){
     // A developing post replaces the earlier one in place; if that is no longer possible it is published as new.
     // The app, not the model, states the score, and only from the sharer's own screen. Corrections and quotes are the speakers' words and stay untouched.
     let line='';try{line=post.kind==='correction'||post.kind==='quote'?'':desk.scoreLine?.(post,snapshot)??''}catch{line=''}
     const sent=line?{...post,text:withScoreLine(post.text,line,1500,2400)}:post;
     if(target)await desk.revise(target,sent,snapshot,valid);else await c.publish(sent,snapshot,valid);
     if(valid()){if(!protectedResult.guarded&&r.notes?.length)notebook.apply(r.notes);accepted=snapshot;lastResult=post;if(post.significance===3)lastKeyAt=now}else if(ctx===c&&enabled&&v===generation&&c.current()&&c.active())markOmitted(c);
    }else if(!post.text){if(valid()&&!protectedResult.guarded&&r.notes?.length)notebook.apply(r.notes);accepted=[];lastResult=undefined}
    // The glossary explainer follows the news as its own post, once per term per source.
    if(!protectedResult.guarded&&r.explainer&&!isSharerEditorAdvertising(r.explainer.text)&&!isSharerEditorAdvertising(r.explainer.headline)&&!r.explainer.evidence.some(unsafeEvidence)&&post.kind!=='correction'&&now-lastExplainerAt>=EXPLAINER_GAP_MS&&valid()){const term=glossaryKey(r.explainer.headline);if(term&&!explained.includes(term)){lastExplainerAt=now;explained=[...explained,term].slice(-MAX_EXPLAINED);await c.publish({kind:'explainer',headline:r.explainer.headline,significance:1,text:r.explainer.text,evidence:r.explainer.evidence,model:r.model},snapshot,valid).catch(()=>{})}}
    if(ctx===c&&enabled&&v===generation&&c.current()&&c.active())status(c,'Waiting');
    return;
   }
   const result=validateCommentaryResult(data.result,snapshot);job.state='completed';retryJob=undefined;if(!result.text){accepted=[];lastResult=undefined}for(const t of snapshot)if(freshIds.has(t.id)&&queued.get(t.id)===t)removeQueued(t.id);if(result.text&&result.evidence.some(e=>freshIds.has(e.id))&&!repeatsAcceptedResult(result,lastResult)){await c.publish(result,snapshot,valid);if(valid()){accepted=snapshot;lastResult=result}else if(ctx===c&&enabled&&v===generation&&c.current()&&c.active())markOmitted(c)}if(ctx===c&&enabled&&v===generation&&c.current()&&c.active())status(c,'Waiting');
  }catch(error){if(ctx===c&&enabled&&v===generation){if(error instanceof CommentaryPublicLimitError||error instanceof CommentaryUnavailableError){enabled=false;status(c,error.message)}else if(error instanceof CommentaryRoomDayLimitError){
    retryNotBefore=performance.now()+Math.max(0,error.retryAtMs-Date.now());retryJob=undefined;status(c,error.message);
  }else {
    if(error instanceof CommentaryRateLimitError)retryNotBefore=performance.now()+error.retryAfterMs;
    // Retry the same unmodified selected window once at the ordinary cadence.
    // After two failures release it visibly so later independent windows progress.
    const retryCurrent=()=>{try{return ctx===c&&enabled&&v===generation&&c.current()&&c.active()&&currentSnapshot(c,snapshot)&&!fenced()&&!correctionAfter(snapshot,[...queued.values()])}catch{return false}};
    if(job.state!=='completed'&&retryCurrent()){job.state='retryable';const first=snapshot.find(t=>freshIds.has(t.id)&&queued.get(t.id)===t);if(first){const n=(attempts.get(first.id)??0)+1;attempts.set(first.id,n);if(n<2)retryJob={snapshot:[...snapshot],freshIds:new Set(freshIds)};else{job.state='superseded';retryJob=undefined;accepted=[];lastResult=undefined;for(const t of snapshot)if(freshIds.has(t.id)&&queued.get(t.id)===t)removeQueued(t.id);markOmitted(c)}}}
    if(job.state==='completed')markOmitted(c);status(c,'Error')}}}
  finally{clearTimeout(timeout);if(abort===a)abort=undefined;if(ctx===c&&enabled&&v===generation){last=performance.now();stopTimer();schedule()}}
 }
 return {/** Something is happening now (the sound of the programme says so): write up what has been gathered without waiting for more. */
  hurry(){if(!ctx?.editor?.gather||!enabled||!queued.size)return;urgent=true;schedule()},
  /** Background for a clip caption in the Editor's voice: the sharer's note, the profile and the names the notebook holds, for spelling only. Undefined when the desk is off. */
  captionContext(){const c=ctx;if(!c?.editor||!enabled)return;try{const n=notebook.context();return composeEditorContext({brief:c.editor.brief(),story:[],profile:c.editor.profile(),notebook:{programme:n.programme,people:n.people,threads:[],settled:[]}}).context}catch{return}},
  attach(c:Context){invalidate();const scope=c.roomId+':'+c.sourceKey;if(scope!==excludedScope){excludedBeforeSource.clear();excludedScope=scope}ctx=c;retryNotBefore=0;resetEditor();enabled=false;omitted=false;last=0;queued.clear();queuedAt.clear();attempts.clear();retryJob=undefined;correctionFence=-1;correctionEpoch=0;observed.clear();accepted=[];lastResult=undefined;status(c,c.config.available?'Off':'Unavailable')},enable(on:boolean){invalidate();retryNotBefore=0;resetEditor();enabled=on;omitted=false;queued.clear();queuedAt.clear();attempts.clear();retryJob=undefined;correctionFence=-1;correctionEpoch=0;observed.clear();accepted=[];lastResult=undefined;last=performance.now();const c=ctx;if(!c)return;if(!on){status(c,'Off');return}if(!c.config.available){enabled=false;status(c,'Unavailable');return}for(const t of c.transcripts())observed.set(t.id,JSON.stringify(t));status(c,'Waiting')},observe(){const c=ctx;if(!c||!enabled)return;if(c.editor)session.observe(c.transcripts().filter(t=>!excludedBeforeSource.has(t.id)));for(const t of c.transcripts()){if(excludedBeforeSource.has(t.id))continue;const raw=JSON.stringify(t),old=observed.get(t.id);if(old===raw)continue;observed.set(t.id,raw);
  // A new or revised cue fences old work, even when noisy or overlong. It
  // still must meet ordinary safeguards before entering a model request.
  const cue=c.active()&&isCorrectionCue(t.text);
  // An observed cue fences all earlier dispatches even when signed source
  // offsets overlap or the correction arrives out of order.
  if(cue){correctionEpoch++;retryJob=undefined;if(t.startMs>=correctionFence){correctionFence=t.startMs;let removed=0;for(const [id,prior] of queued)if(id!==t.id&&prior.startMs<=correctionFence){removeQueued(id);removed++}if(removed)markOmitted(c)}accepted=[];lastResult=undefined}
  if(old!==undefined){removeQueued(t.id);notebook.forget(t.id);accepted=[];lastResult=undefined;invalidate();status(c,'Waiting')}else if(c.active()){
  if(t.startMs<correctionFence||(!cue&&t.startMs===correctionFence)){markOmitted(c);continue}
  if(transcriptNeedsReview(t)||t.endMs-t.startMs>MAX_COMMENTARY_WINDOW_MS||c.editor&&isSharerEditorAdvertising(t.text))continue;
  if(queued.size>=MAX_PENDING_FRAMES){removeQueued(queued.keys().next().value!);markOmitted(c)}queued.set(t.id,t);queuedAt.set(t.id,performance.now())}}if(observed.size>2000){const keep=new Set(c.transcripts().map(t=>t.id));for(const id of observed.keys())if(!keep.has(id))observed.delete(id)}schedule()},resetSource(){invalidate();for(const t of ctx?.transcripts()||[])excludedBeforeSource.add(t.id);retryNotBefore=0;resetEditor();omitted=false;queued.clear();queuedAt.clear();attempts.clear();retryJob=undefined;correctionFence=-1;correctionEpoch=0;observed.clear();accepted=[];lastResult=undefined;for(const t of ctx?.transcripts()||[])observed.set(t.id,JSON.stringify(t));last=performance.now();if(ctx)status(ctx,enabled?'Waiting':'Off')},detach(){invalidate();enabled=false;omitted=false;ctx=undefined;resetEditor();queued.clear();queuedAt.clear();attempts.clear();retryJob=undefined;correctionFence=-1;correctionEpoch=0;observed.clear();accepted=[];lastResult=undefined}};
}
