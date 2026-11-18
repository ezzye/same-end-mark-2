import {adCueScore} from '../ad-cues.mjs';
import {isGoalEventCue} from './goal-event-cue';
import type {ScoreChangeReading} from './score-change-detector';
import type {ScreenReading} from './screen-reading';

export const PROGRAMME_EVENT_SIGNALS = ['scoreboard', 'asr', 'subtitle', 'graphic', 'crowd'] as const;
export type ProgrammeEventSignal = typeof PROGRAMME_EVENT_SIGNALS[number];
type BoardScore = NonNullable<ScreenReading['score']>;
type BoardInput = {kind:'scoreboard'; atMs:number; score?:BoardScore; clock?:string; layout?:string};
type TextInput = {kind:'asr'|'subtitle'|'graphic'; startMs:number; endMs:number; text:string};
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
  words:string; goal:boolean; direct:boolean; outcome?:Outcome; replay:boolean; veto:boolean; ad:number; breaks:boolean; returns:boolean;
};
type Read = {atMs:number; score:BoardScore; layout:string; clockMs:number};
type Stable = {last:Read; first:Read; old?:Read; strong:boolean};
type ScoreCandidate = {old:Read; first:Read; confirmed:Read; strong:boolean; score:ScoreChangeReading};
export type ScoreFrameTimes = {lastOldMs:number; firstChangedMs:number; confirmedMs:number};
type Ad = {startMs:number; lastMs:number; signals:Set<ProgrammeEventSignal>};

const ANALYSIS_MS = 90_000;
const BOARD_PAIR_MS = 17_000;
const BOARD_GAP_MS = 42_000;
const GOAL_TEXT_WAIT_MS = 25_000;
const GOAL_SCORE_WAIT_MS = 22_000;
const AD_WINDOW_MS = 32_000;
const AD_HOLD_MS = 45_000;
const LABEL = /^[A-Z0-9]{2,5}$/;

const replay = /\b(?:replays?|another look|look at (?:it|that|the goal) again|look back at|action replay)\b/i;
const replayLive = /\b(?:back (?:with|to) (?:the )?live|live action (?:again|now))\b/i;
const adjudication = /\b(?:no goal|goal (?:has been |is )?(?:ruled out|disallowed)|ruled it out|offside|checking (?:the|a) goal|VAR (?:check|review))\b/i;
const breakAnnouncement = /\b(?:we(?:'ll| will) be (?:right )?back (?:after|in|shortly)|we(?:'ll| will) (?:take|be taking) (?:a|the) (?:short |quick )?break|time for (?:a|the) (?:short |quick |commercial )?break|(?:go|going) to (?:a|the) (?:short |quick |commercial )?break|after (?:these|the) (?:ads|adverts|commercials))\b/i;
const adMarker = /^(?:ad break|advertisement|advertising break|commercial break)[.! ]*$/i;
const backAnnouncement = /\b(?:welcome back|back (?:with|to) (?:the )?live (?:action|coverage|match)|back (?:at|with|to) (?:the|our) (?:stadium|match|studio|coverage)|we(?:'re| are) back (?:with|for|in))\b/i;
const explicitGraphicGoal = /^(?:GOAL[! ]*|GOAL FOR [A-Z][A-Z .'-]{2,})$/i;
const presentCall = /\b(?:it(?:'s| is) (?:in|a goal)|scores? (?:for|again)|(?:and|he|she|they) scores?\b|what a (?:goal|finish)|(?:has|have|just) scored|equalis(?:es|ed)|equaliz(?:es|ed))\b|^\s*goal[!.]|\b[A-Z][a-z'-]{2,}\s+scores\s*[!.]$/i;
const nonCurrent = /\b(?:if|could|might|would|almost|nearly|chance to|looking to|hopes? to|needs? to|looking for|ought to|whether|should|failed to|wanted to|going to|can (?:take|make|score)|who (?:will|can)|next goal|must (?:take|make|score)|chance of|saved|previously|earlier|back then|yesterday|last (?:season|match|week|year|time)|used to|ago|scored by|called (?:off|back)|no goal|not a goal|never scored)\b/i;
const outcomes: {name:Outcome; pattern:RegExp}[] = [
  {name:'lead', pattern:/\b(?:takes?|have taken|has taken|take back|regains?|retakes?|has regained) (?:back )?(?:the|a) lead\b|\b(?:lead|leads) for the first time\b/i},
  {name:'level', pattern:/\b(?:equalis(?:es|ed)|equaliz(?:es|ed)|levels? (?:the (?:match|game|scores?)|things)|(?:has|have) levelled|they(?:'re| are) (?:back )?level|it(?:'s| is) all square)\b/i},
  {name:'first', pattern:/\b(?:strikes? first|(?:has|have) struck first|opens? the scoring|(?:has|have) opened the scoring|breaks? the deadlock)\b/i},
  {name:'reduce', pattern:/\b(?:pulls?|(?:has|have) pulled) (?:a|one|two) (?:goal )?back\b|\bhalves? the deficit\b/i},
  {name:'extend', pattern:/\b(?:doubles?|(?:has|have) doubled|extends?|(?:has|have) extended) (?:(?:the|his|her|their|its) )?lead\b|\b(?:adds?|(?:has|have) added) a (?:second|third|fourth|fifth)\b/i},
  {name:'scoreline',pattern:/\b(?:makes? it|(?:has|have) made it|it(?:'s| is) now|it(?:'s| is) in[, ]+and it(?:'s| is)) (?:[0-9]{1,2}|nil|one|two|three|four|five|six|seven|eight|nine)(?:\s*(?:[-–:]|\bto\b)\s*|\s+)(?:[0-9]{1,2}|nil|one|two|three|four|five|six|seven|eight|nine)\b/i},
];
const sponsor = /\b(?:sponsored by|sponsors? of|partners? of|brought to you by|in association with)\b/i;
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
const signals = (values:Iterable<ProgrammeEventSignal>) => {
  const distinct = new Set(values);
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
  const breaks=breakAnnouncement.test(text)||(input.kind==='graphic'&&adMarker.test(text));
  const returns=backAnnouncement.test(text)||replayLive.test(text);
  let ad=adCueScore(text);
  // A sponsor line shown over live action is commonplace.
  if(sponsor.test(text)&&ad<=2)ad=0;
  let direct=false, outcome:Outcome|undefined;
  if(!isReplay&&!veto&&!breaks&&ad<2)for(const clause of text.match(/[^.!?]+[.!?]?/g)??[]){
    if(nonCurrent.test(clause))continue;
    direct ||= isGoalEventCue(clause) || presentCall.test(clause) ||
      (input.kind==='graphic'&&explicitGraphicGoal.test(clause.trim()));
    outcome ??= outcomes.find(rule=>rule.pattern.test(clause))?.name;
  }
  return {...input,text,words,goal:direct||!!outcome,direct,outcome,replay:isReplay,veto,ad:returns ? 0 : ad,breaks,returns};
}

export function isUsableProgrammeCueText(text:string,kind:'graphic'|'subtitle') {
  const cue=textCue({kind,text,startMs:0,endMs:1});
  return !!cue && (cue.goal || cue.replay || cue.veto || cue.ad>0 || cue.breaks || cue.returns);
}

function relatedWords(a:string,b:string) {
  if(a===b)return true;
  const shorter=a.length<=b.length?a:b,longer=a.length<=b.length?b:a;
  return shorter.length>=12 && (longer.includes(shorter) ||
    (shorter.split(' ').length>=4 && shorter.split(' ').filter(word=>longer.split(' ').includes(word)).length>=shorter.split(' ').length*.8));
}

/** One instance per capture. Observations use its source clock, regardless of OCR/ASR completion order. */
export function createProgrammeEventFusion(options:{onEvent:(event:ProgrammeEvent,scoreFrames?:ScoreFrameTimes)=>void; football?:boolean}) {
  let football=options.football!==false, nowMs=0, lastBoardMs=-Infinity;
  let lastRead:Read|undefined, stable:Stable|undefined, pendingScore:ScoreCandidate[]=[];
  let texts:TextCue[]=[], crowds:CrowdInput[]=[], finishedGoals:{atMs:number; score?:ScoreChangeReading}[]=[];
  let ad:Ad|undefined, floor=-Infinity, ranges:Span[]=[];
  const highs = new Map<string,{score:BoardScore;atMs:number}>();

  function emit(kind:ProgrammeEvent['kind'], atMs:number, span:Span, evidence:Iterable<ProgrammeEventSignal>, score?:ScoreChangeReading, scoreFrames?:ScoreFrameTimes) {
    const startMs=Math.round(span.startMs), endMs=Math.max(startMs+1,Math.round(span.endMs));
    try{options.onEvent({kind,atMs:Math.round(atMs),detectedAtMs:Math.round(nowMs),startMs,endMs,signals:signals(evidence),...(score?{score:{...score}}:{})},scoreFrames)}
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
      // The same spoken line and subtitle may arrive twice. It is one ad cue.
      const distinct:TextCue[]=[];
      for(const t of positive){
        const equal=distinct.find(v=>Math.abs(t.startMs-v.startMs)<=8000&&relatedWords(v.words,t.words));
        if(!equal)distinct.push(t);
      }
      const qualified=distinct.filter(t=>t.ad>=2);
      const liveBoard=stable&&!stable.old&&stable.last===lastRead && nowMs-stable.last.atMs<=8_000 &&
        positive[0] && stable.first.atMs<=positive[0].startMs && stable.last.atMs>=positive[0].startMs-3_000;
      // Sales and sponsorship copy can appear below a running match.
      const evidence=boundary?[boundary]:!liveBoard&&distinct.length>=2&&qualified.length&&distinct.reduce((n,t)=>n+t.ad,0)>=4?distinct:[];
      if(evidence.length){
        const first=evidence[0];
        const before=stable?.last;
        const missingBoard=before && first.startMs-before.atMs>=2_000 && first.startMs-before.atMs<=12_000;
        const startMs=boundary?first.startMs:missingBoard?Math.max(before.atMs,first.startMs-5_000):first.startMs;
        const corroborating=positive.filter(t=>t.endMs>=first.endMs-3_000);
        ad={startMs,lastMs:Math.max(...evidence.map(t=>t.endMs)),signals:new Set(corroborating.map(t=>t.kind))};
        emit('ad-start',startMs,{startMs,endMs:Math.max(startMs+1,first.endMs)},ad.signals);
      }
    }
    if(!ad)return;
    const span=ad;
    const after=recent.filter(t=>t.startMs>=span.startMs+1_000);
    const returnCue=after.find(t=>t.returns && t.startMs>=span.lastMs-1_000);
    for(const t of after){
      if(returnCue&&t.startMs>=returnCue.startMs)break;
      if(t.breaks||t.ad>=2){span.lastMs=Math.max(span.lastMs,t.endMs);span.signals.add(t.kind)}
    }
    const returnBoard=stable && !stable.old && stable.first.atMs>=span.lastMs+11_000 &&
      stable.first.atMs-span.startMs>=18_000 ? stable.first.atMs : undefined;
    const endMs=returnCue?.startMs ?? returnBoard ?? (nowMs>=span.lastMs+AD_HOLD_MS?span.lastMs+AD_HOLD_MS:undefined);
    if(endMs===undefined||endMs<=span.startMs)return;
    const endSignals=returnCue?[returnCue.kind]:returnBoard!==undefined?['scoreboard' as const]:span.signals;
    mark(span.startMs,endMs);
    ad=undefined;floor=endMs;
    emit('ad-end',endMs,{startMs:span.startMs,endMs},endSignals);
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
  function duplicate(atMs:number,score?:ScoreChangeReading) {
    return finishedGoals.some(goal=>Math.abs(atMs-goal.atMs)<(goal.score&&score?7_000:22_000));
  }
  function reportGoal(atMs:number,span:Span,evidence:ProgrammeEventSignal[],score?:ScoreChangeReading,scoreFrames?:ScoreFrameTimes) {
    if(duplicate(atMs,score)||goalBlocked(atMs))return;
    finishedGoals.push({atMs,score:score&&{...score}});
    emit('goal',atMs,span,evidence,score,scoreFrames);
  }
  function processGoals() {
    const calls=texts.filter(t=>t.goal && t.endMs<=nowMs && !replayAt(t.startMs));
    pendingScore=pendingScore.filter(p=>{
      if(p.confirmed.atMs>nowMs)return true;
      const nearby=calls.filter(c=>c.startMs>=p.old.atMs-9_000 && c.startMs<=p.first.atMs+5_000);
      const call=nearby[0];
      const anchor=call?.startMs ?? p.first.atMs;
      const surges=crowds.filter(s=>s.endMs<=nowMs && overlap(anchor-4_000,anchor+7_000,s));
      if(nowMs<p.first.atMs+(call?6_000:GOAL_SCORE_WAIT_MS))return true;
      if(!p.strong&&!call)return nowMs<p.first.atMs+GOAL_TEXT_WAIT_MS;
      if(blocked(p.old.atMs,p.confirmed.atMs)||goalBlocked(anchor))return false;
      reportGoal(anchor,{startMs:Math.min(anchor,p.old.atMs),endMs:Math.max(p.confirmed.atMs,call?.endMs??0)},
        ['scoreboard',...nearby.map(t=>t.kind),...(surges.length?['crowd' as const]:[])],p.score,{lastOldMs:p.old.atMs,firstChangedMs:p.first.atMs,confirmedMs:p.confirmed.atMs});
      return false;
    });
    for(const call of calls){
      if(call.startMs+GOAL_TEXT_WAIT_MS>nowMs||nowMs-call.endMs>GOAL_TEXT_WAIT_MS+14_000||goalBlocked(call.startMs))continue;
      const nearby=calls.filter(t=>Math.abs(t.startMs-call.startMs)<=11_000);
      const voiced=nearby.find(t=>t.kind==='asr'||t.kind==='subtitle');
      const graphic=nearby.find(t=>t.kind==='graphic'&&explicitGraphicGoal.test(t.text)&&
        !!voiced&&!relatedWords(t.words,voiced.words));
      const recentBoard=[...highs.values()].some(value=>value.atMs>=call.startMs-120_000 && value.atMs<=call.startMs+5_000) ||
        !!stable&&stable.last.atMs>=call.startMs && stable.last.atMs<=call.startMs+30_000;
      const surge=crowds.find(s=>s.endMs<=nowMs && overlap(call.startMs-5_000,call.startMs+7_000,s));
      // Captions and ASR often quote the same commentator. Require distinct
      // statements when these are the only available cues. There must be both
      // an affirmative call and a specific immediate match outcome.
      const speech=nearby.filter(t=>t.kind==='asr'||t.kind==='subtitle');
      const corroborated=speech.some(a=>a.direct&&speech.some(b=>
        b.kind!==a.kind&&b.outcome&&Math.abs(a.startMs-b.startMs)>=800&&
        !relatedWords(a.words,b.words) &&
        (a.outcome===undefined||a.outcome===b.outcome||a.outcome==='scoreline'||b.outcome==='scoreline')));
      const supportedBySound=!!surge&&(recentBoard||speech.some(t=>t.outcome));
      if(!voiced||(!graphic&&!supportedBySound&&!corroborated))continue;
      // A scoreboard that remains continuously unchanged during the call
      // is stronger than caption wording or a crowd rise.
      if(stable && !stable.old && stable.first.atMs<=call.startMs-2_000 &&
         stable.last.atMs>=call.startMs+15_000 && lastRead===stable.last)continue;
      reportGoal(voiced.startMs,{startMs:Math.min(voiced.startMs,surge?.startMs??voiced.startMs),
        endMs:Math.max(...nearby.map(t=>t.endMs),surge?.endMs??voiced.endMs)},
        [...nearby.map(t=>t.kind),...(surge?['crowd' as const]:[])]);
    }
  }
  return {
    observe(input:ProgrammeEventInput) {
      if(input.kind==='scoreboard'){board(input);return}
      if(!timeValid(input.startMs)||!timeValid(input.endMs)||input.endMs<=input.startMs||input.endMs-input.startMs>30_000||
         input.endMs<nowMs-ANALYSIS_MS)return;
      if(input.kind==='crowd'){
        if(!crowds.some(t=>t.startMs===input.startMs&&t.endMs===input.endMs))crowds=[...crowds,input].slice(-64);
      }else {
        const cue=textCue(input);
        if(cue && !texts.some(t=>t.kind===cue.kind && t.words===cue.words && t.startMs===cue.startMs)){
          texts.push(cue);texts.sort((a,b)=>a.startMs-b.startMs);texts=texts.slice(-320);
        }
      }
    },
    advance(atMs:number) {
      if(!timeValid(atMs)||atMs<nowMs)return;
      nowMs=atMs;
      texts=texts.filter(t=>t.endMs>=nowMs-ANALYSIS_MS);
      crowds=crowds.filter(t=>t.endMs>=nowMs-ANALYSIS_MS);
      pendingScore=pendingScore.filter(p=>p.confirmed.atMs>=nowMs-ANALYSIS_MS).slice(-8);
      finishedGoals=finishedGoals.filter(g=>g.atMs>=nowMs-ANALYSIS_MS);
      processAds();
      if(football)processGoals();
    },
    resetFootball(on:boolean) {
      if(on===football)return;
      football=on;lastRead=stable=undefined;pendingScore=[];highs.clear();lastBoardMs=-Infinity;
    },
    resetScoreboard() {
      lastRead=stable=undefined;pendingScore=[];
    },
    awaitingScoreConfirmation:()=>!!stable?.old,
    active:()=>!!ad,
    suppressesGoal:goalBlocked,
    overlaps:blocked,
  };
}
