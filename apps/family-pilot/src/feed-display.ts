import type {PageHead,PageManifest} from '../page-manifest.mjs';

/** What the device has learned about the lasting page it is reading. */
export type PageNews=
 /** A signed list this device has verified. */
 {kind:'list';page:PageManifest}|
 /** The list on screen has been replaced, or the connection is being remade, and the new list is not here yet. */
 {kind:'waiting'}|
 /** The page is missing, refused or in conflict. */
 {kind:'gone'};
export type DisplayChange='rejected'|'same'|'changed';

/** How long a list that cannot be replaced stays on screen before it is taken down. */
export const STALE_LIMIT_MS=120_000;

/**
 * The one record of which posts from a lasting page are on a reader's screen.
 *
 * The screen changes only on news: a newer verified list, or word that the page
 * is gone. Not knowing leaves the last verified list where it is. Permission to
 * fetch, forward or share is decided elsewhere and ends as soon as a list is
 * replaced; this record is only about what stays visible.
 */
export function createFeedDisplay(o:{staleLimitMs?:number;now?:()=>number}={}){
 const now=o.now??Date.now,limit=o.staleLimitMs??STALE_LIMIT_MS;
 let shown:PageManifest|null=null,newest:PageManifest|null=null,waitingSince:number|undefined;
 let ids=new Set<string>(),gone=false;const seen=new Set<string>();
 const accepts=(page:PageHead)=>!newest||page.revision>newest.revision||page.revision===newest.revision&&page.hash===newest.hash;
 function show(page:PageManifest|null){
  shown=page;ids=new Set(page?.entries.map(e=>e.id));waitingSince=undefined;
  if(page){newest=page;for(const id of ids)seen.add(id);}
 }
 return {
  accept(news:PageNews):DisplayChange{
   if(news.kind==='waiting'){if(shown&&waitingSince===undefined)waitingSince=now();return 'same';}
   if(news.kind==='gone'){gone=true;const had=!!shown;show(null);return had?'changed':'same';}
   const page=news.page;
   // A list older than one already verified, or a different list at the same revision, is never shown.
   if(!accepts(page))return 'rejected';
   const same=shown?.hash===page.hash;gone=false;show(page);return same?'same':'changed';
  },
  /** Takes down a list that has waited too long for its replacement. True when it did. */
  expire(){if(!shown||waitingSince===undefined||now()-waitingSince<limit)return false;show(null);return true;},
  page:()=>shown,accepts,
  includes:(id:string)=>ids.has(id),
  // Recent live-only chat can remain visible while the next list is unknown.
  // Once a list is verified, absence from that list must not create a held row.
  mayKeepLive:(id:string)=>!gone&&(ids.has(id)||waitingSince!==undefined&&!seen.has(id)),
  /** A chat this page has never listed, so a pruned post is not mistaken for a new one. */
  newChat:(id:string)=>!seen.has(id),
  waiting:()=>waitingSince!==undefined,
  waitLeftMs:()=>waitingSince===undefined?undefined:Math.max(0,limit-(now()-waitingSince)),
 };
}

const plain=(words:string)=>words.replace(/\s+/g,' ').trim().toLocaleLowerCase();
/** True when the saved copy says everything the live row was showing. */
export function savedCovers(saved:string|undefined,live:string){
 return saved!==undefined&&plain(saved).includes(plain(live));
}

type Held={element:HTMLElement;words:string;since:number};
/**
 * Live rows whose source has gone while their post is still on the page.
 *
 * A reconnection empties a device's live posts. The saved copy of a post can be
 * older than what the live row was showing, so swapping at once would take words
 * off the screen and bring them back later. A held row stays, switched off, until
 * its saved copy has caught up, the live row returns, the post leaves the page, or
 * the limit passes.
 */
export function createHeldRows(o:{limitMs?:number;now?:()=>number}={}){
 const now=o.now??Date.now,limit=o.limitMs??STALE_LIMIT_MS,held=new Map<string,Held>();
 function drop(id:string){const row=held.get(id);if(!row)return;held.delete(id);row.element.remove();}
 return {
  hold(id:string,element:HTMLElement,words:string){
   drop(id);element.inert=true;element.dataset.heldRow='';held.set(id,{element,words,since:now()});
  },
  /** Lets go of every row that is no longer needed and returns the rest by post. */
  settle(needed:(id:string,words:string)=>boolean){
   for(const [id,row] of held)if(now()-row.since>=limit||!needed(id,row.words))drop(id);
   return new Map([...held].map(([id,row])=>[id,row.element]));
  },
  nextCheckMs(){let soonest:number|undefined;for(const row of held.values()){const left=Math.max(0,limit-(now()-row.since));if(soonest===undefined||left<soonest)soonest=left;}return soonest;},
  clear(){for(const id of [...held.keys()])drop(id);},
  size:()=>held.size,
 };
}
