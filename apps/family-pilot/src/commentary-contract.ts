import {hydrateDialogueResult} from '../drama-dialogue.mjs';
import type {ClipAudioProof} from './clip-caption-contract';
import type {TranscriptEntry} from './transcript-room';
import {validateCommentaryInput as input,validateCommentaryResult as result} from '../commentary-contract.mjs';
export type CommentaryEvidence={id:string;revision:number;quote:string};
export type CommentaryResult={text:string;evidence:CommentaryEvidence[];model:'deepseek-flash'|'gpt-6-luna'};
export type CommentaryRequest={roomId:string;sourceKey:string;requestId:string;transcripts:TranscriptEntry[];freshRefs?:number[];purpose?:'commentary'};
export type ClipCaptionRequest={roomId:string;sourceKey:string;requestId:string;purpose:'clip-caption';transcripts:ClipAudioProof[]};
export type AIRequest=CommentaryRequest|ClipCaptionRequest;
export const validateCommentaryInput=(value:unknown,roomId:string,sourceKey:string):TranscriptEntry[]=>input(value,roomId,sourceKey) as TranscriptEntry[];
export const validateCommentaryResult=(value:unknown,transcripts:(TranscriptEntry|ClipAudioProof)[],purpose:'commentary'|'clip-caption'|'passage'|'report'='commentary'):CommentaryResult=>result(value,transcripts,purpose) as CommentaryResult;
import {validateEditorContext as editorContext,validateEditorResult as editorResult,validateEditorFields as editorFields,validateEditorInput as editorInput,EDITOR_LIMITS as editorLimits} from '../editor-contract.mjs';
import type {NotebookNote,NotebookContext} from './editor-notebook';
/** Live-desk Editor posts: the same grounded text and quotes, plus an editorial label, headline and significance. */
export type EditorKind='key-moment'|'update'|'atmosphere'|'explainer'|'correction'|'scene'|'quote'|'recap';
export type EditorFields={kind:EditorKind;headline:string;significance:1|2|3};
/** What is signed and shown: a post without the host-local extras. */
export type EditorPost=CommentaryResult&EditorFields;
/** A gateway result: the post, plus notebook notes, an optional glossary explainer and an optional developing-post reference. */
export type EditorResult=EditorPost&{notes?:NotebookNote[];explainer?:{headline:string;text:string;evidence:CommentaryEvidence[]};/** Wikipedia's words about something a quoted excerpt named (ADR-081). */background?:{headline:string;text:string;evidence:CommentaryEvidence[]};/** The Editor's opinion on the post (ADR-081). */take?:{text:string;evidence:CommentaryEvidence[]};revises?:string};
export type EditorProfile='football'|'boxing'|'drama'|'general';
export type EditorContext={dialogue?:1|2;listing?:import('./programme-listing').ProgrammeReference;brief:string;story:{kind:EditorKind;headline:string;text:string;id?:string}[];profile?:EditorProfile;notebook?:NotebookContext;revise?:string[];explained?:string[];/** Present when the room wants a "Worth knowing" card; the pages already shown (ADR-081). */lookedUp?:string[];/** The next name from the sharer's own listing to look up. */suggest?:{term:string;role:'name'|'film'|'series'|'cast'|'competition';year?:number};/** True when the room wants the Editor's opinion as a separate post. */take?:true};
export const EDITOR_LIMITS=editorLimits as {excerpts:number;windowMs:number;storyPosts:number;revise:number};
export const validateEditorContext=(value:unknown):EditorContext=>editorContext(value) as EditorContext;
export const validateEditorInput=(value:unknown,roomId:string,sourceKey:string):TranscriptEntry[]=>editorInput(value,roomId,sourceKey) as TranscriptEntry[];
export const validateEditorResult=(value:unknown,transcripts:TranscriptEntry[]):EditorResult=>hydrateDialogueResult(editorResult(value,transcripts),transcripts) as EditorResult;
export const validateEditorFields=(value:unknown,empty:boolean):EditorFields=>editorFields(value,empty) as EditorFields;
export const isEditorResult=(value:CommentaryResult|EditorResult):value is EditorResult=>typeof (value as EditorResult).headline==='string';
