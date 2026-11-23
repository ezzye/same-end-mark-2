import type {FeedEntry} from './room-feed';
import type {ClipCard} from './clip-contract';
import type {ProgrammeStillCard} from './programme-still-contract';
const CLIP=/^[A-Za-z0-9_-]{43}$/;
const PEER=/^[A-Za-z0-9_-]{16}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
/** A saved post is named by its 64-character reference, or by the first 16 in a short link. */
export const SAVED_POST=/^saved:[a-f0-9]{16}(?:[a-f0-9]{48})?$/;
export function validSharedPost(ref:unknown):ref is string {
 if(typeof ref!=='string')return false;const parts=ref.split(':');
 return SAVED_POST.test(ref)||parts.length===4&&parts[0]==='clip2'&&CLIP.test(parts[1])&&CLIP.test(parts[2])&&/^[a-f0-9]{64}$/.test(parts[3])||parts.length===2&&parts[0]==='clip'&&CLIP.test(parts[1])||parts.length===3&&parts[0]==='text'&&PEER.test(parts[1])&&UUID.test(parts[2])||parts.length===3&&(parts[0]==='ai'||parts[0]==='still')&&CLIP.test(parts[1])&&CLIP.test(parts[2]);
}
/** Public descriptor fields only; this reference contains no signing authority. */
export function clipShareReference(card:ClipCard):string {const ref=`clip2:${card.clipId}:${card.sourceKey}:${card.manifest.sha256}`;if(!validSharedPost(ref))throw Error('Invalid clip reference');return ref}
export function matchesSharedClip(ref:string,value:{clipId:string;sourceKey:string;manifest?:{sha256:string};manifestSha256?:string}):boolean {
 if(!validSharedPost(ref))return false;const p=ref.split(':');if(p[0]==='clip')return p[1]===value.clipId;
 return p[0]==='clip2'&&p[1]===value.clipId&&p[2]===value.sourceKey&&p[3]===(value.manifest?.sha256??value.manifestSha256);
}
/** An Editor post is named by its signed entry id and the source key that signed it. Public fields only; a receiver still verifies the entry itself. */
export function editorPostReference(entry:{id:string;sourceKey:string}):string|undefined {const ref=`ai:${entry.id}:${entry.sourceKey}`;return validSharedPost(ref)?ref:undefined}
export function matchesEditorPost(ref:string,entry:{id:string;sourceKey:string}):boolean {return validSharedPost(ref)&&ref===`ai:${entry.id}:${entry.sourceKey}`}
export function programmeStillShareReference(card:Pick<ProgrammeStillCard,'stillId'|'sourceKey'>):string {
 const ref=`still:${card.stillId}:${card.sourceKey}`;
 if(!validSharedPost(ref))throw Error('Invalid programme photo reference');
 return ref;
}
export function matchesProgrammeStill(ref:string,card:Pick<ProgrammeStillCard,'stillId'|'sourceKey'>):boolean {
 return validSharedPost(ref)&&ref===`still:${card.stillId}:${card.sourceKey}`;
}
export function programmeStillIdFromReference(ref:unknown):string|undefined {
 return validSharedPost(ref)&&ref.startsWith('still:')?ref.split(':')[1]:undefined;
}
export function textPostReference(entry:Pick<FeedEntry,'author'|'id'>):string|undefined {const ref=`text:${entry.author||''}:${entry.id}`;return validSharedPost(ref)?ref:undefined}
/** A share of a member's words selects those words; missing identity falls back to the room. */
export function ownShareReference(entry:FeedEntry):string|undefined {return textPostReference(entry)}
/** Owns one pending target; rendering may re-create a node, never the one-time scroll. */
export function createSharedPostTarget(){
 let reference:string|undefined,marked:HTMLElement|undefined,scrolled=false,mayScroll=()=>false,maintainUntil=0;
 const unmark=()=>{if(marked){delete marked.dataset.sharedPost;marked.removeAttribute('aria-current');marked=undefined}};
 return {
  set(ref:string|undefined,canScroll:()=>boolean){unmark();reference=validSharedPost(ref)?ref:undefined;scrolled=false;maintainUntil=0;mayScroll=canScroll},
  current(){return reference},
  matched(){return !!marked},
  canMove(){return !!reference&&!scrolled&&mayScroll()},
  blockScroll(){scrolled=true;maintainUntil=0},
  maintained(){if(maintainUntil&&(!mayScroll()||Date.now()>maintainUntil))maintainUntil=0;return maintainUntil?marked:undefined},
  update(element:HTMLElement|undefined){
   if(marked!==element){unmark();if(reference&&element){marked=element;element.dataset.sharedPost=reference;element.setAttribute('aria-current','true')}}
   if(marked&&!scrolled){scrolled=true;if(mayScroll()){marked.scrollIntoView?.({block:'center',behavior:'auto'});if(marked.closest?.('.inline-replies'))maintainUntil=Date.now()+10000;return true}}return false
  },
  clear(){unmark();reference=undefined;scrolled=false;maintainUntil=0;mayScroll=()=>false}
 };
}
