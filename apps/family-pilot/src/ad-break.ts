/** Recognises an advertising break from what is being said, on the sharer's laptop, so that no clip is cut from it
 * (ADR-072). It reads only the local transcript. It is a judgement from words: it can miss a break and it can
 * mistake a sponsor read for one, so it only ever withholds clips; the words still reach the Editor, which is told
 * separately not to report advertising. */
import {adCueScore} from '../ad-cues.mjs';
export {adCueScore} from '../ad-cues.mjs';
export type AdBreakOptions = {enter?: number; windowMs?: number; holdMs?: number};
/** Feed it each transcript segment with a time in milliseconds on one clock. A break starts when the cues within
 * windowMs add up to enter and lasts until holdMs has passed with no further cue, so a mistake withholds clips for
 * under a minute. */
export function createAdBreak(options: AdBreakOptions = {}) {
  const enter = options.enter ?? 3, windowMs = options.windowMs ?? 60_000, holdMs = options.holdMs ?? 45_000;
  let cues: {at: number; score: number; start?:number; end?:number}[] = [], since: number | undefined, lastCue = -Infinity, breaks = 0;
  let ranges:{start:number;end:number}[]=[];
  const mark=(start:number,end:number)=>{if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return;ranges.push({start:Math.max(0,start),end});ranges.sort((a,b)=>a.start-b.start);const merged:typeof ranges=[];for(const r of ranges){const last=merged.at(-1);if(last&&r.start<=last.end)last.end=Math.max(last.end,r.end);else merged.push({...r})}ranges=merged.slice(-128)};
  const settle = (at: number) => {
    cues = cues.filter(c => at - c.at <= windowMs);
    if (since !== undefined && at - lastCue >= holdMs) { since = undefined; cues = []; }
  };
  return {
    observe(text: string, at: number, source?:{startMs:number;endMs:number;nowMs:number}) {
      if (!Number.isFinite(at)) return since !== undefined;
      settle(at);
      const score = adCueScore(text);
      if (score > 0) {
        const validSource=source&&[source.startMs,source.endMs,source.nowMs].every(Number.isFinite)&&source.startMs>=0&&source.endMs>source.startMs&&source.endMs<=source.nowMs+1000;
        const cueAt=validSource?at-Math.max(0,source!.nowMs-source!.endMs):at;
        if(validSource)mark(source!.startMs,source!.endMs);
        cues.push({at:cueAt,score,...(validSource?{start:source!.startMs,end:source!.endMs}:{})});cues=cues.filter(c=>at-c.at<=windowMs);lastCue=Math.max(lastCue,cueAt);
        if (cues.reduce((n, c) => n + c.score, 0) >= enter) {
          const known=cues.filter(c=>c.start!==undefined&&c.end!==undefined);
          if(known.length)mark(Math.min(...known.map(c=>c.start!)),Math.max(...known.map(c=>c.end!))+holdMs);
          if(since===undefined&&at-lastCue<holdMs){since=at;breaks++}
        } else if(since!==undefined&&validSource)mark(source!.startMs,source!.endMs+holdMs);
      }
      return since !== undefined;
    },
    active(at: number) { if (Number.isFinite(at)) settle(at); return since !== undefined; },
    overlaps(startMs:number,endMs:number) { return !Number.isFinite(startMs)||!Number.isFinite(endMs)||endMs<=startMs||ranges.some(r=>startMs<r.end&&r.start<endMs); },
    reset() { cues = []; ranges=[]; since = undefined; lastCue = -Infinity; },
    stats() { return {active: since !== undefined, breaks}; },
  };
}
