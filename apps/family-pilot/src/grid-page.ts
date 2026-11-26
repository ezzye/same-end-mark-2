/**
 * Steady pages: the feed as a book of fixed places (ADR-109).
 *
 * A post is given a place once, in the order it is learned of, and keeps it.
 * A page holds a set amount; when it is full the next post opens a new page.
 * How much a page holds, and how its heavier places load, comes from a template
 * chosen for the device and its connection.
 */
export type SlotKind='words'|'chat'|'picture'|'video'|'sound';
export type PageTemplate={
 name:'rich'|'standard'|'lean';
 /** How much one page holds, in the units of `weight`. */
 capacity:number;
 weight:Record<SlotKind,number>;
 /** Height in pixels kept for a place whose post has not arrived. */
 reserve:Record<SlotKind,number>;
 /** Whether a picture place fills by itself or waits to be pressed. */
 pictures:'auto'|'press';
};
/** What a browser can say about itself. Every field may be missing. */
export type Device={memoryGb?:number;cores?:number;downlinkMbps?:number;effectiveType?:string;saveData?:boolean};

const weight={words:1,chat:1,picture:2,sound:2,video:3};
const reserve={words:180,chat:110,picture:240,sound:200,video:380};
export const TEMPLATES:Record<PageTemplate['name'],PageTemplate>={
 rich:{name:'rich',capacity:30,weight,reserve,pictures:'auto'},
 standard:{name:'standard',capacity:20,weight,reserve,pictures:'auto'},
 lean:{name:'lean',capacity:12,weight,reserve,pictures:'press'},
};

/** Unknown facts count for nothing: a browser that says little gets the standard page. */
export function chooseTemplate(d:Device):PageTemplate{
 const slowLink=d.saveData===true||['slow-2g','2g','3g'].includes(d.effectiveType??'')||d.downlinkMbps!==undefined&&d.downlinkMbps<1.5;
 const small=d.memoryGb!==undefined&&d.memoryGb<=2||d.cores!==undefined&&d.cores<=2;
 if(slowLink||small)return TEMPLATES.lean;
 const fastLink=d.downlinkMbps===undefined?d.effectiveType===undefined||d.effectiveType==='4g':d.downlinkMbps>=10;
 if(fastLink&&(d.memoryGb??0)>=8&&(d.cores??0)>=8)return TEMPLATES.rich;
 return TEMPLATES.standard;
}

export type Slot={readonly n:number;readonly page:number;readonly kind:SlotKind};

/** Hands out places in order. A place is never moved or reused. */
export function createGridBook(template:PageTemplate){
 let n=0,page=0,used=0;
 return {
  template,
  next(kind:SlotKind):Slot{
   const cost=template.weight[kind];
   if(used>0&&used+cost>template.capacity){page++;used=0;}
   used+=cost;
   return {n:n++,page,kind};
  },
  /** Counts a further row in a place already given, without opening a page for it. */
  extend(kind:SlotKind){used+=template.weight[kind];},
  pages:()=>page+1,
  size:()=>n,
 };
}

/** The kind of place a post takes, from what its row or its signed entry says it is. */
export function slotKind(type:string|undefined,format?:string):SlotKind{
 const media=(v?:string)=>v==='video'||v==='clip'||v==='replay'?'video':v==='image'||v==='photo'||v==='programme-still'?'picture':v==='audio'?'sound':undefined;
 return media(format)??media(type)??(type==='text'?'chat':'words');
}
