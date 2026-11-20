import {adCueScore} from './ad-break';
import {validProgrammeStillCaption} from './programme-still-contract';
import {scoreLine} from './score-line';
import type {ScreenReading,ScreenReadingState} from './screen-reading';
import {programmeSpeech} from './visual-reading-policy';

export type ProgrammeStillSpeech={text:string;startMs:number;endMs:number};
export type ProgrammeStillContext={
  title?:string;
  football?:boolean;
  fixtureNote?:string;
  teams?:readonly string[];
  // An explicit null vetoes previously saved scoreboard evidence.
  score?:NonNullable<ScreenReading['score']>|null;
  clock?:string;
  priorTeams?:readonly [string,string]|null;
};

const MAX_SCORE_AGE_MS=12_000;
const MAX_PRIOR_TEAMS_AGE_MS=75_000;
const SCORE_CHANGE_MARGIN_MS=3_000;
const SCORE_CONFIRMATION_GAP_MS=18_000;
const MAX_SPEECH_SEGMENT_MS=10_000;
const SPEECH_BEFORE_MS=3_000;
const SPEECH_AFTER_MS=2_000;
const MAX_SPEECH_LENGTH=500;
const unsafeText=/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const retrospectiveFootball=/\b(?:replays?|another look|look(?:ing)? back|last (?:season|match|game|week|year|time)|yesterday|earlier|previous(?:ly)?|ago|used to|back then|when (?:he|she|it) was)\b/i;
const uncertainFootball=/\b(?:if|would|could|might|almost|nearly|needs? to|wanted to|not|never|no goal|ruled (?:out|off)|disallowed)\b/i;
const footballContext=/\b(?:football|goal(?:s|keeper)?|handball|penalty|offside|VAR|referee|corner kick|free[ -]kick|woodwork|the shot|the ball)\b/i;
const overturnedCall=/\b(?:ruled (?:out|off)|disallowed|(?:not|never|no) (?:a )?(?:goal|penalty|handball|corner)|(?:the )?flag was up|goal kick (?:instead|after all)|handball .{0,24}(?:dismissed|rejected|denied)|(?:dismissed|rejected|denied) .{0,18}handball)\b/i;
const unsettledCall=/\b(?:offside|(?:checking|reviewing) (?:the |a |for )?(?:goal|penalty|handball)|VAR (?:check|review))\b/i;
const handballTopic=/\b(?:(?:appeal(?:s|ing)?|check(?:s|ing)?) for|claim(?:s|ing)?|possible) (?:a )?handball\b/i;
const cornerCall=/\b(?:he|she|they) (?:wins?|won) (?:a|the) corner[.!](?=\s|$)/i;
const footballClause=/^(?:The|A|An) (?:goalkeeper|keeper|referee|assistant referee|defender|full[- ]back|centre[- ]back|midfielder|winger|forward|striker|substitute|shot|header|cross|pass|ball) (?:has (?:played|knocked|cleared|pushed|blocked|hit|given|taken|sent|saved)|(?:plays|knocks|clears|sends|heads|blocks|takes|puts|hits|gets|turns|pushes|keeps|beats|catches|gathers|wins|falls|comes|goes|runs|picks|spills|leaves|cuts|shoots|strikes|moves|drives|rolls|saves|gives|swings|curls|makes|crosses|collects)) (?:[a-z]+[ -]){1,26}[a-z]+[.!]$/u;
const generalClause=/^(?:(?:The|A|An)\s+\p{L}|Watch (?:the|a|an)\s+\p{L})/u;
const unfinishedClause=/\b(?:a|an|the|this|that|to|at|from|for|with|and|or|but)[.!]$/i;
const sentenceEnding=/[.!?]$/;
const teamCode=/^[A-Z]{2,4}$/;
const knownTeamCodes=new Map([
  ['england','ENG'],['spain','ESP'],['france','FRA'],['germany','GER'],
  ['liverpool','LIV'],['manchester city','MCI'],['manchester united','MUN'],['arsenal','ARS'],['chelsea','CHE'],
]);
const knownScreenCodes=new Set(knownTeamCodes.values());
const homeNations=['england','scotland','wales','northern ireland'];
let regionNames:Set<string>|undefined;

const footballActions=[
  {pattern:/^(?:the )?(?:goalkeeper|keeper) (?:tips?|pushes|turns|palms) (?:it|the (?:ball|shot)) over (?:the )?(?:cross)?bar$/i,
   text:'The commentator described the goalkeeper tipping the ball over the bar.'},
  {pattern:/^(?:(?:the )?(?:goalkeeper|keeper) (?:makes? a (?:great |good |fine |brilliant |superb )?save|saves? (?:it|the shot|the penalty)|parries (?:it|the shot|the ball)(?: away)?)|what a (?:great |good |fine |brilliant |superb )?save) at the near post$/i,
   text:'The commentator described a save at the near post.'},
  {pattern:/^(?:(?:the )?(?:goalkeeper|keeper) (?:makes? a (?:great |good |fine |brilliant |superb )?save|saves? (?:it|the shot|the penalty)|parries (?:it|the shot|the ball)(?: away)?)|what a (?:great |good |fine |brilliant |superb )?save)$/i,
   text:'The commentator described a save.'},
  {pattern:/^(?:the (?:shot|ball) (?:hits?|strikes?|comes back off) the post|off the post)$/i,
   text:'The commentary described the ball hitting the post.'},
  {pattern:/^(?:the (?:shot|ball) (?:hits?|strikes?|comes back off) the (?:cross)?bar|off the (?:cross)?bar)$/i,
   text:'The commentary described the ball hitting the crossbar.'},
  {pattern:/^the (?:shot|header) (?:goes?|flies?|flashes?|drifts?) (?:just )?wide(?: of the (?:goal|post))?$/i,
   text:'The commentary described an effort going wide.'},
  {pattern:/^(?:(?:the )?referee (?:points? to the (?:penalty )?spot|awards? a penalty)|(?:it(?:'s| is)|that(?:'s| is)) a penalty|a penalty (?:is|has been) awarded)$/i,
   text:'The commentator said a penalty had been awarded.',decision:true},
  {pattern:/^(?:(?:the )?referee (?:calls?|gives?) handball|handball (?:is|has been) given)$/i,
   text:'The commentator said the referee called handball.',decision:true},
  {pattern:/^(?:(?:VAR|(?:the )?referee) (?:is |are )?check(?:s|ing) for handball|(?:there(?:'s| is) )?a VAR check for handball)$/i,
   text:'The commentary described a check for a possible handball.'},
  {pattern:/^(?:(?:the )?(?:referee|linesman|assistant) (?:signals?|calls?|gives?) offside|(?:the )?offside flag (?:goes up|is up))$/i,
   text:'The commentator said offside had been called.'},
  {pattern:/^(?:(?:the )?referee (?:blows? for full[ -]?time|blows? the final whistle)|there(?:'s| is) the final whistle)$/i,
   text:'The commentator called full time.'},
  {pattern:/^(?:what a (?:wonderful |great |brilliant |superb )?goal|(?:it(?:'s| is)|that(?:'s| is)) a goal|(?:he|she|they) (?:scores?|(?:has |have )?(?:just )?scored(?: a goal)?))$/i,
   text:'The commentator called a goal.',decision:true},
  {pattern:/^(?:he|she|they) (?:has |have )?equali[sz]ed$/i,
   text:'The commentator said the match was level.',decision:true},
  {pattern:/^(?:the ball goes (?:behind|out) for a corner|a corner (?:is|has been) awarded|(?:it(?:'s| is)|that(?:'s| is)) a corner|(?:he|she|they) (?:wins?|won) (?:a|the) corner)$/i,
   text:'The commentator called a corner.'},
  {pattern:/^(?:the referee awards? a free[ -]kick|a free[ -]kick (?:is|has been) awarded)$/i,
   text:'The commentator said a free kick had been awarded.'},
  {pattern:/^(?:the )?(?:goalkeeper|keeper) moves? across (?:his|her|the) line$/i,
   text:'The commentary described the goalkeeper moving across the goal line.'},
];

function sameScore(a:NonNullable<ScreenReading['score']>,b:NonNullable<ScreenReading['score']>){
  return a.home===b.home&&a.away===b.away&&a.homeGoals===b.homeGoals&&a.awayGoals===b.awayGoals;
}

function validScore(score:ScreenReading['score']):score is NonNullable<ScreenReading['score']>{
  return !!score&&score.home!==score.away&&!!scoreLine({score});
}

function clockSeconds(clock:string|undefined):number|undefined{
  const match=/^(\d{1,3}):([0-5]\d)$/.exec(clock??'');
  if(match&&Number(match[1])<=150)return Number(match[1])*60+Number(match[2]);
}

/** Select only a local, confirmed observation made before the photo. A newer
 * score/change close to the shutter can disqualify the nearest older reading. */
export function programmeStillScoreAt(history:Readonly<ScreenReadingState['history']>, frameMonoMs:number, sourceStartedAt:number):Pick<ProgrammeStillContext,'score'|'clock'>|undefined{
  if(!Number.isFinite(frameMonoMs)||!Number.isFinite(sourceStartedAt)||frameMonoMs<sourceStartedAt)return;
  const readings=history.filter(reading=>reading.sampleMonoMs>=sourceStartedAt&&
    reading.sampleMonoMs>=frameMonoMs-MAX_SCORE_AGE_MS-SCORE_CONFIRMATION_GAP_MS&&reading.sampleMonoMs<=frameMonoMs+SCORE_CHANGE_MARGIN_MS)
    .sort((a,b)=>b.sampleMonoMs-a.sampleMonoMs);
  const nearShutter=readings.filter(reading=>reading.sampleMonoMs>=frameMonoMs-SCORE_CHANGE_MARGIN_MS);
  if(nearShutter.some(reading=>!validScore(reading.score)))return {score:null};
  const before=readings.filter(reading=>reading.sampleMonoMs<=frameMonoMs);
  const observed=before[0];
  if(!observed||frameMonoMs-observed.sampleMonoMs>MAX_SCORE_AGE_MS)return;
  if(!validScore(observed.score))return {score:null};
  const score=observed.score;
  if(!observed.confirmed||nearShutter.some(reading=>validScore(reading.score)&&!sameScore(reading.score,score)))return {score:null};
  // The recogniser's confirmation can span a local listing/permission change.
  // Require both observations on this side of the supplied capture cutoff.
  const prior=before[1],elapsedMs=prior?observed.sampleMonoMs-prior.sampleMonoMs:0;
  if(!prior||elapsedMs<=0||elapsedMs>SCORE_CONFIRMATION_GAP_MS||!validScore(prior.score)||!sameScore(prior.score,score))return;
  const clock=clockSeconds(observed.clock),old=clockSeconds(prior.clock);
  if(clock!==undefined&&old!==undefined){
    const elapsed=elapsedMs/1000,advanced=clock-old;
    if(advanced<0||advanced<elapsed*.65-1||advanced>elapsed*1.35+1)return {score:null};
    if(advanced>0)return {score:{...score},clock:observed.clock};
  }
  return {score:{...score}};
}

/** A scoreboard may disappear during a replay or graphic. Prior team labels
 * can orient the reader without carrying its former score or clock forward. */
export function programmeStillTeamsAt(history:Readonly<ScreenReadingState['history']>, frameMonoMs:number, sourceStartedAt:number):Pick<ProgrammeStillContext,'priorTeams'>|undefined{
  if(!Number.isFinite(frameMonoMs)||!Number.isFinite(sourceStartedAt)||frameMonoMs<sourceStartedAt)return;
  const start=Math.max(sourceStartedAt,frameMonoMs-MAX_PRIOR_TEAMS_AGE_MS);
  const readings=history.flatMap(({score,confirmed,sampleMonoMs})=>validScore(score)&&
    sampleMonoMs>=start&&sampleMonoMs<=frameMonoMs+SCORE_CHANGE_MARGIN_MS?[{score,confirmed,sampleMonoMs}]:[])
    .sort((a,b)=>a.sampleMonoMs-b.sampleMonoMs);
  const latest=readings.at(-1);
  if(!latest)return;
  const {home,away}=latest.score;
  if(readings.some(({score})=>!(
    score.home===home&&score.away===away||score.home===away&&score.away===home
  )))return {priorTeams:null};
  for(let i=1;i<readings.length;i++){
    const before=readings[i-1],after=readings[i];
    const gap=after.sampleMonoMs-before.sampleMonoMs;
    if(after.sampleMonoMs<=frameMonoMs&&after.confirmed&&gap>0&&gap<=SCORE_CONFIRMATION_GAP_MS&&
      sameScore(before.score,after.score))return {priorTeams:[after.score.home,after.score.away]};
  }
  // A solitary observation at the shutter cannot corroborate a saved pair.
  if(latest.sampleMonoMs>=frameMonoMs-SCORE_CHANGE_MARGIN_MS)return {priorTeams:null};
}

export function programmeStillSpeechText(text:string):string{
  // ASR labels describe the audio, not words a person said.
  const clean=text.replace(/\[[^\]]*\]|\([^)]*\)|[♪♫♬]+/gu,' ').replace(/\s+/g,' ').trim();
  return clean.length<=MAX_SPEECH_LENGTH&&!unsafeText.test(clean)&&programmeSpeech(clean)&&adCueScore(text)===0?clean:'';
}

function nearbyCommentary(speech:readonly ProgrammeStillSpeech[], at:number, football:boolean):string|undefined{
  const nearby=speech.filter(entry=>entry.endMs-entry.startMs<=MAX_SPEECH_SEGMENT_MS&&
    entry.endMs>=at-SPEECH_BEFORE_MS&&entry.startMs<=at+SPEECH_AFTER_MS)
    .sort((a,b)=>distance(a,at)-distance(b,at)||Math.abs(at-a.startMs)-Math.abs(at-b.startMs));
  if(football&&nearby.some(entry=>retrospectiveFootball.test(entry.text)||overturnedCall.test(entry.text)))return;
  const revisedDecision=football&&nearby.some(entry=>unsettledCall.test(entry.text));
  let topic:string|undefined;
  for(const entry of nearby){
    if(football&&(entry.endMs>at+4_500||uncertainFootball.test(entry.text)))continue;
    const sentences=entry.text.match(/[^.!?]+[.!?](?!\S)/gu)??[];
    if(football&&sentences.length>1&&entry.endMs-entry.startMs>6_000)continue;
    for(const raw of sentences){
      const sentence=raw.trim();
      if(football){
        if(sentence.endsWith('?'))continue;
        const words=sentence.replace(/[.!]$/,'').replace(/’/g,"'").replace(/^(?:and |oh,? )/i,'');
        const action=footballActions.find(item=>item.pattern.test(words));
        if(action){
          if(!action.decision||!revisedDecision)return action.text;
          continue;
        }
        if(sentence.length<=200&&!unfinishedClause.test(sentence)&&footballClause.test(sentence)&&
          (!revisedDecision||!/\b(?:goal|penalty(?! area| spot)|handball)\b/i.test(sentence)))return `The commentator said, “${sentence}”`;
      }else if(sentence.length<=200&&generalClause.test(sentence)&&
        sentence.split(/\s+/).length>=5&&!unfinishedClause.test(sentence)&&!/[“”"?]/u.test(sentence)&&!footballContext.test(sentence)){
        return `In the programme, someone said, “${sentence}”`;
      }
    }
    if(football){
      if(cornerCall.test(entry.text))topic??='The commentator called a corner.';
      if(handballTopic.test(entry.text))topic??='The commentary mentioned a possible handball.';
    }
  }
  return topic;
}

function distance(entry:ProgrammeStillSpeech,at:number){
  return Math.max(entry.startMs-at,at-entry.endMs,0);
}

function endSentence(text:string){return sentenceEnding.test(text)?text:text+'.'}

function twoTeamFixture(value:string|undefined):string[]|undefined{
  if(!value||value.length>100||unsafeText.test(value))return;
  const names=value.trim().split(/ +(?:v|vs\.?|versus) +/i);
  if(names.length===2&&names[0].toLowerCase()!==names[1].toLowerCase()&&
    names.every(name=>/^\p{L}[\p{L}\p{M}’' .-]{1,47}$/u.test(name)))return names;
}

function knownFixtureTeam(name:string){
  const lower=name.toLowerCase();
  if(knownTeamCodes.has(lower)||homeNations.includes(lower))return true;
  if(!regionNames){
    regionNames=new Set();
    // Locale data supplies a closed vocabulary, so a freeform host note is
    // never published merely because two arbitrary strings surround "v".
    if(typeof Intl.DisplayNames==='function'){
      const regions=new Intl.DisplayNames(['en'],{type:'region',fallback:'none'});
      for(const first of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ')for(const second of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'){
        const region=regions.of(first+second);
        if(region)regionNames.add(region.toLowerCase());
      }
    }
  }
  return regionNames.has(lower);
}

function fixtureAgrees(teams:readonly string[]|undefined,score:NonNullable<ScreenReading['score']>|undefined){
  if(!score||teams?.length!==2)return true;
  const hasExplicitCodes=teams.every(name=>teamCode.test(name));
  const codes=teams.map(name=>hasExplicitCodes?name:knownTeamCodes.get(name.toLowerCase()));
  if(codes.some(code=>!code))return true;
  const observed=[score.home,score.away];
  if(hasExplicitCodes||observed.every(code=>knownScreenCodes.has(code)))return observed.every(code=>codes.includes(code));
  // Broadcasters may use a different spelling for one side (SPA / ESP).
  // Retain the fixture only if the other abbreviation actually identifies it.
  return observed.some(code=>codes.includes(code));
}

export function programmeStillCaption(speech:readonly ProgrammeStillSpeech[], at:number, context:ProgrammeStillContext={}):string{
  const listed=context.title?.replace(/\s+/g,' ').trim()??'';
  const football=context.football===true;
  const spoken=nearbyCommentary(speech,at,football);
  const score=football&&context.score&&validScore(context.score)?context.score:undefined;
  const listedTeams=context.teams?.length===2?context.teams:twoTeamFixture(listed);
  const notedTeams=football&&!listed?twoTeamFixture(context.fixtureNote):undefined;
  const knownNote=notedTeams?.every(name=>knownFixtureTeam(name)||context.teams?.includes(name));
  const title=listed.length<=240&&!unsafeText.test(listed)&&fixtureAgrees(listedTeams,score)&&listed?listed:
    knownNote&&fixtureAgrees(notedTeams,score)?notedTeams?.join(' v '):'';
  const clock=clockSeconds(context.clock)!==undefined?` at ${context.clock} on the match clock`:'';
  const reading=score?`Just before the photo, the scoreboard read ${score.home} ${score.homeGoals}–${score.awayGoals} ${score.away}${clock}.`:'';
  const subject=title?(spoken||reading?endSentence(title):endSentence(`A photo from ${title}`)):'';
  const prior=football&&!title&&!reading?context.priorTeams:undefined;
  const previous=prior&&prior[0]!==prior[1]&&prior.every(code=>teamCode.test(code))
    ?`Earlier in this broadcast, the scoreboard listed ${prior[0]} and ${prior[1]}.`:'';
  const caption=[subject,spoken,reading,previous].filter(Boolean).join(' ');
  if(validProgrammeStillCaption(caption))return caption;
  return football?'A photo from the shared football coverage.':'A photo from the shared programme.';
}
