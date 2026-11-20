import type {ClipCard} from './clip-contract';
import type {SceneObservation} from './drama-scene';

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

/** Describe only the change reported in the clip, keeping the graphic's team order. */
function describeScoreChange(change:ClipScoreTransition){
 const {home,away,fromHome,fromAway,toHome,toAway}=change;
 const homeChanged=toHome>fromHome;
 const team=homeChanged?home:away;
 const previousMargin=homeChanged?fromHome-fromAway:fromAway-fromHome;
 let outcome:string;
 if(previousMargin===0)outcome='moved ahead';
 else if(previousMargin===-1)outcome='drew level';
 else if(previousMargin>0)outcome='extended their lead';
 else outcome='narrowed the gap';
 return `${team} ${outcome} on the shared scoreboard, from ${home} ${fromHome}–${fromAway} ${away} to ${home} ${toHome}–${toAway} ${away}.`;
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
 const [,marker,title,partial,note]=match;
 if(title&&!validSceneTitle(title))return;
 const scene=title?`A title card reads “${title}”.`:marker==='title card'?'A title card appears.':
   marker==='dark transition'?'The picture goes dark, then returns on a different shot.':'The picture cuts to a distinctly different shot.';
 return {scene,partial:!!partial,note};
}

type AutomaticCaption={partial:boolean;possible?:boolean;note?:string;score?:string;scene?:string;readings?:string};
function scoreCaptionInfo(caption:string):AutomaticCaption|undefined {
 const match=/^Score: ([A-Z]{2,4}) ([A-Z]{2,4}) (0|[1-9]\d?)-(0|[1-9]\d?)>(0|[1-9]\d?)-(0|[1-9]\d?)( · partial)?(?: · Source: ([^\r\n]{1,71}))?$/.exec(caption);
 if(!match)return;
 const [,home,away,fromHome,fromAway,toHome,toAway,partial,note]=match;
 const change={home,away,fromHome:Number(fromHome),fromAway:Number(fromAway),toHome:Number(toHome),toAway:Number(toAway)};
 if(!validClipScoreTransition(change))return;
 return {partial:!!partial,note,score:describeScoreChange(change),readings:`${home} ${fromHome}–${fromAway} ${away} → ${home} ${toHome}–${toAway} ${away}`};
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
 const match=/^Recorded moment · (?:about )?(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z)(?:( · Audio suggests a possible moment)| · audio hint: (?:goal|score|penalty|red card|final whistle)|( · The score changed on the shared screen\.))?( · partial (?:clip|context))?$/.exec(caption);
 if(!match)return;
 const parsed=new Date(match[1]);
 if(!Number.isFinite(parsed.getTime())||parsed.toISOString().replace('.000Z','Z')!==match[1].replace('.000Z','Z'))return;
 return {possible:!!match[2],score:match[3]?SCORE_CHANGE_CAPTION:undefined,partial:!!match[4]};
}

/** The dated marker is produced only for automatic clips with a sharer note. */
function sourceNoteInfo(caption:string){
 const match=/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z)( · partial)?(?:( · possible)|( · score))? · Source: (.+)$/.exec(caption);
 if(!match || !Number.isFinite(Date.parse(match[1])) || new Date(match[1]).toISOString().slice(0,16)+'Z'!==match[1])return;
 return {note:match[5],partial:!!match[2],possible:!!match[3],score:match[4]?SCORE_CHANGE_CAPTION:undefined};
}
function automaticCaptionInfo(caption:string):AutomaticCaption|undefined {
 return scoreCaptionInfo(caption)||sceneCaptionInfo(caption)||recordedCaptionInfo(caption)||sourceNoteInfo(caption);
}
export function clipSourceNote(card:Pick<ClipCard,'caption'>){return automaticCaptionInfo(card.caption)?.note}
export function clipSceneObservation(caption:string){return sceneCaptionInfo(caption)?.scene}
export function clipScoreObservation(caption:string){
 return automaticCaptionInfo(caption)?.score;
}

/** The share composer presents a signed source note separately from the editable caption. */
export function suggestedShareCaption(caption:string):string {
 const automatic=automaticCaptionInfo(caption);
 return automatic ? automatic.score ?? automatic.scene ?? '' : caption;
}

/** Only system-generated captions without a score or sharer note need programme words. */
export function needsProgrammeWords(caption:string):boolean {
 const info=automaticCaptionInfo(caption);
 return !!info && !info.score && !info.scene && !info.note;
}

export function clipScoreReadings(caption:string){
 return scoreCaptionInfo(caption)?.readings;
}

export function displayClipCaption(caption:string){
 const info=automaticCaptionInfo(caption);
 return info?.score ?? info?.scene ?? info?.note ?? (info?.possible?'Audio suggests a possible moment':info?'From the shared screen':caption);
}

type ClipMoment=Pick<ClipCard,'caption'|'issuedAtMs'>;

/** A shared reference across media cards, not a capture time or match clock. */
export function clipMomentTitle(card:ClipMoment,clock?:Intl.DateTimeFormat){
 const info=automaticCaptionInfo(card.caption);
 return info?`${info.scene?'Scene clip':info.possible?'Possible moment':'Screen clip'} · first shared ${sharedClipTime(card.issuedAtMs,clock)}`:card.caption;
}

/** Manual captions stay literal in headings; controls also identify their clip. */
export function clipMomentReference(card:ClipMoment,clock?:Intl.DateTimeFormat){
 return automaticCaptionInfo(card.caption)?clipMomentTitle(card,clock):`${card.caption} · first shared ${sharedClipTime(card.issuedAtMs,clock)}`;
}

/** Keep context loss visible even when a later AI description adds useful words. */
export function clipContextNote(card:Pick<ClipCard,'caption'>){
 return automaticCaptionInfo(card.caption)?.partial?'Partial context':'';
}

/** Publication time is known; a caption's reported capture time is not inferred. */
export function clipPresentation(card:ClipCard,description?:string,replay=false,recognition=false){
 const context=clipContextNote(card),suffix=context?` · ${context}`:'';
 const score=clipScoreObservation(card.caption),scene=clipSceneObservation(card.caption);
 const observation=score??scene;
 return {
  heading:replay?'Replay · earlier highlight':scene?'Scene clip':'Recorded highlight',
  caption:description?(observation?`${observation}\n\n${description}`:description):displayClipCaption(card.caption),
  timing:`First shared ${sharedClipTime(card.issuedAtMs)} · times supplied by the sharer${suffix}`,
  provenance:(description?(recognition?'From the clip\'s sound.':'Written from the clip\'s sound.'):scene?'Observed on the shared screen.':'Caption supplied by the sharer.')+suffix,
  original:clipSourceNote(card) ?? observation ?? card.caption,
 };
}
