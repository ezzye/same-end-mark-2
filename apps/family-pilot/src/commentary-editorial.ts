import {latestCommentaryWindow} from './commentary-window';
import type {TranscriptEntry} from './transcript-room';
import type {CommentaryResult} from './commentary-contract';

/** Select the oldest bounded source-time window containing fresh speech.
 * Optional previously accepted context must fit in the same six-frame,
 * 25-second window and cannot displace any selected fresh frame. */
export function editorialWindow(accepted: readonly TranscriptEntry[], fresh: readonly TranscriptEntry[], limits: {frames:number; spanMs:number} = {frames: 6, spanMs: 25000}): TranscriptEntry[] {
 if (!fresh.length) return [];
 const ordered=[...fresh].sort((a,b)=>a.startMs-b.startMs||a.endMs-b.endMs||a.id.localeCompare(b.id));
 const chosen=[ordered[0]];
 for(const next of ordered.slice(1)){
  if(chosen.length>=limits.frames)break;
  const candidate=[...chosen,next],window=latestCommentaryWindow(candidate,limits.spanMs);
  if(window.length!==candidate.length)break;
  chosen.push(next);
 }
 const ids=new Set(chosen.map(t=>t.id));
 const earlier=accepted.filter(t=>!ids.has(t.id)&&t.startMs<chosen[0].startMs);
 const joined=latestCommentaryWindow([...earlier,...chosen],limits.spanMs);
 return joined.slice(-limits.frames);
}

/** Only suppress a repeated wording when it also cites an identical source
 * revision. Distinct moments and corrections remain eligible for publication. */
export function repeatsAcceptedResult(result: CommentaryResult, accepted: CommentaryResult | undefined): boolean {
 if (!result.text || !accepted?.text) return false;
 const normal = (text: string) => text.toLocaleLowerCase('en').replace(/\s+/g, ' ').trim();
 return normal(result.text) === normal(accepted.text) && result.evidence.some(e =>
  accepted.evidence.some(a => a.id === e.id && a.revision === e.revision));
}
