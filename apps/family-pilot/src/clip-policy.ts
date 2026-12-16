import {roundElapsed, type RoundClock} from './clip-clock';
/** Retained room payloads; engine caches, capture drafts and active players have separate bounds. */
export const CLIP_ROOM_RETAINED_BYTES = 32 * 1024 * 1024;
export const CLIP_ROOM_CARD_LIMIT = 64;
/** Small inventory frames remain within the existing private room message budget. */
export const CLIP_INVENTORY_CHUNK = 12;
export const CLIP_AVAILABILITY_TTL_MS = 30_000;
export const CLIP_INVENTORY_REFRESH_MS = 10_000;
export const MOMENT_DRAFT_MS = 30_000;
export const MOMENT_BASELINE_MS = 60_000;
export const MOMENT_PUBLICATION_LIMIT = 6;
export const MOMENT_PUBLICATION_WINDOW_MS = 300_000;

/** How often the sharer's laptop offers clips to the room.
 * baselineMs: a routine clip only after this long with no clip at all. openingHoldMs: no routine clip this soon after
 * capture starts, so the words lead. limit per windowMs bounds normal clips and separately caps football score-watch cuts. suppressed(): true during an
 * advertising break, when nothing is cut. */
export type ClipPacing = {baselineMs:number; openingHoldMs:number; limit:number; windowMs:number; firstBaselineMs?:number; lowPriorityLimit?:number; suppressed?:()=>boolean; blocked?:(startMs:number,endMs:number)=>boolean;
  /** False: no routine clip at all. A clip is cut only for a moment: a goal, a near thing, a surge in the sound (ADR-130). */
  routine?:boolean;
  /** Reserve the slots above lowPriorityLimit for goals, scoreboard changes and confirmed major programme moments. */
  keepRoomForGoals?:boolean};
/** The original cadence: a clip at once, then one a minute. Kept as the default for callers that pass no pacing. */
export const ROUTINE_PACING:ClipPacing = {baselineMs:MOMENT_BASELINE_MS, openingHoldMs:0, limit:MOMENT_PUBLICATION_LIMIT, windowMs:MOMENT_PUBLICATION_WINDOW_MS};
/** A first look after two quiet minutes, then five minutes since the last published clip.
 * Keep two slots in the ten-minute window for more important events. */
export const HIGHLIGHT_PACING:ClipPacing = {
  openingHoldMs:120_000, firstBaselineMs:120_000, baselineMs:300_000,
  limit:4, windowMs:600_000, lowPriorityLimit:2,
};

/** The room's default since ADR-111: video and pictures carry more of the programme now the feed carries no transcript.
 * A first look after 45 seconds, a routine clip after two quiet minutes, and up to eight clips in ten minutes, three of
 * them kept for the moments that matter. Retained room bytes and the card limit above still bound the total. */
export const RICHER_PACING:ClipPacing = {
  openingHoldMs:45_000, firstBaselineMs:45_000, baselineMs:120_000,
  limit:8, windowMs:600_000, lowPriorityLimit:5,
};

/** The page beside the stream (ADR-130): nothing routine, and a small allowance with room kept for goals.
 * With the shipped settings that is three standard clips in fifteen minutes, two for ordinary moments.
 * An independently observed score advance can still request footage when speech has spent those slots. */
export function highlightPacing(settings:{routineClips:boolean;clipsPerWindow:number;ordinaryClipsPerWindow:number;windowMs:number},reduced=()=>true,guards:Pick<ClipPacing,'suppressed'|'blocked'>={}):ClipPacing{
  return {...RICHER_PACING,...guards,
    get limit(){return reduced()?settings.clipsPerWindow:RICHER_PACING.limit},
    get lowPriorityLimit(){return reduced()?settings.ordinaryClipsPerWindow:RICHER_PACING.lowPriorityLimit},
    get windowMs(){return reduced()?settings.windowMs:RICHER_PACING.windowMs},
    get routine(){return !reduced()||settings.routineClips},
    get keepRoomForGoals(){return reduced()},
  };
}

/** In a film or drama the score swells often, so only a long, strong rise in the sound asks for a clip (ADR-080).
 * The numbers come from one film, Sintel, where they keep the long loud passages and drop the short swells. */
export const DRAMA_SOUND_CUE = {minRiseDb:15, minMs:5_000} as const;
export const dramaSoundCue = (event:{startMs:number; endMs:number; levelRiseDb:number}):boolean => event.levelRiseDb>=DRAMA_SOUND_CUE.minRiseDb&&event.endMs-event.startMs>=DRAMA_SOUND_CUE.minMs;

/** Shared across continuous and fallback capture, including recorder restarts. */
export function createClipPublicationBudget(pacing:ClipPacing,now:()=>RoundClock){
 let entries:{at:RoundClock;ordinary:boolean;watch:boolean;extra:boolean}[]=[];
 function slot(ordinary:boolean,watch:boolean,described:boolean):'standard'|'extra'|undefined{
  const clock=now();
  entries=entries.filter(({at})=>roundElapsed(at,clock)<pacing.windowMs);
  const standard=entries.filter(entry=>!entry.extra);
  const lowCount=pacing.keepRoomForGoals===true?standard.filter(entry=>entry.ordinary).length:standard.length;
  const goalWatch=watch&&!ordinary&&pacing.keepRoomForGoals===true;
  if(goalWatch&&entries.filter(entry=>entry.watch).length>=pacing.limit)return;
  if(standard.length<pacing.limit&&(!ordinary||pacing.lowPriorityLimit===undefined||lowCount<pacing.lowPriorityLimit))return 'standard';
  // A separately described attack and result can rescue one missed goal
  // when the board is unreadable. It shares the existing extra ceiling and
  // leaves at least two of the default three places exclusively for votes.
  const extra=entries.filter(entry=>entry.extra);
  if(extra.length>=pacing.limit)return;
  if(goalWatch||described&&!ordinary&&pacing.keepRoomForGoals===true&&pacing.limit>1&&!extra.some(entry=>!entry.watch))return 'extra';
 }
 return {
  canReserve(ordinary:boolean,watch=false,described=false){return slot(ordinary,watch,described)!==undefined},
  reserve(ordinary:boolean,watch=false,described=false){
   const available=slot(ordinary,watch,described);if(!available)return false;
   entries.push({at:now(),ordinary,watch,extra:available==='extra'});return true;
  },
  count(){const clock=now();return entries.filter(({at})=>roundElapsed(at,clock)<pacing.windowMs).length}
 };
}
export type ClipPublicationBudget=ReturnType<typeof createClipPublicationBudget>;
