// When a confirmed change on the scoreboard is acted on, and whether it may cut a clip (ADR-130).
//
// A goal is normally established by the commentary and the crowd together (the event detector), and the scoreboard
// only adds the score. With speech present the scoreboard therefore waited for the detector and then published a
// text score, never footage. That was safe while routine clips caught the goal anyway. On the sparse page nothing
// routine is cut, so a goal the recogniser mishears ("Gulfo Green United") left the room with no clip at all.
// On the sparse page a confirmed scoreboard change is enough to cut the footage, and it is offered while the
// recording still holds the moment.
import {SCORE_HIGHLIGHT_LIFETIME_MS} from './score-highlight-delivery';
import type {ScoreChangeReading} from './score-change-detector';

/** With a speech stream, recognised words about the goal can arrive this long after it. */
export const SCORE_SPEECH_WAIT_MS=22_000;
/** With no speech stream there is nothing to wait for beyond the reading settling. */
export const SCORE_QUIET_WAIT_MS=9_000;
/** A clip must be offered this long before the recording can no longer place the change. */
export const SCORE_CLIP_MARGIN_MS=4_000;


export type ScoreCandidateTiming={now:number;
  /** When the change was first seen, or when it was confirmed if no frame shows the change itself. */
  anchor:number;
  speechCanArrive:boolean;
  /** The detector has heard something that may yet become this goal. */
  awaitingAudioGoal:boolean;
  /** A clip of this change is wanted (see scoreClipWanted). */
  clipWanted:boolean};

/** Whether the scoreboard reading should be acted on now. Waiting for the detector never costs the clip. */
export function scoreCandidateDue({now,anchor,speechCanArrive,awaitingAudioGoal,clipWanted}:ScoreCandidateTiming):boolean{
  if(![now,anchor].every(Number.isFinite))return false;
  if(now<anchor+(speechCanArrive?SCORE_SPEECH_WAIT_MS:SCORE_QUIET_WAIT_MS))return false;
  if(!speechCanArrive||!awaitingAudioGoal)return true;
  return clipWanted&&now>=anchor+SCORE_HIGHLIGHT_LIFETIME_MS-SCORE_CLIP_MARGIN_MS;
}

/** A clip is cut for a scoreboard change that has frames on both sides of it: always when there is no speech to
 * corroborate it, and on the sparse page even when there is. */
export const scoreClipWanted=({sparse,hasSpeechTrack,hasHighlight}:{sparse:boolean;hasSpeechTrack:boolean;hasHighlight:boolean})=>hasHighlight&&(sparse||!hasSpeechTrack);

export type ScoreClipEvidence={lastOld:number;firstChanged:number;score:ScoreChangeReading;available?:()=>boolean};
const scoreFields=['home','away','fromHome','fromAway','toHome','toAway'] as const;

/** Match a verified transition exactly. For speech alone, use the actual
 * frame bracket with a small offset for the fit between commentary and picture. */
export function coveredByScoreClip(clips:readonly ScoreClipEvidence[],at:number,score?:ScoreChangeReading){
  return clips.some(clip=>clip.available?.()!==false && (score ? scoreFields.every(field=>clip.score[field]===score[field]) :
    callMatchesScoreFrames(at,clip.lastOld,clip.firstChanged)));
}
export function callMatchesScoreFrames(at:number,lastOld:number,firstChanged:number){
  return at>=lastOld-5_000 && at<=firstChanged+2_000;
}
