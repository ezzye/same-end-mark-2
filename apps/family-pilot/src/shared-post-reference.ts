import type {FeedEntry} from './room-feed';
const CLIP=/^[A-Za-z0-9_-]{43}$/;
const PEER=/^[A-Za-z0-9_-]{16}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export function validSharedPost(ref:unknown):ref is string {
 if(typeof ref!=='string')return false;const parts=ref.split(':');
 return parts.length===2&&parts[0]==='clip'&&CLIP.test(parts[1])||parts.length===3&&parts[0]==='text'&&PEER.test(parts[1])&&UUID.test(parts[2]);
}
export function textPostReference(entry:Pick<FeedEntry,'author'|'id'>):string|undefined {const ref=`text:${entry.author||''}:${entry.id}`;return validSharedPost(ref)?ref:undefined}
/** A share of a member's words selects those words; missing identity falls back to the room. */
export function ownShareReference(entry:FeedEntry):string|undefined {return textPostReference(entry)}
/** Owns one pending target; rendering may re-create a node, never the one-time scroll. */
export function createSharedPostTarget(){
 let reference:string|undefined,marked:HTMLElement|undefined,scrolled=false,mayScroll=()=>false;
 const unmark=()=>{if(marked){delete marked.dataset.sharedPost;marked.removeAttribute('aria-current');marked=undefined}};
 return {
  set(ref:string|undefined,canScroll:()=>boolean){unmark();reference=validSharedPost(ref)?ref:undefined;scrolled=false;mayScroll=canScroll},
  current(){return reference},
  matched(){return !!marked},
  canMove(){return !!reference&&!scrolled&&mayScroll()},
  blockScroll(){scrolled=true},
  update(element:HTMLElement|undefined){
   if(marked!==element){unmark();if(reference&&element){marked=element;element.dataset.sharedPost=reference;element.setAttribute('aria-current','true')}}
   if(marked&&!scrolled){scrolled=true;if(mayScroll())marked.scrollIntoView?.({block:'center',behavior:'auto'})}
  },
  clear(){unmark();reference=undefined;scrolled=false;mayScroll=()=>false}
 };
}
