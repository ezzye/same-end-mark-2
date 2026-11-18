import {publicCommentary} from './public-narrative';
import type {CommentaryEntry} from './commentary-room';
import {isDeskVersion} from './desk-version';

/** One line of the pinned summary: a signed Editor post's own headline. */
export type StoryLine={id:string;kind:'key-moment'|'correction';headline:string};

/** "Key moments so far", for someone arriving late. It is assembled on each device
 * from signed Editor posts already in the feed and adds no wording of its own:
 * the standing key moments and corrections, oldest first, limited to the latest
 * few. Withdrawn posts and posts whose transcript was later corrected are left out.
 * It covers only the posts this device has received. */
export function storySoFar(entries:readonly CommentaryEntry[],state:(entry:CommentaryEntry)=>'current'|'unknown'|'stale',limit=6,readableOnly=false):StoryLine[] {
 const lines:StoryLine[]=[];
 for(const entry of entries){
  if(!isDeskVersion(entry.version)||entry.withdrawn||entry.edited||!entry.headline||(entry.kind!=='key-moment'&&entry.kind!=='correction'))continue;
  let standing=false;try{standing=state(entry)!=='stale'}catch{standing=false}
  if(standing)lines.push({id:entry.id,kind:entry.kind,headline:!readableOnly||publicCommentary(entry)?entry.headline:entry.kind==='correction'?'Correction · open the held words':'Key moment · open the held words'});
 }
 return Number.isSafeInteger(limit)&&limit>0?lines.slice(-limit):[];
}
