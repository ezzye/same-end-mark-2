import {createGridBook,slotKind,type PageTemplate,type Slot,type SlotKind} from './grid-page';

/** One row's fixed position: a place in the book, and its turn within that place. */
/** How long the rows after a post that has not arrived wait for it before they are shown without it. */
const FILL_WAIT_MS=3000;
type Place={slot:Slot;order:number;kind:SlotKind;id?:string;els:Set<HTMLElement>;height:number;filled:boolean;seen?:boolean;hold?:HTMLElement;emptySince?:number;gone?:boolean};
type Options={
 list:HTMLElement;template:PageTemplate;now?:()=>number;
 /** How long a row that vanished without word keeps its space, and how long a listed post does. */
 graceMs?:number;staleMs?:number;
 /** Scrolls an element into view the way the feed does, allowing for anything stuck over it. */
 move?:(target:HTMLElement)=>void;
};
const ROWS_PER_PLACE=1000;

/**
 * Draws the feed as steady pages (ADR-109).
 *
 * The two feed renderers keep building and reordering their own rows inside the
 * list. This view decides only where a row is seen: every row is given a fixed
 * position by CSS `order`, so nothing the renderers do to the list can move a
 * post the reader has already seen. A row that disappears without news keeps
 * its space; whatever replaces it takes the same position at the same height.
 */
export function createGridView(o:Options){
 const {list}=o,now=o.now??Date.now,grace=o.graceMs??5000,stale=o.staleMs??120_000,opening=2500;
 let on=false,book=createGridBook(o.template),places:Place[]=[],shown=0,follow=true,openedAt:number|undefined,timer:ReturnType<typeof setTimeout>|undefined;
 // A page fills from the top: rows after this position wait, briefly, for the post that belongs there.
 let curtain=Infinity;
 let placeOf=new WeakMap<Element,Place>(),turns=new Map<number,number>(),askedEarlier:string|undefined;
 const byId=new Map<string,Place>();
 let titles=new Map<number,string>(),label:string|null=null,hasEarlier:(()=>boolean)|undefined,drawEarlier:(()=>void)|undefined;
 const el=<T extends keyof HTMLElementTagNameMap>(tag:T,cls:string)=>{const e=document.createElement(tag);e.className=cls;return e;};
 const head=el('nav','grid-nav'),foot=el('nav','grid-nav');
 const earlier=el('button','secondary'),where=el('span','grid-where'),later=el('button','secondary');
 earlier.type=later.type='button';earlier.textContent='Earlier page';where.setAttribute('role','status');
 head.setAttribute('aria-label','Pages of this feed');foot.setAttribute('aria-label','Newer pages');
 head.append(earlier,where);foot.append(later);
 earlier.onclick=()=>{
  if(shown>0){show(shown-1,false);return;}
  if(!hasEarlier?.()||!drawEarlier)return;
  askedEarlier=firstId();drawEarlier();
 };
 later.onclick=()=>show(shown+1,shown+1>=book.pages()-1);
 const sizes=typeof ResizeObserver==='function'?new ResizeObserver(items=>{
  for(const item of items){
   const row=item.target as HTMLElement,p=placeOf.get(row);
   if(!p||!visible(row))continue;
   const h=row.offsetHeight;if(h>p.height)p.height=h;
   keep(row,p);
  }
 }):undefined;
 const visible=(e:HTMLElement)=>e.isConnected&&!e.hidden;
 const keep=(row:HTMLElement,p:Place)=>{const v=p.height?p.height+'px':'';if(row.style.minHeight!==v)row.style.minHeight=v;};
 const kindOf=(e:HTMLElement)=>slotKind(e.dataset.entryType,e.dataset.postFormat);
 const firstId=()=>places.find(p=>p.id&&!p.gone)?.id;
 // A press inside a post may open or close a player. That change is the reader's own, so the post may resize.
 const loosen=(event:Event)=>{
  let row=event.target as HTMLElement|null;while(row&&row.parentElement!==list)row=row.parentElement;
  const p=row&&placeOf.get(row);if(!p)return;
  p.height=0;for(const e of p.els)e.style.minHeight='';
 };
 const relax=()=>{for(const p of places){p.height=0;for(const e of p.els)e.style.minHeight='';if(p.hold)p.hold.style.height=o.template.reserve[p.kind]+'px';}};

 function place(slot:Slot,kind:SlotKind):Place{
  const turn=turns.get(slot.n)??0;turns.set(slot.n,turn+1);
  if(turn)book.extend(kind);
  const p:Place={slot,kind,order:slot.n*ROWS_PER_PLACE+Math.min(turn,ROWS_PER_PLACE-1),els:new Set(),height:0,filled:false};
  places.push(p);return p;
 }
 function attach(p:Place,row:HTMLElement){
  if(placeOf.get(row)===p)return;
  placeOf.set(row,p);p.els.add(row);row.style.order=String(p.order);row.dataset.gridPage=String(slotPage(p));
  keep(row,p);sizes?.observe(row);
 }
 const slotPage=(p:Place)=>p.slot.page;
 function drop(p:Place){p.gone=true;p.hold?.remove();p.hold=undefined;if(p.id&&byId.get(p.id)===p)byId.delete(p.id);for(const e of p.els)if(placeOf.get(e)===p)placeOf.delete(e);p.els.clear();}

 /**
  * Gives a listed post its position before, or as, its rows are drawn. Rows that
  * show the same post (a live row and its saved copy) share the position.
  */
 function claim(id:string,type:string,rows:readonly HTMLElement[]){
  if(!on)return;
  let p=byId.get(id);
  // A live row drawn before its post was listed already holds the position.
  const drawn=rows.map(r=>placeOf.get(r)).find(x=>x&&!x.gone);
  // The position a reader has already seen wins over one that was only reserved.
  if(drawn&&!drawn.id&&(!p||!p.filled)){if(p)drop(p);p=drawn;p.id=id;byId.set(id,p);}
  if(!p){p=place(book.next(slotKind(type)),slotKind(type));p.id=id;byId.set(id,p);}
  for(const row of rows)if(!placeOf.get(row)||placeOf.get(row)!.gone||row.dataset.savedPost===id)attach(p,row);
 }
 /** A listed post has been removed by its owner: its space closes at once. */
 function release(id:string){const p=byId.get(id);if(!p)return;const rows=[...p.els];drop(p);rows.forEach(clean);if(on)sync();}

 function sync(){
  if(!on)return;
  clearTimeout(timer);timer=undefined;
  const rows=([...list.children] as HTMLElement[]).filter(e=>!e.hasAttribute('data-grid-hold')&&visible(e));
  for(const p of places){if(p.gone)continue;let any=false;for(const e of p.els){if(!e.isConnected){p.els.delete(e);continue;}if(visible(e))any=true;}if(any){p.emptySince=undefined;p.filled=true;}else p.emptySince??=now();}
  // The renderers keep the newest row first and a moment's parts under its head.
  const groups:HTMLElement[][]=[];
  for(const row of rows){const part=row.dataset.moment==='part'||row.dataset.chatContinuation==='true';if(part&&groups.length)groups[groups.length-1].push(row);else groups.push([row]);}
  groups.reverse();
  const flat=groups.flat(),at=(row:HTMLElement)=>{const p=placeOf.get(row);return p&&!p.gone?p:undefined;};
  for(const group of groups){
   let lead=group.map(at).find(Boolean);
   for(const row of group){
    if(at(row))continue;
    const kind=kindOf(row);
    const p=lead?place(lead.slot,kind):group.length===1?vacated(flat,row,at)??place(book.next(kind),kind):place(book.next(kind),kind);
    lead??=p;p.emptySince=undefined;p.filled=true;attach(p,row);
   }
  }
  let wake:number|undefined;curtain=Infinity;
  // The height a row has now is the height its space keeps if the row goes.
  for(const p of places)if(!p.gone&&p.emptySince===undefined&&p.slot.page===shown)for(const e of p.els)if(visible(e)){const h=e.offsetHeight;if(h>p.height)p.height=h;keep(e,p);}
  for(const p of places){
   if(p.gone)continue;
   if(p.emptySince===undefined){p.hold?.remove();p.hold=undefined;continue;}
   const left=(p.id?stale:grace)-(now()-p.emptySince);
   if(left<=0){drop(p);continue;}
   wake=Math.min(wake??left,left);
   if(!p.filled){const wait=FILL_WAIT_MS-(now()-p.emptySince);if(wait>0){wake=Math.min(wake,wait);curtain=Math.min(curtain,p.order);}}
   if(!p.hold){p.hold=el('li','grid-hold');p.hold.setAttribute('data-grid-hold','');p.hold.setAttribute('aria-hidden','true');p.hold.style.order=String(p.order);list.append(p.hold);}
   p.hold.dataset.gridKind=p.kind;p.hold.toggleAttribute('data-grid-waiting',!p.filled);
   p.hold.style.height=(p.height||o.template.reserve[p.kind])+'px';
  }
  places=places.filter(p=>!p.gone);
  if(wake!==undefined)timer=setTimeout(sync,wake+30);
  if(askedEarlier){const p=byId.get(askedEarlier);if(p){shown=Math.max(0,p.slot.page-1);follow=false;}askedEarlier=undefined;}
  const last=book.pages()-1;
  if(shown>last)shown=last;
  // A reader arriving at a page with a past opens on its newest page. After that, pages turn only when asked.
  if(book.size()){
   openedAt??=now();
   if(follow&&now()-openedAt<opening){
    // A newest page with almost nothing on it is a poor welcome: open on the one before, with the way forward shown.
    const used=places.reduce((sum,p)=>sum+(!p.gone&&p.slot.page===last?o.template.weight[p.kind]:0),0);
    shown=last>0&&used*4<o.template.capacity?last-1:last;
   }
  }
  paint(last);
 }
 // A row that takes over from one that has just gone, between the same neighbours, takes its position.
 function vacated(flat:readonly HTMLElement[],row:HTMLElement,at:(row:HTMLElement)=>Place|undefined){
  const i=flat.indexOf(row);let low=-1,high=Infinity;
  for(let a=i-1;a>=0;a--){const p=at(flat[a]);if(p){low=p.order;break;}}
  for(let b=i+1;b<flat.length;b++){const p=at(flat[b]);if(p){high=p.order;break;}}
  return places.find(p=>!p.gone&&!p.id&&p.filled&&p.emptySince!==undefined&&p.order>low&&p.order<high);
 }
 function paint(last:number){
  for(const p of places){
   const away=p.slot.page!==shown||p.order>curtain&&!p.seen;
   if(!away&&p.filled)p.seen=true;
   for(const e of p.els)if(e.hasAttribute('data-grid-away')!==away)e.toggleAttribute('data-grid-away',away);
   if(p.hold&&p.hold.hasAttribute('data-grid-away')!==away)p.hold.toggleAttribute('data-grid-away',away);
  }
  const fresh=places.filter(p=>!p.gone&&p.slot.page>shown&&p.filled).length;
  const more=shown===0&&!!hasEarlier?.();
  foot.hidden=shown>=last;
  earlier.hidden=shown===0&&!more;
  const label=[last===0?'':`Page ${shown+1} of ${last+1}`,titles.get(shown)??''].filter(Boolean).join(' · ');if(where.textContent!==label)where.textContent=label;
  const next=shown+1>=last?(fresh===1?'Next page · 1 new post':`Next page · ${fresh} new posts`):'Next page';
  if(later.textContent!==next)later.textContent=next;
  list.dataset.gridPage=String(shown);
 }
 // A turned page starts at its heading, clear of the composer that sticks to the top of a phone screen.
 // The move goes through the feed's own scroll owner, so its reading-position code does not undo it.
 function bringTop(){const h=head.getBoundingClientRect();if(h.top<0||h.top>innerHeight*.6||covered(h))(o.move??(e=>e.scrollIntoView({block:'start'})))(head);}
 function covered(h:DOMRect){const c=document.querySelector<HTMLElement>('#room-feed .composer')?.getBoundingClientRect();return !!c&&c.left<h.right&&c.right>h.left&&c.top<h.bottom&&c.bottom>h.top;}
 function show(page:number,following:boolean){
  shown=Math.max(0,Math.min(page,book.pages()-1));follow=following;sync();
  bringTop();
 }
 const clean=(e:HTMLElement)=>{e.style.order='';e.style.minHeight='';e.removeAttribute('data-grid-away');delete e.dataset.gridPage;sizes?.unobserve(e);};
 function clear(){
  clearTimeout(timer);timer=undefined;
  for(const p of places){p.hold?.remove();for(const e of p.els)clean(e);}
  places=[];byId.clear();placeOf=new WeakMap();turns=new Map();book=createGridBook(o.template);shown=0;follow=true;openedAt=undefined;titles=new Map();
 }
 return {
  claim,release,sync,
  enabled:()=>on,
  autoPictures:()=>!on||o.template.pictures==='auto',
  template:()=>o.template,
  /** Forgets every position, for when older posts are about to be drawn above the first page. */
  reset(){if(on)clear();},
  /** What each page is about, shown beside its number. */
  titles(next:Map<number,string>){titles=next;},
  /** Whether posts older than the first page exist, and the request to draw them. */
  setEarlier(has?:()=>boolean,draw?:()=>void){hasEarlier=has;drawEarlier=draw;},
  /** Turns to the page a post is on. */
  reveal(id:string){const p=byId.get(id);if(on&&p&&p.slot.page!==shown)show(p.slot.page,p.slot.page===book.pages()-1);},
  /** Shows the newest page, as Back to latest asks. */
  latest(){if(!on)return;show(book.pages()-1,true);list.scrollIntoView({block:'end'});},
  /** The page and position a post holds, for checks. */
  where(id:string){const p=byId.get(id);return p&&!p.gone?{page:p.slot.page,order:p.order}:undefined;},
  state:()=>({on,template:o.template.name,pages:book.pages(),shown,places:places.filter(p=>!p.gone).length,held:places.filter(p=>!!p.hold).length}),
  enable(){
   if(on)return;on=true;list.dataset.grid=o.template.name;document.body.classList.add('grid-feed');label=list.getAttribute('aria-label');list.setAttribute('aria-label','Room feed in pages, each page read from the top');list.before(head);list.after(foot);
   list.addEventListener('click',loosen,true);addEventListener('resize',relax);sync();
  },
  disable(){
   if(!on)return;on=false;clear();document.body.classList.remove('grid-feed');head.remove();foot.remove();delete list.dataset.grid;delete list.dataset.gridPage;if(label)list.setAttribute('aria-label',label);
   list.removeEventListener('click',loosen,true);removeEventListener('resize',relax);
  },
 };
}
export type GridView=ReturnType<typeof createGridView>;
