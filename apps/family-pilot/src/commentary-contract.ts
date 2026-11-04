import type {TranscriptEntry} from './transcript-room';
import {validateCommentaryInput as input,validateCommentaryResult as result} from '../commentary-contract.mjs';
export type CommentaryEvidence={id:string;revision:number;quote:string};
export type CommentaryResult={text:string;evidence:CommentaryEvidence[];model:'deepseek-flash'};
export type CommentaryRequest={roomId:string;sourceKey:string;requestId:string;transcripts:TranscriptEntry[]};
export const validateCommentaryInput=(value:unknown,roomId:string,sourceKey:string):TranscriptEntry[]=>input(value,roomId,sourceKey) as TranscriptEntry[];
export const validateCommentaryResult=(value:unknown,transcripts:TranscriptEntry[]):CommentaryResult=>result(value,transcripts) as CommentaryResult;
