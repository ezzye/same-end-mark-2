import {adCueScore} from '../ad-cues.mjs';
import {createGoalTension} from '../football-goal-tension.mjs';
import {GOAL_TENSION_WEIGHTS} from '../football-goal-tension-weights.mjs';
import {programmeSpeech} from './visual-reading-policy';
import {isGoalEventCue, withoutDepartingScorerRecap} from './goal-event-cue';
import {isScoreReportCue} from './score-report-cue';
import type {ScoreChangeReading} from './score-change-detector';
import type {ScreenReading} from './screen-reading';

// Older signed programme events can carry either visual-text signal.
export const PROGRAMME_EVENT_SIGNALS = ['scoreboard', 'asr', 'subtitle', 'graphic', 'crowd'] as const;
export type ProgrammeEventSignal = typeof PROGRAMME_EVENT_SIGNALS[number];
type ActiveSignal = Exclude<ProgrammeEventSignal, 'subtitle'|'graphic'>;
type BoardScore = NonNullable<ScreenReading['score']>;
type BoardInput = {kind:'scoreboard'; atMs:number; score?:BoardScore; clock?:string; layout?:string};
type TextInput = {kind:'asr'; startMs:number; endMs:number; text:string; coarse?:true};
type CrowdInput = {kind:'crowd'; startMs:number; endMs:number};
export type ProgrammeEventInput = BoardInput | TextInput | CrowdInput;
export type ProgrammeEvent = {
  kind:'goal'|'ad-start'|'ad-end';
  atMs:number;
  detectedAtMs:number;
  startMs:number;
  endMs:number;
  signals:ProgrammeEventSignal[];
  score?:ScoreChangeReading;
};

type Span = {startMs:number; endMs:number};
type Outcome = 'lead'|'level'|'first'|'reduce'|'extend'|'scoreline';
type TextCue = TextInput & {
  words:string; goal:boolean; finish:boolean; outcome?:Outcome; replay:boolean; veto:boolean;
  ad:number; breaks:boolean; returns:boolean; sponsorIdent:boolean; transitionContext:boolean;
  music:boolean; competition:boolean; prize:boolean; competitionEnd:boolean;
};
type Read = {atMs:number; score:BoardScore; layout:string; clockMs:number};
type Stable = {last:Read; first:Read; old?:Read; strong:boolean};
type ScoreCandidate = {old:Read; first:Read; confirmed:Read; strong:boolean; score:ScoreChangeReading};
export type ScoreFrameTimes = {lastOldMs:number; firstChangedMs:number; confirmedMs:number};
type Ad = {startMs:number; lastMs:number; mode?:'sponsored'|'competition'};

const ANALYSIS_MS = 90_000;
const BOARD_PAIR_MS = 17_000;
const BOARD_GAP_MS = 42_000;
const GOAL_TEXT_WAIT_MS = 25_000;
const SAME_CALL_WINDOW_MS = 22_000;
const AD_WINDOW_MS = 32_000;
const AD_HOLD_MS = 45_000;
const LABEL = /^[A-Z0-9]{2,5}$/;

const replay = /\b(?:replays?|another look|look at (?:it|that|the goal) again|look back at|action replay|on the big screen)\b/i;
const replayLive = /\b(?:back (?:with|to) (?:the )?live|live action (?:again|now))\b/i;
const adjudication = /\b(?:no goal|goal (?:has been |is )?(?:ruled out|disallowed)|ruled it out|offside|checking (?:the|a) goal|VAR (?:check|review))\b/i;
const breakAnnouncement = /\b(?:we(?:'ll| will) be (?:right )?back (?:after|in|shortly)|we(?:'ll| will) (?:take|be taking) (?:a|the) (?:short |quick )?break|time for (?:a|the) (?:short |quick |commercial )?break|(?:go|going) to (?:a|the) (?:short |quick |commercial )?break|after (?:these|the) (?:ads|adverts|commercials))\b/i;
const backAnnouncement = /\b(?:welcome back|back (?:with|to) (?:the )?live (?:action|coverage|match)|back (?:at|with|to|in) (?:the|our) (?:stadium|match|studio|coverage)|we(?:'re| are) back (?:with|for|in))\b/i;
const presentCall = /\b(?:it(?:'s| is) (?:in(?=\s*(?:[!.]|$|and\b|(?:the (?:back of the )?net)\b|,\s*and\b))|a goal(?![ -]?kick))|scores? (?:for|again)|(?:and|he|she|they) scores?\b|what a goal|(?:has|have|just) scored|equalis(?:es|ed)|equaliz(?:es|ed))\b|^\s*goal[!.]|\b[A-Z][a-z'-]{2,}\s+scores\s*[!.]$/i;
const nonCurrent = /\b(?:in(?:to)? the (?:arms|hands) of|(?:did not|didn't|fails? to|unable to|cannot|can't) scor(?:e|es)|if|could|might|would|almost|nearly|chance to|looking to|hopes? to|needs? to|looking for|ought to|whether|should|failed to|wanted to|going to|can (?:take|make|score)|who (?:will|can)|next goal|must (?:take|make|score)|chance of|saved|previously|earlier|back then|yesterday|last (?:season|match|week|year|time)|used to|ago|scored by|called (?:off|back)|no goal|not a goal|never scored)\b/i;
// A broadcast can discuss somebody's record, another match or a keeper's
// position. None of these should spend a clip slot, even in a loud stadium.
const notThisFinish = /\b(?:goals?[ -]?kicks?|(?:starts?|starting|playing|plays?|back) in goal|(?:has|have) scored (?:the )?(?:most|fewest|more|fewer|less|many|lots of|plenty of)|(?:day|time) (?:that )?(?:he|she|they) scores?|(?:who|having|had) scored|(?:his|her|their) (?:first|last|previous) goal for|(?:this|last|all) season|career|highlights of|would have|not in|hasn't|haven't|wasn't|weren't|isn't|aren't|doesn't|didn't|won't|will|unless|never|denied|disallowed|not given)\b/i;
// These are leads for finding footage only. A second, acoustic cue is required
// and neither the words nor a crowd reaction may publish a score.
const shortFinish = /\b(?:what a finish\b|(?:shot|header|strike)[,!\s-]+go+a+l(?:[!.]|$)|(?:takes?|have taken|has taken) (?:a |the )?(?:one|two|three|four|five|[1-5])[- ](?:to[- ])?(?:nil|nothing|zero|one|two|three|[0-3]) lead\b|(?:doubles?|extends?) (?:[\p{L}-]+ ){0,3}[\p{L}-]+'s lead\b|(?:fires?|heads?|volleys?|smashes?|tucks?|slots?|rifles?|slams?) (?:it |the ball )?(?:home\b|(?:in|into) (?:the )?(?:back of the )?net\b)|sends? [^.!?]{1,28} the wrong way[^.!?]{0,45}back in the (?:game|match)\b)/iu;
// A penalty record can sound like a live goal, particularly when ASR splits
// "has scored" from "27 of 32". Apply this to the scoring clause only.
const countWord = String.raw`(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|[a-z]+teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?`;
const statisticalCount = new RegExp(String.raw`^(?:${countWord}\s+(?:out of|of|from (?:his|her|their)|consecutive|successive|penalties|spot kicks|goals (?:in|this|for))\b|(?:[1-9]\d+|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)\b)`, 'i');
const scoringVerb = /\b(?:scor(?:e[ds]?|ing)|convert(?:s|ed|ing)?)\s+(.*)$/i;
function scoringStatistic(clause:string) {
 const tail=scoringVerb.exec(clause)?.[1];
 return !!tail && (statisticalCount.test(tail) ||
   /^(?:(?:all (?:of )?)?(?:his|her|their|the) )?(?:last|previous|past)\b/i.test(tail));
}
const outcomes: {name:Outcome; pattern:RegExp}[] = [
  {name:'lead', pattern:/\b(?:takes?|have taken|has taken|take back|regains?|retakes?|has regained) (?:back )?(?:the|a) lead\b|\b(?:lead|leads) for the first time\b/i},
  {name:'level', pattern:/\b(?:equalis(?:es|ed)|equaliz(?:es|ed)|levels? (?:the (?:match|game|scores?)|things)|(?:has|have) levelled|they(?:'re| are) (?:back )?level|it(?:'s| is) all square)\b/i},
  {name:'first', pattern:/\b(?:strikes? first|(?:has|have) struck first|opens? the scoring|(?:has|have) opened the scoring|breaks? the deadlock)\b/i},
  {name:'reduce', pattern:/\b(?:pulls?|(?:has|have) pulled) (?:a|one|two) (?:goal )?back\b|\bhalves? the deficit\b/i},
  {name:'extend', pattern:/\b(?:heads?|towers?|fires?|puts?|sends?)\b[^.!?]{0,45}\binto (?:a|the) (?:one|two|three|four|five|[1-5])[- ]goal lead\b|\b(?:doubles?|(?:has|have) doubled|extends?|(?:has|have) extended) (?:(?:the|his|her|their|its) )?lead\b|\b(?:adds?|(?:has|have) added) a (?:second|third|fourth|fifth)\b/i},
  {name:'scoreline',pattern:/\b(?:makes? it|(?:has|have) made it|it(?:'s| is) now|it(?:'s| is) in[, ]+and it(?:'s| is)) (?:[0-9]{1,2}|nil|one|two|three|four|five|six|seven|eight|nine)(?:\s*(?:[-–:]|\bto\b)\s*|\s+)(?:[0-9]{1,2}|nil|one|two|three|four|five|six|seven|eight|nine)\b/i},
];
const comeback = /\bback in the (?:game|match)\b/i;
const currentScoreline = /\bit(?:'s| is)\s+(?:[0-9]{1,2}|nil|one|two|three|four|five)(?:\s*[-–:]\s*|\s+)(?:[0-9]{1,2}|nil|one|two|three|four|five)\s+to\s+[a-z]/i;
const ordinalForSide = /^(?:a|the|his|her|their) (?:second|third|fourth|fifth) for [a-z]/i;
const scoringWithOrdinal = /\b(?:scores|they score)\b[^.!?]{0,25}\b(?:second|third|fourth|fifth)\s+for\s+[a-z]/i;
// Recognition can drop the separator from a two-part score immediately after
// a live call, or split an ordinal result into a second sentence.
const compactScoreCall = /\bit(?:'s| is) in\b[, ]+(?:and )?it(?:'s| is) [0-9]{2}\s*[!.?…]*$/i;
const ordinalCall = /\b(?:scores|has scored|have scored)\b[!.…]+\s*(?:a|the|his|her|their) (?:second|third|fourth|fifth) for [a-z]/i;
// When ASR loses the scoring verb, only a team ordinal spoken at the end of
// the play can qualify. Require the attacking move, a commentator reaction
// and the crowd independently; a third corner or substitution is routine.
const scoredAtEnd = /\b(?:scores|has scored|have scored)\s*[!.…]*$/i;
const teamOrdinalAtEnd = /(?:^|[,!.…]\s*|\band\s+)(?:a|the) (?:second|third|fourth|fifth) for (?:the )?[a-z][a-z' -]{0,35}[.!…]*$/i;
const attackingPass = /\b(?:through ball|through on goal|one[ -]on[ -]one|(?:plays?|sends?|slips?|feeds?|feeding) (?:it|the ball|him|her) through)\b/i;
const scoringReaction = /\b(?:what(?:'s| is)? (?:on earth|a finish|a goal)|unbelievable|what a moment|cannot believe|can't believe)\b/i;
// A live call followed by a current scoreline can select the footage even
// without crowd sound. The phonetic variant needs the recent spoken baseline
// as well. Neither path turns recognised words into an observed score.
const goalCount = '(?:[0-9]|zero|one|two|three|four|five|six|seven|eight|nine)';
const goalSide = "([a-z][a-z' -]{1,41})";
const spokenLeadChange = new RegExp(String.raw`^(goal for|gulfo) ${goalSide}[,.!] +\2 now (?:leads?|led|let) ${goalSide} by (${goalCount}) goals? to (${goalCount})[.!]?$`, 'i');
const levelBaseline = new RegExp(String.raw`(?:^|[.!] +)${goalSide} and ${goalSide} (?:are|were) level at (${goalCount}) goals? each[.!]?$`, 'i');
function goalNumber(word:string) {
  return /^\d$/.test(word)?Number(word):['zero','one','two','three','four','five','six','seven','eight','nine'].indexOf(word);
}
function spokenLeadHighlight(call:TextCue, earlier:readonly TextCue[]) {
  if(!isScoreReportCue(call.text))return false;
  const result=spokenLeadChange.exec(call.text.toLowerCase());
  if(!result)return false;
  const [,cue,scoring,opposition,first,second] = result;
  const home=goalNumber(first), away=goalNumber(second);
  if(scoring===opposition||home!==away+1)return false;
  if(cue==='goal for')return true;
  return earlier.some(previous=>{
    if(previous.replay||previous.veto||nonCurrent.test(previous.text)||previous.endMs>call.startMs||previous.startMs<call.startMs-60_000)return false;
    const baseline=levelBaseline.exec(previous.text.toLowerCase());
    if(!baseline||goalNumber(baseline[3])!==away)return false;
    return (baseline[1]===scoring&&baseline[2]===opposition) || (baseline[1]===opposition&&baseline[2]===scoring);
  });
}
const otherOrdinal = /\b(?:corners?|bookings?|cards?|fouls?|free[ -]kicks?|throw[ -]ins?|substitut(?:e|es|ion|ions)|saves?|attempts?|shots? on target)\b/i;
// Whisper can split an action immediately before "goal lead". A following
// present-tense lead statement must independently confirm the same margin.
const unfinishedLeadAction = /\b(?:heads?|towers?|powers?|fires?|puts?|sends?)\b[^.!?]{0,45}\binto (?:a |the )?(one|two|three|four|five|[1-5])[-, ]*$/i;
const spokenLeadMargin = /\bleads? by (one|two|three|four|five|[1-5]) goals?\b/i;
function marginNumber(value:string|undefined) {
  const names=['one','two','three','four','five'];
  return value && (Number(value) || names.indexOf(value.toLowerCase())+1);
}
// A noisy window often contains the attack but loses the finish. A subsequent
// explanation can identify that attack without putting the celebration at the
// centre of the video. The result alone is never a cut or a score report.
// These descriptions often arrive during the celebration. They can locate
// video with another signal, never assert a score or identify a scorer.
const openingCall=/(?:^|[.!:,]\s*)(?:it(?:'s| is) )?first blood(?: (?:tonight|today|here))? (?:for|to) [\p{L}]/iu;
const goalBack=/\b(?:(?:they|we)(?:'ve| have)|(?:he|she)(?:'s| has)|[\p{L}'-]+ (?:have|has)) (?:just |finally )?got (?:a|one) goal back\b/iu;
const oldResult=/\b(?:cut|cuts|bloodied|bleeding|injur(?:y|ed)|head clash|nose|betting|odds|elsewhere|other game|in (?:the|that) (?:first|second) leg|against them|last (?:time|round)|already|had|was|were|would|could|should|may|might|if|before|after|needed?|needs|wanted?|wants|trying|hoping|can|must|not|never|without|but|flag|ruled out|taken away|check(?:ing)?|VAR)\b/i;
const lostChance=/\b(?:saved?|saves|tipped (?:it )?(?:wide|over|away)|parried|held by|cleared (?:away|off the line)|wide of|over the bar|goal kick|disallowed|no goal|flag (?:is |has gone )?up|not going to count|ruled out|VAR|offside)\b/i;
const finalPass=/\b(?:with (?:a|the) chance|squares? (?:it|the ball)|(?:plays?|slips?) (?:him|her) in|(?:low )?cross(?:ed)? (?:in|comes in|into the (?:box|area))|across (?:the )?(?:face of )?goal)\b/i;
function freshResult(line:TextCue){
  return (openingCall.test(line.text)||goalBack.test(line.text))&&describesFinish(line)&&
    !nonCurrent.test(line.text)&&!notThisFinish.test(line.text)&&!deniedResult.test(line.text)&&
    !oldResult.test(line.text)&&!line.music&&!line.prize&&!line.competition&&!line.sponsorIdent;
}
const attackingPlay=/\b(?:shoots?|shooting|shot|strikes? it|header|cross(?:es)?|corner|delivery|through ball|steps? up|sends? [^.!?]{1,28} the wrong way|(?:hits?|hit|off) the (?:post|bar|crossbar))\b/i;
const playerCall=/\b(?:here['’]s|here is|to|for) ([\p{L}'-]{3,})\b[^!?]{0,40}\b\1!/iu;
const resultCall=/\b(?:(?:gets?|claims?|bags?) (?:his|her|their) (?:first|second|third|fourth|\d+(?:st|nd|rd|th)) goal (?:of|for)|(?:just |has |have )(?:put|headed|smashed|fired|rolled|slotted|hammered|tucked) [^.!?]{0,40}into the (?:back of (?:the )?)?(?:[\p{L}'-]+ ){0,2}net|with the goal\b[^.!?]{0,50}\blead(?:s)? by \w+ goals?|(?:an? )?early lead for [\p{L}-]+)\b/iu;
// Some local commentators follow an emphatic finish by reading the game
// clock. Match this only to an actual finish call from the preceding play.
// A clock, a shot on goal or a spoken score in isolation is insufficient.
const scoringTime=/\b(?:the|that) goal (?:came|comes|was scored|is scored) (?:with (?:\d{1,2}[:., ]+)?\d{1,2}(?: (?:minutes?|seconds?))? (?:to (?:go|play)|left|remaining)|at \d{1,2}[:., ]+\d{2}\b)/i;
const rebound=/\b(?:hits?|hit|off|against) the (?:post|bar|crossbar|woodwork)\b/i;
const finishingMove=/\b(?:easy|easier|simple|simplest|clinical|emphatic|brilliant) finish\b|\btap[ -]?in\b/i;
const celebration=/\b(?:celebrat(?:es?|ing|ion|ions)|crowd goes wild)\b/i;
const attempt=/\b(?:shot|shoots?|header|volley|across (?:the )?(?:goal|box)|(?:whips?|sends?|plays?|puts?) it across|it['’]s across|lets? (?:one |it )?fly|strikes? (?:it|the ball))\b/i;
const immediateReaction=/\b(?:oh (?:yes|yeah|boy|wow|my|goodness)|what a chance|incredible|sensational|that was (?:so|too) easy)\b|[[(](?:crowd )?(?:cheering|cheers|applause)[\])]/i;
const penaltyFinish=/\bsends? [^.!?]{1,28} the wrong way\b/i;
// A delayed description can cover several sentences. Rule out a denied,
// conditional or past result, even if the move itself sounded convincing.
const deniedResult=/\b(?:didn't|doesn't|hasn't|haven't|did not|does not|has not|have not|not (?:a|the)|no (?:goal|early lead)|nearly|almost|side[ -]?net(?:ting)?|outside of the net|fails? to|won't (?:get|claim|score)|will (?:get|claim|score)|could get|looking to|denied|taken away)\b/i;
const oldPlay=/\b(?:replay|last (?:season|week|night|match|game|year)|earlier|previously|ago|used to|would have|could have|should have|yesterday|in the first half|looking back|if|might|would|unless|disallowed|ruled out|goal kick)\b/i;
function describesFinish(call:TextCue){
  return !call.replay&&!call.veto&&!call.breaks&&call.ad<2&&!oldPlay.test(call.text)&&!call.text.endsWith('?');
}
const sponsor = /\b(?:sponsored by|sponsors? of|partners? of|brought to you by|in association with)\b/i;
// These are transition clues, never sufficient on their own: sponsorship also
// appears over live play, and music can accompany editorial highlights.
const sponsorIdent = /\b(?:sponsors? (?:the |our )?(?:coverage|broadcast)|sponsors? [a-z0-9 ]{1,40} coverage|coverage of .{1,80} football)\b/i;
const transitionContext = /\b(?:half[ -]?time|full[ -]?time|final whistle|bye[ -]?bye|goodbye)\b/i;
const musicCue = /^(?:\[music\]|\(.*music.*\)|♪.*)$/i;
const competitionIntro = /\b(?:our|the) (?:[a-z0-9]+ ){0,3}competition\b/i;
const prizeOffer = /\b(?:chance to win\b.{0,30}(?:prize|jackpot|tickets?|trip|cash|£|\d)|win an? (?:amazing |incredible )?(?:£|[0-9])|[\d,]+ (?:million |thousand )?pounds? jackpot|[\d,]+ (?:million |thousand )pound jackpot)|£[\d,]+ jackpot/i;
const competitionClose = /\bgood luck\b/i;
// An explicit handover can confirm the boundary before a commercial mentions a price.
const halfTimeHandover = /\b(?:as we (?:go|head)|we(?:'re| are) (?:going|heading)|we now (?:go|head)) into (?:the |a )?half[ -]?time (?:break|interval)\b/i;
const signOff = /(?:^|[.!?]\s*)(?:bye[ -]?bye|goodbye|good[ -]?night)(?: everyone| from (?:all of )?us)?[.! ]*$/i;
const upcomingProgramme = /\b(?:next (?:saturday|sunday|weekend|week)|coming up next|join us (?:again|next)|thanks for (?:watching|joining us))\b/i;
function programmeHandover(ident:TextCue, recent:TextCue[]):TextCue[]|undefined {
  const narration=recent.filter(c=>!c.replay);
  const music=narration.find(c=>c.music && c.startMs>=ident.startMs-16_000 && c.startMs<=ident.endMs+12_000);
  if(!music)return;
  const before=narration.filter(c=>c.endMs<=ident.startMs && c.startMs>=ident.startMs-85_000);
  const interval=before.find(c=>c.endMs>=ident.startMs-55_000 && halfTimeHandover.test(c.text) &&
    !/\b(?:if|would|might|yesterday|earlier)\b/i.test(c.text));
  if(interval)return [interval,music];
  const farewell=before.find(c=>c.endMs>=ident.startMs-45_000 && signOff.test(c.text));
  const listing=farewell && before.find(c=>c.endMs<=farewell.startMs && upcomingProgramme.test(c.text));
  if(listing && farewell)return [listing,farewell,music];
}
type BreakTransition = {mode:'sponsored'|'competition';anchor:TextCue;evidence:TextCue[]};
function breakTransition(available:TextCue[],nowMs:number):BreakTransition|undefined {
  // Accept a recent boundary only. A sales line minutes later cannot retroactively open a break.
  const recent=available.filter(cue=>cue.endMs>nowMs-50_000 && !cue.replay);
  for(const ident of recent.filter(cue=>cue.sponsorIdent)){
    if(recent.some(c=>c.startMs>ident.startMs+20_000 && (c.returns||c.sponsorIdent)))continue;
    const after=recent.filter(c=>c.startMs>=ident.endMs);
    const nearby=after.filter(c=>c.startMs-ident.endMs<=15_000);
    for(const line of nearby){
      if(line.prize)return {mode:'sponsored',anchor:ident,evidence:[ident,line]};
      // The prize amount and "pound jackpot" can land in successive speech windows.
      const next=after.find(c=>c.startMs>=line.endMs && c.startMs-line.endMs<=2_000 && c!==line);
      if(next && prizeOffer.test(line.text+' '+next.text))return {mode:'sponsored',anchor:ident,evidence:[ident,line,next]};
    }
    const before=available.filter(c=>!c.replay && c.startMs<ident.startMs && ident.startMs-c.endMs<=40_000);
    const phase=before.find(c=>c.transitionContext);
    if(!phase)continue;
    const music=before.find(c=>c.music && ident.startMs-c.endMs<=16_000);
    const signOffCue=before.find(c=>signOff.test(c.text));
    const sale=after.find(c=>c.ad>=2 && !c.sponsorIdent);
    const handover=programmeHandover(ident,available);
    if(handover)return {mode:'sponsored',anchor:ident,evidence:[ident,phase,...handover]};
    const bridge=music??signOffCue;
    if(sale && bridge)return {mode:'sponsored',anchor:ident,evidence:[ident,phase,bridge,sale]};
  }
  for(const intro of recent.filter(cue=>cue.competition)){
    const prize=recent.find(c=>c!==intro && c.prize && Math.abs(c.startMs-intro.startMs)<=15_000 && !relatedWords(c.words,intro.words));
    if(prize)return {mode:'competition',anchor:intro,evidence:[intro,prize]};
  }
}
const timeValid = (ms:number) => Number.isFinite(ms) && ms >= 0 && ms <= 86_400_000;
const overlap = (start:number,end:number,span:Span) => start < span.endMs && end > span.startMs;
const sameMatch = (a:Read,b:Read) => a.score.home === b.score.home && a.score.away === b.score.away;
const sameScore = (a:Read,b:Read) => sameMatch(a,b) && a.score.homeGoals === b.score.homeGoals && a.score.awayGoals === b.score.awayGoals;
const matchup = (score:BoardScore) => [score.home,score.away].sort().join('/');
const tot = (score:BoardScore) => score.homeGoals + score.awayGoals;
const freshClock = (a:Read,b:Read) => {
  const elapsed = b.atMs-a.atMs, change = b.clockMs-a.clockMs;
  return change > 0 && change >= elapsed*.60-1_000 && change <= elapsed*1.40+1_000;
};
const stablePair = (a:Read,b:Read) => sameScore(a,b) && a.layout===b.layout && b.atMs-a.atMs<=BOARD_PAIR_MS && freshClock(a,b);
const signals = (values:readonly ActiveSignal[]) => {
  const distinct = new Set<ProgrammeEventSignal>(values);
  return PROGRAMME_EVENT_SIGNALS.filter(signal=>distinct.has(signal));
};
function boardReading(input:BoardInput):Read|undefined {
  const {atMs,clock,score} = input;
  const match = /^(\d{1,3}):([0-5]\d)$/.exec(clock??'');
  if(!input.layout || input.layout.length>80 || !score || !match || +match[1]>150 ||
     !LABEL.test(score.home)||!LABEL.test(score.away)||score.home===score.away ||
     ![score.homeGoals,score.awayGoals].every(n=>Number.isInteger(n)&&n>=0&&n<=30))return;
  return {atMs, score:{...score}, layout:input.layout, clockMs:(+match[1]*60 + +match[2])*1_000};
}

function textCue(input:TextInput):TextCue|undefined {
  if(typeof input.text!=='string'||input.text.length>1_000)return;
  const text=input.text.replace(/[’]/g,"'").replace(/\s+/g,' ').trim();
  const words=text.toLowerCase().replace(/[^a-z0-9£%]+/g,' ').trim();
  if(!words)return;
  const isReplay=replay.test(text)&&!replayLive.test(text), veto=adjudication.test(text);
  const breaks=breakAnnouncement.test(text);
  const returns=backAnnouncement.test(text)||replayLive.test(text);
  let ad=adCueScore(text);
  // A sponsor line shown over live action is commonplace.
  if(sponsor.test(text)&&ad<=2)ad=0;
  let direct=false, finish=false, outcome:Outcome|undefined;
  if(!isReplay&&!veto&&!breaks&&ad<2){
    for(const clause of withoutDepartingScorerRecap(text).match(/[^.!?]+[.!?]?/g)??[]){
      if(nonCurrent.test(clause)||notThisFinish.test(clause)||scoringStatistic(clause)||clause.endsWith('?'))continue;
      finish ||= shortFinish.test(clause.trim());
      direct ||= isGoalEventCue(clause) || presentCall.test(clause) || scoringWithOrdinal.test(clause);
      outcome ??= outcomes.find(rule=>rule.pattern.test(clause))?.name;
      if(!outcome&&compactScoreCall.test(clause))outcome='scoreline';
      if(scoringWithOrdinal.test(clause) || (direct && ordinalForSide.test(clause.trim())))outcome ??= 'extend';
    }
    if(!outcome&&!nonCurrent.test(text)&&ordinalCall.test(text))outcome='extend';
  }
  return {...input,text,words,goal:direct||!input.coarse&&!!outcome,finish,outcome,replay:isReplay,veto,ad:returns ? 0 : ad,breaks,returns,
    sponsorIdent:sponsorIdent.test(text), transitionContext:transitionContext.test(text),
    music:musicCue.test(text), competition:competitionIntro.test(text),
    prize:prizeOffer.test(text), competitionEnd:competitionClose.test(text)};
}

function relatedWords(a:string,b:string) {
  if(a===b)return true;
  const shorter=a.length<=b.length?a:b,longer=a.length<=b.length?b:a;
  return shorter.length>=12 && (longer.includes(shorter) ||
    (shorter.split(' ').length>=4 && shorter.split(' ').filter(word=>longer.split(' ').includes(word)).length>=shorter.split(' ').length*.8));
}

/** One instance per capture. Observations use its source clock, regardless of OCR/ASR completion order. */
export function createProgrammeEventFusion(options:{
  onEvent:(event:ProgrammeEvent,scoreFrames?:ScoreFrameTimes,followUp?:boolean)=>void;
  onScoringHighlight?:(atMs:number,span:Span,coarse?:true,support?:'attack-and-result')=>void;
  /** An attempt, an immediate reaction and an acoustic rise can select footage, never a score. */
  onReactedChance?:(span:Span)=>void;
  spokenLeadHighlights?:()=>boolean;
  /** When it answers true, commentary that sounds like a goal selects footage through onScoringHighlight (ADR-131).
   * It selects a clip only. A goal still reaches the feed through the corroborated paths below. */
  goalTension?:()=>boolean;
  football?:boolean;
}) {
  let football=options.football!==false, nowMs=0, lastBoardMs=-Infinity;
  let lastRead:Read|undefined, stable:Stable|undefined, pendingScore:ScoreCandidate[]=[];
  let lastReactedChance=-Infinity;
  let texts:TextCue[]=[], crowds:CrowdInput[]=[], finishedGoals:number[]=[], scoringHighlights:number[]=[];
  let ad:Ad|undefined, floor=-Infinity, ranges:Span[]=[];
  const highs = new Map<string,{score:BoardScore;atMs:number}>();

  const tension=createGoalTension({weights:GOAL_TENSION_WEIGHTS,thresholds:GOAL_TENSION_WEIGHTS.thresholds,onEvent:(event:{stage:string;atMs:number})=>{
    if(event.stage!=='provisional'||!football||!options.onScoringHighlight||!options.goalTension?.())return;
    const at=event.atMs;
    if(goalBlocked(at)||[...finishedGoals,...scoringHighlights].some(other=>Math.abs(other-at)<SAME_CALL_WINDOW_MS))return;
    scoringHighlights.push(at);
    options.onScoringHighlight(at,{startMs:Math.max(0,at-12_000),endMs:at+12_000});
  }});
  function emit(kind:ProgrammeEvent['kind'], atMs:number, span:Span, evidence:readonly ActiveSignal[], score?:ScoreChangeReading, scoreFrames?:ScoreFrameTimes, followUp=false) {
    const startMs=Math.round(span.startMs), endMs=Math.max(startMs+1,Math.round(span.endMs));
    try{options.onEvent({kind,atMs:Math.round(atMs),detectedAtMs:Math.round(nowMs),startMs,endMs,signals:signals(evidence),...(score?{score:{...score}}:{})},scoreFrames,followUp)}
    catch{/* The consumer cannot prevent the detector from settling. */}
  }
  function replaceHigh(reading:Read) {
    const key=matchup(reading.score), high=highs.get(key);
    if(high ? tot(reading.score)>=tot(high.score) : highs.size<8)highs.set(key,{score:{...reading.score},atMs:reading.atMs});
  }
  function board(input:BoardInput) {
    if(!football || !timeValid(input.atMs) || input.atMs<=lastBoardMs)return;
    lastBoardMs=input.atMs;
    const read=boardReading(input);
    if(!read)return;
    const previous=lastRead;
    lastRead=read;
    const baseline=stable;
    const confirmed=previous&&stablePair(previous,read);
    if(!confirmed){
      if(baseline&&sameMatch(baseline.last,read)&&read.atMs-baseline.last.atMs<=BOARD_GAP_MS) {
        const old=baseline.last, high=highs.get(matchup(read.score));
        const h=read.score.homeGoals-old.score.homeGoals,a=read.score.awayGoals-old.score.awayGoals;
        if(h>=0&&a>=0&&h+a===1&&high&&tot(read.score)>tot(high.score)&&read.clockMs>=old.clockMs&&
           read.clockMs-old.clockMs<=(read.atMs-old.atMs)*1.45+2_000) {
          stable={last:read,first:read,old,strong:old.layout===read.layout&&read.atMs-old.atMs<=BOARD_PAIR_MS&&freshClock(old,read)};
        }else if(baseline.old)stable=undefined;
      }else if(baseline)stable=undefined;
      return;
    }
    if(baseline?.old && previous===baseline.first) {
      const old=baseline.old, first=baseline.first;
      pendingScore.push({old,first,confirmed:read,strong:baseline.strong,
        score:{home:read.score.home,away:read.score.away,fromHome:old.score.homeGoals,fromAway:old.score.awayGoals,
          toHome:read.score.homeGoals,toAway:read.score.awayGoals}});
    }
    stable={last:read,first:baseline&&!baseline.old&&baseline.last===previous?baseline.first:previous,strong:true};
    replaceHigh(read);
  }
  function mark(startMs:number,endMs:number) {
    if(endMs<=startMs)return;
    ranges.push({startMs,endMs});ranges=ranges.slice(-64);
  }
  function blocked(startMs:number,endMs:number) {
    return ranges.some(range=>overlap(startMs,endMs,range)) ||
      !!ad && endMs>ad.startMs && startMs<nowMs+1;
  }
  function processAds() {
    const recent=texts.filter(t=>t.endMs<=nowMs && t.endMs>Math.max(floor,nowMs-AD_WINDOW_MS));
    const positive=recent.filter(t=>t.breaks||t.ad>0);
    if(!ad){
      const boundary=positive.find(t=>t.breaks);
      const available=texts.filter(t=>t.endMs<=nowMs && t.startMs>floor);
      const transition=boundary ? undefined : breakTransition(available,nowMs);
      // Overlapping recognition windows can repeat the same sales line.
      const distinct:TextCue[]=[];
      for(const t of positive){
        const equal=distinct.find(v=>Math.abs(t.startMs-v.startMs)<=8000&&relatedWords(v.words,t.words));
        if(!equal)distinct.push(t);
      }
      const qualified=distinct.filter(t=>t.ad>=2);
      const salesEvidence=distinct.length>=2 && qualified.length>0 && distinct.reduce((n,t)=>n+t.ad,0)>=4;
      const evidence=boundary ? [boundary] : transition?.evidence ?? (salesEvidence ? distinct : []);
      if(evidence.length){
        const first=transition?.anchor ?? evidence[0];
        const startMs=transition?.mode==='sponsored' ? Math.max(0,first.startMs-5_000) : first.startMs;
        ad={startMs,lastMs:Math.max(...evidence.map(t=>t.endMs)),mode:transition?.mode};
        emit('ad-start',startMs,{startMs,endMs:Math.max(startMs+1,first.endMs)},['asr']);
      }
    }
    if(!ad)return;
    const span=ad;
    // Later speech can classify a previously detected competition.
    if(!span.mode && recent.some(t=>t.competition&&t.prize&&Math.abs(t.startMs-span.startMs)<=15_000))span.mode='competition';
    const after=recent.filter(t=>t.startMs>=span.startMs+1_000);
    const returnCue=after.find(t=>(t.returns && t.startMs>=span.lastMs-1_000) ||
      (span.mode==='sponsored' && t.sponsorIdent && t.startMs>=span.startMs+30_000) ||
      (span.mode==='competition' && t.competitionEnd && t.startMs>=span.startMs+10_000));
    for(const t of after){
      if(returnCue&&t.startMs>=returnCue.startMs)break;
      if(t.breaks||t.ad>=2)span.lastMs=Math.max(span.lastMs,t.endMs);
    }
    const timeout=span.mode==='sponsored'?180_000:span.mode==='competition'?70_000:AD_HOLD_MS;
    const deadline=span.mode==='sponsored'?span.startMs+timeout:span.lastMs+timeout;
    const spokenEnd=returnCue && (returnCue.returns?returnCue.startMs:returnCue.endMs);
    const endMs=spokenEnd ?? (nowMs>=deadline?deadline:undefined);
    if(endMs===undefined||endMs<=span.startMs)return;
    mark(span.startMs,endMs);
    ad=undefined;floor=endMs;
    emit('ad-end',endMs,{startMs:span.startMs,endMs},['asr']);
  }
  function replayAt(atMs:number) {
    let cue:TextCue|undefined;
    for(let i=texts.length-1;i>=0;i--){
      const t=texts[i];
      if(t.replay && t.startMs<=atMs+900 && t.endMs+11_000>=atMs){cue=t;break}
    }
    return !!cue && !texts.some(t=>t.returns && t.startMs>cue.endMs && t.startMs<=atMs);
  }
  function goalBlocked(atMs:number) {
    return blocked(Math.max(0,atMs-2_000),atMs+2_000)||replayAt(atMs)||
      texts.some(t=>t.veto && t.startMs>=atMs-5_000 && t.startMs<=atMs+10_000);
  }
  function nearestCrowd(call:TextCue,beforeMs:number,afterMs:number) {
    let closest:CrowdInput|undefined, distance=Infinity;
    for(const surge of crowds){
      if(surge.endMs>nowMs || !overlap(call.startMs-beforeMs,call.endMs+afterMs,surge) ||
        goalBlocked(surge.startMs))continue;
      const gap=Math.max(call.startMs-surge.endMs,surge.startMs-call.endMs,0);
      if(gap<distance){closest=surge;distance=gap;}
    }
    return closest;
  }
  function reportGoal(atMs:number,span:Span,followUp=false) {
    if(goalBlocked(atMs)||finishedGoals.some(goal=>goal===atMs))return;

    // Prefer a change bracket that contains the call when two scoreboard
    // increments are close. A second nearby call needs its own bracket.
    const matches=pendingScore.filter(p=>p.strong && p.confirmed.atMs<=nowMs &&
      Math.abs(p.first.atMs-atMs)<=18_000 && !blocked(p.old.atMs,p.confirmed.atMs));
    const bracketed=matches.filter(p=>atMs>=p.old.atMs-2_000&&atMs<=p.first.atMs+2_000);
    const score=bracketed.length===1?bracketed[0]:matches.length===1?matches[0]:undefined;
    const nearby=finishedGoals.some(goal=>Math.abs(atMs-goal)<SAME_CALL_WINDOW_MS);
    if(nearby&&(!score||bracketed.length!==1))return;
    finishedGoals.push(atMs);
    if(!score){emit('goal',atMs,span,['asr','crowd'],undefined,undefined,followUp);return}
    pendingScore=pendingScore.filter(candidate=>candidate!==score);
    emit('goal',atMs,span,['scoreboard','asr','crowd'],score.score,{
      lastOldMs:score.old.atMs,firstChangedMs:score.first.atMs,confirmedMs:score.confirmed.atMs,
    },followUp);
  }
  // The home/away increment can be known before a delayed commentary window
  // arrives. Hold its fallback briefly only when the audio has a plausible cue.
  function awaitingAudioGoal(boardMs:number) {
    if(!football || nowMs-boardMs>42_000)return false;
    const near=texts.filter(t=>!t.coarse && t.endMs<=nowMs &&
      overlap(boardMs-24_000,boardMs+15_000,t) && !t.replay && !t.veto && !t.music && programmeSpeech(t.text));
    if(!near.length)return false;
    return near.some(t=>t.goal && t.outcome) ||
      !!options.spokenLeadHighlights?.()&&near.some(t=>!goalBlocked(t.startMs)&&spokenLeadHighlight(t,texts.filter(line=>!line.coarse))) ||
      crowds.some(s=>s.endMs<=nowMs && overlap(boardMs-18_000,boardMs+8_000,s));
  }
  // Select the play on the programme clock, even when recognition arrives late.
  // A sustained celebration can finish much later than the ball crossed the line.
  function disputed(startMs:number,result:TextCue) {
    return texts.some(t=>t.endMs<=nowMs&&overlap(startMs,result.endMs+10_000,t)&&
      (t.veto||lostChance.test(t.text)));
  }
  function supportedFinish(call:TextCue) {
    if(!call.finish&&!(call.coarse?call.outcome&&call.outcome!=='scoreline':call.goal&&!call.outcome)&&
      (!freshResult(call)||disputed(call.startMs-6_000,call)))return;
    if(call.endMs>nowMs||goalBlocked(call.startMs)||blocked(call.startMs,call.endMs))return;
    const rise=nearestCrowd(call,6_000,4_000);
    if(!rise||rise.startMs<call.startMs-10_000)return;
    const startMs=Math.min(rise.startMs,call.startMs);
    const at=Math.min(call.endMs,Math.max(call.startMs-4_000,rise.startMs));
    return {at,startMs,endMs:call.endMs};
  }
  function earlierAttack(result:TextCue) {
    if(!describesFinish(result)||deniedResult.test(result.text))return;
    const fresh=freshResult(result);
    const detail=resultCall.test(result.text);
    const timedFinish=scoringTime.test(result.text);
    const celebrated=celebration.test(result.text);
    const scoreline=currentScoreline.test(result.text);
    if(!fresh&&!detail&&!celebrated&&!scoreline&&!timedFinish)return;
    const recent=texts.filter(t=>t.startMs>=result.startMs-31_000&&t.startMs<result.startMs&&t.endMs<=result.startMs+200);
    for(let i=recent.length-1;i>=0;i--){
      const move=recent[i];
      if(move.replay||move.veto||move.breaks||move.ad>=2)break;
      if(!describesFinish(move)||deniedResult.test(move.text)||goalBlocked(move.startMs)||blocked(move.startMs,result.endMs))continue;
      const age=result.startMs-move.startMs;
      const directMove=fresh&&age<=22_000&&
        (finalPass.test(move.text)||attempt.test(move.text)||attackingPass.test(move.text));
      const scoreAfterPass=scoreline&&age<=10_000&&!nonCurrent.test(result.text)&&!oldResult.test(result.text)&&
        finalPass.test(move.text)&&nearestCrowd(move,3_000,5_000);
      if((directMove||scoreAfterPass)&&!nonCurrent.test(move.text)&&!disputed(move.startMs,result)||
        timedFinish&&age<=20_000&&move.finish&&attackingPlay.test(move.text)||
        detail&&age<=24_000&&(attackingPlay.test(move.text)||playerCall.test(move.text))||
        scoreline&&age<=14_000&&penaltyFinish.test(move.text)&&comeback.test(move.text)||
        celebrated&&rebound.test(move.text)&&recent.slice(i+1).some(t=>describesFinish(t)&&finishingMove.test(t.text))){
        return move;
      }
    }
  }
  // A voted score identifies the event. Locate its play independently on the
  // same source clock. Do not rewind to an earlier match, a replay, two rival
  // calls or an unsupported burst of noise. The recorder checks retention.
  function scorePlayAt(lastOldMs:number,firstNewMs:number,afterMs=0) {
    if(!football||!options.spokenLeadHighlights?.()||!timeValid(lastOldMs)||!timeValid(firstNewMs)||firstNewMs<=lastOldMs)return;
    const start=Math.max(0,lastOldMs-42_000,afterMs);
    const candidates:number[]=[];
    for(const call of texts){
      if(call.endMs>nowMs||call.endMs<start||call.startMs>firstNewMs+3_000||
        call.replay||call.veto||goalBlocked(call.startMs)||blocked(call.startMs,firstNewMs))continue;
      const supported=supportedFinish(call);
      const move=earlierAttack(call);
      if(!supported&&!call.goal&&!move)continue;
      const at=move?Math.round((move.startMs+move.endMs)/2):
        supported?.at??(call.coarse?Math.round((call.startMs+call.endMs)/2):call.startMs);
      if(at>=start&&at<=firstNewMs+3_000&&!goalBlocked(at))candidates.push(at);
    }
    if(!candidates.length||Math.max(...candidates)-Math.min(...candidates)>12_000)return;
    return Math.min(...candidates);
  }
  // A single-camera match may have no score graphic. A shot followed by a
  // reaction can still be worth watching when the result was never spoken.
  // Use the ordinary chance budget and wait for a clearer call to arrive.
  function reactedChance(){
    if(!options.onReactedChance||!options.spokenLeadHighlights?.())return;
    for(const move of texts){
      if(move.endMs>nowMs-9_000||move.endMs<nowMs-25_000||move.startMs<=lastReactedChance+15_000)continue;
      if(!describesFinish(move)||nonCurrent.test(move.text)||!attempt.test(move.text)||goalBlocked(move.startMs))continue;
      const rise=nearestCrowd(move,3_000,4_000);
      if(!rise||rise.startMs<move.startMs-6_000)continue;
      const nearby=texts.filter(t=>t.startMs>=move.startMs&&t.startMs<=move.endMs+6_000&&t.endMs<=nowMs);
      if(nearby.some(t=>t.veto||t.replay||t.breaks||t.ad>=2||t.goal||t.finish||t.outcome))continue;
      const response=nearby.find(t=>describesFinish(t)&&immediateReaction.test(t.text));
      if(!response||blocked(move.startMs,response.endMs)||
        [...finishedGoals,...scoringHighlights].some(t=>Math.abs(t-move.startMs)<SAME_CALL_WINDOW_MS))continue;
      lastReactedChance=move.startMs;
      options.onReactedChance({startMs:move.startMs,endMs:Math.max(move.endMs,response.endMs)});
    }
  }
  function processGoals() {
    // A window without speech offsets can suggest footage. Its midpoint is
    // a cut anchor, with the entire captured window still required.
    if(options.onScoringHighlight&&options.spokenLeadHighlights?.()){
      for(const call of texts){
        if(!call.coarse||!call.goal||call.endMs>nowMs||nowMs-call.endMs>25_000)continue;
        const anchor=Math.round((call.startMs+call.endMs)/2);
        if(goalBlocked(anchor)||blocked(call.startMs,call.endMs)||
           [...finishedGoals,...scoringHighlights].some(at=>Math.abs(at-anchor)<SAME_CALL_WINDOW_MS))continue;
        scoringHighlights.push(anchor);
        options.onScoringHighlight(anchor,{startMs:call.startMs,endMs:call.endMs},true);
      }
    }
    const timed=texts.filter(t=>!t.coarse);
    const calls=timed.filter(t=>t.goal && t.endMs<=nowMs && !replayAt(t.startMs) &&
      !(!t.outcome && /\b(?:scored|converted)[.!… ]*$/i.test(t.text) &&
        timed.some(next=>next!==t && next.startMs>=t.endMs-200 &&
          next.startMs<=t.endMs+2_000 && next.endMs<=nowMs && statisticalCount.test(next.text))));
    // Adjacent spoken clauses can describe the action and its result separately.
    const narration=timed.filter(t=>!t.replay&&!t.veto&&!nonCurrent.test(t.text)&&t.endMs<=nowMs&&!replayAt(t.startMs));
    for(const call of narration){
      if((teamOrdinalAtEnd.test(call.text) || (call.goal && scoredAtEnd.test(call.text))) &&
         call.startMs+GOAL_TEXT_WAIT_MS<=nowMs &&
         nowMs-call.endMs<=GOAL_TEXT_WAIT_MS+14_000 && !goalBlocked(call.startMs)){
        const move=narration.find(t=>t.endMs>=call.startMs-6_000 && t.startMs<=call.startMs && attackingPass.test(t.text));
        const reaction=narration.find(t=>t.startMs>=call.endMs && t.startMs<=call.endMs+7_000 && scoringReaction.test(t.text));
        const surge=nearestCrowd(call,8_000,4_000);
        if(move && reaction && !texts.some(t=>overlap(move.startMs,reaction.endMs,t) &&
          (t.veto || t.replay || otherOrdinal.test(t.text) || nonCurrent.test(t.text)))){
          if(surge){
            reportGoal(call.startMs,{startMs:Math.min(move.startMs,surge.startMs),endMs:Math.max(reaction.endMs,surge.endMs)});
          }else if(options.onScoringHighlight && ![...finishedGoals,...scoringHighlights].some(at=>Math.abs(at-call.startMs)<22_000)){
            // A move, finish and immediate reaction can select footage even in
            // a continuously loud stadium. Only corroborated goals enter the feed.
            scoringHighlights.push(call.startMs);
            options.onScoringHighlight(call.startMs,{startMs:move.startMs,endMs:reaction.endMs});
          }
        }
      }
      const comebackCall=comeback.test(call.text);
      const margin=marginNumber(unfinishedLeadAction.exec(call.text)?.[1]);
      if(!comebackCall&&!margin)continue;
      if(call.startMs+GOAL_TEXT_WAIT_MS>nowMs || nowMs-call.endMs>GOAL_TEXT_WAIT_MS+14_000 || goalBlocked(call.startMs))continue;
      const result=narration.find(t=>t!==call && t.startMs>=call.startMs && t.startMs<=call.endMs+8_000 &&
        (comebackCall?currentScoreline.test(t.text):marginNumber(spokenLeadMargin.exec(t.text)?.[1])===margin));
      const surge=nearestCrowd(call,margin?14_000:8_000,2_000);
      if(!surge||!result)continue;
      reportGoal(call.startMs,{startMs:Math.min(call.startMs,surge.startMs),endMs:Math.max(result.endMs,surge.endMs)},true);
    }
    for(const call of calls){
      if(call.startMs+GOAL_TEXT_WAIT_MS>nowMs||nowMs-call.endMs>GOAL_TEXT_WAIT_MS+14_000||goalBlocked(call.startMs))continue;
      const nearby=calls.filter(t=>Math.abs(t.startMs-call.startMs)<=11_000);
      const voiced=nearby[0];
      // A transcript timestamp marks the whole spoken segment. The scoring
      // word can be at its end. A delayed crowd reaction may start in the
      // next acoustic window after a short ASR segment.
      const surge=nearestCrowd(call,call.outcome?10_000:5_000,call.outcome?8_000:7_000);
      if(!surge||!nearby.some(t=>t.outcome))continue;
      reportGoal(voiced.startMs,{startMs:Math.min(voiced.startMs,surge.startMs),
        endMs:Math.max(...nearby.map(t=>t.endMs),surge.endMs)},voiced.outcome==='extend' && /\binto (?:a|the) (?:[a-z]+|\d+)[- ]goal lead\b/i.test(voiced.text));
    }
    if(!options.onScoringHighlight||!options.spokenLeadHighlights?.())return;
    for(const call of narration){
      if(call.startMs+GOAL_TEXT_WAIT_MS>nowMs ||
        nowMs-call.endMs>GOAL_TEXT_WAIT_MS+14_000 || goalBlocked(call.startMs) ||
        finishedGoals.some(goal=>Math.abs(goal-call.startMs)<SAME_CALL_WINDOW_MS) ||
        scoringHighlights.some(at=>Math.abs(at-call.startMs)<SAME_CALL_WINDOW_MS) ||
        !spokenLeadHighlight(call,narration))continue;
      scoringHighlights.push(call.startMs);
      options.onScoringHighlight(call.startMs,{startMs:call.startMs,endMs:call.endMs});
    }
    // Revisit the actual move when its result comes a window or two later.
    // Keeping this separate from onEvent prevents commentary becoming a score.
    for(const result of texts){
      if(result.endMs>nowMs||goalBlocked(result.startMs))continue;
      // A result can be corrected in the next caption. Allow the decision to
      // arrive before cutting, without moving the cut away from the attack.
      const wait=freshResult(result)||currentScoreline.test(result.text)?10_000:0;
      if(nowMs-result.endMs<wait||nowMs-result.endMs>wait+14_000)continue;
      const move=earlierAttack(result);
      if(!move||nowMs-move.startMs<10_000)continue;
      const at=Math.round((move.startMs+move.endMs)/2);
      if(goalBlocked(at)||[...finishedGoals,...scoringHighlights].some(t=>Math.abs(t-at)<SAME_CALL_WINDOW_MS))continue;
      scoringHighlights.push(at);
      options.onScoringHighlight(at,{startMs:move.startMs,endMs:move.endMs},true,'attack-and-result');
    }
    // Give the fuller timed event and any early offside decision first refusal.
    // This fallback makes a video only. It never becomes a signed goal event.
    for(const call of texts){
      if(call.endMs+10_000>nowMs||nowMs-call.endMs>35_000)continue;
      const play=supportedFinish(call);
      if(!play||goalBlocked(play.at)||[...finishedGoals,...scoringHighlights].some(at=>Math.abs(at-play.at)<SAME_CALL_WINDOW_MS))continue;
      scoringHighlights.push(play.at);
      options.onScoringHighlight(play.at,{startMs:play.startMs,endMs:play.endMs},true);
    }
  }
  return {
    observe(input:ProgrammeEventInput) {
      if(input.kind==='scoreboard'){board(input);return}
      // Older or untyped callers may still send OCR observations. Discard them
      // before reading text or touching event state.
      if(input.kind!=='asr'&&input.kind!=='crowd')return;
      if(!timeValid(input.startMs)||!timeValid(input.endMs)||input.endMs<=input.startMs||input.endMs-input.startMs>30_000||
         input.endMs<nowMs-ANALYSIS_MS)return;
      if(input.kind==='crowd'){
        if(!crowds.some(t=>t.startMs===input.startMs&&t.endMs===input.endMs))crowds=[...crowds,input].slice(-64);
      }else {
        const cue=textCue(input);
        if(cue && !texts.some(t=>t.words===cue.words && t.startMs===cue.startMs)){
          texts.push(cue);texts.sort((a,b)=>a.startMs-b.startMs);texts=texts.slice(-320);
          // Advertising and replays are left out of the reading, as they are above.
          if(football && !cue.coarse && options.goalTension?.() && cue.ad<2 && !cue.replay)tension.observe({startMs:cue.startMs,endMs:cue.endMs,text:cue.text});
        }
      }
    },
    advance(atMs:number) {
      if(!timeValid(atMs)||atMs<nowMs)return;
      nowMs=atMs;
      texts=texts.filter(t=>t.endMs>=nowMs-ANALYSIS_MS);
      crowds=crowds.filter(t=>t.endMs>=nowMs-ANALYSIS_MS);
      pendingScore=pendingScore.filter(p=>p.confirmed.atMs>=nowMs-ANALYSIS_MS).slice(-8);
      finishedGoals=finishedGoals.filter(goal=>goal>=nowMs-ANALYSIS_MS);
      scoringHighlights=scoringHighlights.filter(at=>at>=nowMs-ANALYSIS_MS);
      processAds();
      if(football){processGoals();reactedChance()}
      if(football&&options.goalTension?.())tension.advance(nowMs);
    },
    resetFootball(on:boolean) {
      if(on===football)return;
      football=on;lastRead=stable=undefined;pendingScore=[];highs.clear();lastBoardMs=-Infinity;
    },
    resetScoreboard() {
      lastRead=stable=undefined;pendingScore=[];
    },
    awaitingAudioGoal,scorePlayAt,
    awaitingScoreConfirmation:()=>!!stable?.old,
    active:()=>!!ad,
    suppressesGoal:goalBlocked,
    overlaps:blocked,
  };
}
