/** Recognises an advertising break from what is being said, on the sharer's laptop, so that no clip is cut from it
 * (ADR-072). It reads only the local transcript. It is a judgement from words: it can miss a break and it can
 * mistake a sponsor read for one, so it only ever withholds clips; the words still reach the Editor, which is told
 * separately not to report advertising. */
const STRONG: RegExp[] = [
  /\bterms(?: and|\s*&) conditions\b/i, /\bt ?(?:&|and) ?c'?s apply\b/i, /\bgamble ?aware\b/i, /\bwhen the fun stops\b/i,
  /\bdrink ?aware\b/i, /\bplease (?:drink|gamble|play) responsibly\b/i, /\bsubject to (?:status|availability)\b/i,
  /\brepresentative a ?p ?r\b/i, /\bwhile stocks last\b/i, /\b(?:eighteen|18) ?(?:plus|\+)(?: only)?\b/i,
  /\bdownload (?:the|our) (?:free )?app\b/i, /\b(?:order|book|buy|shop|apply|switch|subscribe|sign up) (?:now|today|online)\b/i,
  /\bdot com\b/i, /\bdot co dot u ?k\b/i, /\b[a-z0-9-]+\.(?:com|co\.uk|org)\b/i, /\bsearch (?:for )?[a-z' ]{2,30} (?:online|today|now)\b/i,
  /\b(?:proud |official )?(?:sponsors?|partners?) of\b/i, /\bsponsored by\b/i, /\bin association with\b/i, /\bbrought to you by\b/i,
  /\bfree delivery\b/i, /\bhalf price\b/i, /\b(?:sale|offer) (?:now on|ends|must end)\b/i, /\bavailable (?:now|in stores?|online|at your)\b/i,
  /\b(?:new|brand new) series\b/i, /\bcoming soon\b/i, /\bstream(?:ing)? (?:it )?now\b/i, /\bonly (?:on|at|in cinemas)\b/i,
];
const WEAK: RegExp[] = [
  /£ ?\d/, /\b\d+ ?(?:pounds?|p|pence)\b(?: a| per)? ?(?:month|week|day)?/i, /\b(?:a|per) month\b/i, /\b\d+ ?(?:percent|%) off\b/i,
  /\bfrom (?:just|only)\b/i, /\b(?:broadband|insurance|mortgage|credit card|car finance|loan)s?\b/i, /\bcall (?:us|now|free)\b/i,
  /\bnew (?:and improved|flavou?r|range|collection)\b/i, /\bask (?:your|in) (?:pharmacist|store)\b/i, /\btry it (?:today|now|free)\b/i,
];
/** 0 for ordinary speech; 2 for a phrase advertising uses and commentary rarely does; 1 for a weaker sign. Summed, to at most 4. */
export function adCueScore(text: string): number {
  if (typeof text !== 'string' || !text.trim() || text.length > 2000) return 0;
  let score = 0;
  for (const cue of STRONG) if (cue.test(text)) score += 2;
  for (const cue of WEAK) if (cue.test(text)) score += 1;
  return Math.min(4, score);
}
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
