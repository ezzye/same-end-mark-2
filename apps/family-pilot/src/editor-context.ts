import {backgroundSource} from '../background-card.mjs';
import {isHotTake} from '../hot-take.mjs';
import type {CommentaryEntry} from './commentary-room';
import {isDeskVersion} from './desk-version';
import {splitScoreLine} from './score-line';
import {validateEditorContext,type EditorContext,type EditorKind,type EditorProfile} from './commentary-contract';
import type {NotebookContext} from './editor-notebook';
import {EDITOR_REVISABLE_KINDS} from '../editor-contract.mjs';

const STORY_POSTS=4,BRIEF_CHARS=71;
const control=/[\x00-\x1f\x7f\u2028\u2029]/;

/** One standing AI post as background for the Editor's next request. */
export type StoryPost={entryId:string;kind:EditorKind;headline:string;text:string;revisable:boolean};

/** The latest published AI posts that are still standing, oldest first. Withdrawn
 * posts and posts whose transcript was later corrected are left out, so a retracted
 * claim is not handed back to the model. A sharer's edit is included as edited, and
 * is never offered for revision by the Editor. A post develops at most once: one
 * already updated is not offered again, so a run of events cannot collapse into a
 * single post. Member chat is never part of this. */
/** The running order is for continuity, so a long passage is represented by its opening: whole sentences up to the context limit. */
function storyText(text:string):string {
 const first=text.split(/\n\s*\n/u)[0].trim();if(first.length<=400&&new TextEncoder().encode(first).length<=640)return first;
 let kept='';for(const sentence of first.match(/[^.!?]+[.!?]+["'”’)]*\s*/gu)??[]){if((kept+sentence).trim().length>380)break;kept+=sentence}
 return (kept.trim()||first.slice(0,380)).trim();
}
export function editorStory(entries:readonly CommentaryEntry[],state:(entry:CommentaryEntry)=>'current'|'unknown'|'stale'):StoryPost[] {
 const story:StoryPost[]=[];
 for(const entry of entries){
  if(entry.withdrawn||!entry.text.trim())continue;
  // Opinion and Wikipedia's words are not the Editor's reporting: they stay out of the running order it reads (ADR-081).
  if(isHotTake(entry)||entry.kind==='explainer'&&backgroundSource(entry.text))continue;
  let standing=false,current=false;try{const s=state(entry);standing=s!=='stale';current=s==='current'}catch{standing=false}
  if(!standing)continue;
  const kind=entry.kind??'update';
  // The score line is the app's addition, not the Editor's words: it stays out of the running order sent back to the model.
  story.push({entryId:entry.id,kind,headline:entry.headline??'',text:storyText(splitScoreLine(entry.text).body),revisable:current&&isDeskVersion(entry.version)&&!entry.edited&&!entry.updated&&entry.revision<99&&(EDITOR_REVISABLE_KINDS as readonly string[]).includes(kind)});
 }
 return story.slice(-STORY_POSTS);
}

/** The sharer's own one-line source note, or nothing if it is not a plain short line. */
export function editorBrief(sourceNote:unknown):string {
 const note=typeof sourceNote==='string'?sourceNote.trim():'';
 return note.length<=BRIEF_CHARS&&!control.test(note)?note:'';
}

type Parts={listing?:EditorContext['listing'];brief:string;story:readonly StoryPost[];profile:EditorProfile;notebook?:NotebookContext;revise?:readonly string[];explained?:readonly string[];lookedUp?:readonly string[];suggest?:EditorContext['suggest'];take?:boolean};
/** Assemble and bound the context for one request. Revisable posts are given the
 * short ids p1 to p4; `ids` maps those back to the signed posts. If the context is
 * too large the oldest posts are dropped first, then the notebook. */
export function composeEditorContext(parts:Parts):{context:EditorContext;ids:Map<string,string>} {
 const story=[...parts.story].slice(-STORY_POSTS);let notebook=parts.notebook,listing=parts.listing;
 const emptyNotebook=(n:NotebookContext)=>!n.programme&&!n.people.length&&!n.threads.length&&!n.settled.length;
 for(;;){
  const ids=new Map<string,string>();
  const context:EditorContext={brief:parts.brief,...(listing?{listing}:{}),story:story.map((post,index)=>{const id='p'+(index+1);if(post.revisable)ids.set(id,post.entryId);return {kind:post.kind,headline:post.headline,text:post.text,...(post.revisable?{id}:{})}}),profile:parts.profile,...(notebook&&!emptyNotebook(notebook)?{notebook}:{}),...(parts.revise?.length?{revise:[...parts.revise]}:{}),...(parts.explained?.length?{explained:[...parts.explained]}:{}),...(parts.lookedUp?{lookedUp:[...parts.lookedUp],...(parts.suggest?{suggest:parts.suggest}:{})}:{}),...(parts.take?{take:true as const}:{})};
  try{return {context:validateEditorContext(context),ids}}catch(error){
   if(story.length)story.shift();
   else if(notebook)notebook=undefined;
   else if(listing?.people.length && error instanceof Error && error.message==='Editor context too large'){
    // Preserve ambiguity between names on the same full team sheet.
    listing={...listing,people:[]};
   }else throw error;
  }
 }
}
