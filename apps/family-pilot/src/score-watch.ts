/** Notices that the score on screen has gone up by one, on the sharer's laptop (ADR-131). The scoreboard reader
 * (src/screen-reading.ts) shows or posts a score only when one frame passes every check, and a small scoreboard
 * often fails one of them in any single frame. This watch takes what the located ribbon read in each sample and
 * decides by vote across samples. A change is settled when the new score has been read in three of the last five
 * readings, by one team and one goal, over a score settled the same way. It needs no clock and no punctuation.
 *
 * It asks for footage and nothing else. It never tells the room a score, so a wrong vote costs one unwanted clip.
 * Pure: no pictures, no network, no clock of its own. */
export type WatchedScore = {home:string; away:string; homeGoals:number; awayGoals:number};
type ClockReading={score:WatchedScore;clock:string;layout:string};
type ClockSample={atMs:number;clockMs:number;layout:string};
type Read={atMs:number;homeGoals:number;awayGoals:number;time?:ClockSample};

/** Only a reliable clock from this very scoreboard may qualify a vote. */
function clockSample(atMs:number,r:WatchedScore,t?:ClockReading):ClockSample|undefined{
  if(!t?.layout||!t.score||t.score.home!==r.home||t.score.away!==r.away||
     t.score.homeGoals!==r.homeGoals||t.score.awayGoals!==r.awayGoals)return;
  const match=/^(\d{1,3}):([0-5]\d)$/.exec(t.clock);
  if(!match||Number(match[1])>150)return;
  return {atMs,clockMs:(Number(match[1])*60+Number(match[2]))*1000,layout:t.layout};
}
// A recording can be wound forward through a goal. Require two independent,
// advancing clocks on each side. Ambiguous or missing clocks never veto a cut.
function skippedPlay(before:Read[],after:Read[]){
  const a=before.at(-2)?.time,b=before.at(-1)?.time,c=after[0]?.time,d=after[1]?.time;
  if(!a||!b||!c||!d||b.atMs>=c.atMs||b.layout!==c.layout)return false;
  function running(x:ClockSample,y:ClockSample){
    const elapsed=y.atMs-x.atMs,tick=y.clockMs-x.clockMs;
    return x.layout===y.layout&&elapsed>=1000&&elapsed<=30_000&&tick>0&&Math.abs(tick-elapsed)<=2000;
  }
  // A third clock returning to the old timeline contradicts the apparent jump.
  const e=after[2]?.time;
  return running(a,b)&&running(c,d)&&(!e||running(d,e))&&c.clockMs-b.clockMs>c.atMs-b.atMs+120_000;
}
export type ScoreWatchChange = {
  home:string; away:string; fromHome:number; fromAway:number; toHome:number; toAway:number;
  /** The last sample that read the old score, and the first that read the new one. The goal lies between, or a
   * little before the first: a broadcaster changes the board some seconds after the ball goes in. */
  lastOldMs:number; firstNewMs:number; settledMs:number;
  /** Earlier matching vote during a flicker. Local timing only, never score evidence. */
  firstVoteMs?:number;
};

// An optional local timing estimate for the video cutter. It is never part
// of a vote or transmitted as evidence for a score.
export type ScoreWatchCut = ScoreWatchChange & {playMs?:number};

/** Host only. A change is not proof of a finish. Admission to the recorder
 * can still be followed by a failed timing check or a duplicate being dropped. */
export function scoreWatchProgress(suggested:number,accepted:number){
  if(!suggested)return '';
  const first=suggested===1?'The scoreboard suggested a possible goal.':
    `The scoreboard suggested ${suggested} possible goals.`;
  if(!accepted)return first+' No new clip was queued from those readings.';
  return first+' The recorder accepted '+(suggested===1?'it':String(accepted))+' for checking.';
}

export const SCORE_WATCH_VOTES=3, SCORE_WATCH_WINDOW=5, SCORE_WATCH_SPAN_MS=90_000;
const WITHDRAW_MS=180_000, RESETTLE_MS=120_000, MAX_PAIRS=16;

function distance(a:string,b:string) {
  let row=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){
    const next=[i];
    for(let j=1;j<=b.length;j++)next[j]=Math.min(row[j]+1,next[j-1]+1,row[j-1]+(a[i-1]===b[j-1]?0:1));
    row=next;
  }
  return row[b.length];
}
/** Small lettering is misread a letter at a time: LIV as LV or LW. */
const near=(a:string,b:string)=>a===b||(a[0]===b[0]&&Math.abs(a.length-b.length)<=1&&distance(a,b)<=2);
/** The same fixture: one label matches exactly and the other is the same or a near miss. */
export const sameFixture=(a:{home:string;away:string},b:{home:string;away:string})=>
  (a.home===b.home&&near(a.away,b.away))||(a.away===b.away&&near(a.home,b.home));

type ScoreTransition=Pick<ScoreWatchChange,'home'|'away'|'fromHome'|'fromAway'|'toHome'|'toAway'>;
export function sameScoreTransition(a:ScoreTransition,b:ScoreTransition){
  return sameFixture(a,b)&&a.fromHome===b.fromHome&&a.fromAway===b.fromAway&&a.toHome===b.toHome&&a.toAway===b.toAway;
}

export function createScoreWatch(options:{onChange:(change:ScoreWatchChange)=>void; onWithdrawn?:(change:ScoreWatchChange)=>void}) {
  type Settled=Read&{lastSeenMs:number};
  let labels=new Map<string,number>(), recent:(WatchedScore&Read)[]=[], reads:Read[]=[], lastMs=-Infinity;
  let fixture:{home:string;away:string}|undefined;
  let settled:Settled|undefined, last:{change:ScoreWatchChange; before:Settled}|undefined;
  // The most goals settled for this fixture. A replay of an earlier passage can show a lower score and then the
  // same goal again; only a score above this is reported.
  let high=-1;
  const tell=(listener:((change:ScoreWatchChange)=>void)|undefined,change:ScoreWatchChange)=>{try{listener?.({...change})}catch{/* The listener is an observer. */}};
  function reset(){labels=new Map();recent=[];reads=[];lastMs=-Infinity;fixture=undefined;settled=undefined;last=undefined;high=-1}
  /** The pair of labels most samples have read, once two samples agree and it leads. */
  function leading() {
    let pair:string|undefined,most=0,tied=false;
    for(const [key,count] of labels){if(count>most){pair=key;most=count;tied=false}else if(count===most)tied=true}
    if(!pair||tied||most<2)return;
    const [home,away]=pair.split('/');
    return {home,away};
  }
  const votes=(homeGoals:number,awayGoals:number)=>reads.filter(r=>r.homeGoals===homeGoals&&r.awayGoals===awayGoals);
  const total=(score:{homeGoals:number;awayGoals:number})=>score.homeGoals+score.awayGoals;
  const same=(a:{homeGoals:number;awayGoals:number},b:{homeGoals:number;awayGoals:number})=>a.homeGoals===b.homeGoals&&a.awayGoals===b.awayGoals;
  return {
    reset,
    /** What the located ribbons read in one sample, on any steady clock. A sample with no ribbon is not a vote. */
    observe(atMs:number,ribbons:readonly WatchedScore[]|undefined,timing?:ClockReading) {
      if(!Number.isFinite(atMs)||atMs<=lastMs)return;
      lastMs=atMs;
      const valid=(ribbons??[]).filter(r=>r&&typeof r.home==='string'&&typeof r.away==='string'&&/^[A-Z]{2,4}$/.test(r.home)&&/^[A-Z]{2,4}$/.test(r.away)&&r.home!==r.away&&
        [r.homeGoals,r.awayGoals].every(n=>Number.isInteger(n)&&n>=0&&n<=19));
      for(const r of valid){
        const key=r.home+'/'+r.away;
        if(labels.has(key)||labels.size<MAX_PAIRS)labels.set(key,(labels.get(key)??0)+1);
        recent.push({home:r.home,away:r.away,homeGoals:r.homeGoals,awayGoals:r.awayGoals,atMs,time:clockSample(atMs,r,timing)});
      }
      recent=recent.filter(r=>atMs-r.atMs<=SCORE_WATCH_SPAN_MS).slice(-4*SCORE_WATCH_WINDOW);
      const lead=leading();
      // The fixture is the leading pair. It moves only when the board has long shown another one.
      if(lead&&fixture&&sameFixture(lead,fixture))fixture=lead;
      else if(lead&&(!fixture||!settled||atMs-settled.lastSeenMs>RESETTLE_MS)){
        if(fixture){settled=undefined;last=undefined;high=-1}
        fixture=lead;
      }
      if(!fixture)return;
      // One vote a sample: the ribbons of this fixture in it, when they agree. Readings taken before the fixture
      // was known count too.
      const bySample=new Map<number,(WatchedScore&Read)[]>();
      for(const r of recent)if(sameFixture(r,fixture))bySample.set(r.atMs,[...bySample.get(r.atMs)??[],r]);
      reads=[...bySample].filter(([,list])=>list.every(r=>same(r,list[0]))).map(([at,list])=>({
        atMs:at,homeGoals:list[0].homeGoals,awayGoals:list[0].awayGoals,time:list.find(r=>r.time)?.time
      })).slice(-SCORE_WATCH_WINDOW);
      const now=reads.at(-1);
      if(!now||now.atMs!==atMs)return;
      const agree=votes(now.homeGoals,now.awayGoals);
      if(!settled){
        if(agree.length>=SCORE_WATCH_VOTES){settled={...now,lastSeenMs:atMs};high=Math.max(high,total(now))}
        return;
      }
      if(same(now,settled)){settled.lastSeenMs=atMs;return}
      if(agree.length<SCORE_WATCH_VOTES)return;
      const home=now.homeGoals-settled.homeGoals,away=now.awayGoals-settled.awayGoals;
      if(home>=0&&away>=0&&home+away===1){
        const before=settled;
        settled={...now,lastSeenMs:atMs};
        if(total(now)<=high){last=undefined;return}
        high=total(now);
        // A three-of-five vote can contain a stray return to the old score.
        // Keep the vote, but date the change with two different frames. A
        // zero-width bracket would silently lose the only cut of this goal.
        const after=agree.filter(r=>r.atMs>before.lastSeenMs);
        // Settle the new baseline even when the intervening footage is missing.
        if(!after.length||skippedPlay(votes(before.homeGoals,before.awayGoals),after)){last=undefined;return}
        const change:ScoreWatchChange={...fixture,fromHome:before.homeGoals,fromAway:before.awayGoals,toHome:now.homeGoals,toAway:now.awayGoals,
          lastOldMs:before.lastSeenMs,firstNewMs:after[0].atMs,settledMs:atMs,
          ...(agree[0].atMs<before.lastSeenMs?{firstVoteMs:agree[0].atMs}:{})};
        last={change,before};
        tell(options.onChange,change);
        return;
      }
      // Any other score the vote holds is taken up only when the settled one has long gone unseen: a replay of an
      // earlier passage, or a programme joined late. Nothing is reported.
      if(atMs-settled.lastSeenMs<=RESETTLE_MS)return;
      // If it is the score just left, and the new one was never seen again, the change was a misreading.
      if(last&&same(settled,{homeGoals:last.change.toHome,awayGoals:last.change.toAway})&&same(now,last.before)&&atMs-last.change.settledMs<=WITHDRAW_MS){
        high=total(last.before);
        tell(options.onWithdrawn,last.change);
      }
      settled={...now,lastSeenMs:atMs};last=undefined;
    },
    /** Check a different score promptly. Allow one recent return to the old
     * score after a single-goal change without dropping back to slow polls. */
    pending(){
      const current=reads.at(-1),prior=reads.at(-2);
      if(!settled||!current)return false;
      if(!same(current,settled))return true;
      return !!prior&&lastMs-prior.atMs<=10_000&&prior.homeGoals>=settled.homeGoals&&
        prior.awayGoals>=settled.awayGoals&&total(prior)===total(settled)+1;
    },
    /** A previously settled score can remain in memory while a replay or a new layout hides the board. */
    tracking:(atMs:number)=>!!settled&&atMs>=settled.lastSeenMs&&atMs-settled.lastSeenMs<=30_000,
    state:()=>({fixture:fixture&&{...fixture},score:settled&&{homeGoals:settled.homeGoals,awayGoals:settled.awayGoals},readings:reads.length}),
  };
}

/** The first matching sample in a short, mixed vote. Do not rewind to a
 * much older sighting of the same score during another passage of play. */
export function earlyScoreVote({firstVoteMs:first,lastOldMs,firstNewMs}:ScoreWatchChange){
  return first!==undefined&&Number.isFinite(first)&&first>=0&&first<lastOldMs&&firstNewMs-first<=18_000?first:undefined;
}

/**
 * A vote can settle long after the action. An unambiguous call can locate it
 * directly. Otherwise put most of the available footage before the first new
 * score, limiting the move when the board disappeared during the attack.
 * The centre guides a bounded cut. It is not the time of a verified goal.
 */
export function scoreWatchCall(change:ScoreWatchCut) {
  const {playMs,lastOldMs,firstNewMs,settledMs}=change;
  if(![lastOldMs,firstNewMs,settledMs].every(Number.isFinite)||firstNewMs<=lastOldMs||settledMs<firstNewMs)return;
  const located=playMs!==undefined&&Number.isFinite(playMs)&&playMs>=Math.max(0,lastOldMs-42_000)&&
    playMs<=firstNewMs+3_000&&playMs<settledMs;
  // A continuous board often keeps showing the old score during the celebration.
  // With ~38s available, aim for ~35s before the changed reading and
  // ~3s after. A long gap or very late confirmation limits the rewind.
  const fallback=Math.max(0,Math.min(lastOldMs+2_000,Math.max(firstNewMs-16_000,lastOldMs-9_000,settledMs-62_000)));
  // The score can flicker back to the old value. In a short burst the
  // earliest matching frame can already be well after the shot. Keep
  // roughly ten seconds beyond that frame, not the whole confirmation
  // delay. Never rewind to a lone old reading from a different passage.
  const first=earlyScoreVote(change);
  const callMs=located?playMs:first!==undefined?Math.min(fallback,Math.max(0,first-10_000,settledMs-62_000)):fallback;
  const endMs=Math.min(callMs+12_000,settledMs);
  if(endMs<=callMs)return;
  return {callMs,startMs:callMs-12_000,endMs};
}
