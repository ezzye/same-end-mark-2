import {transcriptNeedsReview} from '../speech-concern.mjs';
import {needsProgrammeWords} from './clip-presentation';
import {clipSpeechQualification,completeRecognition} from './clip-source-reading';
import {readableProgrammeExcerpt} from './public-narrative';
import {fragmentClip} from './transcript-fragment-placement';
import {correctionLead,passageComplete,standaloneDecisionCorrection,type TranscriptPassage} from './transcript-passage';
import type {ClipCard} from './clip-contract';
import type {ProgrammePosition} from './programme-position';

type Position = (kind:'clip'|'transcript',id:string)=>ProgrammePosition|undefined;

/** All inputs come from the current authenticated room snapshot. Only quote whole passages. */
export function selectRelatedClipSpeech(passages:readonly TranscriptPassage[],clips:readonly ClipCard[],position:Position):Map<string,string> {
 const eligible=new Set(clips.filter(card=>needsProgrammeWords(card.caption)).map(card=>card.clipId));
 const captions=new Map<string,string>();
 if(!eligible.size)return captions;
 const chosen=new Map<string,{end:number; priority:number}>();
 const blocked=new Set<string>();
 for(const passage of passages){
  const members=passage.members;
  if(!members.length)continue;
  // Manual and other-source clips still count when deciding whether placement is unique.
  const locations=members.map(member=>fragmentClip(member,clips,position));
  const text=members.map(member=>member.text).join(' ');
  const decision=standaloneDecisionCorrection(text);
  const id=locations[0];
  const contained=!!id&&locations.every(other=>other===id);
  const explicitLead=members.some(member=>correctionLead(member.text));
  const priority=explicitLead?2:clipSpeechQualification(text);
  const readable=!passage.uncertainStart && passageComplete(passage) &&
   members.every(member=>member.signature&&!transcriptNeedsReview(member)) &&
   (decision || (!explicitLead && completeRecognition(text) && readableProgrammeExcerpt(text)));
  if(!id||!contained||!readable){
   // A truncated correction or replay must not leave a cleaner but superseded call on screen.
   if(priority)for(const clipId of locations)if(clipId)blocked.add(clipId);
   continue;
  }
  if(!eligible.has(id))continue;
  const end=Math.max(...members.map(member=>position('transcript',member.id)!.endMs));
  const previous=chosen.get(id);
  if(!previous || priority>previous.priority || (priority===previous.priority && end>previous.end)){
   chosen.set(id,{end,priority});
   captions.set(id,text);
  }
 }
 for(const id of blocked)captions.delete(id);
 return captions;
}
