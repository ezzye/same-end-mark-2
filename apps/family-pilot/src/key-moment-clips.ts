import type {ClipCard} from './clip-contract';
import {isDeskVersion} from './desk-version';
import type {CommentaryEntry} from './commentary-room';
import type {ProgrammePosition} from './programme-position';
import {fragmentClip} from './transcript-fragment-placement';

/** The clips that show a key moment: each clip whose signed programme position
 * covers words cited by a standing Editor post of the top significance. Viewers use this for video
 * preparation and the primary sharer uses it to rank retained clip copies. */
export function keyMomentClips(entries:readonly CommentaryEntry[],state:(entry:CommentaryEntry)=>'current'|'unknown'|'stale',clips:readonly ClipCard[],position:(kind:'clip'|'transcript',id:string)=>ProgrammePosition|undefined):Set<string> {
 const found=new Set<string>();
 for(const entry of entries){
  if(!isDeskVersion(entry.version)||entry.withdrawn||entry.significance!==3)continue;
  let standing=false;try{standing=state(entry)!=='stale'}catch{standing=false}
  if(!standing)continue;
  for(const proof of entry.evidence){const id=fragmentClip(proof.transcript,clips,position);if(id)found.add(id)}
 }
 return found;
}
