import type {MatchScore} from './match-contract';
import type {ScreenReading} from './screen-reading';

/** A screen reading is a signed sentence, not an assertion of the current score. */
const LEGACY=/ (?:Score on screen: |(?:Automatic screen reading at (\d{2}:\d{2}:\d{2} UTC), may be wrong or a replay: |OCR (\d{2}:\d{2} UTC), may err\/replay: ))([A-Z]{2,4} \d{1,2}–\d{1,2} [A-Z]{2,4})(?: \((\d{1,3}:[0-5]\d)\))?\.$/u;
const SENTENCE=/ (?:At (\d{2}:\d{2} UTC) the scoreboard|The scoreboard) showed ([A-Z]{2,4} \d{1,2}–\d{1,2} [A-Z]{2,4})(?: with (\d{1,3}:[0-5]\d) on (?:screen|the match clock))?\.$/u;
/** A received screen observation carries a match clock, independently of when it reached the room. */
export function screenScoreObservationText(score:MatchScore):string {
  if(score.minute===null||score.second===undefined)return '';
  const clock=score.minute+':'+String(score.second).padStart(2,'0');
  return `The shared scoreboard showed ${score.home} ${score.homeGoals}–${score.awayGoals} ${score.away} at ${clock} on the match clock.`;
}
export function scoreLine(reading:(Pick<ScreenReading,'score'|'clock'>&{atMs?:number})|undefined):string {
 const s=reading?.score;if(!s||!/^[A-Z]{2,4}$/.test(s.home)||!/^[A-Z]{2,4}$/.test(s.away)||![s.homeGoals,s.awayGoals].every(n=>Number.isInteger(n)&&n>=0&&n<=19))return '';
 if(reading?.atMs!==undefined&&!Number.isFinite(new Date(reading.atMs).getTime()))return '';
 const clock=reading?.clock&&/^\d{1,3}:[0-5]\d$/.test(reading.clock)?reading.clock:'';
 const time=Number.isFinite(reading?.atMs)?new Date(reading!.atMs!).toISOString().slice(11,16)+' UTC':'';
 return `${time?`At ${time} the scoreboard`:'The scoreboard'} showed ${s.home} ${s.homeGoals}–${s.awayGoals} ${s.away}${clock?` with ${clock} on screen`:''}.`;
}
export function withScoreLine(text:string,line:string,limit=400,byteLimit=640):string {
 if(!line||!text.trim()||LEGACY.test(text)||SENTENCE.test(text))return text;
 const joined=`${text.trimEnd()} ${line}`;return joined.length<=limit&&new TextEncoder().encode(joined).byteLength<=byteLimit?joined:text;
}
/** Keep recognising all earlier signed formats; prose marks the new sentence for in-place display. */
export function splitScoreLine(text:string):{body:string;score?:string;clock?:string;sampleTime?:string;prose?:boolean} {
 const sentence=SENTENCE.exec(text);
 if(sentence)return {body:text.slice(0,sentence.index).trimEnd(),score:sentence[2],...(sentence[3]?{clock:sentence[3]}:{}),...(sentence[1]?{sampleTime:sentence[1]}:{}),prose:true};
 const m=LEGACY.exec(text);return m?{body:text.slice(0,m.index).trimEnd(),score:m[3],...(m[4]?{clock:m[4]}:{}),...((m[1]||m[2])?{sampleTime:m[1]||m[2]}:{})}:{body:text};
}

type TimedScore = { sampleMonoMs: number; atMs: number; confirmed: boolean; score?: ScreenReading['score'] };
type Position = { recordingId: string; startMs: number; endMs: number; uncertaintyMs: number };
const maxReadingAgeMs = 5 * 60_000;
const maxEventDistanceMs = 15_000;

/** Use a confirmed reading before the last cited words, and leave out uncertain score changes. */
export function scoreSampleForEvent<T extends TimedScore>(
  history: readonly T[], nowMs: number, origin: number, recordingId: string,
  positions: readonly (Position | undefined)[],
): T | undefined {
  if (!Number.isFinite(origin) || !Number.isFinite(nowMs)) return;
  let latest: Position | undefined;
  for (const p of positions) {
    if (!p || p.recordingId !== recordingId || !Number.isFinite(p.startMs) || p.startMs < 0 ||
        !Number.isFinite(p.endMs) || p.endMs <= p.startMs || !Number.isFinite(p.uncertaintyMs) || p.uncertaintyMs < 0) return;
    if (!latest || p.endMs > latest.endMs || (p.endMs === latest.endMs && p.uncertaintyMs > latest.uncertaintyMs)) latest = p;
  }
  if (!latest) return;
  const event = origin + latest.endMs - latest.uncertaintyMs;
  const nearby = history.filter(r => r.score && r.atMs <= nowMs && nowMs - r.atMs <= maxReadingAgeMs &&
    r.sampleMonoMs >= origin && Math.abs(r.sampleMonoMs - event) <= maxEventDistanceMs);
  if (new Set(nearby.map(r => JSON.stringify(r.score))).size !== 1) return;
  return nearby.filter(r => r.confirmed && r.sampleMonoMs <= event).sort((a, b) => b.sampleMonoMs - a.sampleMonoMs)[0];
}
