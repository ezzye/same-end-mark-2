// Which of the room's earlier posts a report or a summary is told about (ADR-130).
import {briefMomentText} from '../report-moment-sentences.mjs';
import {splitScoreLine} from './score-line';
import type {SummaryKind} from './report-desk';

type Post={kind?:string;significance?:number;headline?:string;text:string};
type Item={headline:string;text:string};
/** What a summary retells: the things the room was sent as moments. Round-ups and glossary cards are not moments. */
const isMoment=(post:Post)=>post.kind==='key-moment'||post.kind==='update'&&(post.significance??0)>=2||post.kind==='correction';
const item=(post:Post):Item=>({headline:post.headline??'',text:post.text});

/** `posts` are the standing posts, oldest first.
 * - A report (no kind) is told the latest six posts of any kind, as before.
 * - The summary at a break, and the timed round-up, retell the moments since the last summary.
 * - The summary at the end covers the whole programme. What an earlier summary already told is cut to one sentence
 *   a moment, so the ending is not the half-time account again with a little added. */
export function summaryStory(posts:readonly Post[],kind?:SummaryKind):Item[]{
 if(!kind)return posts.slice(-6).map(item);
 const boundary=posts.map(post=>post.kind).lastIndexOf('recap');
 if(kind!=='full')return posts.slice(boundary+1).filter(isMoment).slice(-10).map(post=>item({...post,text:splitScoreLine(post.text).body}));
 const told=posts.slice(0,Math.max(0,boundary)).filter(isMoment).map(post=>({headline:post.headline??'',text:briefMomentText(splitScoreLine(post.text).body)}));
 const since=posts.slice(boundary+1).filter(isMoment).map(post=>item({...post,text:splitScoreLine(post.text).body}));
 // The newest moments are never the ones dropped.
 const recent=since.slice(-10),remaining=10-recent.length;
 return [...told.slice(Math.max(0,told.length-remaining)),...recent];
}
