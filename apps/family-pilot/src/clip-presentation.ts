import type {ClipCard} from './clip-contract';
import type {SceneObservation} from './drama-scene';
import {feedCopy} from './feed-copy';

export const SCORE_CHANGE_CAPTION='The score changed on the shared screen.';
export const SCORE_CHANGE_NOTE_MARKER=' · score';

/** Team codes follow the order shown on the graphic. */
export type ClipScoreTransition={home:string;away:string;fromHome:number;fromAway:number;toHome:number;toAway:number};

export function validClipScoreTransition(value:unknown):value is ClipScoreTransition {
 if(!value||typeof value!=='object')return false;
 const {home,away,fromHome,fromAway,toHome,toAway}=value as Partial<ClipScoreTransition>;
 const teamCode=(text:unknown)=>typeof text==='string'&&/^[A-Z]{2,4}$/.test(text);
 const total=(goals:unknown):goals is number=>typeof goals==='number'&&Number.isInteger(goals)&&goals>=0&&goals<=99;
 if(!teamCode(home)||!teamCode(away)||home===away||!total(fromHome)||!total(fromAway)||!total(toHome)||!total(toAway))return false;
 return (toHome===fromHome+1&&toAway===fromAway)||(toHome===fromHome&&toAway===fromAway+1);
}

/** This compact form fits the 120-character signed caption with a full 71-character note. */
export function clipScoreChangeCaption(score:ClipScoreTransition,partial:boolean,note:string){
 const {home,away,fromHome,fromAway,toHome,toAway}=score;
 return `Score: ${home} ${away} ${fromHome}-${fromAway}>${toHome}-${toAway}${partial?' · partial':''}${note?` · Source: ${note}`:''}`;
}

/** Keep the description in the ordinary signed caption for older room peers. */
export function clipSceneCaption(scene: Pick<SceneObservation,'kind'|'title'>, partial:boolean, note:string) {
 const suffix = (partial?' · partial':'') + (note?` · Source: ${note}`:'');
 const marker = scene.kind==='title' && scene.title && validSceneTitle(scene.title) &&
   16+scene.title.length+suffix.length<=120 ? `title "${scene.title}"` :
   scene.kind==='title'?'title card':scene.kind==='dark-transition'?'dark transition':'picture change';
 return `Screen: ${marker}${suffix}`;
}
const validSceneTitle=(title:string)=>title.length>=4&&title.length<=58&&/^[\p{L}\p{N}][\p{L}\p{M}\p{N} ,.'’!?-]*$/u.test(title);
function sceneCaptionInfo(caption:string):AutomaticCaption|undefined {
 const match=/^Screen: (picture change|dark transition|title card|title "([^"]+)")( · partial)?(?: · Source: ([^\r\n]{1,71}))?$/.exec(caption);
 if(!match)return;
 const [,,title,partial,note]=match;
 if(title&&!validSceneTitle(title))return;
 // Only a title is worth saying. A cut or a fade is something the clip shows for itself.
 return {scene:title?feedCopy.titleCard(title):'',sceneClip:true,partial:!!partial,note};
}

type AutomaticCaption={partial:boolean;pictureOnly?:boolean;matchHint?:string;possible?:boolean;note?:string;score?:string;scene?:string;sceneClip?:boolean;readings?:string};
function scoreCaptionInfo(caption:string):AutomaticCaption|undefined {
 const match=/^Score: ([A-Z]{2,4}) ([A-Z]{2,4}) (0|[1-9]\d?)-(0|[1-9]\d?)>(0|[1-9]\d?)-(0|[1-9]\d?)( · partial)?(?: · Source: ([^\r\n]{1,71}))?$/.exec(caption);
 if(!match)return;
 const [,home,away,fromHome,fromAway,toHome,toAway,partial,note]=match;
 const change={home,away,fromHome:Number(fromHome),fromAway:Number(fromAway),toHome:Number(toHome),toAway:Number(toAway)};
 if(!validClipScoreTransition(change))return;
 return {partial:!!partial,note,score:feedCopy.scoreChange(home,away,change.toHome,change.toAway),readings:`${home} ${fromHome}–${fromAway} ${away} → ${home} ${toHome}–${toAway} ${away}`};
}

const sharedTimeOptions={hour:'2-digit',minute:'2-digit',second:'2-digit'} as const;
export function createClipClock(){return new Intl.DateTimeFormat(undefined,sharedTimeOptions)}
export function sharedClipTime(value:number,clock?:Intl.DateTimeFormat){
 const date=new Date(value);
 if(!Number.isFinite(value)||!Number.isFinite(date.getTime()))return 'time unavailable';
 return (clock??createClipClock()).format(date);
}

/** Recognise producer-shaped text, without claiming who created the caption. */
function recordedCaptionInfo(caption:string){
 const match=/^Recorded moment · (?:about )?(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z)(?:( · (?:Selected from programme commentary|Audio suggests a possible moment|Possible goal detected))| · audio hint: (goal|chance|score|penalty|red card|final whistle)|( · The score changed on the shared screen\.))?( · partial (?:clip|context))?$/.exec(caption);
 if(!match)return;
 const parsed=new Date(match[1]);
 if(!Number.isFinite(parsed.getTime())||parsed.toISOString().replace('.000Z','Z')!==match[1].replace('.000Z','Z'))return;
 const matchHint=match[2]===' · Possible goal detected'?'goal':match[3];
 return {possible:!!match[2],matchHint,score:match[4]?feedCopy.scoreChanged:undefined,partial:!!match[5]};
}

// Every compact marker must leave space for a 71-character source note
// and a partial flag in the existing 120-character signed caption.
const matchMarkers=new Map([
 ['goal',' · goal?'],['penalty',' · penalty?'],['chance',' · chance?'],
 ['red card',' · red?'],['final whistle',' · whistle?'],
]);
export function matchNoteMarker(caption:string){
 const hint=recordedCaptionInfo(caption)?.matchHint;
 return hint?matchMarkers.get(hint):undefined;
}
/** The dated marker is produced only for automatic clips with a sharer note. */
function sourceNoteInfo(caption:string){
 const match=/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z)( · partial)?(?:( · (?:possible|goal\?|penalty\?|chance\?|red\?|whistle\?))|( · score))? · Source: (.+)$/.exec(caption);
 if(!match || !Number.isFinite(Date.parse(match[1])) || new Date(match[1]).toISOString().slice(0,16)+'Z'!==match[1])return;
 return {note:match[5],partial:!!match[2],possible:!!match[3],matchHint:[...matchMarkers].find(([,marker])=>marker===match[3])?.[0],score:match[4]?feedCopy.scoreChanged:undefined};
}
// A separate, compact form preserves a full source note on an older
// peer. Never turn a silent rescue into a spoken or numeric score claim.
export function pictureGoalCaption(at:number,note:string){
 const caption=new Date(at).toISOString().slice(0,16)+'Z · goal? · no sound'+(note?' · Source: '+note:'');
 if(note.length>71||/[\r\n]/.test(note)||caption.length>120)throw Error('Invalid source note');
 return caption;
}
function automaticCaptionInfo(caption:string):AutomaticCaption|undefined {
 const rescue=/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z) · goal\? · no sound(?: · Source: ([^\r\n]{1,71}))?$/.exec(caption);
 if(rescue&&Number.isFinite(Date.parse(rescue[1]))&&new Date(rescue[1]).toISOString().slice(0,16)+'Z'===rescue[1])
  return {partial:true,pictureOnly:true,matchHint:'goal',note:rescue[2]};
 return scoreCaptionInfo(caption)||sceneCaptionInfo(caption)||recordedCaptionInfo(caption)||sourceNoteInfo(caption);
}
export function clipSourceNote(card:Pick<ClipCard,'caption'>){return automaticCaptionInfo(card.caption)?.note}
export function clipSceneObservation(caption:string){return sceneCaptionInfo(caption)?.scene}
export function clipScoreObservation(caption:string){
 return automaticCaptionInfo(caption)?.score;
}

// A navigation label, separate from the Editor, spoken words and score reports.
// Never treat an arbitrary user caption that mentions a goal as a match cue.
export function matchClipLabel(caption:string) {
 const info=automaticCaptionInfo(caption);
 if(info?.score)return 'Score change';
 switch(info?.matchHint){
  case 'goal':return info.pictureOnly?'Possible goal · No sound':'Possible goal';
  case 'chance':return 'Chance or save';
  case 'penalty':return 'Possible penalty';
  case 'red card':return 'Possible red card';
  case 'final whistle':return 'Possible final whistle';
 }
}
export function pictureOnlyGoal(caption:string){return automaticCaptionInfo(caption)?.pictureOnly===true}
export function goalClipCandidate(caption:string){
 const info=automaticCaptionInfo(caption);
 return !!info?.score||info?.matchHint==='goal';
}

/** The share composer presents a signed source note separately from the editable caption. */
export function suggestedShareCaption(caption:string):string {
 const automatic=automaticCaptionInfo(caption);
 return automatic ? automatic.score || automatic.scene || '' : caption;
}

/** Only system-generated captions without a score or sharer note need programme words. */
export function needsProgrammeWords(caption:string):boolean {
 const info=automaticCaptionInfo(caption);
 return !!info && !info.pictureOnly && !info.score && !info.sceneClip && !info.note;
}

export function clipScoreReadings(caption:string){
 return scoreCaptionInfo(caption)?.readings;
}

export function displayClipCaption(caption:string){
 const info=automaticCaptionInfo(caption);
 // A clip with nothing natural to say carries no caption.
 if(!info)return caption;
 return info.score ?? (info.sceneClip?info.scene??'':info.note??'');
}

type ClipMoment=Pick<ClipCard,'caption'|'issuedAtMs'>;

/** A shared reference across media cards, not a capture time or match clock. */
export function clipMomentTitle(card:ClipMoment,clock?:Intl.DateTimeFormat){
 const info=automaticCaptionInfo(card.caption);
 return info?feedCopy.clipShared(sharedClipTime(card.issuedAtMs,clock)):card.caption;
}

/** Manual captions stay literal in headings; controls also identify their clip. */
export function clipMomentReference(card:ClipMoment,clock?:Intl.DateTimeFormat){
 return automaticCaptionInfo(card.caption)?clipMomentTitle(card,clock):`${card.caption} · first shared ${sharedClipTime(card.issuedAtMs,clock)}`;
}

/** Keep context loss visible even when a later AI description adds useful words. */
export function clipContextNote(card:Pick<ClipCard,'caption'>){
 const info=automaticCaptionInfo(card.caption);
 if(info?.pictureOnly)return 'This video has no sound. It may start late or end early.';
 if(!info?.partial)return '';
 return info.matchHint||info.score?'This clip may start late or end early.':'Partial context';
}

/** Publication time is known; a caption's reported capture time is not inferred. */
export function clipPresentation(card:ClipCard,description?:string,replay=false){
 const context=clipContextNote(card),suffix=context?` · ${context}`:'';
 const score=clipScoreObservation(card.caption),scene=clipSceneObservation(card.caption);
 const observation=score||scene||undefined;
 return {
  heading:replay?feedCopy.earlierHighlight:feedCopy.highlight,
  caption:description?(observation?`${observation}\n\n${description}`:description):displayClipCaption(card.caption),
  timing:feedCopy.firstShared(sharedClipTime(card.issuedAtMs))+suffix,
  provenance:context,
  original:clipSourceNote(card) ?? card.caption,
 };
}
