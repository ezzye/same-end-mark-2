/**
 * Steady pages: the feed as a book of fixed places (ADR-109).
 *
 * A post is given a place once, in the order it is learned of, and keeps it.
 * A page holds a set amount; when it is full the next post opens a new page.
 * How much a page holds, and how its heavier places load, comes from a template
 * chosen for the device and its connection.
 */
import config from '../feed-pages.json';

export type SlotKind='words'|'chat'|'picture'|'video'|'sound';
export type TemplateName='rich'|'standard'|'lean';
export type PageTemplate={
 name:TemplateName;
 /** Most posts of any kind on one page. */
 posts:number;
 /** Most posts of each media kind on one page. Text and chat are limited only by `posts`. */
 limits:Partial<Record<SlotKind,number>>;
 /** Height in pixels kept for a place whose post has not arrived. */
 reserve:Record<SlotKind,number>;
 /** Whether a picture place fills by itself or waits to be pressed. */
 pictures:'auto'|'press';
};
/** What a browser can say about itself. Every field may be missing. */
export type Device={memoryGb?:number;cores?:number;downlinkMbps?:number;effectiveType?:string;saveData?:boolean};
type Config=typeof config;

const whole=(v:unknown,what:string)=>{if(!Number.isInteger(v)||(v as number)<1)throw Error(`feed-pages.json: ${what} must be a whole number of at least 1`);return v as number;};
/** Reads feed-pages.json. Throws on anything that cannot work, so a bad edit fails the tests rather than a reader's page. */
export function readTemplates(c:Config=config):Record<TemplateName,PageTemplate>{
 const reserve={} as Record<SlotKind,number>;
 for(const kind of ['words','chat','picture','sound','video'] as const)reserve[kind]=whole(c.spaceWhileLoadingPx[kind],`spaceWhileLoadingPx.${kind}`);
 const out={} as Record<TemplateName,PageTemplate>;
 for(const name of ['lean','standard','rich'] as const){
  const t=c.templates[name];if(!t)throw Error(`feed-pages.json: templates.${name} is missing`);
  const posts=whole(t.posts,`templates.${name}.posts`);
  const limits={video:whole(t.videos,`templates.${name}.videos`),picture:whole(t.pictures,`templates.${name}.pictures`),sound:whole(t.sounds,`templates.${name}.sounds`)};
  for(const [kind,n] of Object.entries(limits))if(n>posts)throw Error(`feed-pages.json: templates.${name} allows more ${kind}s than posts`);
  if(t.pictureLoading!=='auto'&&t.pictureLoading!=='press')throw Error(`feed-pages.json: templates.${name}.pictureLoading must be "auto" or "press"`);
  out[name]={name,posts,limits,reserve,pictures:t.pictureLoading};
 }
 return out;
}
export const TEMPLATES=readTemplates();

/** Unknown facts count for nothing: a browser that says little gets the standard page. */
export function chooseTemplate(d:Device,c:Config['choose']=config.choose,templates=TEMPLATES):PageTemplate{
 const {lean,rich}=c;
 const slowLink=lean.saveData&&d.saveData===true||lean.connections.includes(d.effectiveType??'')||d.downlinkMbps!==undefined&&d.downlinkMbps<lean.slowerThanMbps;
 const small=d.memoryGb!==undefined&&d.memoryGb<=lean.memoryGbAtMost||d.cores!==undefined&&d.cores<=lean.coresAtMost;
 if(slowLink||small)return templates.lean;
 const fastLink=d.downlinkMbps===undefined?d.effectiveType===undefined||d.effectiveType==='4g':d.downlinkMbps>=rich.fasterThanMbps;
 if(fastLink&&(d.memoryGb??0)>=rich.memoryGbAtLeast&&(d.cores??0)>=rich.coresAtLeast)return templates.rich;
 return templates.standard;
}

export type Slot={readonly n:number;readonly page:number;readonly kind:SlotKind};

/** Hands out places in order. A place is never moved or reused. */
export function createGridBook(template:PageTemplate){
 let n=0,page=0,posts=0,counts:Partial<Record<SlotKind,number>>={};
 return {
  template,
  next(kind:SlotKind):Slot{
   const limit=template.limits[kind],count=counts[kind]??0;
   if(posts>0&&(posts>=template.posts||limit!==undefined&&count>=limit)){page++;posts=0;counts={};}
   posts++;counts[kind]=(counts[kind]??0)+1;
   return {n:n++,page,kind};
  },
  pages:()=>page+1,
  size:()=>n,
 };
}

/** The kind of place a post takes, from what its row or its signed entry says it is. */
export function slotKind(type:string|undefined,format?:string):SlotKind{
 const media=(v?:string)=>v==='video'||v==='clip'||v==='replay'?'video':v==='image'||v==='photo'||v==='picture'||v==='programme-still'?'picture':v==='audio'||v==='sound'?'sound':undefined;
 return media(format)??media(type)??(type==='text'?'chat':'words');
}
